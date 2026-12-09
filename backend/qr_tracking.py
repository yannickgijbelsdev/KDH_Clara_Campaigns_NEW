"""QR code tracking: Clara's QR codes followed in Clara Campaigns.

In Clara's content library every trackable QR code has a short tracking link
(/api/q/<code>) and a read-only API link for Clara Campaigns
(/api/public/qr/<code>/stats?token=…). A workspace adds that API link here;
Clara Campaigns then reads the scans server-side and shows them as charts.

Protection:
- only API links on Clara's own host(s) are accepted (CLARA_QR_HOSTS), over https,
  so the link can't be used to make this server call anything else;
- the token is checked against Clara before it is saved, stored encrypted,
  and never sent back to the browser;
- every workspace only sees its own linked codes;
- answers from Clara are cached briefly and size-limited.
"""
import asyncio
import os
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

import email_util
import security as SEC
from db import db

qr_router = APIRouter(prefix="/qr", tags=["QR tracking"])

MAX_CODES = 200
CACHE_SECONDS = 60
MAX_BYTES = 2_000_000
_PATH_RE = re.compile(r"^/api/public/qr/([a-z0-9]{4,32})/(stats|scans)/?$")
_cache: dict = {}


def _hosts() -> set:
    raw = os.environ.get("CLARA_QR_HOSTS", "clr.koodh.com")
    return {h.strip().lower() for h in raw.split(",") if h.strip()}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def parse_api_link(link: str) -> dict:
    """Split Clara's API link into host, code and token, or refuse it."""
    link = (link or "").strip()
    if len(link) > 600:
        raise HTTPException(status_code=400, detail="That link is too long.")
    try:
        p = urlparse(link)
    except Exception:
        raise HTTPException(status_code=400, detail="That isn't a valid link.")
    host = (p.hostname or "").lower()
    allowed = _hosts()
    if p.scheme != "https" or host not in allowed or p.port not in (None, 443) or p.username or p.password:
        raise HTTPException(status_code=400, detail=f"Paste the API link from Clara (it starts with https://{sorted(allowed)[0]}/api/public/qr/).")
    m = _PATH_RE.match(p.path)
    token = (parse_qs(p.query).get("token") or [""])[0]
    if not m or not re.fullmatch(r"[A-Za-z0-9_\-]{16,128}", token):
        raise HTTPException(status_code=400, detail="This isn't a QR API link from Clara. Copy 'API link (Clara Campaigns)' from the QR code in Clara's content library.")
    return {"host": host, "code": m.group(1), "token": token}


async def _fetch(host: str, code: str, token: str, days: int = 90) -> dict:
    """Read the stats of one QR code from Clara. Raises HTTPException with a readable message."""
    url = f"https://{host}/api/public/qr/{code}/stats"
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=False) as client:
            r = await client.get(url, params={"days": days}, headers={"X-Api-Key": token, "Accept": "application/json"})
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Clara can't be reached right now. Try again in a moment.")
    if r.status_code == 401:
        raise HTTPException(status_code=400, detail="Clara refused this link. The token may have been renewed in Clara: copy the API link again.")
    if r.status_code == 404:
        raise HTTPException(status_code=400, detail="Clara doesn't know this QR code (any more).")
    if r.status_code != 200 or len(r.content) > MAX_BYTES:
        raise HTTPException(status_code=502, detail="Clara gave an unexpected answer. Try again later.")
    try:
        data = r.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="Clara gave an unexpected answer. Try again later.")
    if not isinstance(data, dict) or not isinstance(data.get("totals"), dict):
        raise HTTPException(status_code=502, detail="Clara gave an unexpected answer. Try again later.")
    return data


async def _stats(doc: dict, days: int, fresh: bool = False) -> dict:
    key = (doc["id"], days)
    hit = _cache.get(key)
    if hit and not fresh and time.monotonic() - hit[0] < CACHE_SECONDS:
        return hit[1]
    data = await _fetch(doc["host"], doc["code"], email_util.decrypt_secret(doc["token_enc"]), days)
    _cache[key] = (time.monotonic(), data)
    qr = data.get("qr") or {}
    await db.qr_links.update_one({"id": doc["id"]}, {"$set": {
        "scans": int(data["totals"].get("scans") or 0), "unique_scans": int(data["totals"].get("unique_scans") or 0),
        "last_scan_at": data["totals"].get("last_scan_at"), "label": qr.get("label"), "target_url": qr.get("target_url"),
        "content_title": qr.get("content_title"), "tracking_url": qr.get("tracking_url"),
        "tracking_enabled": qr.get("tracking_enabled"), "synced_at": _now(), "sync_error": None}})
    return data


def _out(doc: dict) -> dict:
    keys = ("id", "code", "host", "name", "label", "target_url", "content_title", "tracking_url", "tracking_enabled",
            "scans", "unique_scans", "last_scan_at", "synced_at", "sync_error", "created_at")
    return {k: doc.get(k) for k in keys}


def _scope():
    import server as S
    return S.scope


class QrLinkIn(BaseModel):
    api_link: str = Field(max_length=600)
    name: Optional[str] = Field(default=None, max_length=120)


class QrRename(BaseModel):
    name: str = Field(max_length=120)


async def _owned(link_id: str, s: dict) -> dict:
    doc = await db.qr_links.find_one({"id": link_id, "company_id": s["company_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="QR code not found")
    return doc


@qr_router.get("")
async def list_qr_links(s=Depends(_scope())):
    rows = await db.qr_links.find({"company_id": s["company_id"]}, {"_id": 0}).sort("created_at", -1).to_list(MAX_CODES)
    return {"items": [_out(r) for r in rows], "clara_hosts": sorted(_hosts())}


@qr_router.post("")
async def add_qr_link(data: QrLinkIn, s=Depends(_scope())):
    parts = parse_api_link(data.api_link)
    await SEC.enforce_limit(f"qr-add:{s['company_id']}", 30, 3600, "Too many QR codes added in a short time. Try again later.")
    if await db.qr_links.count_documents({"company_id": s["company_id"]}) >= MAX_CODES:
        raise HTTPException(status_code=400, detail=f"A workspace can follow up to {MAX_CODES} QR codes.")
    existing = await db.qr_links.find_one({"company_id": s["company_id"], "host": parts["host"], "code": parts["code"]}, {"_id": 0})
    stats = await _fetch(parts["host"], parts["code"], parts["token"])  # proves the token works
    qr = stats.get("qr") or {}
    if existing:
        await db.qr_links.update_one({"id": existing["id"]}, {"$set": {"token_enc": email_util.encrypt_secret(parts["token"])}})
        doc = existing
    else:
        doc = {"id": str(uuid.uuid4()), "company_id": s["company_id"], "user_id": s["user"]["id"],
               "host": parts["host"], "code": parts["code"], "token_enc": email_util.encrypt_secret(parts["token"]),
               "name": (data.name or "").strip()[:120] or qr.get("label") or qr.get("content_title") or parts["code"],
               "created_at": _now()}
        await db.qr_links.insert_one(dict(doc))
    _cache.pop((doc["id"], 90), None)
    await _stats(doc, 90)
    return _out(await db.qr_links.find_one({"id": doc["id"]}, {"_id": 0}))


@qr_router.put("/{link_id}")
async def rename_qr_link(link_id: str, data: QrRename, s=Depends(_scope())):
    await _owned(link_id, s)
    name = data.name.strip()[:120]
    if not name:
        raise HTTPException(status_code=400, detail="Give it a name.")
    await db.qr_links.update_one({"id": link_id}, {"$set": {"name": name}})
    return _out(await db.qr_links.find_one({"id": link_id}, {"_id": 0}))


@qr_router.delete("/{link_id}")
async def delete_qr_link(link_id: str, s=Depends(_scope())):
    await _owned(link_id, s)
    await db.qr_links.delete_one({"id": link_id})
    for k in [k for k in _cache if k[0] == link_id]:
        _cache.pop(k, None)
    return {"ok": True}


@qr_router.get("/{link_id}/stats")
async def qr_link_stats(link_id: str, days: int = Query(30, ge=1, le=365), refresh: bool = False, s=Depends(_scope())):
    doc = await _owned(link_id, s)
    try:
        data = await _stats(doc, days, fresh=refresh)
    except HTTPException as e:
        await db.qr_links.update_one({"id": link_id}, {"$set": {"sync_error": str(e.detail)}})
        raise
    return {"link": _out(await db.qr_links.find_one({"id": link_id}, {"_id": 0})), "days": days,
            "totals": data.get("totals"), "by_day": data.get("by_day") or [],
            **{k: (data.get(k) or [])[:50] for k in ("by_device", "by_os", "by_browser", "by_country", "by_city")},
            "recent_scans": (data.get("recent_scans") or [])[:50], "timezone": data.get("timezone")}


@qr_router.get("/overview")
async def qr_overview(days: int = Query(30, ge=1, le=365), s=Depends(_scope())):
    """All followed QR codes of the workspace together, for the overview charts."""
    docs = await db.qr_links.find({"company_id": s["company_id"]}, {"_id": 0}).to_list(MAX_CODES)

    async def one(d):
        try:
            return d, await _stats(d, days)
        except HTTPException as e:
            await db.qr_links.update_one({"id": d["id"]}, {"$set": {"sync_error": str(e.detail)}})
            return d, None

    results = await asyncio.gather(*(one(d) for d in docs[:50]))
    by_day, devices, countries, per_code = {}, {}, {}, []
    period_scans = period_unique = 0
    for d, data in results:
        if not data:
            continue
        code_scans = 0
        for r in data.get("by_day") or []:
            row = by_day.setdefault(r["date"], {"date": r["date"], "scans": 0, "unique": 0})
            row["scans"] += int(r.get("scans") or 0)
            row["unique"] += int(r.get("unique") or 0)
            code_scans += int(r.get("scans") or 0)
            period_unique += int(r.get("unique") or 0)
        period_scans += code_scans
        for src, dst in (("by_device", devices), ("by_country", countries)):
            for r in data.get(src) or []:
                dst[r["value"]] = dst.get(r["value"], 0) + int(r.get("scans") or 0)
        per_code.append({"id": d["id"], "name": d.get("name"), "scans": code_scans})
    fresh = [await db.qr_links.find_one({"id": d["id"]}, {"_id": 0}) for d in docs]
    return {
        "days": days,
        "codes": len(docs),
        "period_scans": period_scans, "period_unique": period_unique,
        "all_time_scans": sum(int((f or {}).get("scans") or 0) for f in fresh),
        "by_day": sorted(by_day.values(), key=lambda r: r["date"]),
        "by_device": [{"value": k, "scans": v} for k, v in sorted(devices.items(), key=lambda x: -x[1])],
        "by_country": [{"value": k, "scans": v} for k, v in sorted(countries.items(), key=lambda x: -x[1])][:12],
        "per_code": sorted(per_code, key=lambda r: -r["scans"]),
        "items": [_out(f) for f in fresh if f],
    }
