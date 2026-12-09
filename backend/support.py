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
from fastapi import APIRouter, Depends, HTTPException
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


async def _clara(method: str, path: str, *, params=None, json=None):
    url, key = _config()
    if not enabled():
        raise HTTPException(status_code=503, detail=f"Koodh Support isn't connected yet. Email {FALLBACK_EMAIL} instead.")
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            r = await client.request(method, f"{url}/api/support-bridge{path}", params=params, json=json,
                                     headers={"X-Bridge-Key": key, "Accept": "application/json"})
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail=f"Koodh Support can't be reached right now. Try again, or email {FALLBACK_EMAIL}.")
    if r.status_code in (400, 404, 422):
        try:
            detail = r.json().get("detail")
        except ValueError:
            detail = None
        raise HTTPException(status_code=r.status_code if r.status_code != 422 else 400,
                            detail=detail if isinstance(detail, str) else "That didn't work. Check what you filled in.")
    if r.status_code != 200 or len(r.content) > 2_000_000:
        raise HTTPException(status_code=502, detail=f"Koodh Support can't be reached right now. Try again, or email {FALLBACK_EMAIL}.")
    return r.json()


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
