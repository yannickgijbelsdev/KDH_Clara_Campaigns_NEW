import os
import bcrypt
import jwt
import pyotp
import qrcode
import io
import base64
from datetime import datetime, timezone, timedelta
from bson import ObjectId
from fastapi import HTTPException, Request
from db import db

JWT_ALGORITHM = "HS256"
ISSUER = "Clara Campaigns"
# Session lifetime. Kept short; the session lives only in an httpOnly cookie.
ACCESS_TOKEN_HOURS = int(os.environ.get("ACCESS_TOKEN_HOURS", "12"))


def get_jwt_secret() -> str:
    """Campaigns' own signing key. Falls back to the shared JWT_SECRET (Clara's) until
    CAMPAIGNS_JWT_SECRET is set, so nothing breaks before the switch."""
    return os.environ.get("CAMPAIGNS_JWT_SECRET") or os.environ["JWT_SECRET"]


def legacy_jwt_secrets() -> list:
    """Keys that are still accepted but never used to sign anything new: the shared JWT_SECRET
    that Campaigns used before it had its own. Needed for unsubscribe links in mails that were
    already sent, and for sessions that started before the switch."""
    current = get_jwt_secret()
    old = [os.environ.get("CAMPAIGNS_LEGACY_SECRET"), os.environ.get("JWT_SECRET")]
    return [k for k in dict.fromkeys(old) if k and k != current]


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))
    except Exception:
        return False


def create_access_token(user_id: str, email: str, token_version: int = 0, via: str = "") -> str:
    """Session token. `tv` must match the user's token_version, so bumping
    that version (logout, password change/reset, 2FA reset) revokes it. `via` says they came from Noxdock."""
    payload = {
        "sub": user_id,
        "email": email,
        "type": "access",
        "tv": int(token_version or 0),
        "exp": datetime.now(timezone.utc) + timedelta(hours=ACCESS_TOKEN_HOURS),
        **({"via": via} if via else {}),
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm=JWT_ALGORITHM)


def create_mfa_token(user_id: str, setup: bool) -> str:
    import secrets as _secrets
    payload = {
        "sub": user_id,
        "type": "mfa",
        "setup": setup,
        "jti": _secrets.token_urlsafe(16),
        "exp": datetime.now(timezone.utc) + timedelta(minutes=10),
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm=JWT_ALGORITHM)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, get_jwt_secret(), algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise
    except jwt.InvalidTokenError:
        # a session that began before Campaigns had its own key: valid until it expires (max ACCESS_TOKEN_HOURS)
        for old in legacy_jwt_secrets():
            try:
                payload = jwt.decode(token, old, algorithms=[JWT_ALGORITHM])
            except jwt.InvalidTokenError:
                continue
            if payload.get("type") == "access":
                return payload
        raise


def make_totp_secret() -> str:
    return pyotp.random_base32()


def generate_backup_codes(n: int = 10) -> list:
    """Return a list of human-friendly one-time backup codes (plaintext)."""
    import secrets as _secrets
    return [f"{_secrets.token_hex(2)}-{_secrets.token_hex(2)}-{_secrets.token_hex(2)}" for _ in range(n)]


def hash_backup_codes(codes: list) -> list:
    return [{"hash": hash_password(c), "used": False} for c in codes]


def totp_uri(secret: str, email: str) -> str:
    return pyotp.totp.TOTP(secret).provisioning_uri(name=email, issuer_name=ISSUER)


def totp_step(secret: str, code: str):
    """Return the time step a TOTP code belongs to (now, one before or one
    after), or None when it is not valid. Callers store the last used step
    and refuse codes at or before it, so a code cannot be replayed."""
    code = (code or "").strip()
    if not code.isdigit():
        return None
    totp = pyotp.TOTP(secret)
    now = datetime.now(timezone.utc)
    current = totp.timecode(now)
    for step in (current - 1, current, current + 1):
        if totp.generate_otp(step) == code:
            return step
    return None


def verify_totp(secret: str, code: str) -> bool:
    return totp_step(secret, code) is not None


def make_unsub_token(company_id: str, contact_id: str) -> str:
    import hmac, hashlib, base64
    msg = f"{company_id}:{contact_id}"
    sig = hmac.new(get_jwt_secret().encode(), msg.encode(), hashlib.sha256).hexdigest()[:16]
    raw = f"{msg}:{sig}"
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def verify_unsub_token(token: str):
    import hmac, hashlib, base64
    try:
        pad = "=" * (-len(token) % 4)
        raw = base64.urlsafe_b64decode(token + pad).decode()
        company_id, contact_id, sig = raw.split(":")
        msg = f"{company_id}:{contact_id}".encode()
        for key in [get_jwt_secret(), *legacy_jwt_secrets()]:   # links in mails sent before the switch keep working
            expected = hmac.new(key.encode(), msg, hashlib.sha256).hexdigest()[:16]
            if hmac.compare_digest(sig, expected):
                return company_id, contact_id
    except Exception:
        pass
    return None, None


def qr_data_url(uri: str) -> str:
    img = qrcode.make(uri)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode()
    return f"data:image/png;base64,{b64}"


async def get_current_user(request: Request) -> dict:
    # One transport only: the httpOnly session cookie.
    token = request.cookies.get("access_token")
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = decode_token(token)
        if payload.get("type") != "access" or not ObjectId.is_valid(payload.get("sub", "")):
            raise HTTPException(status_code=401, detail="Invalid token type")
        user = await db.users.find_one({"_id": ObjectId(payload["sub"])})
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        if int(payload.get("tv", -1)) != int(user.get("token_version", 0) or 0):
            raise HTTPException(status_code=401, detail="Session expired")
        user["id"] = str(user.pop("_id"))
        if user.get("is_noxdock_support"):
            # A Koodh Support agent from a Noxdock ticket: only while Noxdock says the rights are active
            from support import nx_end_if_revoked
            if await nx_end_if_revoked(user):
                raise HTTPException(status_code=401, detail="Your Koodh Support rights here have ended")
        else:
            import noxdock as NX
            if not await NX.session_allowed(user, payload.get("via")):
                raise HTTPException(status_code=401, detail=NX.THROUGH_NOXDOCK)
        user["session_via"] = payload.get("via") or "password"
        user.pop("password_hash", None)
        user.pop("totp_secret", None)
        user.pop("backup_codes", None)
        user.pop("mfa_pending_secret", None)
        user.pop("totp_last_step", None)
        return user
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")
