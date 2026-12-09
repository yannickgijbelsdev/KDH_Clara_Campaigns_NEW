"""Security helpers: client IP, rate limits, upload checks, SMTP host checks."""
import io
import ipaddress
import os
import re
import socket
import time

from fastapi import HTTPException, Request

from db import db


# ---------- client IP ----------
def _trusted_proxies():
    raw = os.environ.get("TRUSTED_PROXY_IPS", "")
    return {p.strip() for p in raw.split(",") if p.strip()}


def client_ip(request: Request) -> str:
    """The real client IP. X-Forwarded-For is only believed when the direct
    peer is one of our own proxies (TRUSTED_PROXY_IPS); then the right-most
    entry, the one our proxy added, is used. A client can't pick it."""
    peer = (request.client.host if request.client else "") or ""
    if peer and peer in _trusted_proxies():
        xff = request.headers.get("x-forwarded-for", "")
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        if parts:
            return parts[-1]
    return peer


# ---------- rate limits (stored in Mongo so they survive restarts) ----------
async def hit_count(key: str, window_s: int) -> int:
    """Current number of hits for `key` within the window."""
    rec = await db.rate_limits.find_one({"_id": key})
    if not rec or time.time() - rec.get("first", 0) > window_s:
        return 0
    return int(rec.get("count", 0))


async def add_hit(key: str, window_s: int) -> int:
    rec = await db.rate_limits.find_one({"_id": key})
    now = time.time()
    if not rec or now - rec.get("first", 0) > window_s:
        await db.rate_limits.update_one({"_id": key}, {"$set": {"count": 1, "first": now}}, upsert=True)
        return 1
    await db.rate_limits.update_one({"_id": key}, {"$inc": {"count": 1}})
    return int(rec.get("count", 0)) + 1


async def clear_hits(key: str):
    await db.rate_limits.delete_one({"_id": key})


async def enforce_limit(key: str, limit: int, window_s: int, detail="Too many requests. Please try again later."):
    """Count this request and refuse it once the limit is passed."""
    if await add_hit(key, window_s) > limit:
        raise HTTPException(status_code=429, detail=detail)


# ---------- image uploads ----------
_ALLOWED_IMAGES = {"PNG": ("png", "image/png"), "JPEG": ("jpg", "image/jpeg"),
                   "GIF": ("gif", "image/gif"), "WEBP": ("webp", "image/webp")}
MAX_IMAGE_BYTES = 5 * 1024 * 1024


def check_image(data: bytes, declared_type: str = ""):
    """Accept only real PNG, JPEG, GIF or WebP files. Returns (ext, content_type)
    taken from the file's actual content, never from the client."""
    if (declared_type or "").lower() == "image/svg+xml":
        raise HTTPException(status_code=400, detail="SVG images are not allowed. Use PNG, JPEG, GIF or WebP.")
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="Image too large (max 5 MB).")
    try:
        from PIL import Image
        with Image.open(io.BytesIO(data)) as img:
            fmt = (img.format or "").upper()
            img.verify()
    except Exception:
        raise HTTPException(status_code=400, detail="Please upload a PNG, JPEG, GIF or WebP image.")
    if fmt not in _ALLOWED_IMAGES:
        raise HTTPException(status_code=400, detail="Please upload a PNG, JPEG, GIF or WebP image.")
    return _ALLOWED_IMAGES[fmt]


# ---------- SMTP hosts ----------
ALLOWED_SMTP_PORTS = {25, 465, 587, 2525}


def _is_public(ip: str) -> bool:
    addr = ipaddress.ip_address(ip)
    if getattr(addr, "ipv4_mapped", None):
        addr = addr.ipv4_mapped
    return not (addr.is_private or addr.is_loopback or addr.is_link_local or addr.is_reserved
                or addr.is_multicast or addr.is_unspecified)


def check_smtp_target(host: str, port: int):
    """Refuse SMTP targets that point inside the network (SSRF)."""
    host = (host or "").strip()
    if not host or len(host) > 253:
        raise HTTPException(status_code=400, detail="Enter a valid SMTP host.")
    try:
        port = int(port)
    except Exception:
        raise HTTPException(status_code=400, detail="Enter a valid SMTP port.")
    if port not in ALLOWED_SMTP_PORTS:
        raise HTTPException(status_code=400, detail="SMTP port must be 25, 465, 587 or 2525.")
    smtp_addresses(host, port)
    return host, port


def smtp_addresses(host: str, port: int):
    """Resolve an SMTP host once and return the addresses to connect to — only when all of them are public.

    Connecting to exactly these addresses (instead of the name) means a DNS answer that
    changes between this check and the connection (DNS rebinding) can't steer us inside.
    """
    try:
        infos = socket.getaddrinfo((host or "").strip(), int(port), type=socket.SOCK_STREAM, proto=socket.IPPROTO_TCP)
    except Exception:
        raise HTTPException(status_code=400, detail="That SMTP host could not be found.")
    if not infos or not all(_is_public(i[4][0]) for i in infos):
        raise HTTPException(status_code=400, detail="That SMTP host is not allowed.")
    return [(i[0], i[4]) for i in infos]


# ---------- URLs ----------
def safe_http_url(url: str) -> str:
    """Return the URL only when it is a plain http(s) URL, else ''."""
    from urllib.parse import urlparse
    url = (url or "").strip()
    try:
        p = urlparse(url)
    except Exception:
        return ""
    if p.scheme not in ("http", "https") or not p.netloc or any(c in url for c in '"<> '):
        return ""
    try:
        p.port  # raises on a malformed port
    except ValueError:
        return ""
    host = p.hostname or ""
    if not re.fullmatch(r"[a-z0-9.-]+|\[[0-9a-f:.]+\]", host, flags=re.I) or "." not in host and not host.startswith("["):
        return ""
    return url
