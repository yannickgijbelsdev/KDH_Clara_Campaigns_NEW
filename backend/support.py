"""Help → Koodh Support: tickets in Clara's support queue, from inside Clara Campaigns.

The browser only talks to these routes (with its normal session). This
server forwards to Clara's support bridge with a shared key
(CLARA_SUPPORT_KEY, never sent to the browser), always as the signed-in
person, so nobody can read or answer someone else's tickets.
"""
import os
from typing import Optional

import httpx
from bson import ObjectId
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, Request
from pydantic import BaseModel, Field

import auth as A
import security as SEC
from db import db

support_router = APIRouter(prefix="/support", tags=["Koodh Support"])
FALLBACK_EMAIL = "support.clara@koodh.com"


def _config():
    url = os.environ.get("CLARA_SUPPORT_URL", "https://clr.koodh.com").rstrip("/")
    key = os.environ.get("CLARA_SUPPORT_KEY", "")
    return url, key


def enabled() -> bool:
    url, key = _config()
    return bool(key) and url.startswith(("https://", "http://localhost", "http://127.0.0.1"))


# Noxdock routes (live chat/call widget, support rights) — see the bottom of this file
noxdock_router = APIRouter(prefix="/noxdock", tags=["Noxdock"])


MAX_RECORDING = 50 * 1024 * 1024
MAX_IMAGE = 5 * 1024 * 1024
MAX_UPLOAD_BODY = MAX_RECORDING + 1024 * 1024  # what server.py lets through for uploads to this route
VIDEO_TYPES = ("video/webm", "video/mp4")
IMAGE_TYPES = ("image/png", "image/jpeg", "image/webp", "image/gif")


async def _clara(method: str, path: str, *, params=None, json=None, files=None, data=None, raw=False, max_bytes=2_000_000):
    url, key = _config()
    if not enabled():
        raise HTTPException(status_code=503, detail=f"Koodh Support isn't connected yet. Email {FALLBACK_EMAIL} instead.")
    try:
        async with httpx.AsyncClient(timeout=120.0 if (files or raw) else 10.0, follow_redirects=False) as client:
            r = await client.request(method, f"{url}/api/support-bridge{path}", params=params, json=json, files=files, data=data,
                                     headers={"X-Bridge-Key": key, "Accept": "*/*" if raw else "application/json"})
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail=f"Koodh Support can't be reached right now. Try again, or email {FALLBACK_EMAIL}.")
    if r.status_code in (400, 404, 422):
        try:
            detail = r.json().get("detail")
        except ValueError:
            detail = None
        raise HTTPException(status_code=r.status_code if r.status_code != 422 else 400,
                            detail=detail if isinstance(detail, str) else "That didn't work. Check what you filled in.")
    if r.status_code != 200 or len(r.content) > max_bytes:
        raise HTTPException(status_code=502, detail=f"Koodh Support can't be reached right now. Try again, or email {FALLBACK_EMAIL}.")
    return r if raw else r.json()


def _check_id(value: str, what="Ticket"):
    if not value or not value.replace("-", "").isalnum() or len(value) > 40:
        raise HTTPException(status_code=404, detail=f"{what} not found")


def _who(user: dict) -> dict:
    return {"id": user["id"], "email": user.get("email") or "", "name": (user.get("name") or "")[:120]}


async def _workspace_name(user: dict, workspace_id: Optional[str]) -> str:
    if not workspace_id or not ObjectId.is_valid(workspace_id):
        return ""
    import server as S
    company = await db.companies.find_one({"_id": ObjectId(workspace_id)}, {"name": 1, "owner_id": 1, "member_ids": 1})
    if company and await S._can_access_company(user, company):
        return (company.get("name") or "")[:120]
    return ""


# ── Noxdock: when NOXDOCK_URL/NOXDOCK_SECRET are set, Koodh Support runs there ─────────────
import noxdock as NX  # noqa: E402

_NX_STATUS = {"open": "open", "in_progress": "searching", "waiting": "searching", "solved": "solved", "closed": "closed"}


def _nx_ticket(t: dict) -> dict:
    """A Noxdock ticket in the shape the Help panel knows (the same as Clara's old bridge)."""
    out = {"id": t["id"], "subject": t.get("subject"), "status": _NX_STATUS.get(t.get("status"), t.get("status")),
           "created_at": t.get("created_at"), "updated_at": t.get("updated_at"), "has_unread_user": bool(t.get("unread")),
           "assigned_to_name": t.get("agent")}
    if "messages" in t:
        out["messages"] = [{"id": m["id"], "sender_name": m.get("by_name", ""), "sender_role": "user" if m["by_kind"] == "customer" else "admin",
                            "text": m.get("text", ""), "created_at": m.get("at"),
                            "attachments": [{"id": a["id"], "filename": a.get("name"), "content_type": a.get("type"), "size": a.get("size"),
                                             "is_recording": str(a.get("type", "")).startswith("video/")} for a in m.get("attachments") or [] if a.get("id")]}
                           for m in t["messages"]]
    return out


async def _nx_workspace(user: dict, workspace_id: Optional[str]) -> Optional[dict]:
    if not workspace_id or not ObjectId.is_valid(workspace_id):
        return None
    name = await _workspace_name(user, workspace_id)
    return {"id": workspace_id, "name": name} if name else None


class TicketIn(BaseModel):
    subject: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=3, max_length=10000)
    steps_tried: str = Field(default="", max_length=4000)
    page_url: str = Field(default="", max_length=500)
    workspace_id: Optional[str] = Field(default=None, max_length=40)
    environment: Optional[dict] = None


class ReplyIn(BaseModel):
    text: str = Field(min_length=1, max_length=10000)


@support_router.get("/status")
async def support_status(user=Depends(A.get_current_user)):
    if NX.enabled():
        try:
            res = await NX.as_customer(user, None, "GET", "/tickets", timeout=8)
            return {"enabled": True, "unread": sum(1 for t in res.get("tickets", []) if t.get("unread")), "email": FALLBACK_EMAIL, "live": True}
        except HTTPException:
            return {"enabled": True, "unread": 0, "email": FALLBACK_EMAIL, "unreachable": True, "live": True}
    if not enabled():
        return {"enabled": False, "unread": 0, "email": FALLBACK_EMAIL}
    try:
        data = await _clara("GET", "/tickets", params={"user": user["id"]})
        return {"enabled": True, "unread": int(data.get("unread") or 0), "email": FALLBACK_EMAIL}
    except HTTPException:
        return {"enabled": True, "unread": 0, "email": FALLBACK_EMAIL, "unreachable": True}


@support_router.get("/tickets")
async def my_tickets(user=Depends(A.get_current_user)):
    if NX.enabled():
        res = await NX.as_customer(user, None, "GET", "/tickets")
        rows = [_nx_ticket(t) for t in res.get("tickets", [])]
        return {"tickets": rows, "unread": sum(1 for t in rows if t["has_unread_user"])}
    return await _clara("GET", "/tickets", params={"user": user["id"]})


@support_router.post("/tickets")
async def open_ticket(data: TicketIn, user=Depends(A.get_current_user)):
    if NX.enabled():
        await SEC.enforce_limit(f"support-new:{user['id']}", 10, 3600, "You opened a lot of tickets just now. Add to an existing one, or try again later.")
        env = {k: str(v)[:300] for k, v in (data.environment or {}).items() if k in ("browser", "screen", "language", "timezone", "theme", "app")}
        text = data.description.strip() + (f"\n\nTried: {data.steps_tried.strip()}" if data.steps_tried.strip() else "")
        t = await NX.as_customer(user, await _nx_workspace(user, data.workspace_id), "POST", "/tickets",
                                 json_body={"subject": data.subject.strip(), "text": text, "page_url": SEC.safe_http_url(data.page_url) or "",
                                            "diagnostics": {"environment": env} if env else {}})
        return _nx_ticket(t)
    await SEC.enforce_limit(f"support-new:{user['id']}", 10, 3600, "You opened a lot of tickets just now. Add to an existing one, or try again later.")
    env = {k: str(v)[:300] for k, v in (data.environment or {}).items() if k in ("browser", "screen", "language", "timezone", "theme", "app")}
    body = {"user": _who(user), "subject": data.subject.strip(), "description": data.description.strip(),
            "steps_tried": data.steps_tried.strip(), "page_url": SEC.safe_http_url(data.page_url) or "",
            "workspace": await _workspace_name(user, data.workspace_id),
            "diagnostics": {"environment": env} if env else None}
    return await _clara("POST", "/tickets", json=body)


@support_router.get("/tickets/{ticket_id}")
async def my_ticket(ticket_id: str, user=Depends(A.get_current_user)):
    if NX.enabled():
        _check_id(ticket_id)
        return _nx_ticket(await NX.as_customer(user, None, "GET", f"/tickets/{ticket_id}"))
    if not ticket_id.replace("-", "").isalnum() or len(ticket_id) > 40:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return await _clara("GET", f"/tickets/{ticket_id}", params={"user": user["id"]})


@support_router.post("/tickets/{ticket_id}/messages")
async def reply(ticket_id: str, data: ReplyIn, user=Depends(A.get_current_user)):
    if NX.enabled():
        _check_id(ticket_id)
        await SEC.enforce_limit(f"support-reply:{user['id']}", 60, 3600, "Too many messages in a short time. Try again later.")
        await NX.as_customer(user, None, "POST", f"/tickets/{ticket_id}/messages", json_body={"text": data.text.strip()})
        return _nx_ticket(await NX.as_customer(user, None, "GET", f"/tickets/{ticket_id}"))
    if not ticket_id.replace("-", "").isalnum() or len(ticket_id) > 40:
        raise HTTPException(status_code=404, detail="Ticket not found")
    await SEC.enforce_limit(f"support-reply:{user['id']}", 60, 3600, "Too many messages in a short time. Try again later.")
    return await _clara("POST", f"/tickets/{ticket_id}/messages", json={"user": _who(user), "text": data.text.strip()})


@support_router.post("/tickets/{ticket_id}/files")
async def add_file(ticket_id: str, file: UploadFile = File(...), kind: str = Form("image"), text: str = Form("", max_length=2000),
                   user=Depends(A.get_current_user)):
    """A screen recording or picture for your own ticket. Clara checks the bytes again before storing them."""
    _check_id(ticket_id)
    await SEC.enforce_limit(f"support-file:{user['id']}", 20, 3600, "Too many files in a short time. Try again later.")
    recording = kind == "recording"
    content_type = (file.content_type or "").split(";")[0].strip().lower()
    if content_type not in (VIDEO_TYPES if recording else IMAGE_TYPES):
        raise HTTPException(status_code=400, detail="Send a screen recording (WebM or MP4) or an image (PNG, JPG, WebP, GIF).")
    limit = MAX_RECORDING if recording else MAX_IMAGE
    data = await file.read(limit + 1)
    if not data or len(data) > limit:
        raise HTTPException(status_code=400, detail=f"That file is too large (max {limit // 1048576} MB).")
    name = "recording" if recording else "image"
    if NX.enabled():
        f = await NX.as_customer(user, None, "POST", "/files", files={"file": (name, data, content_type)}, timeout=120)
        await NX.as_customer(user, None, "POST", f"/tickets/{ticket_id}/messages",
                             json_body={"text": text.strip()[:2000] or ("Screen recording" if recording else "Image"), "attachments": [{"id": f["id"]}]})
        return _nx_ticket(await NX.as_customer(user, None, "GET", f"/tickets/{ticket_id}"))
    return await _clara("POST", f"/tickets/{ticket_id}/files", params={"user": user["id"]},
                        data={"kind": "recording" if recording else "image", "text": text.strip()[:2000]},
                        files={"file": (name, data, content_type)})


@support_router.get("/tickets/{ticket_id}/files/{attachment_id}")
async def get_file(ticket_id: str, attachment_id: str, user=Depends(A.get_current_user)):
    _check_id(ticket_id)
    _check_id(attachment_id, "File")
    if NX.enabled():
        r = await NX.as_customer(user, None, "GET", f"/files/{attachment_id}", raw=True)
    else:
        r = await _clara("GET", f"/tickets/{ticket_id}/files/{attachment_id}", params={"user": user["id"]}, raw=True, max_bytes=MAX_UPLOAD_BODY)
    ctype = (r.headers.get("content-type") or "").split(";")[0].strip().lower()
    if ctype not in VIDEO_TYPES + IMAGE_TYPES:
        raise HTTPException(status_code=404, detail="File not found")
    return Response(content=r.content, media_type=ctype,
                    headers={"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff",
                             "Content-Disposition": "inline"})


# ── Noxdock: widget token and support rights ───────────────────────────────
@noxdock_router.get("/status")
async def nx_status(user=Depends(A.get_current_user)):
    url, _ = NX.config()
    return {"enabled": NX.enabled(), "widget_url": f"{url}/widget" if NX.enabled() else None,
            "linked": bool(NX.enabled() and user.get("noxdock_linked"))}


@noxdock_router.get("/start")
async def nx_start():
    """For the sign-in page, before anybody is signed in: the page in Noxdock where staff sign in for Campaigns."""
    url, _ = NX.config()
    return {"enabled": NX.enabled(), "url": f"{url}/open/campaigns" if NX.enabled() else None}


@noxdock_router.get("/widget-token")
async def nx_widget_token(workspace_id: Optional[str] = None, page_url: str = "", user=Depends(A.get_current_user)):
    if not NX.enabled():
        raise HTTPException(status_code=404, detail="Koodh Support via Noxdock is not set up")
    return {"token": NX.customer_token(user, await _nx_workspace(user, workspace_id), page_url), "expires_in": NX.TOKEN_MINUTES * 60}


def support_email(staff_email: str) -> str:
    import hashlib
    return f"koodh-support-{hashlib.sha256(staff_email.lower().encode()).hexdigest()[:10]}@noxdock.invalid"


@noxdock_router.get("/sso")
async def nx_sso(token: str):
    """A Koodh Support agent arrives from a Noxdock ticket: a separate "<name> (Koodh Support)" account,
    manager in that one workspace, only while Noxdock says the grant is active."""
    import secrets
    from datetime import datetime, timezone
    from fastapi.responses import RedirectResponse
    if not NX.enabled():
        raise HTTPException(status_code=404, detail="Koodh Support via Noxdock is not set up")
    claims = NX.read_sso(token)
    grant_id = str(claims["grant_id"])
    if not await NX.grant_active(grant_id, force=True):
        raise HTTPException(status_code=403, detail="These support rights have ended — the ticket is closed or the rights were taken away")
    staff = claims.get("staff") or {}
    wid = str((claims.get("tenant") or {}).get("id") or "")
    company = await db.companies.find_one({"_id": ObjectId(wid)}) if ObjectId.is_valid(wid) else None
    if not company:
        raise HTTPException(status_code=404, detail="This ticket is not about a Clara Campaigns workspace")
    email = support_email(str(staff.get("email", "")))
    name = f"{staff.get('name') or 'Koodh Support'} (Koodh Support)"
    user = await db.users.find_one({"email": email})
    if not user:
        res = await db.users.insert_one({"email": email, "name": name, "role": "user", "is_noxdock_support": True,
                                         "password_hash": A.hash_password(secrets.token_urlsafe(32)), "token_version": 0,
                                         "created_at": datetime.now(timezone.utc).isoformat()})
        user = await db.users.find_one({"_id": res.inserted_id})
    uid = str(user["_id"])
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"name": name, "noxdock_grant": grant_id, "noxdock_company": wid}})
    await db.companies.update_one({"_id": company["_id"]}, {"$addToSet": {"member_ids": uid}, "$set": {f"member_roles.{uid}": "manager"}})
    await NX.report(grant_id, "signed_in", f"workspace {company.get('name', '')}")
    import server as S
    resp = RedirectResponse(url="/", status_code=303)
    await S._issue_session(user, resp)
    return resp


@noxdock_router.get("/login")
async def nx_login(token: str, request: Request):
    """Sign in on your own Campaigns account with your Noxdock login (Noxdock's app menu, or sent there by the sign-in page). Only accounts a Noxdock
    colleague is linked to (noxdock_linked), never support accounts or disabled ones; each link works once."""
    import re as _re
    from datetime import datetime, timezone
    from fastapi.responses import RedirectResponse
    from pymongo.errors import DuplicateKeyError
    if not NX.enabled():
        raise HTTPException(status_code=404, detail="Noxdock is not set up")
    claims = NX.read_login(token)
    await db.noxdock_logins.create_index("jti", unique=True)
    try:
        await db.noxdock_logins.insert_one({"jti": str(claims["jti"]), "email": str(claims["email"]).lower(), "at": datetime.now(timezone.utc).isoformat()})
    except DuplicateKeyError:
        raise HTTPException(status_code=401, detail="This sign-in link was already used — open Campaigns again from Noxdock")
    email = str(claims["email"]).strip().lower()
    user = await db.users.find_one({"email": {"$regex": f"^{_re.escape(email)}$", "$options": "i"}, "noxdock_linked": True, "is_noxdock_support": {"$ne": True}})
    if not user or user.get("disabled") or user.get("is_blocked") or user.get("active") is False:
        raise HTTPException(status_code=403, detail="Your Noxdock account isn't linked to an active Clara Campaigns account")
    import server as S
    resp = RedirectResponse(url=NX.safe_next(claims.get("next")), status_code=303)
    await S._issue_session(user, resp, NX.VIA)
    await NX.close_other_ways(user)
    remember_staff_browser(resp, request)
    return resp


def remember_staff_browser(resp: Response, request: Request) -> None:
    """Not a secret and no right to anything: it only tells the sign-in pages of all Koodh apps that a colleague
    uses this browser, so they go to Noxdock by themselves."""
    host = (request.headers.get("x-forwarded-host") or request.url.hostname or "").split(",")[0].strip().split(":")[0].lower()
    if host.endswith(".koodh.com"):
        resp.set_cookie("koodh_staff", "1", max_age=180 * 86400, domain=".koodh.com", secure=True, samesite="lax", path="/")


async def _staff_accounts(emails) -> list:
    """Which of these colleagues have a platform admin account here with the same address."""
    import re as _re
    out = []
    for email in {str(e).strip().lower() for e in (emails if isinstance(emails, list) else [])[:200]}:
        if "@" in email and len(email) <= 254 and await db.users.find_one({"email": {"$regex": f"^{_re.escape(email)}$", "$options": "i"}, "role": "admin",
                                                                           "is_noxdock_support": {"$ne": True}}, {"_id": 1}):
            out.append(email)
    return sorted(out)


async def nx_end_if_revoked(user: dict) -> bool:
    """For every request of a Koodh Support account: are its rights still valid? If not, clean up."""
    grant = user.get("noxdock_grant")
    if grant and await NX.grant_active(grant):
        return False
    wid = user.get("noxdock_company")
    if wid and ObjectId.is_valid(wid):
        await db.companies.update_one({"_id": ObjectId(wid)}, {"$pull": {"member_ids": user["id"]}, "$unset": {f"member_roles.{user['id']}": ""}})
    await db.users.update_one({"_id": ObjectId(user["id"])}, {"$inc": {"token_version": 1}, "$unset": {"noxdock_grant": "", "noxdock_company": ""}})
    return True


# ── Your Noxdock account in Campaigns: the same status (and focus) as in Clara, VDC and Noxdock ──────
STATUSES = ("online", "away", "focus", "dnd")


def _presence(user: dict) -> dict:
    from datetime import datetime, timezone
    p = user.get("presence") or {}
    status = p.get("status") if p.get("status") in STATUSES else "online"
    until = p.get("focus_until")
    if status == "focus" and until and until <= datetime.now(timezone.utc).isoformat():
        status, until = "online", None
    return {"linked": bool(NX.enabled() and user.get("noxdock_linked")), "status": status, "since": p.get("since"),
            "focus": {"until": until if status == "focus" else None, "since": p.get("since")}}


async def _set_presence(uid: str, status: str, focus_until: Optional[str]):
    from datetime import datetime, timezone
    cur = (await db.users.find_one({"_id": ObjectId(uid)}, {"presence": 1}) or {}).get("presence") or {}
    since = cur.get("since") if cur.get("status") == status else datetime.now(timezone.utc).isoformat()
    await db.users.update_one({"_id": ObjectId(uid)}, {"$set": {"presence": {"status": status, "since": since,
                                                                            "focus_until": focus_until if status == "focus" else None}}})


class PresenceIn(BaseModel):
    status: str
    focus_minutes: Optional[int] = Field(default=None, ge=5, le=24 * 60)


@noxdock_router.get("/presence")
async def nx_presence(user=Depends(A.get_current_user)):
    return _presence(user)


@noxdock_router.put("/presence")
async def nx_set_presence(body: PresenceIn, user=Depends(A.get_current_user)):
    from datetime import datetime, timedelta, timezone
    if not (NX.enabled() and user.get("noxdock_linked")):
        raise HTTPException(status_code=404, detail="Statuses are for Koodh Support accounts linked in Noxdock")
    if body.status not in STATUSES:
        raise HTTPException(status_code=400, detail="Unknown status")
    until = (datetime.now(timezone.utc) + timedelta(minutes=body.focus_minutes)).isoformat() if body.status == "focus" and body.focus_minutes else None
    await _set_presence(user["id"], body.status, until)
    NX.report_status_later(user.get("email", ""), body.status, until)
    return _presence(await db.users.find_one({"_id": ObjectId(user["id"])}) or {})


@noxdock_router.post("/sync")
async def nx_sync(request: Request):
    """Noxdock sends the colleagues linked to a Campaigns account and their status. HMAC-signed with NOXDOCK_SECRET."""
    import json as _json
    import re as _re
    if not NX.enabled():
        raise HTTPException(status_code=404, detail="Noxdock is not set up")
    body = await request.body()
    if len(body) > 200_000 or not NX.verify_from_noxdock(request.headers.get("authorization", ""), "POST", request.url.path, body):
        raise HTTPException(status_code=401, detail="Invalid signature")
    try:
        data = _json.loads(body or b"{}")
        rows = list(data.get("staff") or [])[:500]
    except (ValueError, AttributeError):
        raise HTTPException(status_code=400, detail="Bad body")
    seen, applied = set(), 0
    for row in rows:
        email = str(row.get("email") or "").strip().lower()
        if not email or len(email) > 254:
            continue
        u = await db.users.find_one({"email": {"$regex": f"^{_re.escape(email)}$", "$options": "i"}, "is_noxdock_support": {"$ne": True}},
                                    {"_id": 1, "noxdock_avatar_hash": 1})
        if not u:
            continue
        if not row.get("linked"):
            await db.users.update_one({"_id": u["_id"]}, {"$unset": {"noxdock_linked": ""}})
            continue
        seen.add(u["_id"])
        await db.users.update_one({"_id": u["_id"]}, {"$set": {"noxdock_linked": True}})
        if row.get("status") in STATUSES:
            await _set_presence(str(u["_id"]), row["status"], row.get("focus_until"))
        if (row.get("avatar_hash") or None) != (u.get("noxdock_avatar_hash") or None):
            import asyncio
            asyncio.get_event_loop().create_task(store_photo(u["_id"], email, row.get("avatar_hash")))
        applied += 1
    if data.get("full"):
        await db.users.update_many({"noxdock_linked": True, "_id": {"$nin": list(seen)}}, {"$unset": {"noxdock_linked": ""}})
    return {"ok": True, "applied": applied, "found": await _staff_accounts(data.get("lookup"))}


@noxdock_router.get("/queue")
async def nx_queue(user=Depends(A.get_current_user)):
    """The Koodh Support Queue bar, from Noxdock, for an account linked to a colleague."""
    if not (NX.enabled() and user.get("noxdock_linked")):
        return {"linked": False}
    try:
        return await NX.signed("POST", "/api/integrations/queue", {"email": user.get("email", "")}, timeout=8)
    except Exception:  # noqa: BLE001
        return {"linked": True, "unreachable": True}


async def store_photo(oid, email: str, digest):
    """The profile photo changed in Noxdock: make it this account's Campaigns photo. Older photos stay stored."""
    import base64
    import logging
    import time
    import uuid
    try:
        if not digest:
            await db.users.update_one({"_id": oid, "noxdock_avatar_hash": {"$exists": True}},
                                      {"$unset": {"avatar_path": "", "avatar_url": "", "avatar_type": "", "noxdock_avatar_hash": ""},
                                       "$set": {"avatar_version": int(time.time())}})
            return
        got = (await NX.signed("POST", "/api/integrations/avatar", {"email": email, "size": 512}, timeout=20)).get("avatar")
        if not got:
            return
        import storage
        data, ctype = base64.b64decode(got["data"]), got["type"]
        ext = "png" if ctype == "image/png" else "jpg"
        res = storage.put_object(f"{storage.APP_NAME}/avatars/{oid}/{uuid.uuid4()}.{ext}", data, ctype)
        await db.users.update_one({"_id": oid}, {"$set": {"avatar_path": res["path"], "avatar_url": res["url"], "avatar_type": ctype,
                                                         "avatar_version": int(time.time()), "noxdock_avatar_hash": got.get("hash") or digest}})
    except Exception as e:  # noqa: BLE001 — the old photo simply stays
        logging.getLogger("noxdock").warning(f"photo from Noxdock not stored: {e}")


@noxdock_router.post("/tenants")
async def nx_tenants(request: Request):
    """Signed by Noxdock: Campaigns' workspaces, to link a Noxdock customer to one. Id and name only."""
    import json as _json
    import re as _re
    if not NX.enabled():
        raise HTTPException(status_code=404, detail="Noxdock is not set up")
    body = await request.body()
    if len(body) > 10_000 or not NX.verify_from_noxdock(request.headers.get("authorization", ""), "POST", request.url.path, body):
        raise HTTPException(status_code=401, detail="Invalid signature")
    try:
        q = str(_json.loads(body or b"{}").get("q") or "").strip()[:80]
    except (ValueError, AttributeError):
        raise HTTPException(status_code=400, detail="Bad body")
    filt = {"name": {"$regex": _re.escape(q), "$options": "i"}} if q else {}
    comps = await db.companies.find(filt, {"_id": 1, "name": 1}).sort("name", 1).to_list(300)
    return {"platform": "campaigns", "tenants": [{"tenant_id": str(c["_id"]), "tenant_name": c.get("name") or str(c["_id"]), "detail": ""} for c in comps]}


@noxdock_router.post("/accounts")
async def nx_accounts(request: Request):
    """Signed by Noxdock: which Campaigns accounts belong to these e-mail addresses (Odoo contacts of one customer)
    and in which workspaces they work (owner or member). Names, e-mail addresses and workspaces only."""
    import json as _json
    import re as _re
    if not NX.enabled():
        raise HTTPException(status_code=404, detail="Noxdock is not set up")
    body = await request.body()
    if len(body) > 100_000 or not NX.verify_from_noxdock(request.headers.get("authorization", ""), "POST", request.url.path, body):
        raise HTTPException(status_code=401, detail="Invalid signature")
    try:
        emails = sorted({str(e).strip().lower() for e in (_json.loads(body or b"{}").get("emails") or []) if "@" in str(e)})[:500]
    except (ValueError, AttributeError):
        raise HTTPException(status_code=400, detail="Bad body")
    out = []
    for email in emails:
        if len(email) > 254:
            continue
        u = await db.users.find_one({"email": {"$regex": f"^{_re.escape(email)}$", "$options": "i"}, "is_noxdock_support": {"$ne": True}},
                                    {"_id": 1, "name": 1, "email": 1})
        if not u:
            continue
        uid = str(u["_id"])
        comps = await db.companies.find({"$or": [{"owner_id": uid}, {"member_ids": uid}]}, {"_id": 1, "name": 1, "owner_id": 1}).to_list(200)
        out.append({"email": email, "name": u.get("name") or "", "active": True,
                    "tenants": [{"tenant_id": str(c["_id"]), "tenant_name": c.get("name") or "", "role": "owner" if c.get("owner_id") == uid else "member"}
                                for c in comps]})
    return {"platform": "campaigns", "accounts": out}
