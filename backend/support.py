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
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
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
    if not enabled():
        return {"enabled": False, "unread": 0, "email": FALLBACK_EMAIL}
    try:
        data = await _clara("GET", "/tickets", params={"user": user["id"]})
        return {"enabled": True, "unread": int(data.get("unread") or 0), "email": FALLBACK_EMAIL}
    except HTTPException:
        return {"enabled": True, "unread": 0, "email": FALLBACK_EMAIL, "unreachable": True}


@support_router.get("/tickets")
async def my_tickets(user=Depends(A.get_current_user)):
    return await _clara("GET", "/tickets", params={"user": user["id"]})


@support_router.post("/tickets")
async def open_ticket(data: TicketIn, user=Depends(A.get_current_user)):
    await SEC.enforce_limit(f"support-new:{user['id']}", 10, 3600, "You opened a lot of tickets just now. Add to an existing one, or try again later.")
    env = {k: str(v)[:300] for k, v in (data.environment or {}).items() if k in ("browser", "screen", "language", "timezone", "theme", "app")}
    body = {"user": _who(user), "subject": data.subject.strip(), "description": data.description.strip(),
            "steps_tried": data.steps_tried.strip(), "page_url": SEC.safe_http_url(data.page_url) or "",
            "workspace": await _workspace_name(user, data.workspace_id),
            "diagnostics": {"environment": env} if env else None}
    return await _clara("POST", "/tickets", json=body)


@support_router.get("/tickets/{ticket_id}")
async def my_ticket(ticket_id: str, user=Depends(A.get_current_user)):
    if not ticket_id.replace("-", "").isalnum() or len(ticket_id) > 40:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return await _clara("GET", f"/tickets/{ticket_id}", params={"user": user["id"]})


@support_router.post("/tickets/{ticket_id}/messages")
async def reply(ticket_id: str, data: ReplyIn, user=Depends(A.get_current_user)):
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
    return await _clara("POST", f"/tickets/{ticket_id}/files", params={"user": user["id"]},
                        data={"kind": "recording" if recording else "image", "text": text.strip()[:2000]},
                        files={"file": (name, data, content_type)})


@support_router.get("/tickets/{ticket_id}/files/{attachment_id}")
async def get_file(ticket_id: str, attachment_id: str, user=Depends(A.get_current_user)):
    _check_id(ticket_id)
    _check_id(attachment_id, "File")
    r = await _clara("GET", f"/tickets/{ticket_id}/files/{attachment_id}", params={"user": user["id"]}, raw=True, max_bytes=MAX_UPLOAD_BODY)
    ctype = (r.headers.get("content-type") or "").split(";")[0].strip().lower()
    if ctype not in VIDEO_TYPES + IMAGE_TYPES:
        raise HTTPException(status_code=404, detail="File not found")
    return Response(content=r.content, media_type=ctype,
                    headers={"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff",
                             "Content-Disposition": "inline"})
