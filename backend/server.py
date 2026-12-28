from fastapi import FastAPI, APIRouter, Depends, HTTPException, Request, Response, UploadFile, File, Query, Form
from fastapi.responses import RedirectResponse, Response as FastResponse
from dotenv import load_dotenv
from pathlib import Path
import os

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

from starlette.middleware.cors import CORSMiddleware
import logging
import io
import csv
import time
import uuid
import html as html_lib
import secrets
import asyncio
import re
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo
from bson import ObjectId

from db import db, client
import auth as A
from models import (
    RegisterInput, LoginInput, MfaVerifyInput, ContactInput, ContactUpdateInput,
    CampaignInput, SendInput, ScheduleInput, CompanyInput,
    ForgotInput, ResetInput, MfaCodeInput, PasswordChangeInput,
    BrandingInput, AdminCompaniesInput, CategoryInput,
    SubscribeSettingsInput, PublicSubscribeInput, PlanRequestInput, now_iso,
    AdminUserUpdateInput, CompanyUpdateInput, SmtpConfigInput, TimezoneInput,
    MfaSensitiveInput,
)
import email_util
import storage
import security as SEC
import roles as R
from contextlib import asynccontextmanager


def _cors_origin_list():
    """Allowed browser origins. The app refuses to start without an explicit
    list: '*' would let any website call the API as the signed-in user."""
    raw = os.environ.get("CORS_ORIGINS", "").strip()
    origins = [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    if not origins or any(o == "*" for o in origins):
        raise RuntimeError("CORS_ORIGINS must list the frontend origin(s), e.g. https://campaigns.koodh.com. '*' or empty is not allowed.")
    return origins


_CORS_ORIGINS = _cors_origin_list()


@asynccontextmanager
async def lifespan(_app):
    await startup()
    yield
    await shutdown()


_docs = os.environ.get("ENABLE_API_DOCS", "").lower() in ("1", "true", "yes")
app = FastAPI(title="Clara Campaigns API", lifespan=lifespan,
              docs_url="/docs" if _docs else None, redoc_url=None,
              openapi_url="/openapi.json" if _docs else None)
api = APIRouter(prefix="/api")

PIXEL = bytes.fromhex("47494638396101000100800000ffffff00000021f90401000000002c00000000010001000002024401003b")


def oid(v):
    return ObjectId(v)


def path_oid(v, what="Not found"):
    """An id from the URL: a clean 404 instead of a crash when it isn't valid."""
    if not isinstance(v, str) or not ObjectId.is_valid(v):
        raise HTTPException(status_code=404, detail=what)
    return ObjectId(v)


HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{3,8}$")


def _color(value: str, field: str) -> str:
    v = (value or "").strip()
    if not HEX_COLOR.fullmatch(v):
        raise HTTPException(status_code=400, detail=f"{field} must be a colour like #7380b6.")
    return v


def clean(doc):
    if not doc:
        return doc
    doc["id"] = str(doc.pop("_id"))
    doc.pop("password_hash", None)
    doc.pop("totp_secret", None)
    doc.pop("backup_codes", None)
    doc.pop("mfa_pending_secret", None)
    return doc


def require_admin(user):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Administrator access required")


# plan -> (max sends, window days). enterprise/None = unlimited
PLAN_LIMITS = {"free": (5, 7), "pro": (30, 30)}


async def send_quota(user):
    """Return quota usage for the user's plan."""
    full = await db.users.find_one({"_id": oid(user["id"])})
    lic = full.get("license", {}) if full else {}
    plan = lic.get("plan", "free")
    active = bool(lic.get("active")) or user.get("role") == "admin"
    if user.get("role") == "admin" or plan not in PLAN_LIMITS:
        return {"plan": "enterprise" if user.get("role") == "admin" else plan,
                "active": active, "unlimited": True, "used": 0, "limit": None,
                "remaining": None, "window_days": None}
    limit, days = PLAN_LIMITS[plan]
    since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    used = await db.send_events.count_documents({"user_id": user["id"], "ts": {"$gte": since}, "send_type": {"$ne": "test"}})
    return {"plan": plan, "active": active, "unlimited": False, "used": used,
            "limit": limit, "remaining": max(0, limit - used), "window_days": days}


async def _can_access_company(user, company):
    if not company:
        return False
    if user["role"] == "admin":
        return True
    return company.get("owner_id") == user["id"] or user["id"] in (company.get("member_ids") or [])


async def scope(request: Request, user=Depends(A.get_current_user)):
    """Resolve the active company (workspace) for the request."""
    cid = request.headers.get("x-company-id")
    company = None
    if cid and ObjectId.is_valid(cid):
        company = await db.companies.find_one({"_id": ObjectId(cid)})
        if not await _can_access_company(user, company):
            company = None
    if not company:
        company = await db.companies.find_one({"owner_id": user["id"]})
    if not company:
        company = await db.companies.find_one({"member_ids": user["id"]})
    if not company:
        res = await db.companies.insert_one({
            "name": f"{user.get('name','My')} Workspace", "owner_id": user["id"], "created_at": now_iso(),
        })
        company = await db.companies.find_one({"_id": res.inserted_id})
    # The person's role in this workspace decides what this route may do.
    role = R.workspace_role(user, company)
    route = request.scope.get("route")
    path = getattr(route, "path_format", None) or getattr(route, "path", None) or request.url.path
    R.require(role, R.right_for(request.method, path), company.get("name") or "")
    return {"user": user, "company_id": str(company["_id"]), "company": company, "role": role}


def require_owner(s):
    """Sensitive workspace settings: only the owner (or a platform admin). scope() checks this too, via roles.ROUTE_RIGHTS."""
    if s["user"].get("role") != "admin" and s["company"].get("owner_id") != s["user"]["id"]:
        raise HTTPException(status_code=403, detail="Only the workspace owner can do this.")


# ============ AUTH ============
@api.post("/auth/register")
async def register(data: RegisterInput, request: Request):
    await SEC.enforce_limit(f"register:ip:{SEC.client_ip(request)}", 5, 3600, "Too many sign-ups from here. Try again later.")
    email = data.email.lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Email already registered")
    secret = A.make_totp_secret()
    doc = {
        "email": email, "name": data.name,
        "password_hash": A.hash_password(data.password),
        "totp_secret": secret, "mfa_enabled": False, "role": "user",
        "license": {"plan": "free", "active": False},
        "created_at": now_iso(),
    }
    res = await db.users.insert_one(doc)
    await db.companies.insert_one({
        "name": f"{data.name}'s Workspace", "owner_id": str(res.inserted_id), "created_at": now_iso(),
    })
    return {"ok": True, "user_id": str(res.inserted_id), "email": email}


SESSION_COOKIE = "access_token"


async def _issue_session(user, response: Response, via: str = ""):
    token = A.create_access_token(str(user["_id"]), user["email"], user.get("token_version", 0), via)
    response.set_cookie(SESSION_COOKIE, token, httponly=True, secure=True,
                        samesite="lax", max_age=A.ACCESS_TOKEN_HOURS * 3600, path="/")
    out = clean(dict(user))
    out.pop("totp_last_step", None)
    out.pop("token_version", None)
    return {"user": out}


async def _revoke_sessions(user_id):
    """Invalidate every session token of this user."""
    await db.users.update_one({"_id": oid(user_id) if not isinstance(user_id, ObjectId) else user_id},
                              {"$inc": {"token_version": 1}})


async def _check_totp(user: dict, code: str) -> bool:
    """Check a TOTP code and refuse replays of an already used time step."""
    step = A.totp_step(user.get("totp_secret") or "", code)
    if step is None or step <= int(user.get("totp_last_step", -1) or -1):
        return False
    res = await db.users.update_one(
        {"_id": user["_id"], "$or": [{"totp_last_step": {"$exists": False}}, {"totp_last_step": {"$lt": step}}]},
        {"$set": {"totp_last_step": step}})
    return res.modified_count == 1


async def _check_backup_code(user: dict, code: str) -> bool:
    for i, bc in enumerate(user.get("backup_codes", [])):
        if not bc.get("used") and A.verify_password(code, bc["hash"]):
            await db.users.update_one(
                {"_id": user["_id"]},
                {"$set": {f"backup_codes.{i}.used": True, f"backup_codes.{i}.used_at": now_iso()}})
            return True
    return False


async def _check_second_factor(user: dict, code: str) -> bool:
    code = (code or "").strip()
    return await _check_totp(user, code) or await _check_backup_code(user, code)


LOGIN_LIMIT = 5            # failed attempts per account
LOGIN_IP_LIMIT = 20        # failed attempts per client IP
LOGIN_WINDOW = 15 * 60
MFA_LIMIT = 5              # wrong codes per MFA token and per user


@api.post("/auth/login")
async def login(data: LoginInput, request: Request):
    email = data.email.lower()
    acct_key = f"login:acct:{email}"
    ip_key = f"login:ip:{SEC.client_ip(request)}"
    if (await SEC.hit_count(acct_key, LOGIN_WINDOW) >= LOGIN_LIMIT
            or await SEC.hit_count(ip_key, LOGIN_WINDOW) >= LOGIN_IP_LIMIT):
        raise HTTPException(status_code=429, detail="Too many attempts. Try again in 15 minutes.")

    user = await db.users.find_one({"email": email})
    if not user or user.get("is_noxdock_support") or not A.verify_password(data.password, user["password_hash"]):
        await SEC.add_hit(acct_key, LOGIN_WINDOW)
        await SEC.add_hit(ip_key, LOGIN_WINDOW)
        raise HTTPException(status_code=401, detail="Invalid email or password")

    await SEC.clear_hits(acct_key)
    # Koodh Support staff (an account linked to a Noxdock colleague) sign in through Noxdock only
    import noxdock as NX
    await NX.refuse_password(user)
    uid = str(user["_id"])
    if not user.get("mfa_enabled"):
        mfa_token = A.create_mfa_token(uid, setup=True)
        uri = A.totp_uri(user["totp_secret"], user["email"])
        return {"mfa_setup_required": True, "mfa_token": mfa_token,
                "otpauth_url": uri, "secret": user["totp_secret"], "qr": A.qr_data_url(uri)}
    return {"mfa_required": True, "mfa_token": A.create_mfa_token(uid, setup=False)}


@api.post("/auth/mfa/verify")
async def mfa_verify(data: MfaVerifyInput, response: Response):
    try:
        payload = A.decode_token(data.mfa_token)
    except Exception:
        raise HTTPException(status_code=401, detail="MFA session expired. Please log in again.")
    if payload.get("type") != "mfa" or not payload.get("jti") or not ObjectId.is_valid(payload.get("sub", "")):
        raise HTTPException(status_code=401, detail="Invalid MFA token")
    jti_key = f"mfa:jti:{payload['jti']}"
    user_key = f"mfa:user:{payload['sub']}"
    # A token is dead after MFA_LIMIT wrong codes (or once it was used).
    if (await db.mfa_dead_tokens.find_one({"_id": payload["jti"]})
            or await SEC.hit_count(jti_key, 600) >= MFA_LIMIT
            or await SEC.hit_count(user_key, LOGIN_WINDOW) >= MFA_LIMIT * 2):
        raise HTTPException(status_code=401, detail="MFA session expired. Please log in again.")
    user = await db.users.find_one({"_id": oid(payload["sub"])})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    if not await _check_second_factor(user, data.code):
        await SEC.add_hit(user_key, LOGIN_WINDOW)
        if await SEC.add_hit(jti_key, 600) >= MFA_LIMIT:
            await db.mfa_dead_tokens.insert_one({"_id": payload["jti"], "at": now_iso()})
            raise HTTPException(status_code=401, detail="Too many wrong codes. Please log in again.")
        raise HTTPException(status_code=401, detail="Invalid authentication code")
    # One MFA token gives one session.
    await db.mfa_dead_tokens.update_one({"_id": payload["jti"]}, {"$set": {"at": now_iso()}}, upsert=True)
    await SEC.clear_hits(user_key)
    if payload.get("setup") and not user.get("mfa_enabled"):
        await db.users.update_one({"_id": user["_id"]}, {"$set": {"mfa_enabled": True}})
        user["mfa_enabled"] = True
    import noxdock as NX
    await NX.refuse_password(user)   # linked or closed since the password step
    return await _issue_session(user, response)


# ============ ACCOUNT: password, avatar, MFA management ============
@api.put("/auth/password")
async def change_password(data: PasswordChangeInput, response: Response, user=Depends(A.get_current_user)):
    full = await db.users.find_one({"_id": oid(user["id"])})
    if not A.verify_password(data.current_password, full["password_hash"]):
        raise HTTPException(status_code=400, detail="Your current password is incorrect.")
    if data.current_password == data.new_password:
        raise HTTPException(status_code=400, detail="New password must be different from the current one.")
    await db.users.update_one({"_id": full["_id"]},
                              {"$set": {"password_hash": A.hash_password(data.new_password)},
                               "$inc": {"token_version": 1}})
    # All sessions, this one included, are now revoked; sign in again.
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True, "signed_out": True}


@api.post("/auth/avatar")
async def upload_avatar(file: UploadFile = File(...), user=Depends(A.get_current_user)):
    import noxdock as NX
    if user.get("noxdock_linked") and NX.enabled():
        raise HTTPException(status_code=409, detail="Your photo is managed in Noxdock (profile menu → Profile photo) and is the same on every Koodh platform")
    data = await file.read(SEC.MAX_IMAGE_BYTES + 1)
    ext, ctype = SEC.check_image(data, file.content_type)
    path = f"{storage.APP_NAME}/avatars/{user['id']}/{uuid.uuid4()}.{ext}"
    try:
        result = storage.put_object(path, data, ctype)
    except Exception as exc:
        logger.error(f"avatar upload failed: {exc}")
        raise HTTPException(status_code=502, detail="Upload failed. Please try again.")
    version = int(time.time())
    await db.users.update_one({"_id": oid(user["id"])},
                              {"$set": {"avatar_path": result["path"], "avatar_url": result["url"],
                                        "avatar_type": ctype,
                                        "avatar_version": version}})
    return {"ok": True, "avatar_version": version, "avatar_url": result["url"]}


@api.get("/avatar/{user_id}")
async def get_avatar(user_id: str):
    try:
        u = await db.users.find_one({"_id": oid(user_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Not found")
    if not u or not u.get("avatar_path"):
        raise HTTPException(status_code=404, detail="No avatar")
    content, ctype = storage.get_object(u["avatar_path"])
    return FastResponse(content=content, media_type=u.get("avatar_type", ctype),
                        headers={"Cache-Control": "public, max-age=60"})


async def _require_password_and_code(user_id: str, data: MfaSensitiveInput):
    """Re-authenticate before the second factor is changed."""
    full = await db.users.find_one({"_id": oid(user_id)})
    if not full or not A.verify_password(data.password, full["password_hash"]):
        raise HTTPException(status_code=400, detail="Your password is incorrect.")
    key = f"mfa:sensitive:{user_id}"
    if await SEC.hit_count(key, LOGIN_WINDOW) >= MFA_LIMIT:
        raise HTTPException(status_code=429, detail="Too many attempts. Try again in 15 minutes.")
    if not await _check_second_factor(full, data.code):
        await SEC.add_hit(key, LOGIN_WINDOW)
        raise HTTPException(status_code=400, detail="Enter a valid code from your authenticator app or a backup code.")
    await SEC.clear_hits(key)
    return full


@api.post("/auth/mfa/backup-codes")
async def regenerate_backup_codes(data: MfaSensitiveInput, user=Depends(A.get_current_user)):
    await _require_password_and_code(user["id"], data)
    codes = A.generate_backup_codes(10)
    await db.users.update_one({"_id": oid(user["id"])},
                              {"$set": {"backup_codes": A.hash_backup_codes(codes)}})
    return {"codes": codes}


@api.get("/auth/mfa/backup-codes/status")
async def backup_codes_status(user=Depends(A.get_current_user)):
    full = await db.users.find_one({"_id": oid(user["id"])})
    codes = full.get("backup_codes", [])
    remaining = len([c for c in codes if not c.get("used")])
    return {"generated": len(codes) > 0, "remaining": remaining, "total": len(codes)}


@api.post("/auth/mfa/reset/start")
async def mfa_reset_start(data: MfaSensitiveInput, user=Depends(A.get_current_user)):
    full = await _require_password_and_code(user["id"], data)
    secret = A.make_totp_secret()
    await db.users.update_one({"_id": full["_id"]}, {"$set": {"mfa_pending_secret": secret}})
    uri = A.totp_uri(secret, full["email"])
    return {"secret": secret, "otpauth_url": uri, "qr": A.qr_data_url(uri)}


@api.post("/auth/mfa/reset/confirm")
async def mfa_reset_confirm(data: MfaCodeInput, response: Response, user=Depends(A.get_current_user)):
    full = await db.users.find_one({"_id": oid(user["id"])})
    pending = full.get("mfa_pending_secret")
    if not pending:
        raise HTTPException(status_code=400, detail="Start MFA setup first.")
    if not A.verify_totp(pending, data.code.strip()):
        raise HTTPException(status_code=400, detail="Invalid authenticator code.")
    codes = A.generate_backup_codes(10)
    await db.users.update_one({"_id": full["_id"]}, {
        "$set": {"totp_secret": pending, "mfa_enabled": True,
                 "backup_codes": A.hash_backup_codes(codes)},
        "$unset": {"mfa_pending_secret": "", "totp_last_step": ""},
        "$inc": {"token_version": 1}})
    # Other sessions are signed out; this browser gets a fresh session.
    fresh = await db.users.find_one({"_id": full["_id"]})
    import noxdock as NX
    await _issue_session(fresh, response, NX.VIA if user.get("session_via") == NX.VIA else "")
    return {"ok": True, "codes": codes}


@api.post("/auth/logout")
async def logout(response: Response, user=Depends(A.get_current_user)):
    await _revoke_sessions(user["id"])
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


def _token_hash(token: str) -> str:
    import hashlib
    return hashlib.sha256(token.encode()).hexdigest()


async def _create_and_send_reset(user: dict):
    token = secrets.token_urlsafe(32)
    expires = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
    # Only a hash is stored: a database leak doesn't hand out reset links.
    await db.password_reset_tokens.insert_one({
        "token_hash": _token_hash(token), "user_id": str(user["_id"]), "expires_at": expires, "used": False})
    reset_url = f"{os.environ['FRONTEND_URL']}/reset-password?token={token}"
    await email_util.send_email(
        to=user["email"], subject="Reset your Clara Campaigns password",
        html=email_util.reset_email_html(user.get("name", "there"), reset_url))


@api.post("/auth/forgot-password")
async def forgot_password(data: ForgotInput, request: Request):
    email = data.email.lower()
    await SEC.enforce_limit(f"forgot:ip:{SEC.client_ip(request)}", 5, 900, "Too many requests. Try again in 15 minutes.")
    # Per address: quietly stop mailing after 3 an hour (same answer, so no account check).
    if await SEC.hit_count(f"forgot:mail:{email}", 3600) >= 3:
        return {"ok": True}
    await SEC.add_hit(f"forgot:mail:{email}", 3600)
    user = await db.users.find_one({"email": email})
    if user:
        try:
            await _create_and_send_reset(user)
        except Exception as exc:
            logger.error(f"reset email failed: {exc}")
    return {"ok": True}


@api.post("/auth/reset-password")
async def reset_password(data: ResetInput):
    rec = await db.password_reset_tokens.find_one({"token_hash": _token_hash(data.token)})
    if not rec or rec.get("used") or rec["expires_at"] < datetime.now(timezone.utc).isoformat():
        raise HTTPException(status_code=400, detail="This reset link is invalid or has expired.")
    await db.users.update_one({"_id": oid(rec["user_id"])},
                              {"$set": {"password_hash": A.hash_password(data.password)},
                               "$inc": {"token_version": 1}})
    await db.password_reset_tokens.update_one({"_id": rec["_id"]}, {"$set": {"used": True}})
    await db.password_reset_tokens.update_many({"user_id": rec["user_id"], "used": False}, {"$set": {"used": True}})
    return {"ok": True}


@api.get("/auth/me")
async def me(user=Depends(A.get_current_user)):
    full = await db.users.find_one({"_id": oid(user["id"])})
    user["license"] = full.get("license", {"plan": "free", "active": False})
    return {"user": user}


# ============ COMPANIES (workspaces) ============
@api.get("/companies")
async def list_companies(user=Depends(A.get_current_user)):
    if user["role"] == "admin":
        q = {}
    else:
        q = {"$or": [{"owner_id": user["id"]}, {"member_ids": user["id"]}]}
    rows = await db.companies.find(q, {"name": 1, "owner_id": 1, "member_roles": 1, "created_at": 1}).sort("created_at", 1).to_list(1000)
    out = []
    for r in rows:
        # Only what the workspace switcher needs: never API keys, SMTP settings or other members.
        cid = str(r["_id"])
        role = R.workspace_role(user, r)
        out.append({
            "id": cid, "name": r.get("name"), "created_at": r.get("created_at"),
            "role": role, "role_label": R.ROLE_LABELS[role], "rights": sorted(R.ROLE_RIGHTS[role]),
            "campaigns": await db.campaigns.count_documents({"company_id": cid}),
            "contacts": await db.contacts.count_documents({"company_id": cid}) if R.can(role, "read") else None,
        })
    return out


@api.post("/companies")
async def create_company(data: CompanyInput, user=Depends(A.get_current_user)):
    doc = {"name": data.name, "owner_id": user["id"], "created_at": now_iso()}
    res = await db.companies.insert_one(doc)
    doc["_id"] = res.inserted_id
    return clean(doc)


@api.delete("/companies/{company_id}")
async def delete_company(company_id: str, user=Depends(A.get_current_user)):
    comp = await db.companies.find_one({"_id": oid(company_id)})
    if not comp:
        raise HTTPException(status_code=404, detail="Company not found")
    if user["role"] != "admin" and comp.get("owner_id") != user["id"]:
        raise HTTPException(status_code=403, detail="Not allowed")
    await db.companies.delete_one({"_id": comp["_id"]})
    await db.campaigns.delete_many({"company_id": company_id})
    await db.contacts.delete_many({"company_id": company_id})
    await db.deliveries.delete_many({"company_id": company_id})
    return {"ok": True}


# ============ COMPANY BRANDING ============
def _safe_color(v, fallback):
    return v if isinstance(v, str) and HEX_COLOR.fullmatch(v) else fallback


def _branding_out(company):
    company = {**company, "brand_primary": _safe_color(company.get("brand_primary"), None),
               "brand_accent": _safe_color(company.get("brand_accent"), None)}
    return {
        "id": str(company["_id"]),
        "name": company.get("name"),
        "brand_primary": company.get("brand_primary") or "#7380b6",
        "brand_accent": company.get("brand_accent") or "#0F172A",
        "website": company.get("website") or "",
        "logo_version": company.get("logo_version"),
        "logo_url": company.get("logo_url"),
        "has_logo": bool(company.get("logo_path")),
    }


def _clean_website(value: str) -> str:
    v = (value or "").strip()
    if not v:
        return ""
    if "://" not in v:
        v = "https://" + v
    if not SEC.safe_http_url(v):
        raise HTTPException(status_code=400, detail="Website must be an http(s) address.")
    return v[:300]


@api.get("/company/branding")
async def get_branding(s=Depends(scope)):
    return _branding_out(s["company"])


@api.put("/company/branding")
async def update_branding(data: BrandingInput, s=Depends(scope)):
    upd = {}
    if data.name is not None and data.name.strip():
        upd["name"] = data.name.strip()[:160]
    if data.brand_primary is not None:
        upd["brand_primary"] = _color(data.brand_primary, "Primary colour")
    if data.brand_accent is not None:
        upd["brand_accent"] = _color(data.brand_accent, "Accent colour")
    if data.website is not None:
        upd["website"] = _clean_website(data.website)
    if upd:
        await db.companies.update_one({"_id": s["company"]["_id"]}, {"$set": upd})
    await db.users.update_one({"_id": oid(s["user"]["id"])}, {"$set": {"onboarded": True}})
    company = await db.companies.find_one({"_id": s["company"]["_id"]})
    return _branding_out(company)


@api.post("/company/logo")
async def upload_company_logo(file: UploadFile = File(...), s=Depends(scope)):
    data = await file.read(SEC.MAX_IMAGE_BYTES + 1)
    ext, ctype = SEC.check_image(data, file.content_type)
    path = f"{storage.APP_NAME}/logos/{s['company_id']}/{uuid.uuid4()}.{ext}"
    try:
        result = storage.put_object(path, data, ctype)
    except Exception as exc:
        logger.error(f"logo upload failed: {exc}")
        raise HTTPException(status_code=502, detail="Upload failed. Please try again.")
    version = int(time.time())
    await db.companies.update_one({"_id": s["company"]["_id"]},
                                  {"$set": {"logo_path": result["path"], "logo_url": result["url"],
                                            "logo_type": ctype,
                                            "logo_version": version}})
    return {"ok": True, "logo_version": version, "logo_url": result["url"]}


@api.post("/upload/image")
async def upload_newsletter_image(file: UploadFile = File(...), s=Depends(scope)):
    data = await file.read(SEC.MAX_IMAGE_BYTES + 1)
    ext, ctype = SEC.check_image(data, file.content_type)
    path = f"{storage.APP_NAME}/newsletter/{s['company_id']}/{uuid.uuid4()}.{ext}"
    try:
        result = storage.put_object(path, data, ctype)
    except Exception as exc:
        logger.error(f"newsletter image upload failed: {exc}")
        raise HTTPException(status_code=502, detail="Upload failed. Please try again.")
    return {"ok": True, "url": result["url"]}


@api.get("/company/{company_id}/logo")
async def get_company_logo(company_id: str):
    try:
        c = await db.companies.find_one({"_id": oid(company_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Not found")
    if not c or not c.get("logo_path"):
        raise HTTPException(status_code=404, detail="No logo")
    content, ctype = storage.get_object(c["logo_path"])
    return FastResponse(content=content, media_type=c.get("logo_type", ctype),
                        headers={"Cache-Control": "public, max-age=60"})


# ============ CATEGORIES ============
def _category_out(c):
    return {"id": str(c["_id"]), "name": c.get("name"), "description": c.get("description", ""),
            "color": c.get("color", "#7380b6"),
            "contacts": c.get("contacts", 0)}


@api.get("/categories")
async def list_categories(s=Depends(scope)):
    rows = await db.categories.find({"company_id": s["company_id"]}).sort("created_at", 1).to_list(500)
    out = []
    for r in rows:
        c = _category_out(r)
        c["contacts"] = await db.contacts.count_documents({"company_id": s["company_id"], "categories": str(r["_id"])})
        out.append(c)
    return out


@api.post("/categories")
async def create_category(data: CategoryInput, s=Depends(scope)):
    doc = {**data.model_dump(), "company_id": s["company_id"], "created_at": now_iso()}
    res = await db.categories.insert_one(doc)
    doc["_id"] = res.inserted_id
    return _category_out(doc)


@api.put("/categories/{category_id}")
async def update_category(category_id: str, data: CategoryInput, s=Depends(scope)):
    if not ObjectId.is_valid(category_id):
        raise HTTPException(status_code=404, detail="Category not found")
    q = {"_id": oid(category_id), "company_id": s["company_id"]}
    r = await db.categories.update_one(q, {"$set": data.model_dump()})
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="Category not found")
    return _category_out(await db.categories.find_one(q))


@api.delete("/categories/{category_id}")
async def delete_category(category_id: str, s=Depends(scope)):
    await db.categories.delete_one({"_id": path_oid(category_id, "Category not found"), "company_id": s["company_id"]})
    await db.contacts.update_many({"company_id": s["company_id"]}, {"$pull": {"categories": category_id}})
    return {"ok": True}


# ============ SUBSCRIBE / PUBLIC API ============
def _form_labels(company):
    return {
        "label_first_name": company.get("label_first_name") or "First name",
        "label_last_name": company.get("label_last_name") or "Last name",
        "label_email": company.get("label_email") or "Email address",
        "label_city": company.get("label_city") or "City / municipality",
        "label_categories": company.get("label_categories") or "What would you like to receive?",
        "submit_text": company.get("submit_text") or "Subscribe",
    }


def _public_base():
    return os.environ.get("PUBLIC_BASE_URL") or os.environ.get("BACKEND_URL") or "https://campaigns.koodh.com"


def _subscribe_out(company):
    api_key = company.get("api_key")
    public_base = _public_base()
    public_url = f"{public_base}/subscribe/{api_key}" if api_key else None
    embed = (f'<a href="{public_url}" target="_blank" rel="noopener" '
             f'style="display:inline-block;padding:12px 22px;background:{_safe_color(company.get("brand_primary"), "#7380b6")};'
             f'color:#fff;border-radius:9999px;font-family:sans-serif;text-decoration:none;font-weight:600;">'
             f'Subscribe to our newsletter</a>') if public_url else None
    iframe = f'<iframe src="{public_url}" width="100%" height="640" style="border:0;" title="Subscribe"></iframe>' if public_url else None
    return {
        "api_key": api_key,
        "website": company.get("website") or "",
        "form_title": company.get("form_title") or f"Subscribe to {company.get('name', 'our newsletter')}",
        "form_intro": company.get("form_intro") or "Stay in the loop — sign up to receive our latest news and updates.",
        "form_thankyou": company.get("form_thankyou") or "Thanks for subscribing! Please check your inbox.",
        "collect_city": company.get("collect_city", True),
        "collect_categories": company.get("collect_categories", True),
        "active": company.get("subscribe_active", True),
        "connected": bool(company.get("api_connected")),
        "last_used_at": company.get("api_last_used"),
        "public_url": public_url,
        "embed_snippet": embed,
        "iframe_snippet": iframe,
        **_form_labels(company),
    }


@api.get("/subscribe/settings")
async def get_subscribe_settings(s=Depends(scope)):
    company = s["company"]
    if not company.get("api_key"):
        key = "clr_" + secrets.token_urlsafe(24)
        await db.companies.update_one({"_id": company["_id"]}, {"$set": {"api_key": key}})
        company = await db.companies.find_one({"_id": company["_id"]})
    return _subscribe_out(company)


@api.put("/subscribe/settings")
async def update_subscribe_settings(data: SubscribeSettingsInput, s=Depends(scope)):
    upd = {}
    if data.website is not None:
        upd["website"] = _clean_website(data.website)
    if data.form_title is not None:
        upd["form_title"] = data.form_title
    if data.form_intro is not None:
        upd["form_intro"] = data.form_intro
    if data.form_thankyou is not None:
        upd["form_thankyou"] = data.form_thankyou
    if data.collect_city is not None:
        upd["collect_city"] = data.collect_city
    if data.collect_categories is not None:
        upd["collect_categories"] = data.collect_categories
    if data.active is not None:
        upd["subscribe_active"] = data.active
    for f in ("label_first_name", "label_last_name", "label_email", "label_city", "label_categories", "submit_text"):
        v = getattr(data, f)
        if v is not None:
            upd[f] = v
    if upd:
        await db.companies.update_one({"_id": s["company"]["_id"]}, {"$set": upd})
    company = await db.companies.find_one({"_id": s["company"]["_id"]})
    return _subscribe_out(company)


@api.post("/subscribe/regenerate-key")
async def regenerate_api_key(s=Depends(scope)):
    require_owner(s)
    key = "clr_" + secrets.token_urlsafe(24)
    await db.companies.update_one({"_id": s["company"]["_id"]},
                                  {"$set": {"api_key": key}, "$unset": {"api_connected": "", "api_last_used": ""}})
    company = await db.companies.find_one({"_id": s["company"]["_id"]})
    return _subscribe_out(company)


@api.get("/public/form/{api_key}")
async def public_form(api_key: str):
    company = await db.companies.find_one({"api_key": api_key})
    if not company or company.get("subscribe_active") is False:
        raise HTTPException(status_code=404, detail="Form not found")
    # Mark the form as connected the first time a site loads it.
    if not company.get("api_connected"):
        await db.companies.update_one({"_id": company["_id"]},
                                      {"$set": {"api_connected": True, "api_last_used": now_iso()}})
    cats = await db.categories.find({"company_id": str(company["_id"])}).sort("created_at", 1).to_list(500)
    show_cats = company.get("collect_categories", True)
    return {
        "company_name": company.get("name"),
        "logo_url": company.get("logo_url"),
        "brand_primary": _safe_color(company.get("brand_primary"), "#7380b6"),
        "brand_accent": _safe_color(company.get("brand_accent"), "#0F172A"),
        "website": company.get("website") or "",
        "form_title": company.get("form_title") or f"Subscribe to {company.get('name', 'our newsletter')}",
        "form_intro": company.get("form_intro") or "Stay in the loop — sign up to receive our latest news and updates.",
        "form_thankyou": company.get("form_thankyou") or "Thanks for subscribing! Please check your inbox.",
        "collect_city": company.get("collect_city", True),
        "collect_categories": show_cats,
        "categories": [{"id": str(c["_id"]), "name": c.get("name"), "description": c.get("description", "")} for c in cats] if show_cats else [],
        **_form_labels(company),
    }


def _optin_token(company_id: str, contact_id: str) -> str:
    return A.make_unsub_token(company_id, "optin." + contact_id)


def _optin_email_html(company: dict, confirm_url: str) -> str:
    name = html_lib.escape(company.get("name") or "our newsletter")
    brand = company.get("brand_primary") or "#7380b6"
    if not re.fullmatch(r"#[0-9a-fA-F]{3,8}", brand):
        brand = "#7380b6"
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 0;'
        'font-family:Arial,Helvetica,sans-serif"><tr><td align="center">'
        '<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:20px;max-width:520px">'
        f'<tr><td style="padding:32px 40px 8px;font-size:22px;font-weight:700;color:#0f172a">Confirm your subscription</td></tr>'
        f'<tr><td style="padding:8px 40px 20px;font-size:15px;color:#334155;line-height:1.6">Please confirm that you want to receive the newsletter of {name}. '
        'If you did not sign up, you can ignore this email.</td></tr>'
        f'<tr><td style="padding:0 40px 32px"><a href="{html_lib.escape(confirm_url)}" style="display:inline-block;padding:12px 24px;'
        f'background:{brand};color:#ffffff;border-radius:9999px;text-decoration:none;font-weight:600">Confirm subscription</a></td></tr>'
        '</table></td></tr></table>')


async def _send_optin(company: dict, contact_id: str, email: str):
    token = _optin_token(str(company["_id"]), contact_id)
    confirm_url = f"{_public_base()}/api/public/confirm/{token}"
    subject = f"Confirm your subscription to {company.get('name') or 'our newsletter'}"
    html = _optin_email_html(company, confirm_url)
    cfg = _company_smtp_cfg(company)
    try:
        if cfg:
            SEC.check_smtp_target(cfg["host"], cfg["port"])
            await email_util.send_newsletter_via_smtp(cfg=cfg, subject=subject, html=html, to_email=email, to_name="")
        else:
            await email_util.send_email(to=email, subject=subject, html=html)
    except Exception as exc:
        logger.error(f"opt-in email failed for company {company['_id']}: {exc}")


@api.post("/public/subscribe/{api_key}")
async def public_subscribe(api_key: str, data: PublicSubscribeInput, request: Request):
    ip = SEC.client_ip(request)
    await SEC.enforce_limit(f"sub:ip:{ip}", 10, 3600)
    await SEC.enforce_limit(f"sub:key:{api_key[:64]}", 300, 3600)
    company = await db.companies.find_one({"api_key": api_key})
    if not company or company.get("subscribe_active") is False:
        raise HTTPException(status_code=404, detail="Form not found")
    company_id = str(company["_id"])
    email = data.email.lower()
    valid_cats = {str(c["_id"]) for c in await db.categories.find({"company_id": company_id}).to_list(500)}
    cats = [c for c in data.category_ids if c in valid_cats]
    existing = await db.contacts.find_one({"company_id": company_id, "email": email})
    thankyou = company.get("form_thankyou") or "Thanks! Please check your inbox to confirm your subscription."
    if existing and existing.get("status") not in ("unsubscribed", "pending"):
        # Already subscribed: nothing changes and no new mail (no info leak either).
        return {"ok": True, "thankyou": thankyou}
    if existing:
        # Unsubscribed or never confirmed: stays that way until the link is clicked.
        await db.contacts.update_one({"_id": existing["_id"]}, {"$set": {
            "pending_subscribe": {"first_name": data.first_name, "last_name": data.last_name,
                                  "city": data.city, "categories": cats, "at": now_iso()}}})
        contact_id = str(existing["_id"])
    else:
        res = await db.contacts.insert_one({
            "company_id": company_id, "email": email, "first_name": data.first_name,
            "last_name": data.last_name, "city": data.city, "company": "", "tags": [],
            "categories": cats, "status": "pending", "source": "subscribe_form", "created_at": now_iso()})
        contact_id = str(res.inserted_id)
    # At most 3 confirmation mails a day to one address, whoever fills in the form.
    optin_key = f"optin:{company_id}:{email}"
    if await SEC.hit_count(optin_key, 86400) < 3:
        await SEC.add_hit(optin_key, 86400)
        await _send_optin(company, contact_id, email)
    await db.companies.update_one({"_id": company["_id"]},
                                  {"$set": {"api_connected": True, "api_last_used": now_iso()}})
    return {"ok": True, "thankyou": thankyou}


@api.get("/public/confirm/{token}")
async def public_confirm(token: str):
    company_id, raw = A.verify_unsub_token(token)
    if not company_id or not raw or not raw.startswith("optin."):
        return FastResponse(content=_simple_page("This confirmation link is invalid."), media_type="text/html", status_code=400)
    contact_id = raw[len("optin."):]
    if not ObjectId.is_valid(contact_id):
        return FastResponse(content=_simple_page("This confirmation link is invalid."), media_type="text/html", status_code=400)
    contact = await db.contacts.find_one({"_id": oid(contact_id), "company_id": company_id})
    if not contact:
        return FastResponse(content=_simple_page("This confirmation link is invalid."), media_type="text/html", status_code=400)
    upd = {"status": "subscribed", "confirmed_at": now_iso()}
    ps = contact.get("pending_subscribe") or {}
    for f in ("first_name", "last_name", "city"):
        if ps.get(f):
            upd[f] = ps[f]
    op = {"$set": upd, "$unset": {"pending_subscribe": "", "unsubscribed": "", "unsubscribed_at": ""}}
    if ps.get("categories"):
        op["$addToSet"] = {"categories": {"$each": ps["categories"]}}
    await db.contacts.update_one({"_id": contact["_id"]}, op)
    return FastResponse(content=_simple_page("Thanks! Your subscription is confirmed."), media_type="text/html")


def _simple_page(message: str) -> str:
    return ('<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>'
            '<title>Clara Campaigns</title></head><body style="margin:0;font-family:Arial,sans-serif;background:#F5F6F8;">'
            '<div style="max-width:460px;margin:12vh auto;background:#fff;border-radius:20px;padding:40px 32px;text-align:center;">'
            f'<h1 style="font-size:20px;color:#0F172A;margin:0;">{html_lib.escape(message)}</h1></div></body></html>')


PLAN_REQUEST_EMAIL = "clara.global@koodh.com"


def _plan_request_html(user_email, user_name, company_name, current, requested, message):
    from html import escape
    rows = "".join(
        f'<tr><td style="padding:6px 0;color:#64748b;font-size:13px;width:150px">{k}</td>'
        f'<td style="padding:6px 0;color:#0f172a;font-size:14px;font-weight:600">{escape(str(v))}</td></tr>'
        for k, v in [("User", user_name or "—"), ("Email", user_email), ("Company", company_name or "—"),
                     ("Current plan", current), ("Requested plan", requested)])
    note = (f'<div style="margin-top:16px;color:#334155;font-size:14px;line-height:1.6">'
            f'<b>Message:</b><br>{escape(message)}</div>') if message else ""
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        'style="background:#f1f5f9;padding:32px 0;font-family:Arial,Helvetica,sans-serif"><tr><td align="center">'
        '<table role="presentation" width="520" cellpadding="0" cellspacing="0" '
        'style="background:#ffffff;border-radius:20px;overflow:hidden;max-width:520px">'
        '<tr><td style="padding:28px 40px 4px">'
        f'{email_util.clara_brand_header(on_dark=False)}'
        '<div style="font-size:22px;font-weight:700;color:#0f172a;margin-top:14px">'
        'Plan change request</div></td></tr>'
        f'<tr><td style="padding:12px 40px"><table role="presentation" width="100%">{rows}</table>{note}</td></tr>'
        '<tr><td style="padding:16px 40px 32px;color:#6b7280;font-size:12px">'
        'A customer requested a plan change. For paid plans, contact them to discuss and send a quote.'
        '</td></tr></table></td></tr></table>'
    )


@api.post("/plan/request")
async def request_plan_change(data: PlanRequestInput, s=Depends(scope)):
    user = s["user"]
    full = await db.users.find_one({"_id": oid(user["id"])})
    current = (full.get("license") or {}).get("plan", "free")
    requested = data.plan.lower().strip()
    paid = requested in ("pro", "enterprise")
    company_name = s["company"].get("name")

    # Downgrading to Free is instant — no approval needed.
    if requested == "free":
        lic = {"plan": "free", "active": True, "assigned_by": "self", "assigned_at": now_iso()}
        await db.users.update_one({"_id": oid(user["id"])}, {"$set": {"license": lic}})
        await db.plan_requests.insert_one({
            "user_id": user["id"], "email": full["email"], "company_id": s["company_id"],
            "current_plan": current, "requested_plan": "free", "message": data.message,
            "status": "applied", "created_at": now_iso()})
        return {"ok": True, "paid": False, "plan": "free", "instant": True}

    await db.plan_requests.insert_one({
        "user_id": user["id"], "email": full["email"], "company_id": s["company_id"],
        "current_plan": current, "requested_plan": requested, "message": data.message,
        "status": "pending", "created_at": now_iso()})
    try:
        await email_util.send_email(
            to=PLAN_REQUEST_EMAIL,
            subject=f"Plan change request: {full['email']} → {requested}",
            html=_plan_request_html(full["email"], full.get("name"), company_name, current, requested, data.message))
    except Exception as exc:
        logger.error(f"plan request email failed: {exc}")
    return {"ok": True, "paid": paid, "plan": requested, "instant": False}


# ============ ADMIN: users & licenses ============
@api.get("/admin/users")
async def admin_users(user=Depends(A.get_current_user)):
    require_admin(user)
    rows = await db.users.find({}).sort("created_at", -1).to_list(2000)
    out = []
    for r in rows:
        rid = str(r["_id"])
        member_of = await db.companies.find({"member_ids": rid}).to_list(1000)
        out.append({
            "id": rid, "email": r["email"], "name": r.get("name"),
            "role": r.get("role", "user"), "mfa_enabled": r.get("mfa_enabled", False),
            "license": r.get("license", {"plan": "free", "active": False}),
            "created_at": r.get("created_at"),
            "companies": await db.companies.count_documents({"owner_id": rid}),
            "member_of": [str(c["_id"]) for c in member_of],
            "member_roles": {str(c["_id"]): (c.get("member_roles") or {}).get(rid) or "manager" for c in member_of},
        })
    return out


@api.get("/admin/companies")
async def admin_companies(user=Depends(A.get_current_user)):
    require_admin(user)
    rows = await db.companies.find({}, {"name": 1, "owner_id": 1, "member_ids": 1}).sort("created_at", 1).to_list(2000)
    out = []
    for c in rows:
        cid = str(c["_id"])
        out.append({"id": cid, "name": c.get("name"), "owner_id": c.get("owner_id"), "members": len(c.get("member_ids") or []),
                    "campaigns": await db.campaigns.count_documents({"company_id": cid}),
                    "contacts": await db.contacts.count_documents({"company_id": cid})})
    return out


@api.patch("/admin/users/{user_id}/companies")
async def admin_set_companies(user_id: str, data: AdminCompaniesInput, user=Depends(A.get_current_user)):
    require_admin(user)
    target = await db.users.find_one({"_id": oid(user_id)})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    selected = set(data.company_ids)
    all_companies = await db.companies.find({}).to_list(2000)
    for c in all_companies:
        cid = str(c["_id"])
        # never touch companies this user owns
        if c.get("owner_id") == user_id:
            continue
        if cid in selected:
            await db.companies.update_one({"_id": c["_id"]}, {"$addToSet": {"member_ids": user_id},
                                                               "$set": {f"member_roles.{user_id}": data.roles.get(cid, "manager")}})
        else:
            await db.companies.update_one({"_id": c["_id"]}, {"$pull": {"member_ids": user_id},
                                                               "$unset": {f"member_roles.{user_id}": ""}})
    return {"ok": True, "company_ids": list(selected), "roles": {cid: data.roles.get(cid, "manager") for cid in selected}}


@api.patch("/admin/users/{user_id}/license")
async def admin_set_license(user_id: str, body: dict, user=Depends(A.get_current_user)):
    require_admin(user)
    plan = body.get("plan", "pro")
    if plan not in ("free", "pro", "enterprise"):
        plan = "pro"
    active = bool(body.get("active", True))
    lic = {"plan": plan, "active": active,
           "assigned_by": user["email"], "assigned_at": now_iso() if active else None}
    r = await db.users.update_one({"_id": oid(user_id)}, {"$set": {"license": lic}})
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    return {"ok": True, "license": lic}


@api.patch("/admin/users/{user_id}")
async def admin_update_user(user_id: str, data: AdminUserUpdateInput, user=Depends(A.get_current_user)):
    require_admin(user)
    target = await db.users.find_one({"_id": oid(user_id)})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    upd = {}
    if data.name is not None:
        upd["name"] = data.name.strip()
    if data.email is not None:
        new_email = data.email.lower().strip()
        if new_email != target["email"]:
            clash = await db.users.find_one({"email": new_email, "_id": {"$ne": target["_id"]}})
            if clash:
                raise HTTPException(status_code=400, detail="Another account already uses that email.")
            upd["email"] = new_email
    if data.role is not None:
        role = data.role.strip().lower()
        if role not in ("user", "admin"):
            raise HTTPException(status_code=400, detail="Role must be 'user' or 'admin'.")
        if user_id == user["id"] and role != "admin":
            raise HTTPException(status_code=400, detail="You cannot remove your own admin role.")
        upd["role"] = role
    if upd:
        await db.users.update_one({"_id": target["_id"]}, {"$set": upd})
    return {"ok": True}


@api.delete("/admin/users/{user_id}")
async def admin_delete_user(user_id: str, user=Depends(A.get_current_user)):
    require_admin(user)
    if user_id == user["id"]:
        raise HTTPException(status_code=400, detail="You cannot delete your own account.")
    target = await db.users.find_one({"_id": oid(user_id)})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    # Delete companies this user owns, along with their data.
    owned = await db.companies.find({"owner_id": user_id}).to_list(2000)
    for c in owned:
        cid = str(c["_id"])
        await db.campaigns.delete_many({"company_id": cid})
        await db.contacts.delete_many({"company_id": cid})
        await db.deliveries.delete_many({"company_id": cid})
        await db.companies.delete_one({"_id": c["_id"]})
    # Remove them from any workspaces they were a member of.
    await db.companies.update_many({"member_ids": user_id}, {"$pull": {"member_ids": user_id}})
    await db.mailboxes.delete_many({"user_id": user_id})
    await db.password_reset_tokens.delete_many({"user_id": user_id})
    await db.users.delete_one({"_id": target["_id"]})
    return {"ok": True}


@api.post("/admin/users/{user_id}/send-reset")
async def admin_send_reset(user_id: str, user=Depends(A.get_current_user)):
    require_admin(user)
    target = await db.users.find_one({"_id": oid(user_id)})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    try:
        await _create_and_send_reset(target)
    except Exception as exc:
        logger.error(f"admin reset email failed: {exc}")
        raise HTTPException(status_code=502, detail="Could not send the reset email. Please try again.")
    return {"ok": True, "email": target["email"]}


@api.patch("/admin/companies/{company_id}")
async def admin_update_company(company_id: str, data: CompanyUpdateInput, user=Depends(A.get_current_user)):
    require_admin(user)
    r = await db.companies.update_one({"_id": oid(company_id)}, {"$set": {"name": data.name.strip()}})
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="Company not found")
    return {"ok": True, "name": data.name.strip()}


def _company_smtp_cfg(company: dict):
    """Return a decrypted SMTP config dict for sending, or None if not fully set."""
    s = (company or {}).get("smtp") or {}
    if not (s.get("host") and s.get("from_email") and s.get("password_enc")):
        return None
    try:
        pw = email_util.decrypt_secret(s.get("password_enc", ""))
    except Exception:
        pw = ""
    return {
        "host": s["host"], "port": s.get("port", 587),
        "security": s.get("security", "starttls"),
        "username": s.get("username", ""), "password": pw,
        "from_email": s["from_email"], "from_name": s.get("from_name", ""),
    }


@api.get("/company/smtp")
async def get_company_smtp(s=Depends(scope)):
    smtp = (s["company"] or {}).get("smtp") or {}
    configured = bool(smtp.get("host") and smtp.get("from_email") and smtp.get("password_enc"))
    if not R.can(s["role"], "manage"):
        # Editors and viewers only need to know whether mail can go out, and the time zone.
        return {"configured": configured, "from_name": smtp.get("from_name", ""),
                "timezone": (s["company"] or {}).get("timezone") or "UTC"}
    return {
        "host": smtp.get("host", ""),
        "port": smtp.get("port", 587),
        "security": smtp.get("security", "starttls"),
        "username": smtp.get("username", ""),
        "from_email": smtp.get("from_email", ""),
        "from_name": smtp.get("from_name", ""),
        "has_password": bool(smtp.get("password_enc")),
        "configured": configured,
        "timezone": (s["company"] or {}).get("timezone") or "UTC",
    }


@api.put("/company/smtp")
async def set_company_smtp(data: SmtpConfigInput, s=Depends(scope)):
    require_owner(s)
    existing = (s["company"] or {}).get("smtp") or {}
    if (data.security or "").lower() not in ("starttls", "ssl", "tls", "none"):
        raise HTTPException(status_code=400, detail="Security must be starttls, ssl or none.")
    host, port = SEC.check_smtp_target(data.host, data.port)
    update = {
        "host": host, "port": port,
        "security": data.security.lower(), "username": data.username.strip(),
        "from_email": str(data.from_email).strip(), "from_name": (data.from_name or "").strip(),
    }
    if data.password and data.password.strip():
        try:
            update["password_enc"] = email_util.encrypt_secret(data.password.strip())
        except Exception as exc:
            logger.error(f"SMTP password encryption failed: {exc}")
            raise HTTPException(status_code=500, detail="Could not securely store the password. Please contact support.")
    elif existing.get("password_enc"):
        update["password_enc"] = existing["password_enc"]
    else:
        raise HTTPException(status_code=400, detail="A password is required.")
    await db.companies.update_one({"_id": oid(s["company_id"])}, {"$set": {"smtp": update}})
    return {"ok": True, "configured": True}


@api.delete("/company/smtp")
async def clear_company_smtp(s=Depends(scope)):
    require_owner(s)
    await db.companies.update_one({"_id": oid(s["company_id"])}, {"$unset": {"smtp": ""}})
    return {"ok": True}


@api.post("/company/smtp/test")
async def test_company_smtp(s=Depends(scope)):
    company = await db.companies.find_one({"_id": oid(s["company_id"])})
    cfg = _company_smtp_cfg(company)
    if not cfg:
        raise HTTPException(status_code=400, detail="Save your SMTP settings first (including a password).")
    to = s["user"].get("email")
    if not to:
        raise HTTPException(status_code=400, detail="Your account has no email address to send the test to.")
    SEC.check_smtp_target(cfg["host"], cfg["port"])
    await SEC.enforce_limit(f"smtptest:{s['company_id']}", 10, 3600)
    html = email_util.smtp_test_email_html(company.get("name") or "your workspace")
    try:
        await email_util.send_newsletter_via_smtp(
            cfg=cfg, subject="Clara Campaigns · SMTP test email",
            html=html, to_email=to, to_name=s["user"].get("name"))
    except Exception as exc:
        logger.warning(f"SMTP test failed for company {s['company_id']}: {exc}")
        raise HTTPException(status_code=400, detail="SMTP test failed. Check the host, port, security setting and login details.")
    return {"ok": True, "sent_to": to}



# ============ CONTACTS ============
MAX_IMPORT_BYTES = 5 * 1024 * 1024
MAX_IMPORT_ROWS = 50000
_EMAIL_RE = re.compile(r"[^@\s<>\"']+@[^@\s<>\"']+\.[^@\s<>\"']+")


async def _own_categories(company_id: str, ids) -> list:
    """Only categories of this workspace."""
    ids = [c for c in (ids or []) if isinstance(c, str) and ObjectId.is_valid(c)]
    if not ids:
        return []
    found = await db.categories.find({"company_id": company_id, "_id": {"$in": [ObjectId(c) for c in ids]}}, {"_id": 1}).to_list(500)
    return [str(c["_id"]) for c in found]
@api.get("/contacts")
async def list_contacts(s=Depends(scope)):
    rows = await db.contacts.find({"company_id": s["company_id"]}).sort("created_at", -1).to_list(5000)
    return [clean(r) for r in rows]


@api.post("/contacts")
async def create_contact(data: ContactInput, s=Depends(scope)):
    email = data.email.lower()
    if await db.contacts.find_one({"company_id": s["company_id"], "email": email}):
        raise HTTPException(status_code=400, detail="Contact already exists")
    payload = data.model_dump()
    payload["categories"] = await _own_categories(s["company_id"], payload.pop("category_ids", []))
    doc = {**payload, "email": email, "company_id": s["company_id"],
           "user_id": s["user"]["id"], "status": "subscribed", "source": "manual", "created_at": now_iso()}
    res = await db.contacts.insert_one(doc)
    doc["_id"] = res.inserted_id
    return clean(doc)


@api.put("/contacts/{contact_id}")
async def update_contact(contact_id: str, data: ContactUpdateInput, s=Depends(scope)):
    existing = await db.contacts.find_one({"_id": path_oid(contact_id, "Contact not found"), "company_id": s["company_id"]})
    if not existing:
        raise HTTPException(status_code=404, detail="Contact not found")
    upd = {}
    if data.email is not None:
        email = data.email.lower()
        dup = await db.contacts.find_one(
            {"company_id": s["company_id"], "email": email, "_id": {"$ne": oid(contact_id)}})
        if dup:
            raise HTTPException(status_code=400, detail="Another contact already uses this email")
        upd["email"] = email
    if data.first_name is not None:
        upd["first_name"] = data.first_name
    if data.last_name is not None:
        upd["last_name"] = data.last_name
    if data.company is not None:
        upd["company"] = data.company
    if data.city is not None:
        upd["city"] = data.city
    if data.tags is not None:
        upd["tags"] = data.tags
    if data.category_ids is not None:
        upd["categories"] = await _own_categories(s["company_id"], data.category_ids)
    if upd:
        await db.contacts.update_one({"_id": oid(contact_id)}, {"$set": upd})
    doc = await db.contacts.find_one({"_id": oid(contact_id)})
    return clean(doc)


@api.delete("/contacts/{contact_id}")
async def delete_contact(contact_id: str, s=Depends(scope)):
    await db.contacts.delete_one({"_id": path_oid(contact_id, "Contact not found"), "company_id": s["company_id"]})
    return {"ok": True}


@api.delete("/contacts")
async def delete_all_contacts(s=Depends(scope)):
    require_owner(s)
    r = await db.contacts.delete_many({"company_id": s["company_id"]})
    return {"deleted": r.deleted_count}


@api.get("/contacts/{contact_id}/history")
async def contact_history(contact_id: str, s=Depends(scope)):
    path_oid(contact_id, "Contact not found")
    ds = await db.deliveries.find({"contact_id": contact_id, "company_id": s["company_id"]}).to_list(1000)
    out = []
    for d in ds:
        camp = None
        if d.get("campaign_id"):
            camp = await db.campaigns.find_one({"_id": oid(d["campaign_id"])})
        out.append({
            "campaign": camp.get("name") if camp else "—",
            "subject": camp.get("subject") if camp else "",
            "status": d.get("status"), "opened": d.get("opened"), "clicked": d.get("clicked"),
            "open_count": d.get("open_count", 0), "click_count": d.get("click_count", 0),
            "sent_at": d.get("sent_at") or d.get("created_at"),
        })
    out.sort(key=lambda x: x["sent_at"] or "", reverse=True)
    return out


@api.post("/contacts/import")
async def import_contacts(
    file: UploadFile = File(...),
    category_ids: str = Form(""),
    overwrite: bool = Form(False),
    mode: str = Form("import"),
    s=Depends(scope),
):
    raw = await file.read(MAX_IMPORT_BYTES + 1)
    if len(raw) > MAX_IMPORT_BYTES:
        raise HTTPException(status_code=413, detail="That file is too big. Split it into files under 5 MB.")
    content = raw.decode("utf-8-sig", errors="ignore")
    reader = csv.DictReader(io.StringIO(content))
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="Empty or invalid CSV")

    def find_key(row, *names):
        for k in row:
            if k and k.strip().lower() in names:
                return row[k]
        return ""

    # Resolve which category ids are valid for this company.
    wanted = [c.strip() for c in category_ids.split(",") if c.strip()]
    valid_cats = []
    if wanted:
        found = await db.categories.find({
            "company_id": s["company_id"],
            "_id": {"$in": [oid(c) for c in wanted if ObjectId.is_valid(c)]},
        }).to_list(200)
        valid_cats = [str(c["_id"]) for c in found]

    parsed = []
    for row in reader:
        if len(parsed) >= MAX_IMPORT_ROWS:
            break
        email = (find_key(row, "email", "e-mail", "email address", "mail") or "").strip().lower()[:254]
        if not email or not _EMAIL_RE.fullmatch(email):
            continue
        parsed.append((email, row))

    emails = list({e for e, _ in parsed})
    existing = set()
    if emails:
        cur = await db.contacts.find(
            {"company_id": s["company_id"], "email": {"$in": emails}}, {"email": 1}).to_list(100000)
        existing = {d["email"] for d in cur}

    dup_count = len([e for e in emails if e in existing])
    new_count = len(emails) - dup_count

    if mode == "analyze":
        return {"total": len(parsed), "new": new_count, "duplicates": dup_count}

    imported, updated, skipped = 0, 0, 0
    seen = set()
    for email, row in parsed:
        if email in seen:
            skipped += 1
            continue
        seen.add(email)
        tags_raw = find_key(row, "tags", "tag") or ""
        fields = {
            "first_name": (find_key(row, "first_name", "firstname", "first name", "voornaam") or "").strip()[:200],
            "last_name": (find_key(row, "last_name", "lastname", "last name", "achternaam") or "").strip()[:200],
            "company": (find_key(row, "company", "bedrijf", "organization") or "").strip()[:200],
            "tags": [t.strip()[:60] for t in tags_raw.split(",") if t.strip()][:50],
        }
        if email in existing:
            if not overwrite:
                skipped += 1
                continue
            update = {"$set": fields}
            if valid_cats:
                update["$addToSet"] = {"categories": {"$each": valid_cats}}
            await db.contacts.update_one({"company_id": s["company_id"], "email": email}, update)
            updated += 1
        else:
            await db.contacts.insert_one({
                "company_id": s["company_id"], "user_id": s["user"]["id"], "email": email,
                **fields, "categories": valid_cats,
                "status": "subscribed", "source": "imported", "created_at": now_iso(),
            })
            existing.add(email)
            imported += 1
    return {"imported": imported, "updated": updated, "skipped": skipped}


# ============ CAMPAIGNS ============
@api.get("/campaigns")
async def list_campaigns(s=Depends(scope)):
    rows = await db.campaigns.find({"company_id": s["company_id"]}).sort("updated_at", -1).to_list(1000)
    # resolve the user ids referenced by the campaigns (creator + last editor)
    uids = set()
    for r in rows:
        for k in ("created_by", "user_id", "updated_by"):
            if r.get(k):
                uids.add(r[k])
    umap = {}
    for u in await db.users.find({"_id": {"$in": [oid(x) for x in uids if x]}}).to_list(2000):
        umap[str(u["_id"])] = {
            "id": str(u["_id"]), "name": u.get("name") or u.get("email", "").split("@")[0],
            "avatar_url": u.get("avatar_url"), "avatar_path": u.get("avatar_path"),
            "avatar_version": u.get("avatar_version", 0),
        }
    out = []
    for r in rows:
        cid = str(r["_id"])
        c = clean(r)
        c["stats"] = {
            "sent": await db.deliveries.count_documents({"campaign_id": cid}),
            "opened": await db.deliveries.count_documents({"campaign_id": cid, "opened": True}),
            "clicked": await db.deliveries.count_documents({"campaign_id": cid, "clicked": True}),
        }
        c["creator"] = umap.get(r.get("created_by") or r.get("user_id"))
        c["editor"] = umap.get(r.get("updated_by") or r.get("created_by") or r.get("user_id"))
        out.append(c)
    return out


@api.post("/campaigns")
async def create_campaign(data: CampaignInput, s=Depends(scope)):
    uid = s["user"]["id"]
    doc = {**data.model_dump(), "company_id": s["company_id"], "user_id": uid,
           "created_by": uid, "updated_by": uid,
           "status": "draft", "created_at": now_iso(), "updated_at": now_iso()}
    res = await db.campaigns.insert_one(doc)
    doc["_id"] = res.inserted_id
    return clean(doc)


@api.get("/campaigns/{campaign_id}")
async def get_campaign(campaign_id: str, s=Depends(scope)):
    r = await db.campaigns.find_one({"_id": path_oid(campaign_id, "Campaign not found"), "company_id": s["company_id"]})
    if not r:
        raise HTTPException(status_code=404, detail="Campaign not found")
    return clean(r)


@api.put("/campaigns/{campaign_id}")
async def update_campaign(campaign_id: str, data: CampaignInput, s=Depends(scope)):
    r = await db.campaigns.find_one({"_id": path_oid(campaign_id, "Campaign not found"), "company_id": s["company_id"]})
    if not r:
        raise HTTPException(status_code=404, detail="Campaign not found")
    await db.campaigns.update_one({"_id": r["_id"]}, {"$set": {**data.model_dump(), "updated_at": now_iso(), "updated_by": s["user"]["id"]}})
    return clean(await db.campaigns.find_one({"_id": r["_id"]}))


@api.delete("/campaigns/{campaign_id}")
async def delete_campaign(campaign_id: str, s=Depends(scope)):
    r = await db.campaigns.delete_one({"_id": path_oid(campaign_id, "Campaign not found"), "company_id": s["company_id"]})
    if r.deleted_count:
        # Only the statistics of a campaign that really was this workspace's.
        await db.deliveries.delete_many({"campaign_id": campaign_id, "company_id": s["company_id"]})
    return {"ok": True}


async def _run_send(campaign, contacts, user_id, company_id, real, smtp_cfg, company=None):
    backend = _public_base()
    public_base = backend
    cid = str(campaign["_id"])
    for ct in contacts:
        track_id = uuid.uuid4().hex
        delivery = {
            "track_id": track_id, "campaign_id": cid, "company_id": company_id,
            "user_id": user_id, "contact_id": str(ct["_id"]), "email": ct["email"],
            "name": (f"{ct.get('first_name','')} {ct.get('last_name','')}").strip() or ct["email"],
            "opened": False, "clicked": False, "open_count": 0, "click_count": 0,
            "clicked_links": [], "status": "sending", "simulated": not real, "created_at": now_iso(),
        }
        await db.deliveries.insert_one(delivery)
        unsub_url = f"{public_base}/api/unsubscribe/{A.make_unsub_token(company_id, str(ct['_id']))}"
        personalized = _apply_merge_tags(campaign.get("html", ""), ct)
        html = email_util.personalize_html(personalized, track_id, public_base, company, public_base, unsub_url)
        try:
            if real:
                await email_util.send_newsletter_via_smtp(
                    cfg=smtp_cfg, subject=campaign.get("subject", ""),
                    html=html, to_email=ct["email"], to_name=delivery["name"])
                await asyncio.sleep(0.5)
            await db.deliveries.update_one({"track_id": track_id}, {"$set": {"status": "sent", "sent_at": now_iso()}})
        except Exception as exc:
            await db.deliveries.update_one({"track_id": track_id}, {"$set": {"status": "failed", "error": str(exc)}})
    await db.campaigns.update_one({"_id": campaign["_id"]}, {"$set": {"status": "sent", "sent_at": now_iso()}})


_MERGE_RE = re.compile(r"\{\{\s*([a-zA-Z_]+)\s*(?:\|([^}]*?))?\s*\}\}")


def _apply_merge_tags(html: str, ct: dict) -> str:
    """Replace {{first_name}}, {{last_name}}, {{email}}, {{name}} with the
    contact's attributes. Supports an optional fallback: {{first_name|there}}
    is used when the value is empty. Values are HTML-escaped."""
    fn = (ct.get("first_name") or "").strip()
    ln = (ct.get("last_name") or "").strip()
    raw = {
        "first_name": fn,
        "last_name": ln,
        "email": ct.get("email", ""),
        "name": (f"{fn} {ln}").strip(),
    }

    def sub(m):
        key = m.group(1).strip().lower()
        if key not in raw:
            return m.group(0)
        val = raw[key]
        if not val and m.group(2) is not None:
            val = m.group(2).strip()
        return html_lib.escape(val)

    return _MERGE_RE.sub(sub, html)


async def _start_send(campaign, company_id, contact_ids, user, category_ids=None):
    q = {"company_id": company_id, "status": {"$nin": ["unsubscribed", "pending"]}}
    if contact_ids:
        if any(not (isinstance(c, str) and ObjectId.is_valid(c)) for c in contact_ids):
            return {"error": "Some selected contacts don't exist."}
        q["_id"] = {"$in": [oid(c) for c in contact_ids]}
    elif category_ids:
        q["categories"] = {"$in": category_ids}
    contacts = await db.contacts.find(q).to_list(10000)
    if not contacts:
        return {"error": "No recipients selected"}
    send_type = "contacts" if contact_ids else ("category" if category_ids else "all")
    company = await db.companies.find_one({"_id": oid(company_id)})
    smtp_cfg = _company_smtp_cfg(company)
    if smtp_cfg:
        try:
            SEC.check_smtp_target(smtp_cfg["host"], smtp_cfg["port"])
        except HTTPException:
            return {"error": "The SMTP server in your settings is not allowed. Please update it."}
    real = bool(smtp_cfg)
    await db.deliveries.delete_many({"campaign_id": str(campaign["_id"])})
    await db.campaigns.update_one({"_id": campaign["_id"]}, {"$set": {
        "status": "sending", "send_type": send_type, "send_categories": category_ids or [],
        "send_total": len(contacts), "send_started_at": now_iso(), "send_mode": "smtp" if real else "simulation"}})
    await db.send_events.insert_one({"user_id": user["id"], "company_id": company_id,
                                     "campaign_id": str(campaign["_id"]), "send_type": send_type,
                                     "category_ids": category_ids or [], "recipients": len(contacts),
                                     "ts": now_iso()})
    asyncio.create_task(_run_send(campaign, contacts, user["id"], company_id, real, smtp_cfg, company))
    return {"ok": True, "recipients": len(contacts), "mode": "smtp" if real else "simulation"}


@api.post("/campaigns/{campaign_id}/send")
async def send_campaign(campaign_id: str, data: SendInput, s=Depends(scope)):
    user = s["user"]
    full = await db.users.find_one({"_id": oid(user["id"])})
    lic = full.get("license", {})
    if user["role"] != "admin" and not lic.get("active"):
        raise HTTPException(status_code=403, detail="No active license. Please contact your administrator.")

    q_info = await send_quota(user)
    if not q_info["unlimited"] and q_info["remaining"] <= 0:
        raise HTTPException(status_code=403,
            detail=f"Send limit reached: {q_info['plan']} plan allows {q_info['limit']} campaigns per {q_info['window_days']} days. Upgrade your license to send more.")

    campaign = await db.campaigns.find_one({"_id": path_oid(campaign_id, "Campaign not found"), "company_id": s["company_id"]})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    if not campaign.get("html"):
        raise HTTPException(status_code=400, detail="Campaign has no content yet")

    res = await _start_send(campaign, s["company_id"], data.contact_ids, user, data.category_ids)
    if res.get("error"):
        raise HTTPException(status_code=400, detail=res["error"])
    return res


@api.get("/sending")
async def sending_now(s=Depends(scope)):
    """Newsletters going out right now in this workspace (and those that finished in the last 10 minutes)."""
    since = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    rows = await db.campaigns.find(
        {"company_id": s["company_id"], "$or": [{"status": "sending"}, {"status": "sent", "sent_at": {"$gte": since}, "send_started_at": {"$exists": True}}]},
        {"name": 1, "subject": 1, "status": 1, "send_total": 1, "send_started_at": 1, "sent_at": 1},
    ).sort("send_started_at", -1).to_list(10)
    out = []
    for c in rows:
        cid = str(c["_id"])
        q = {"campaign_id": cid, "company_id": s["company_id"]}
        sent = await db.deliveries.count_documents({**q, "status": "sent"})
        failed = await db.deliveries.count_documents({**q, "status": "failed"})
        out.append({"id": cid, "name": c.get("name"), "subject": c.get("subject"), "status": c.get("status"),
                    "total": c.get("send_total") or 0, "sent": sent, "failed": failed,
                    "started_at": c.get("send_started_at"), "finished_at": c.get("sent_at")})
    return {"campaigns": out}


def _mask_email(e: str) -> str:
    name, _, domain = (e or "").partition("@")
    return f"{name[:1]}•••@{domain}" if domain else "•••"


SEND_LOG_PAGE = 200


@api.get("/campaigns/{campaign_id}/send-log")
async def campaign_send_log(campaign_id: str, page: int = Query(1, ge=1, le=10000),
                            status: str = Query("", pattern="^(|sent|failed|sending)$"), s=Depends(scope)):
    """Who it went to, when, and whether it worked. Newest first, 200 per page (optionally only sent or failed)."""
    campaign = await db.campaigns.find_one({"_id": path_oid(campaign_id, "Campaign not found"), "company_id": s["company_id"]},
                                           {"name": 1, "subject": 1, "status": 1, "send_total": 1, "send_started_at": 1, "sent_at": 1, "send_mode": 1})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    q = {"campaign_id": campaign_id, "company_id": s["company_id"]}
    counts = {k: await db.deliveries.count_documents({**q, "status": k}) for k in ("sending", "sent", "failed")}
    listed = {**q, "status": status} if status else q
    matching = await db.deliveries.count_documents(listed)
    pages = max(1, -(-matching // SEND_LOG_PAGE))
    page = min(page, pages)
    rows = await db.deliveries.find(listed, {"track_id": 1, "email": 1, "name": 1, "status": 1, "created_at": 1, "sent_at": 1, "error": 1}) \
        .sort("_id", -1).skip((page - 1) * SEND_LOG_PAGE).limit(SEND_LOG_PAGE).to_list(SEND_LOG_PAGE)
    show = R.can(s["role"], "contacts")
    details = R.can(s["role"], "manage")
    entries = []
    for d in rows:
        email = d.get("email") or ""
        entries.append({
            "id": (d.get("track_id") or "")[:12],
            "email": email if show else _mask_email(email),
            "name": (d.get("name") if show and d.get("name") != email else None),
            "status": d.get("status"),
            "at": d.get("sent_at") or d.get("created_at"),
            # The mail server's own words help a manager fix the problem; nobody else needs them.
            "error": (str(d.get("error") or "")[:160] or None) if details and d.get("status") == "failed" else None,
        })
    total = campaign.get("send_total") or sum(counts.values())
    return {
        "campaign": {"id": campaign_id, "name": campaign.get("name"), "subject": campaign.get("subject"), "status": campaign.get("status"),
                     "started_at": campaign.get("send_started_at"), "finished_at": campaign.get("sent_at"), "mode": campaign.get("send_mode")},
        "total": total, "sent": counts["sent"], "failed": counts["failed"], "sending": counts["sending"],
        "queued": max(0, total - sum(counts.values())), "entries": entries,
        "page": page, "pages": pages, "per_page": SEND_LOG_PAGE, "matching": matching, "filter": status,
    }


@api.post("/campaigns/{campaign_id}/test")
async def send_test_campaign(campaign_id: str, s=Depends(scope)):
    campaign = await db.campaigns.find_one({"_id": path_oid(campaign_id, "Campaign not found"), "company_id": s["company_id"]})
    if not campaign or not campaign.get("html"):
        raise HTTPException(status_code=400, detail="Campaign has no content yet.")
    company = await db.companies.find_one({"_id": oid(s["company_id"])})
    cfg = _company_smtp_cfg(company)
    if not cfg:
        raise HTTPException(status_code=400, detail="Set up your SMTP server first (Email / SMTP) to send a test email.")
    to = s["user"].get("email")
    if not to:
        raise HTTPException(status_code=400, detail="Your account has no email address.")
    SEC.check_smtp_target(cfg["host"], cfg["port"])  # the name may point somewhere else by now
    await SEC.enforce_limit(f"testsend:{s['company_id']}", 20, 3600)
    public_base = _public_base()
    track_id = uuid.uuid4().hex
    name = s["user"].get("name") or ""
    sample = {"first_name": name.split(" ")[0] if name else "", "last_name": "", "email": to}
    html = _apply_merge_tags(campaign.get("html", ""), sample)
    html = email_util.personalize_html(html, track_id, public_base, company, public_base, f"{public_base}/api/unsubscribe/test")
    subject = "[TEST] " + (campaign.get("subject") or "Your newsletter")
    try:
        await email_util.send_newsletter_via_smtp(cfg=cfg, subject=subject, html=html, to_email=to, to_name=name or None)
    except Exception as exc:
        logger.warning(f"test send failed for company {s['company_id']}: {exc}")
        raise HTTPException(status_code=400, detail="Test send failed. Check your SMTP settings and try again.")
    # So the links in the test email work (they're followed, not counted).
    await db.test_sends.insert_one({"track_id": track_id, "campaign_id": campaign_id, "company_id": s["company_id"],
                                    "created_at": datetime.now(timezone.utc)})
    await db.send_events.insert_one({"user_id": s["user"]["id"], "company_id": s["company_id"],
                                     "campaign_id": campaign_id, "send_type": "test",
                                     "category_ids": [], "recipients": 1, "ts": now_iso()})
    return {"ok": True, "sent_to": to}


@api.put("/company/timezone")
async def set_company_timezone(data: TimezoneInput, s=Depends(scope)):
    tz = (data.timezone or "").strip()
    try:
        ZoneInfo(tz)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid timezone.")
    await db.companies.update_one({"_id": oid(s["company_id"])}, {"$set": {"timezone": tz}})
    return {"ok": True, "timezone": tz}


@api.post("/campaigns/{campaign_id}/schedule")
async def schedule_campaign(campaign_id: str, data: ScheduleInput, s=Depends(scope)):
    user = s["user"]
    full = await db.users.find_one({"_id": oid(user["id"])})
    lic = full.get("license", {})
    if user["role"] != "admin" and not lic.get("active"):
        raise HTTPException(status_code=403, detail="No active license. Please contact your administrator.")
    campaign = await db.campaigns.find_one({"_id": path_oid(campaign_id, "Campaign not found"), "company_id": s["company_id"]})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    if not campaign.get("html"):
        raise HTTPException(status_code=400, detail="Campaign has no content yet")
    try:
        when = datetime.fromisoformat(data.scheduled_at.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=400, detail="Pick a valid date and time.")
    if when.tzinfo is None:
        raise HTTPException(status_code=400, detail="The time needs a time zone.")
    when = when.astimezone(timezone.utc)
    if when <= datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="Pick a moment in the future.")
    if when > datetime.now(timezone.utc) + timedelta(days=366):
        raise HTTPException(status_code=400, detail="You can schedule up to a year ahead.")
    await db.campaigns.update_one({"_id": campaign["_id"]}, {"$set": {
        "status": "scheduled", "scheduled_at": when.isoformat(),
        "scheduled_contacts": data.contact_ids, "scheduled_categories": data.category_ids}})
    return {"ok": True, "scheduled_at": when.isoformat()}


@api.post("/campaigns/{campaign_id}/unschedule")
async def unschedule_campaign(campaign_id: str, s=Depends(scope)):
    await db.campaigns.update_one(
        {"_id": path_oid(campaign_id, "Campaign not found"), "company_id": s["company_id"]},
        {"$set": {"status": "draft"}, "$unset": {"scheduled_at": "", "scheduled_contacts": "", "scheduled_categories": ""}})
    return {"ok": True}


@api.get("/quota")
async def get_quota(user=Depends(A.get_current_user)):
    return await send_quota(user)


@api.get("/campaigns/{campaign_id}/stats")
async def campaign_stats(campaign_id: str, s=Depends(scope)):
    campaign = await db.campaigns.find_one({"_id": path_oid(campaign_id, "Campaign not found"), "company_id": s["company_id"]})
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    deliveries = await db.deliveries.find({"campaign_id": campaign_id}).to_list(10000)
    sent = len([d for d in deliveries if d.get("status") == "sent"])
    opened = len([d for d in deliveries if d.get("opened")])
    clicked = len([d for d in deliveries if d.get("clicked")])
    failed = len([d for d in deliveries if d.get("status") == "failed"])
    link_counts, recipients = {}, []
    for d in deliveries:
        for l in d.get("clicked_links", []):
            link_counts[l] = link_counts.get(l, 0) + 1
        recipients.append({
            "name": d.get("name"), "email": d.get("email"), "status": d.get("status"),
            "opened": d.get("opened"), "open_count": d.get("open_count", 0),
            "clicked": d.get("clicked"), "click_count": d.get("click_count", 0),
            "last_open": d.get("last_open"), "last_click": d.get("last_click"),
        })
    top_links = sorted([{"url": k, "clicks": v} for k, v in link_counts.items()],
                       key=lambda x: x["clicks"], reverse=True)
    return {
        "campaign": {"id": campaign_id, "name": campaign.get("name"), "subject": campaign.get("subject"),
                     "status": campaign.get("status"), "simulated": any(d.get("simulated") for d in deliveries)},
        "totals": {"sent": sent, "opened": opened, "clicked": clicked, "failed": failed,
                   "open_rate": round(opened / sent * 100, 1) if sent else 0,
                   "click_rate": round(clicked / sent * 100, 1) if sent else 0},
        # Names and addresses only for roles that may see contacts.
        "top_links": top_links, "recipients": recipients if R.can(s["role"], "contacts") else [],
        "recipients_hidden": not R.can(s["role"], "contacts"),
    }


# ============ TRACKING ============
@api.get("/track/open/{track_id}")
async def track_open(track_id: str):
    if await db.deliveries.find_one({"track_id": track_id}):
        await db.deliveries.update_one({"track_id": track_id},
            {"$set": {"opened": True, "last_open": now_iso()}, "$inc": {"open_count": 1}})
    return FastResponse(content=PIXEL, media_type="image/gif",
                        headers={"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"})


def _fallback_redirect():
    return RedirectResponse(os.environ.get("FRONTEND_URL") or _public_base() or "/")


def _link_in_campaign(url: str, campaign_html: str) -> str:
    """The real address when this link is really in the campaign (only those may be redirected to), else ''."""
    if not url or not campaign_html:
        return ""
    hrefs = {html_lib.unescape(h).strip() for h in re.findall(r'href=["\']([^"\']+)["\']', campaign_html, flags=re.I)}
    # Emails sent before the fix carry the escaped form (&amp;) in the link: accept both.
    for candidate in (url.strip(), html_lib.unescape(url).strip()):
        if candidate in hrefs and SEC.safe_http_url(candidate):
            return candidate
    return ""


@api.get("/track/click/{track_id}")
async def track_click(track_id: str, u: str = Query("")):
    delivery = await db.deliveries.find_one({"track_id": track_id})
    if not delivery:
        # Test emails: follow the link, but don't count it.
        test = await db.test_sends.find_one({"track_id": track_id})
        camp = await db.campaigns.find_one({"_id": oid(test["campaign_id"])}, {"html": 1}) if test and ObjectId.is_valid(test.get("campaign_id", "")) else None
        target = _link_in_campaign(u, (camp or {}).get("html", ""))
        return RedirectResponse(target) if target else _fallback_redirect()
    camp = None
    if delivery.get("campaign_id") and ObjectId.is_valid(delivery["campaign_id"]):
        camp = await db.campaigns.find_one({"_id": oid(delivery["campaign_id"])})
    target = _link_in_campaign(u, (camp or {}).get("html", ""))
    if not target:
        return _fallback_redirect()
    await db.deliveries.update_one({"track_id": track_id},
        {"$set": {"clicked": True, "opened": True, "last_click": now_iso()},
         "$inc": {"click_count": 1}, "$addToSet": {"clicked_links": target}})
    return RedirectResponse(target)


async def _resolve_unsub(token: str):
    company_id, contact_id = A.verify_unsub_token(token)
    contact = comp = None
    if company_id and contact_id:
        try:
            contact = await db.contacts.find_one({"_id": oid(contact_id), "company_id": company_id})
            comp = await db.companies.find_one({"_id": oid(company_id)})
        except Exception:
            contact = None
    else:
        d = await db.deliveries.find_one({"track_id": token})
        if d:
            contact = await db.contacts.find_one({"_id": oid(d["contact_id"])}) if d.get("contact_id") else None
            comp = await db.companies.find_one({"_id": oid(d["company_id"])}) if d.get("company_id") else None
    return contact, comp


_UNSUB_INVALID = """<!DOCTYPE html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/><title>Invalid link</title></head>
<body style="margin:0;font-family:'Segoe UI',Arial,sans-serif;background:#F5F6F8;">
<div style="max-width:460px;margin:12vh auto;background:#fff;border-radius:20px;padding:40px 32px;text-align:center;box-shadow:0 10px 40px rgba(15,23,42,0.08);">
<h1 style="font-size:20px;color:#0F172A;margin:0 0 8px;">This unsubscribe link is invalid</h1>
<p style="font-size:14px;color:#64748B;line-height:1.6;margin:0;">The link may be incomplete or expired. Please use the unsubscribe link from a recent email.</p>
</div></body></html>"""


@api.get("/unsubscribe/{token}")
async def unsubscribe_page(token: str):
    contact, comp = await _resolve_unsub(token)
    if not contact:
        return FastResponse(content=_UNSUB_INVALID, media_type="text/html", status_code=404)
    company_name = (comp.get("name") if comp else None) or "this sender"
    if contact.get("status") == "unsubscribed":
        return FastResponse(content=_unsub_done_page("You were already unsubscribed."), media_type="text/html")
    email = html_lib.escape(contact.get("email", ""))
    page = f"""<!DOCTYPE html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/><title>Unsubscribe</title></head>
<body style="margin:0;font-family:'Segoe UI',Arial,sans-serif;background:#F5F6F8;">
<div style="max-width:460px;margin:12vh auto;background:#fff;border-radius:20px;padding:40px 32px;text-align:center;box-shadow:0 10px 40px rgba(15,23,42,0.08);">
<h1 style="font-size:20px;color:#0F172A;margin:0 0 8px;">Unsubscribe</h1>
<p style="font-size:14px;color:#64748B;line-height:1.6;margin:0 0 24px;">Do you want to stop receiving newsletters from {html_lib.escape(company_name)}?<br/><span style="color:#94A3B8;">{email}</span></p>
<form method="post" action="">
<button type="submit" style="border:0;cursor:pointer;background:#DC2626;color:#fff;padding:13px 30px;border-radius:9999px;font-size:15px;font-weight:600;font-family:'Segoe UI',Arial,sans-serif;">Unsubscribe</button>
</form>
</div></body></html>"""
    return FastResponse(content=page, media_type="text/html")


@api.post("/unsubscribe/{token}")
async def unsubscribe_confirm(token: str):
    contact, comp = await _resolve_unsub(token)
    if not contact:
        return FastResponse(content=_UNSUB_INVALID, media_type="text/html", status_code=404)
    company_name = (comp.get("name") if comp else None) or "this sender"
    already = contact.get("status") == "unsubscribed"
    if not already:
        await db.contacts.update_one({"_id": contact["_id"]},
            {"$set": {"status": "unsubscribed", "unsubscribed_at": now_iso()}})
        await db.deliveries.update_many({"contact_id": str(contact["_id"])},
            {"$set": {"unsubscribed": True, "unsubscribed_at": now_iso()}})
    msg = ("You were already unsubscribed." if already
           else f"You've been unsubscribed from {html_lib.escape(company_name)}.")
    return FastResponse(content=_unsub_done_page(msg), media_type="text/html")


def _unsub_done_page(msg: str) -> str:
    return f"""<!DOCTYPE html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/><title>Unsubscribed</title></head>
<body style="margin:0;font-family:'Segoe UI',Arial,sans-serif;background:#F5F6F8;">
<div style="max-width:460px;margin:12vh auto;background:#fff;border-radius:20px;padding:40px 32px;text-align:center;box-shadow:0 10px 40px rgba(15,23,42,0.08);">
<div style="width:56px;height:56px;border-radius:16px;background:#FEE2E2;display:inline-flex;align-items:center;justify-content:center;margin:0 auto 18px;font-size:26px;">&#9993;&#65039;</div>
<h1 style="font-size:20px;color:#0F172A;margin:0 0 8px;">You're unsubscribed</h1>
<p style="font-size:14px;color:#64748B;line-height:1.6;margin:0;">{msg}<br/>You will no longer receive these newsletters.</p>
</div></body></html>"""


# ============ DASHBOARD ============
@api.get("/dashboard")
async def dashboard(s=Depends(scope)):
    cid = s["company_id"]
    total_campaigns = await db.campaigns.count_documents({"company_id": cid})
    total_contacts = await db.contacts.count_documents({"company_id": cid, "status": {"$nin": ["unsubscribed", "pending"]}})
    total_unsubscribed = await db.contacts.count_documents({"company_id": cid, "status": "unsubscribed"})
    deliveries = await db.deliveries.find({"company_id": cid}).to_list(20000)
    sent = len([d for d in deliveries if d.get("status") == "sent"])
    opened = len([d for d in deliveries if d.get("opened")])
    clicked = len([d for d in deliveries if d.get("clicked")])
    recent = await db.campaigns.find({"company_id": cid}).sort("updated_at", -1).to_list(5)
    recent_out = []
    for r in recent:
        rc = str(r["_id"])
        recent_out.append({
            "id": rc, "name": r.get("name"), "status": r.get("status"),
            "subject": r.get("subject"), "updated_at": r.get("updated_at"),
            "sent": await db.deliveries.count_documents({"campaign_id": rc, "status": "sent"}),
            "opened": await db.deliveries.count_documents({"campaign_id": rc, "opened": True}),
            "clicked": await db.deliveries.count_documents({"campaign_id": rc, "clicked": True}),
        })
    return {
        "total_campaigns": total_campaigns, "total_contacts": total_contacts,
        "total_unsubscribed": total_unsubscribed,
        "total_sent": sent, "total_opened": opened, "total_clicked": clicked,
        "open_rate": round(opened / sent * 100, 1) if sent else 0,
        "click_rate": round(clicked / sent * 100, 1) if sent else 0,
        "recent_campaigns": recent_out,
    }


def _day(iso):
    return iso[:10] if iso else None


@api.get("/analytics")
async def analytics(s=Depends(scope),
                    start: str = Query(None, alias="from"),
                    end: str = Query(None, alias="to"),
                    category: str = Query(""),
                    campaign: str = Query("")):
    cid = s["company_id"]
    today = datetime.now(timezone.utc).date()
    try:
        end_d = datetime.fromisoformat(end).date() if end else today
    except Exception:
        end_d = today
    try:
        start_d = datetime.fromisoformat(start).date() if start else (end_d - timedelta(days=29))
    except Exception:
        start_d = end_d - timedelta(days=29)
    if start_d > end_d:
        start_d, end_d = end_d, start_d
    span = (end_d - start_d).days
    if span > 366:
        start_d = end_d - timedelta(days=366)
        span = 366
    days = [(start_d + timedelta(days=i)).isoformat() for i in range(span + 1)]
    s_start, s_end = start_d.isoformat(), end_d.isoformat()
    in_range = lambda dk: dk is not None and s_start <= dk <= s_end

    cat_contact_ids = None
    if category:
        cts = await db.contacts.find({"company_id": cid, "categories": category}, {"_id": 1}).to_list(100000)
        cat_contact_ids = {str(c["_id"]) for c in cts}

    camps = await db.campaigns.find({"company_id": cid}).to_list(5000)
    camp_map = {str(c["_id"]): {"name": c.get("name") or "Untitled", "send_type": c.get("send_type", "other")} for c in camps}

    company = await db.companies.find_one({"_id": oid(cid)})
    tz_name = (company or {}).get("timezone") or "UTC"
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz, tz_name = ZoneInfo("UTC"), "UTC"

    deliveries = await db.deliveries.find({"company_id": cid}).to_list(100000)
    if cat_contact_ids is not None:
        deliveries = [d for d in deliveries if d.get("contact_id") in cat_contact_ids]
    if campaign:
        deliveries = [d for d in deliveries if d.get("campaign_id") == campaign]

    # Best-send-time: opens aggregated by local weekday (0=Mon) x hour (0-23)
    open_matrix = [[0] * 24 for _ in range(7)]
    def _local_wh(iso):
        try:
            dt = datetime.fromisoformat(iso)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            dt = dt.astimezone(tz)
            return dt.weekday(), dt.hour
        except Exception:
            return None

    day_sent = {d: 0 for d in days}
    day_open = {d: 0 for d in days}
    day_click = {d: 0 for d in days}
    camp_totals = {}
    daycamp = {d: {} for d in days}
    failed = 0

    def _bump(store, key, field):
        store.setdefault(key, {"sent": 0, "opened": 0, "clicked": 0})[field] += 1

    for d in deliveries:
        sd, od, cld = _day(d.get("sent_at")), _day(d.get("last_open")), _day(d.get("last_click"))
        camp = d.get("campaign_id")
        if d.get("status") == "sent" and in_range(sd):
            day_sent[sd] += 1
            _bump(camp_totals, camp, "sent")
            _bump(daycamp[sd], camp, "sent")
        if d.get("status") == "failed" and in_range(_day(d.get("created_at"))):
            failed += 1
        if d.get("opened") and in_range(od):
            day_open[od] += 1
            _bump(camp_totals, camp, "opened")
            _bump(daycamp[od], camp, "opened")
        if d.get("clicked") and in_range(cld):
            day_click[cld] += 1
            _bump(camp_totals, camp, "clicked")
            _bump(daycamp[cld], camp, "clicked")
        if d.get("opened") and d.get("last_open") and in_range(od):
            wh = _local_wh(d.get("last_open"))
            if wh:
                open_matrix[wh[0]][wh[1]] += 1

    total_sent = sum(day_sent.values())
    total_open = sum(day_open.values())
    total_click = sum(day_click.values())

    events = await db.send_events.find({"company_id": cid}).to_list(100000)
    send_types = {"all": 0, "category": 0, "contacts": 0, "test": 0, "other": 0}
    day_tests = {d: 0 for d in days}
    day_campaigns = {d: set() for d in days}
    for e in events:
        ed = _day(e.get("ts"))
        if not in_range(ed):
            continue
        if campaign and e.get("campaign_id") != campaign:
            continue
        st = e.get("send_type", "other")
        if category and st != "test" and category not in (e.get("category_ids") or []):
            continue
        if st not in send_types:
            st = "other"
        send_types[st] += 1
        if st == "test":
            day_tests[ed] += 1
        elif e.get("campaign_id"):
            day_campaigns[ed].add(e.get("campaign_id"))

    campaigns_sent = sum(len(v) for v in day_campaigns.values())

    growth_added = {d: 0 for d in days}
    growth_unsub = {d: 0 for d in days}
    if not campaign:
        contacts_all = await db.contacts.find({"company_id": cid}).to_list(200000)
        for c in contacts_all:
            if cat_contact_ids is not None and str(c["_id"]) not in cat_contact_ids:
                continue
            cd = _day(c.get("created_at"))
            if in_range(cd):
                growth_added[cd] += 1
            ud = _day(c.get("unsubscribed_at"))
            if c.get("status") == "unsubscribed" and in_range(ud):
                growth_unsub[ud] += 1

    timeseries = [{"date": d, "sent": day_sent[d], "opened": day_open[d], "clicked": day_click[d]} for d in days]
    growth = [{"date": d, "added": growth_added[d], "unsubscribed": growth_unsub[d],
               "net": growth_added[d] - growth_unsub[d]} for d in days]

    per_campaign = []
    for cid_, tot in camp_totals.items():
        meta = camp_map.get(cid_, {"name": "Deleted campaign", "send_type": "other"})
        per_campaign.append({
            "id": cid_, "name": meta["name"], "send_type": meta["send_type"],
            "sent": tot["sent"], "opened": tot["opened"], "clicked": tot["clicked"],
            "open_rate": round(tot["opened"] / tot["sent"] * 100, 1) if tot["sent"] else 0,
            "click_rate": round(tot["clicked"] / tot["sent"] * 100, 1) if tot["sent"] else 0,
        })
    per_campaign.sort(key=lambda x: x["sent"], reverse=True)

    by_day = {}
    for d in days:
        camps_today = []
        for cid_, tot in daycamp[d].items():
            meta = camp_map.get(cid_, {"name": "Deleted campaign", "send_type": "other"})
            camps_today.append({"id": cid_, "name": meta["name"], "send_type": meta["send_type"], **tot})
        camps_today.sort(key=lambda x: x["sent"], reverse=True)
        by_day[d] = {"sent": day_sent[d], "opened": day_open[d], "clicked": day_click[d],
                     "tests": day_tests[d], "campaigns": camps_today}

    return {
        "range": {"from": s_start, "to": s_end},
        "totals": {
            "campaigns_sent": campaigns_sent,
            "emails_sent": total_sent,
            "opened": total_open,
            "clicked": total_click,
            "failed": failed,
            "test_sends": send_types["test"],
            "open_rate": round(total_open / total_sent * 100, 1) if total_sent else 0,
            "click_rate": round(total_click / total_sent * 100, 1) if total_sent else 0,
            "subscribers_added": sum(growth_added.values()),
            "unsubscribed": sum(growth_unsub.values()),
        },
        "timeseries": timeseries,
        "send_types": send_types,
        "subscriber_growth": growth,
        "per_campaign": per_campaign,
        "by_day": by_day,
        "open_times": {
            "timezone": tz_name,
            "matrix": open_matrix,
            "by_hour": [sum(open_matrix[w][h] for w in range(7)) for h in range(24)],
            "by_weekday": [sum(open_matrix[w]) for w in range(7)],
        },
    }


# ============ BROWSER PROTECTION ============
# Writes from a browser must come from our own frontend. SameSite=Lax cookies
# still travel between subdomains of one site, so check the Origin as well.
# Public endpoints (subscribe form, unsubscribe, tracking) are open by design.
_PUBLIC_WRITE_PREFIXES = ("/api/public/", "/api/unsubscribe/", "/api/track/")
_SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data: https:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}
MAX_BODY_BYTES = 12 * 1024 * 1024


@app.middleware("http")
async def browser_protection(request: Request, call_next):
    if request.method in ("POST", "PUT", "PATCH", "DELETE") and request.url.path.startswith("/api/"):
        origin = (request.headers.get("origin") or "").rstrip("/")
        # MCP calls come from AI apps' servers with a connector token, never with our cookie.
        token_only = request.url.path == "/api/mcp" or request.url.path.startswith("/api/mcp/c/")
        if origin and origin not in _CORS_ORIGINS and not request.url.path.startswith(_PUBLIC_WRITE_PREFIXES) and not token_only:
            return FastResponse(content='{"detail":"Cross-site request refused"}', status_code=403, media_type="application/json")
        length = request.headers.get("content-length")
        # Screen recordings for Koodh Support may be larger; that route caps them itself.
        limit = MAX_BODY_BYTES
        if request.method == "POST" and request.url.path.startswith("/api/support/tickets/") and request.url.path.endswith("/files"):
            limit = 52 * 1024 * 1024
        if length and length.isdigit() and int(length) > limit:
            return FastResponse(content='{"detail":"Request too large"}', status_code=413, media_type="application/json")
    response = await call_next(request)
    for k, v in _SECURITY_HEADERS.items():
        response.headers.setdefault(k, v)
    return response


# Personal AI connectors (MCP), protected per user and per connector.
from mcp_server import mcp_router  # noqa: E402
api.include_router(mcp_router)
# QR codes from Clara's content library, followed through their API link.
from qr_tracking import qr_router  # noqa: E402
api.include_router(qr_router)
# Help → Koodh Support: tickets go to Clara's support queue.
from support import support_router, noxdock_router  # noqa: E402
api.include_router(support_router)
api.include_router(noxdock_router)
app.include_router(api)

app.add_middleware(
    CORSMiddleware, allow_credentials=True, allow_origins=_CORS_ORIGINS,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Company-Id"],
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("clara")


async def _seed_admin(email_env, pw_env):
    """Create the admin account from environment variables, once.

    Without both variables nothing happens. An existing account is never
    changed: its password stays whatever the owner set it to."""
    email = (os.environ.get(email_env) or "").lower().strip()
    pw = os.environ.get(pw_env) or ""
    if not email or not pw:
        return
    if await db.users.find_one({"email": email}):
        return
    res = await db.users.insert_one({
        "email": email, "name": email.split("@")[0].replace(".", " ").title(),
        "password_hash": A.hash_password(pw), "totp_secret": A.make_totp_secret(),
        "mfa_enabled": False, "role": "admin", "onboarded": True, "token_version": 0,
        "license": {"plan": "enterprise", "active": True}, "created_at": now_iso(),
    })
    await db.companies.insert_one({"name": "Clara HQ", "owner_id": str(res.inserted_id), "created_at": now_iso()})
    logger.info("Admin account created from environment variables")


async def _scheduler_loop():
    while True:
        try:
            now = now_iso()
            due = await db.campaigns.find({"status": "scheduled", "scheduled_at": {"$lte": now}}).to_list(50)
            for camp in due:
                uid = camp.get("user_id")
                owner = await db.users.find_one({"_id": oid(uid)}) if uid else None
                if not owner:
                    await db.campaigns.update_one({"_id": camp["_id"]}, {"$set": {"status": "failed"}})
                    continue
                udict = {"id": str(owner["_id"]), "role": owner.get("role", "user"),
                         "email": owner["email"], "name": owner.get("name")}
                lic = owner.get("license", {})
                if udict["role"] != "admin" and not lic.get("active"):
                    await db.campaigns.update_one({"_id": camp["_id"]}, {"$set": {"status": "failed"}})
                    continue
                q_info = await send_quota(udict)
                if not q_info["unlimited"] and q_info["remaining"] <= 0:
                    await db.campaigns.update_one({"_id": camp["_id"]}, {"$set": {"status": "failed"}})
                    continue
                res = await _start_send(camp, camp.get("company_id"), camp.get("scheduled_contacts"), udict, camp.get("scheduled_categories"))
                if res.get("error"):
                    await db.campaigns.update_one({"_id": camp["_id"]}, {"$set": {"status": "failed"}})
        except Exception as exc:
            logger.error(f"scheduler error: {exc}")
        await asyncio.sleep(30)


async def startup():
    try:
        storage.init_storage()
        logger.info("Object storage initialized")
    except Exception as exc:
        logger.error(f"storage init failed: {exc}")
    try:
        await db.users.create_index("email", unique=True)
        await db.contacts.create_index([("company_id", 1), ("email", 1)])
        await db.deliveries.create_index("track_id", unique=True)
        await db.test_sends.create_index("track_id", unique=True)
        await db.test_sends.create_index("created_at", expireAfterSeconds=30 * 86400)  # test links work for 30 days
        await db.deliveries.create_index([("campaign_id", 1)])
        await db.companies.create_index("owner_id")
        await db.companies.create_index("api_key", unique=True, sparse=True)
        await db.categories.create_index([("company_id", 1)])
        await db.password_reset_tokens.create_index("expires_at")
        await db.contacts.create_index([("company_id", 1), ("status", 1)])
        await db.mcp_tokens.create_index("token_hash", unique=True)
        await db.mcp_tokens.create_index("user_id")
        await db.mcp_activity.create_index([("user_id", 1), ("at", -1)])
        await db.qr_links.create_index([("company_id", 1), ("host", 1), ("code", 1)], unique=True)
    except Exception as exc:
        logger.error(f"index init failed (continuing): {exc}")
    try:
        # Campaigns has its own keys now: move stored passwords/tokens off the old shared key.
        moved = await email_util.reencrypt_stored(db)
        if any(moved.values()):
            logger.info(f"stored secrets re-encrypted with the current key: {moved}")
    except Exception as exc:
        logger.error(f"re-encrypting stored secrets failed (continuing): {exc}")
    try:
        await _seed_admin("ADMIN2_EMAIL", "ADMIN2_PASSWORD")
    except Exception as exc:
        logger.error(f"admin seed failed (continuing): {exc}")
    if os.environ.get("DISABLE_SCHEDULER") != "1":
        asyncio.create_task(_scheduler_loop())
    logger.info("Clara Campaigns backend started")


async def shutdown():
    client.close()
