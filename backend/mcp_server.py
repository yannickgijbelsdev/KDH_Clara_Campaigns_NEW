"""MCP server for Clara Campaigns, the same model as Clara's own connector.

Each person creates a personal connector in Account & Security. AI apps
(Claude, ChatGPT, Claude Code, …) connect to `/api/mcp` with
`Authorization: Bearer <token>`; apps that can only take a URL use
`/api/mcp/c/<token>` (the token is masked in the access log).

Protection:
- a connector acts as its owner and never gets more than the owner's own rights;
- every connector has its own rights (read, contacts, drafts, edit, send, delete),
  chosen by the owner, and can be limited to some workspaces;
- tokens are stored as a hash, expire after 30, 90 or 365 days and can be
  switched off at any moment;
- every tool call is logged for the owner and rate-limited per connector.

Tools call the same route functions as the web app, so licences, send
quotas, SMTP checks and workspace boundaries are enforced in one place.

Transport: MCP Streamable HTTP, JSON responses only (no server-initiated stream).
"""
import hashlib
import html as html_lib
import json
import logging
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

import auth as A
import security as SEC
import roles as R
from db import db

log = logging.getLogger("clara.mcp")

mcp_router = APIRouter(prefix="/mcp", tags=["MCP"])

SERVER_INFO = {"name": "clara-campaigns", "title": "Clara Campaigns", "version": "1.0.0"}
PROTOCOL_VERSIONS = ("2025-06-18", "2025-03-26", "2024-11-05")
TOKEN_PREFIX = "cmp_"
MAX_TOKENS_PER_USER = 10
TOKEN_DAYS = (30, 90, 365)
DEFAULT_TOKEN_DAYS = 90
ACTIVE_SECONDS = 120
ACTIVITY_KEEP = 500
CALLS_PER_WINDOW = 300          # per connector
CALL_WINDOW_SECONDS = 600

INSTRUCTIONS = (
    "Clara Campaigns writes and sends email newsletters. Call list_workspaces first; "
    "other tools take a workspace id or name from that list. create_draft saves a new "
    "newsletter as a draft that the user finishes and sends in Clara Campaigns. "
    "send_campaign and schedule_campaign email real people: only use them when the user "
    "explicitly asks to send, and tell them how many recipients it reaches first "
    "(get_audience). Contact details are only available when the user allowed it."
)

# What a connector may do. Each person picks these per connector; their own
# access to a workspace still applies on top.
SCOPES = {
    "read": "See workspaces, campaigns and statistics",
    "contacts": "See contacts (names and email addresses)",
    "drafts": "Save new newsletters as drafts",
    "edit": "Change existing newsletters",
    "send": "Send test emails, send and schedule newsletters",
    "delete": "Delete newsletters",
}
DEFAULT_SCOPES = ["read", "drafts"]  # only for connectors made before rights had to be chosen

# What each role allows comes from roles.py, the same table the web app uses.
# A connector can never do more than its owner's role in that workspace.
ROLE_SCOPES = {role: [x for x in SCOPES if x in rights] for role, rights in R.ROLE_RIGHTS.items()}
ROLE_LABELS = R.ROLE_LABELS
workspace_role = R.workspace_role


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _clean_scopes(scopes) -> list:
    if scopes is None:
        return list(DEFAULT_SCOPES)
    wanted = set(scopes)
    out = [s for s in SCOPES if s in wanted]
    return out if "read" in out else ["read", *out]  # reading is needed for everything else


def token_scopes(doc: dict) -> list:
    return _clean_scopes(doc.get("scopes"))


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _base() -> str:
    import server as S
    return S._public_base().rstrip("/")


class ToolError(Exception):
    pass


# ── Workspaces the person can reach ─────────────────────────────────

async def _workspaces_for(user: dict, limit_ids: Optional[list] = None) -> list:
    """Same rule as the web app: admins see every workspace, others the ones
    they own or are a member of. Narrowed to the connector's workspaces."""
    q = {} if user.get("role") == "admin" else {"$or": [{"owner_id": user["id"]}, {"member_ids": user["id"]}]}
    rows = await db.companies.find(q).sort("created_at", 1).to_list(2000)
    if limit_ids:
        rows = [r for r in rows if str(r["_id"]) in set(limit_ids)]
    return rows


async def _clean_workspaces(user: dict, ids) -> list:
    if not ids:
        return []
    mine = {str(r["_id"]) for r in await _workspaces_for(user)}
    return [x for x in dict.fromkeys(ids) if isinstance(x, str) and x in mine]


async def _scope_for(user: dict, ref: str) -> dict:
    """The `s` dict the route functions expect, for a workspace the connector may use."""
    ref = (ref or "").strip()
    if not ref:
        raise ToolError("Pass a workspace id or name. Call list_workspaces to see them.")
    for c in await _workspaces_for(user, user.get("_mcp_workspaces")):
        if ref == str(c["_id"]) or ref.lower() == (c.get("name") or "").strip().lower():
            role = workspace_role(user, c)
            need = user.get("_mcp_need")
            if need and need not in ROLE_SCOPES[role]:
                raise ToolError(f"Your role in {c.get('name')} is {ROLE_LABELS[role]}, which doesn't allow this "
                                f"({SCOPES[need].lower()}). A workspace owner or Clara Campaigns admin can change your role.")
            return {"user": user, "company_id": str(c["_id"]), "company": c, "role": role}
    raise ToolError(f"No workspace '{ref}' that this connector may use. Call list_workspaces to see them.")


async def _call(fn, *args, **kwargs):
    """Run a route function; its HTTP errors become readable tool errors."""
    try:
        return await fn(*args, **kwargs)
    except HTTPException as e:
        raise ToolError(str(e.detail))


# ── Building newsletters (same blocks and HTML as the Builder) ──────

def _esc(t) -> str:
    return html_lib.escape(str(t or ""), quote=True)


def _url(u: str, what: str) -> str:
    if not u:
        return ""
    safe = SEC.safe_http_url(u)
    if not safe:
        raise ToolError(f"The {what} must be an http(s) link.")
    return safe


def _color(v, fallback):
    import server as S
    return S._safe_color(v, fallback)


def render_block(b: dict) -> str:
    """Python twin of renderBlock() in frontend/src/lib/emailHtml.js."""
    p = b.get("props") or {}
    t = b.get("type")
    if t == "logo":
        align, w = _esc(p.get("align") or "center"), int(p.get("width") or 140)
        src = _esc(p.get("src") or "https://placehold.co/140x50/EEF2FF/4F46E5?text=LOGO")
        img = f'<img src="{src}" alt="{_esc(p.get("alt") or "Logo")}" width="{w}" style="max-width:{w}px;height:auto;display:inline-block;border:0;" />'
        if p.get("link"):
            img = f'<a href="{_esc(p["link"])}">{img}</a>'
        return f'<tr><td style="padding:20px 24px;text-align:{align};">{img}</td></tr>'
    if t == "title":
        level = p.get("level") or "h1"
        size = 30 if level == "h1" else 24 if level == "h2" else 19
        return (f'<tr><td style="padding:14px 24px;"><div style="font-family:\'Segoe UI\',Arial,sans-serif;font-size:{size}px;'
                f'line-height:1.25;font-weight:700;color:{_color(p.get("color"), "#0F172A")};text-align:{_esc(p.get("align") or "left")};">'
                f'{_esc(p.get("text") or "Title")}</div></td></tr>')
    if t == "text":
        raw = p.get("text") or ""
        if re.search(r"<[a-z][\s\S]*>", raw, re.I):
            body = re.sub(r"<p(\s[^>]*)?>", '<p style="margin:0 0 16px;">', raw, flags=re.I)
        else:
            body = _esc(raw).replace("\n", "<br/>")
        return (f'<tr><td style="padding:8px 24px;"><div style="font-family:\'Segoe UI\',Arial,sans-serif;font-size:15px;line-height:1.7;'
                f'color:{_color(p.get("color"), "#334155")};text-align:{_esc(p.get("align") or "left")};">{body}</div></td></tr>')
    if t == "image":
        w = int(p.get("width") or 552)
        src = _esc(p.get("src") or "https://placehold.co/600x260/F1F5F9/94A3B8?text=Image")
        img = f'<img src="{src}" alt="{_esc(p.get("alt"))}" width="{w}" style="max-width:100%;height:auto;display:block;border-radius:8px;border:0;" />'
        if p.get("link"):
            img = f'<a href="{_esc(p["link"])}">{img}</a>'
        return f'<tr><td style="padding:12px 24px;text-align:{_esc(p.get("align") or "center")};">{img}</td></tr>'
    if t == "button":
        radius = p.get("radius") if p.get("radius") is not None else 8
        return (f'<tr><td style="padding:16px 24px;text-align:{_esc(p.get("align") or "center")};"><a href="{_esc(p.get("link") or "#")}" '
                f'style="background:{_color(p.get("bg"), "#4F46E5")};color:{_color(p.get("color"), "#ffffff")};text-decoration:none;padding:13px 30px;'
                f'border-radius:{int(radius)}px;font-family:\'Segoe UI\',Arial,sans-serif;font-size:15px;font-weight:600;display:inline-block;">'
                f'{_esc(p.get("text") or "Click here")}</a></td></tr>')
    if t == "divider":
        return f'<tr><td style="padding:8px 24px;"><div style="border-top:1px solid {_color(p.get("color"), "#E2E8F0")};margin:6px 0;"></div></td></tr>'
    if t == "spacer":
        h = int(p.get("height") or 24)
        return f'<tr><td style="height:{h}px;line-height:{h}px;">&nbsp;</td></tr>'
    return ""  # social and unknown blocks: left to the Builder, which re-renders on save


STYLE_DEFAULTS = {"bg": "#F1F5F9", "card": "#ffffff", "font": "system", "radius": 14}  # emailHtml.js STYLE_DEFAULTS


def generate_html(blocks: list, bg: str = "#F1F5F9", preheader: str = "") -> str:
    rows = "".join(render_block(b) for b in blocks or [])
    pre = (f'<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:{bg};opacity:0;">'
           f'{_esc(preheader)}{"&#847;&zwnj;&nbsp;" * 40}</div>\n') if preheader else ""
    return ('<!DOCTYPE html>\n<html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>\n'
            f'<body style="margin:0;padding:0;background:{bg};">\n'
            f'{pre}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{bg};padding:24px 0;">\n'
            '<tr><td align="center">\n'
            '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:#ffffff;'
            'border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">\n'
            f'{rows}\n</table>\n</td></tr>\n</table>\n</body></html>')


def _paragraphs(text: str) -> str:
    """Plain text with blank lines between paragraphs → safe <p> markup."""
    parts = [p.strip() for p in re.split(r"\n\s*\n", text or "") if p.strip()]
    return "".join(f"<p>{_esc(p).replace(chr(10), '<br/>')}</p>" for p in parts)


def _blocks_for(company: dict, args: dict) -> list:
    brand = _color(company.get("brand_primary"), "#7380b6")
    accent = _color(company.get("brand_accent"), "#0F172A")
    nid = lambda: uuid.uuid4().hex[:10]  # noqa: E731
    blocks = []
    if company.get("logo_url"):
        blocks.append({"id": nid(), "type": "logo", "props": {
            "src": f'{company["logo_url"]}?v={company.get("logo_version", 0)}', "alt": company.get("name") or "Logo",
            "width": 140, "align": "center", "link": SEC.safe_http_url(company.get("website") or "")}})
    if args.get("title"):
        blocks.append({"id": nid(), "type": "title", "props": {"text": str(args["title"])[:300], "level": "h1", "align": "left", "color": accent}})
    image = _url(args.get("image_url"), "image link")
    if image:
        blocks.append({"id": nid(), "type": "image", "props": {"src": image, "alt": str(args.get("image_alt") or "")[:200],
                                                                "width": 552, "align": "center", "link": ""}})
    if args.get("body"):
        blocks.append({"id": nid(), "type": "text", "props": {"text": _paragraphs(str(args["body"])[:20000]), "align": "left", "color": "#334155"}})
    button_url = _url(args.get("button_url"), "button link")
    if button_url:
        blocks.append({"id": nid(), "type": "button", "props": {"text": str(args.get("button_text") or "Read more")[:80], "link": button_url,
                                                                 "bg": brand, "color": "#ffffff", "radius": 8, "align": "center"}})
    return blocks


def _text_of(html: str, limit: int = 4000) -> str:
    out = re.sub(r"(?is)<(script|style|head)[^>]*>.*?</\1>", "", html or "")
    out = re.sub(r"<(br|/p|/h\d|/li|/tr|/div)\s*/?>", "\n", out, flags=re.I)
    out = html_lib.unescape(re.sub(r"<[^>]+>", "", out))
    out = re.sub(r"[ \t]+", " ", out)
    out = re.sub(r"\n\s*\n+", "\n\n", out).strip()
    return out[:limit] + "…" if len(out) > limit else out


def _campaign_brief(c: dict) -> dict:
    out = {"id": c.get("id"), "name": c.get("name"), "subject": c.get("subject"), "status": c.get("status"),
           "updated_at": c.get("updated_at"), "sent_at": c.get("sent_at"), "scheduled_at": c.get("scheduled_at")}
    if c.get("stats"):
        out["stats"] = c["stats"]
    return {k: v for k, v in out.items() if v is not None}


# ── Tools ────────────────────────────────────────────────────────────

WS = {"type": "string", "description": "Workspace id or name from list_workspaces"}
CID = {"type": "string", "description": "Campaign id (from list_campaigns or create_draft)"}


async def tool_list_workspaces(user, args):
    out = []
    for c in await _workspaces_for(user, user.get("_mcp_workspaces")):
        cid = str(c["_id"])
        role = workspace_role(user, c)
        out.append({"id": cid, "name": c.get("name"), "your_role": ROLE_LABELS[role],
                    "this_connector_may": [SCOPES[x] for x in (args.get("_scopes") or []) if x in ROLE_SCOPES[role]],
                    "campaigns": await db.campaigns.count_documents({"company_id": cid}),
                    "subscribed_contacts": await db.contacts.count_documents({"company_id": cid, "status": {"$nin": ["unsubscribed", "pending"]}})})
    return out


async def tool_list_campaigns(user, args):
    import server as S
    s = await _scope_for(user, args.get("workspace"))
    rows = await _call(S.list_campaigns, s=s)
    status = (args.get("status") or "").strip().lower()
    q = (args.get("query") or "").strip().lower()
    rows = [r for r in rows if (not status or r.get("status") == status)
            and (not q or q in f'{r.get("name", "")} {r.get("subject", "")}'.lower())]
    return [_campaign_brief(r) for r in rows[: max(1, min(int(args.get("limit") or 25), 100))]]


async def tool_get_campaign(user, args):
    import server as S
    s = await _scope_for(user, args.get("workspace"))
    c = await _call(S.get_campaign, str(args.get("id") or ""), s=s)
    return {**_campaign_brief(c), "preheader": c.get("preheader"), "text": _text_of(c.get("html", "")),
            "blocks": [{"type": b.get("type"), "text": (b.get("props") or {}).get("text")} for b in c.get("blocks") or []]}


async def tool_get_campaign_stats(user, args):
    import server as S
    s = await _scope_for(user, args.get("workspace"))
    st = await _call(S.campaign_stats, str(args.get("id") or ""), s=s)
    out = {"campaign": st["campaign"], "totals": st["totals"], "top_links": st["top_links"][:20]}
    if "contacts" in (args.get("_scopes") or []) and "contacts" in ROLE_SCOPES[s["role"]]:
        out["recipients"] = st["recipients"][:500]
    else:
        out["recipients"] = f'{len(st["recipients"])} recipients (names and addresses need the Contacts right on this connector and in this workspace)'
    return out


async def tool_get_audience(user, args):
    import server as S
    s = await _scope_for(user, args.get("workspace"))
    cats = await _call(S.list_categories, s=s)
    total = await db.contacts.count_documents({"company_id": s["company_id"], "status": {"$nin": ["unsubscribed", "pending"]}})
    return {"subscribed_contacts": total,
            "unsubscribed": await db.contacts.count_documents({"company_id": s["company_id"], "status": "unsubscribed"}),
            "categories": [{"id": c.get("id"), "name": c.get("name"), "contacts": c.get("contacts")} for c in cats]}


async def tool_search_contacts(user, args):
    s = await _scope_for(user, args.get("workspace"))
    q = {"company_id": s["company_id"]}
    text = (args.get("query") or "").strip()
    if text:
        rx = {"$regex": re.escape(text[:100]), "$options": "i"}
        q["$or"] = [{"email": rx}, {"first_name": rx}, {"last_name": rx}, {"company": rx}]
    if args.get("status"):
        q["status"] = str(args["status"])
    rows = await db.contacts.find(q).sort("created_at", -1).to_list(max(1, min(int(args.get("limit") or 25), 200)))
    return [{"id": str(r["_id"]), "email": r.get("email"), "first_name": r.get("first_name"), "last_name": r.get("last_name"),
             "company": r.get("company"), "status": r.get("status"), "categories": r.get("categories") or []} for r in rows]


async def tool_create_draft(user, args):
    import server as S
    from models import CampaignInput
    s = await _scope_for(user, args.get("workspace"))
    name = str(args.get("name") or args.get("subject") or args.get("title") or "").strip()
    if not name:
        raise ToolError("Give the newsletter a name (or a subject).")
    if not (args.get("body") or args.get("title")):
        raise ToolError("Give at least a title or body text.")
    blocks = _blocks_for(s["company"], args)
    data = CampaignInput(name=name[:200], subject=str(args.get("subject") or "")[:300],
                         preheader=str(args.get("preheader") or "")[:500], blocks=blocks,
                         html=generate_html(blocks, preheader=str(args.get("preheader") or "")[:500]))
    c = await _call(S.create_campaign, data, s=s)
    return {"id": c["id"], "name": c["name"], "status": c["status"],
            "edit_url": f"{_base()}/campaigns/{c['id']}",
            "note": "Saved as a draft. The user can finish and send it in Clara Campaigns."}


async def tool_update_campaign(user, args):
    import server as S
    from models import CampaignInput
    s = await _scope_for(user, args.get("workspace"))
    c = await _call(S.get_campaign, str(args.get("id") or ""), s=s)
    if c.get("status") in ("sent", "sending"):
        raise ToolError("This newsletter was already sent; it can't be changed. Create a new draft instead.")
    blocks = [dict(b, props=dict(b.get("props") or {})) for b in c.get("blocks") or []]
    if args.get("title") is not None:
        t = next((b for b in blocks if b.get("type") == "title"), None)
        if t:
            t["props"]["text"] = str(args["title"])[:300]
        else:
            blocks.insert(1 if blocks and blocks[0].get("type") == "logo" else 0,
                          {"id": uuid.uuid4().hex[:10], "type": "title", "props": {"text": str(args["title"])[:300], "level": "h1"}})
    if args.get("body") is not None:
        t = next((b for b in blocks if b.get("type") == "text"), None)
        if t:
            t["props"]["text"] = _paragraphs(str(args["body"])[:20000])
        else:
            blocks.append({"id": uuid.uuid4().hex[:10], "type": "text", "props": {"text": _paragraphs(str(args["body"])[:20000])}})
    changed_content = args.get("title") is not None or args.get("body") is not None
    simple = {"logo", "title", "text", "image", "button", "divider", "spacer"}
    styled = ("padTop", "padBottom", "blockBg", "hideMobile", "size", "caption", "full", "thickness", "dashed", "fx")
    if changed_content and (
        any(b.get("type") not in simple for b in blocks)
        or any(k in (b.get("props") or {}) for b in blocks for k in styled if (b.get("props") or {}).get(k) not in (None, "", False))
        or any(v is not None and str(v).lower() != str(STYLE_DEFAULTS.get(k)).lower() for k, v in (c.get("style") or {}).items())
    ):
        raise ToolError("This newsletter uses Builder features (like social links, videos, columns or custom styling) that only the "
                        "Builder can render. Change its text in Clara Campaigns.")
    if changed_content and not c.get("blocks"):
        raise ToolError("This newsletter was written in HTML mode. Change its content in Clara Campaigns.")
    data = CampaignInput(
        name=str(args.get("name") or c.get("name"))[:200],
        subject=str(args.get("subject") if args.get("subject") is not None else c.get("subject") or "")[:300],
        preheader=str(args.get("preheader") if args.get("preheader") is not None else c.get("preheader") or "")[:500],
        blocks=blocks, style=c.get("style") or {},
        html=generate_html(blocks, preheader=str(args.get("preheader") if args.get("preheader") is not None else c.get("preheader") or "")[:500])
        if changed_content else c.get("html", ""))
    out = await _call(S.update_campaign, c["id"], data, s=s)
    return {**_campaign_brief(out), "note": "Saved."}


async def tool_send_test(user, args):
    import server as S
    s = await _scope_for(user, args.get("workspace"))
    res = await _call(S.send_test_campaign, str(args.get("id") or ""), s=s)
    return {"ok": True, "sent_to": res.get("sent_to")}


def _ids(v) -> Optional[List[str]]:
    if not v:
        return None
    if isinstance(v, str):
        v = [v]
    return [str(x) for x in v][:200]


async def tool_send_campaign(user, args):
    import server as S
    from models import SendInput
    s = await _scope_for(user, args.get("workspace"))
    if args.get("confirm") is not True:
        raise ToolError("Sending emails real people and can't be undone. Ask the user to confirm, then call again with confirm: true.")
    res = await _call(S.send_campaign, str(args.get("id") or ""), SendInput(category_ids=_ids(args.get("category_ids"))), s=s)
    return {"ok": True, "recipients": res.get("recipients"), "mode": res.get("mode")}


async def tool_schedule_campaign(user, args):
    import server as S
    from models import ScheduleInput
    s = await _scope_for(user, args.get("workspace"))
    res = await _call(S.schedule_campaign, str(args.get("id") or ""),
                      ScheduleInput(scheduled_at=str(args.get("at") or "")[:40], category_ids=_ids(args.get("category_ids"))), s=s)
    return {"ok": True, "scheduled_at": res.get("scheduled_at")}


async def tool_cancel_schedule(user, args):
    import server as S
    s = await _scope_for(user, args.get("workspace"))
    await _call(S.get_campaign, str(args.get("id") or ""), s=s)
    await _call(S.unschedule_campaign, str(args.get("id") or ""), s=s)
    return {"ok": True, "status": "draft"}


async def tool_delete_campaign(user, args):
    import server as S
    s = await _scope_for(user, args.get("workspace"))
    c = await _call(S.get_campaign, str(args.get("id") or ""), s=s)
    if c.get("status") == "sending":
        raise ToolError("This newsletter is being sent right now. Try again when it's done.")
    await _call(S.delete_campaign, c["id"], s=s)
    return {"ok": True, "deleted": c.get("name")}


async def tool_list_qr_codes(user, args):
    s = await _scope_for(user, args.get("workspace"))
    rows = await db.qr_links.find({"company_id": s["company_id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return [{k: r.get(k) for k in ("id", "name", "code", "target_url", "content_title", "scans", "unique_scans", "last_scan_at")} for r in rows]


async def tool_get_qr_stats(user, args):
    import qr_tracking as Q
    s = await _scope_for(user, args.get("workspace"))
    days = max(1, min(int(args.get("days") or 30), 365))
    out = await _call(Q.qr_link_stats, str(args.get("id") or ""), days=days, refresh=False, s=s)
    out.pop("recent_scans", None)
    return out


TOOLS = {
    "list_workspaces": {"fn": tool_list_workspaces, "scope": "read", "readOnly": True,
                        "description": "List the workspaces (companies) this connector can use, with campaign and subscriber counts.",
                        "inputSchema": {"type": "object", "properties": {}}},
    "list_campaigns": {"fn": tool_list_campaigns, "scope": "read", "readOnly": True,
                       "description": "List newsletters in a workspace, newest first, with sent/opened/clicked counts.",
                       "inputSchema": {"type": "object", "properties": {
                           "workspace": WS, "status": {"type": "string", "enum": ["draft", "scheduled", "sending", "sent", "failed"]},
                           "query": {"type": "string", "description": "Text in the name or subject"},
                           "limit": {"type": "integer", "minimum": 1, "maximum": 100}}, "required": ["workspace"]}},
    "get_campaign": {"fn": tool_get_campaign, "scope": "read", "readOnly": True,
                     "description": "Read one newsletter: subject, preheader, status and its text.",
                     "inputSchema": {"type": "object", "properties": {"workspace": WS, "id": CID}, "required": ["workspace", "id"]}},
    "get_campaign_stats": {"fn": tool_get_campaign_stats, "scope": "read", "readOnly": True,
                           "description": "Delivery, open and click figures of a sent newsletter, and the most clicked links.",
                           "inputSchema": {"type": "object", "properties": {"workspace": WS, "id": CID}, "required": ["workspace", "id"]}},
    "get_audience": {"fn": tool_get_audience, "scope": "read", "readOnly": True,
                     "description": "How many subscribed contacts a workspace has, and its categories (tags) with their sizes.",
                     "inputSchema": {"type": "object", "properties": {"workspace": WS}, "required": ["workspace"]}},
    "list_qr_codes": {"fn": tool_list_qr_codes, "scope": "read", "readOnly": True,
                      "description": "List the QR codes from Clara that this workspace follows, with their scan counts.",
                      "inputSchema": {"type": "object", "properties": {"workspace": WS}, "required": ["workspace"]}},
    "get_qr_stats": {"fn": tool_get_qr_stats, "scope": "read", "readOnly": True,
                     "description": "Scans of one QR code per day, device, operating system, browser, country and city.",
                     "inputSchema": {"type": "object", "properties": {
                         "workspace": WS, "id": {"type": "string", "description": "QR id from list_qr_codes"},
                         "days": {"type": "integer", "minimum": 1, "maximum": 365}}, "required": ["workspace", "id"]}},
    "search_contacts": {"fn": tool_search_contacts, "scope": "contacts", "readOnly": True,
                        "description": "Find contacts by name, email or company. Returns personal data; only use it when the user asks.",
                        "inputSchema": {"type": "object", "properties": {
                            "workspace": WS, "query": {"type": "string"},
                            "status": {"type": "string", "enum": ["subscribed", "unsubscribed", "pending"]},
                            "limit": {"type": "integer", "minimum": 1, "maximum": 200}}, "required": ["workspace"]}},
    "create_draft": {"fn": tool_create_draft, "scope": "drafts", "readOnly": False,
                     "description": "Save a new newsletter as a draft, built from the workspace's branding (logo, colours). "
                                    "Body is plain text; separate paragraphs with a blank line. Never sends anything.",
                     "inputSchema": {"type": "object", "properties": {
                         "workspace": WS, "name": {"type": "string", "description": "Internal name"},
                         "subject": {"type": "string"}, "preheader": {"type": "string", "description": "Preview line in the inbox"},
                         "title": {"type": "string"}, "body": {"type": "string"},
                         "image_url": {"type": "string", "description": "https link to an image to show under the title"},
                         "image_alt": {"type": "string"},
                         "button_text": {"type": "string"}, "button_url": {"type": "string", "description": "https link for the button"}},
                         "required": ["workspace", "subject"]}},
    "update_campaign": {"fn": tool_update_campaign, "scope": "edit", "readOnly": False,
                        "description": "Change a newsletter that wasn't sent yet: name, subject, preheader, title or body text.",
                        "inputSchema": {"type": "object", "properties": {
                            "workspace": WS, "id": CID, "name": {"type": "string"}, "subject": {"type": "string"},
                            "preheader": {"type": "string"}, "title": {"type": "string"}, "body": {"type": "string"}},
                            "required": ["workspace", "id"]}},
    "send_test": {"fn": tool_send_test, "scope": "send", "readOnly": False,
                  "description": "Send a test of a newsletter to the user's own email address.",
                  "inputSchema": {"type": "object", "properties": {"workspace": WS, "id": CID}, "required": ["workspace", "id"]}},
    "send_campaign": {"fn": tool_send_campaign, "scope": "send", "readOnly": False, "destructive": True, "openWorld": True,
                      "description": "Send a newsletter now to all subscribed contacts, or only to some categories. Emails real people and "
                                     "can't be undone: only when the user explicitly asks, and with confirm: true.",
                      "inputSchema": {"type": "object", "properties": {
                          "workspace": WS, "id": CID,
                          "category_ids": {"type": "array", "items": {"type": "string"}, "description": "Only these categories (from get_audience)"},
                          "confirm": {"type": "boolean", "description": "true once the user confirmed sending"}},
                          "required": ["workspace", "id", "confirm"]}},
    "schedule_campaign": {"fn": tool_schedule_campaign, "scope": "send", "readOnly": False, "openWorld": True,
                          "description": "Schedule a newsletter for later. 'at' is an ISO date and time with time zone, "
                                         "e.g. 2026-12-15T09:00:00+01:00. Only when the user asks.",
                          "inputSchema": {"type": "object", "properties": {
                              "workspace": WS, "id": CID, "at": {"type": "string"},
                              "category_ids": {"type": "array", "items": {"type": "string"}}}, "required": ["workspace", "id", "at"]}},
    "cancel_schedule": {"fn": tool_cancel_schedule, "scope": "send", "readOnly": False,
                        "description": "Cancel a scheduled send; the newsletter becomes a draft again.",
                        "inputSchema": {"type": "object", "properties": {"workspace": WS, "id": CID}, "required": ["workspace", "id"]}},
    "delete_campaign": {"fn": tool_delete_campaign, "scope": "delete", "readOnly": False, "destructive": True,
                        "description": "Delete a newsletter and its statistics. Can't be undone.",
                        "inputSchema": {"type": "object", "properties": {"workspace": WS, "id": CID}, "required": ["workspace", "id"]}},
}


def _tool_list(scopes=None) -> list:
    return [{"name": name, "description": t["description"], "inputSchema": t["inputSchema"],
             "annotations": {"readOnlyHint": t["readOnly"], "destructiveHint": bool(t.get("destructive")),
                             "openWorldHint": bool(t.get("openWorld"))}}
            for name, t in TOOLS.items() if scopes is None or t["scope"] in scopes]


# ── Connectors (personal tokens) ─────────────────────────────────────

class TokenCreate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=60)
    days: Optional[int] = None
    scopes: Optional[List[str]] = Field(default=None, max_length=10)
    workspaces: Optional[List[str]] = Field(default=None, max_length=200)


class TokenUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=60)
    scopes: Optional[List[str]] = Field(default=None, max_length=10)
    workspaces: Optional[List[str]] = Field(default=None, max_length=200)


def _token_out(t: dict) -> dict:
    t = {k: v for k, v in t.items() if k not in ("_id", "token_hash")}
    t["scopes"] = token_scopes(t)
    t["workspaces"] = t.get("workspaces") or []
    return t


@mcp_router.get("/tokens")
async def list_tokens(user=Depends(A.get_current_user)):
    rows = await db.mcp_tokens.find({"user_id": user["id"]}).sort("created_at", -1).to_list(MAX_TOKENS_PER_USER)
    return {"tokens": [_token_out(t) for t in rows], "endpoint": f"{_base()}/api/mcp",
            "scopes": [{"id": k, "label": v} for k, v in SCOPES.items()]}


@mcp_router.post("/tokens")
async def create_token(data: TokenCreate, user=Depends(A.get_current_user)):
    await SEC.enforce_limit(f"mcp-token:{user['id']}", 20, 3600, "Too many connectors made in a short time. Try again later.")
    if await db.mcp_tokens.count_documents({"user_id": user["id"]}) >= MAX_TOKENS_PER_USER:
        raise HTTPException(status_code=400, detail="You already have 10 connectors. Remove one first.")
    if not data.scopes or not [x for x in data.scopes if x in SCOPES]:
        raise HTTPException(status_code=400, detail="Choose what this AI app may do before you create the connector.")
    days = data.days if data.days in TOKEN_DAYS else DEFAULT_TOKEN_DAYS
    now = _now()
    token = TOKEN_PREFIX + secrets.token_urlsafe(32)
    doc = {"id": str(uuid.uuid4()), "user_id": user["id"], "name": (data.name or "").strip()[:60] or "AI connector",
           "token_hash": _hash(token), "hint": token[-4:], "created_at": now.isoformat(),
           "expires_at": (now + timedelta(days=days)).isoformat(), "last_used_at": None,
           "scopes": _clean_scopes(data.scopes), "workspaces": await _clean_workspaces(user, data.workspaces)}
    await db.mcp_tokens.insert_one(dict(doc))
    base = _base()
    # The token is only ever shown here; Clara Campaigns stores a hash.
    return {**_token_out(doc), "token": token, "url": f"{base}/api/mcp/c/{token}", "endpoint": f"{base}/api/mcp"}


@mcp_router.put("/tokens/{token_id}")
async def update_token(token_id: str, data: TokenUpdate, user=Depends(A.get_current_user)):
    doc = await db.mcp_tokens.find_one({"id": token_id, "user_id": user["id"]})
    if not doc:
        raise HTTPException(status_code=404, detail="Connector not found")
    upd = {}
    if data.scopes is not None:
        if not [x for x in data.scopes if x in SCOPES]:
            raise HTTPException(status_code=400, detail="Choose at least one right, or remove the connector.")
        upd["scopes"] = _clean_scopes(data.scopes)
    if data.workspaces is not None:
        upd["workspaces"] = await _clean_workspaces(user, data.workspaces)
    if data.name is not None and data.name.strip():
        upd["name"] = data.name.strip()[:60]
    if upd:
        upd["updated_at"] = _now().isoformat()
        await db.mcp_tokens.update_one({"id": token_id}, {"$set": upd})
    doc.update(upd)
    return _token_out(doc)


@mcp_router.delete("/tokens/{token_id}")
async def delete_token(token_id: str, user=Depends(A.get_current_user)):
    res = await db.mcp_tokens.delete_one({"id": token_id, "user_id": user["id"]})
    if not res.deleted_count:
        raise HTTPException(status_code=404, detail="Connector not found")
    return {"ok": True}


@mcp_router.get("/workspaces")
async def connector_workspaces(user=Depends(A.get_current_user)):
    """The workspaces a connector could be limited to (what you can reach yourself)."""
    out = []
    for c in await _workspaces_for(user):
        role = workspace_role(user, c)
        out.append({"id": str(c["_id"]), "name": c.get("name"), "role": role, "role_label": ROLE_LABELS[role], "allows": ROLE_SCOPES[role]})
    return {"workspaces": out}


@mcp_router.get("/status")
async def mcp_status(user=Depends(A.get_current_user)):
    """For the chat bubble: is a connector set up, which apps use it, is one busy right now."""
    now = _now()
    tokens = await db.mcp_tokens.find({"user_id": user["id"]}).to_list(MAX_TOKENS_PER_USER)
    live = [t for t in tokens if t.get("expires_at", "") > now.isoformat()]
    recent = await db.mcp_activity.find({"user_id": user["id"]}, {"_id": 0}).sort("at", -1).to_list(8)
    since = (now - timedelta(seconds=ACTIVE_SECONDS)).isoformat()
    active = [r for r in recent if r["at"] >= since]
    return {
        "enabled": bool(live),
        "clients": sorted({t.get("client") for t in live if t.get("client")}),
        "connectors": [{"id": t["id"], "name": t.get("name"), "client": t.get("client"),
                        "last_used_at": t.get("last_used_at"), "expires_at": t.get("expires_at")} for t in live],
        "active": bool(active),
        "active_client": active[0]["client"] if active else None,
        "recent": recent,
    }


@mcp_router.get("/activity")
async def mcp_activity(limit: int = 200, user=Depends(A.get_current_user)):
    limit = max(1, min(limit, ACTIVITY_KEEP))
    return {"items": await db.mcp_activity.find({"user_id": user["id"]}, {"_id": 0}).sort("at", -1).to_list(limit)}


async def _agent_of_noxdock(token: str):
    """A Noxdock agent, on the account of the colleague it works for: everything that colleague may do, and nothing more."""
    import noxdock as NX
    email = NX.read_agent(token)
    user = await db.users.find_one({"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}, "noxdock_linked": True}) if email else None
    if not user or user.get("is_blocked") or user.get("disabled"):
        return None
    user["id"] = str(user.pop("_id"))
    for k in ("password_hash", "totp_secret", "backup_codes", "mfa_pending_secret", "totp_last_step"):
        user.pop(k, None)
    return {"id": f"noxdock:{user['id']}", "name": "Noxdock agents", "client": "Noxdock", "scopes": list(SCOPES), "workspaces": []}, user


async def _token_and_user(token: str):
    if token and token.startswith("nox_"):
        return await _agent_of_noxdock(token)
    if not token or not token.startswith(TOKEN_PREFIX) or len(token) > 120:
        return None
    doc = await db.mcp_tokens.find_one({"token_hash": _hash(token)})
    if not doc or doc.get("expires_at", "") <= _now().isoformat():
        return None
    if not ObjectId.is_valid(doc.get("user_id", "")):
        return None
    user = await db.users.find_one({"_id": ObjectId(doc["user_id"])})
    if not user or user.get("is_blocked") or user.get("disabled"):
        return None
    # An AI connector can't be on the VPN. One of a platform admin works while a Noxdock colleague stands behind the
    # account; making one takes a session from Noxdock.
    import noxdock as NX
    if NX.is_staff(user) and not user.get("noxdock_linked") and await NX.closed():
        return None
    user["id"] = str(user.pop("_id"))
    for k in ("password_hash", "totp_secret", "backup_codes", "mfa_pending_secret", "totp_last_step"):
        user.pop(k, None)
    await db.mcp_tokens.update_one({"id": doc["id"]}, {"$set": {"last_used_at": _now().isoformat()}})
    return doc, user


# ── JSON-RPC ─────────────────────────────────────────────────────────

def _error(id_, code: int, message: str) -> dict:
    return {"jsonrpc": "2.0", "id": id_, "error": {"code": code, "message": message}}


def client_label(name: str = "", agent: str = "") -> str:
    text = f"{name} {agent}".lower()
    if "claude" in text or "anthropic" in text:
        return "Claude"
    if "openai" in text or "chatgpt" in text:
        return "ChatGPT"
    return (name or "").strip()[:40] or "AI app"


def _summary(tool: str, args: dict, ws_name: str = "") -> str:
    a = args or {}
    where = f" in {ws_name}" if ws_name else ""
    return {
        "list_workspaces": "Listed your workspaces",
        "list_campaigns": f"Listed newsletters{where}" + (f" ({a['status']})" if a.get("status") else ""),
        "get_campaign": f"Read a newsletter{where}",
        "get_campaign_stats": f"Looked at the results of a newsletter{where}",
        "get_audience": f"Looked at the audience{where}",
        "list_qr_codes": f"Listed QR codes{where}",
        "get_qr_stats": f"Looked at QR code scans{where}",
        "search_contacts": f"Searched contacts{where}" + (f" for “{str(a['query'])[:60]}”" if a.get("query") else ""),
        "create_draft": f"Saved a draft{where}: “{str(a.get('subject') or a.get('name') or '')[:80]}”",
        "update_campaign": f"Changed a newsletter{where}",
        "send_test": f"Sent a test email{where}",
        "send_campaign": f"Sent a newsletter{where}",
        "schedule_campaign": f"Scheduled a newsletter{where} for {a.get('at')}",
        "cancel_schedule": f"Cancelled a scheduled send{where}",
        "delete_campaign": f"Deleted a newsletter{where}",
    }.get(tool) or tool


async def _log_activity(user, token_doc, client, tool, args, ok, error, ms):
    safe_args = {k: (v[:200] + "…" if isinstance(v, str) and len(v) > 200 else v)
                 for k, v in (args or {}).items() if not k.startswith("_")}
    ws_name = ""
    ws = str((args or {}).get("workspace") or "")
    if ObjectId.is_valid(ws):
        c = await db.companies.find_one({"_id": ObjectId(ws)}, {"name": 1})
        ws_name = (c or {}).get("name") or ""
    elif ws:
        ws_name = ws[:60]
    doc = {"id": str(uuid.uuid4()), "user_id": user["id"], "token_id": token_doc.get("id"),
           "token_name": token_doc.get("name"), "client": client, "tool": tool,
           "summary": _summary(tool, args, ws_name), "args": safe_args, "ok": ok,
           "error": error[:300] if error else None, "ms": ms, "at": _now().isoformat()}
    try:
        await db.mcp_activity.insert_one(doc)
        if await db.mcp_activity.count_documents({"user_id": user["id"]}) > ACTIVITY_KEEP + 50:
            old = await db.mcp_activity.find({"user_id": user["id"]}, {"id": 1}).sort("at", -1).skip(ACTIVITY_KEEP).to_list(1000)
            await db.mcp_activity.delete_many({"id": {"$in": [o["id"] for o in old]}})
    except Exception:
        log.warning("Could not log MCP activity", exc_info=True)


async def _handle(user: dict, msg: dict, ctx: dict) -> Optional[dict]:
    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or "method" not in msg:
        return _error(msg.get("id") if isinstance(msg, dict) else None, -32600, "Invalid request")
    method, id_, params = msg["method"], msg.get("id"), msg.get("params") or {}
    is_notification = "id" not in msg

    if method == "initialize":
        info = params.get("clientInfo") or {}
        label = client_label(info.get("name", ""), ctx.get("agent", ""))
        ctx["client"] = label
        await db.mcp_tokens.update_one({"id": ctx["token"]["id"]}, {"$set": {
            "client": label, "client_name": str(info.get("name") or "")[:60],
            "client_version": str(info.get("version") or "")[:30], "client_seen_at": _now().isoformat()}})
        asked = params.get("protocolVersion")
        result = {"protocolVersion": asked if asked in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0],
                  "capabilities": {"tools": {"listChanged": False}},
                  "serverInfo": SERVER_INFO, "instructions": INSTRUCTIONS}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": _tool_list(ctx["scopes"])}
    elif method == "tools/call":
        name = params.get("name")
        tool = TOOLS.get(name)
        if not tool:
            return _error(id_, -32602, f"Unknown tool: {name}")
        args = params.get("arguments") or {}
        if not isinstance(args, dict):
            return _error(id_, -32602, "Arguments must be an object")
        client = ctx.get("client") or ctx["token"].get("client") or client_label("", ctx.get("agent", ""))
        if tool["scope"] not in ctx["scopes"]:
            text = (f"This Clara Campaigns connector isn't allowed to do that ({SCOPES[tool['scope']].lower()}). "
                    "The user can allow it in Clara Campaigns under Account & Security → AI connector.")
            await _log_activity(user, ctx["token"], client, name, args, False, "Not allowed on this connector", 0)
            return {"jsonrpc": "2.0", "id": id_, "result": {"content": [{"type": "text", "text": text}], "isError": True}}
        started, err = _now(), ""
        try:
            data = await tool["fn"]({**ctx["site_user"], "_mcp_need": tool["scope"]}, {**args, "_scopes": ctx["scopes"]})
            result = {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False, indent=1, default=str)}], "isError": False}
        except ToolError as e:
            err = str(e)
            result = {"content": [{"type": "text", "text": err}], "isError": True}
        except Exception:
            log.exception("MCP tool %s failed", name)
            err = "Something went wrong in Clara Campaigns."
            result = {"content": [{"type": "text", "text": err + " Try again."}], "isError": True}
        ms = int((_now() - started).total_seconds() * 1000)
        await _log_activity(user, ctx["token"], client, name, args, not err, err, ms)
    elif method.startswith("notifications/"):
        return None
    else:
        return None if is_notification else _error(id_, -32601, f"Method not found: {method}")
    return None if is_notification else {"jsonrpc": "2.0", "id": id_, "result": result}


async def _serve(request: Request, token: str):
    found = await _token_and_user(token)
    if not found:
        return JSONResponse(status_code=401, content=_error(
            None, -32001, "This connector link is invalid, expired or was removed. Create a new one in Clara Campaigns."))
    token_doc, user = found
    try:
        await SEC.enforce_limit(f"mcp:{token_doc['id']}", CALLS_PER_WINDOW, CALL_WINDOW_SECONDS)
    except HTTPException:
        return JSONResponse(status_code=429, content=_error(None, -32002, "Too many requests on this connector. Wait a few minutes."))
    try:
        body = await request.json()
    except Exception:
        return JSONResponse(status_code=400, content=_error(None, -32700, "Parse error"))
    ctx = {"token": token_doc, "agent": request.headers.get("user-agent", ""), "scopes": token_scopes(token_doc),
           "site_user": {**user, "_mcp_workspaces": token_doc.get("workspaces") or []}}
    if isinstance(body, list):
        if len(body) > 20:
            return JSONResponse(status_code=400, content=_error(None, -32600, "Too many messages in one batch"))
        replies = [r for r in [await _handle(user, m, ctx) for m in body] if r is not None]
        return JSONResponse(replies) if replies else Response(status_code=202)
    reply = await _handle(user, body, ctx)
    return JSONResponse(reply) if reply is not None else Response(status_code=202)


def _bearer(request: Request) -> str:
    auth = request.headers.get("authorization", "")
    return auth.split(" ", 1)[1].strip() if auth.lower().startswith("bearer ") else ""


@mcp_router.post("")
async def mcp_bearer(request: Request):
    return await _serve(request, _bearer(request))


@mcp_router.post("/c/{token}")
async def mcp_path(token: str, request: Request):
    return await _serve(request, token)


@mcp_router.get("")
@mcp_router.get("/c/{token}")
async def mcp_no_stream(token: str = ""):
    # No server-initiated messages; clients fall back to plain POST.
    return Response(status_code=405, headers={"Allow": "POST"})


@mcp_router.delete("")
@mcp_router.delete("/c/{token}")
async def mcp_end_session(token: str = ""):
    return Response(status_code=405, headers={"Allow": "POST"})


class _MaskTokens(logging.Filter):
    """Keep connector tokens out of the access log (they sit in the URL for Claude.ai and ChatGPT)."""
    _rx = re.compile(r"(/api/mcp/c/" + TOKEN_PREFIX + r")[A-Za-z0-9_-]+")

    def filter(self, record):
        if isinstance(record.args, tuple):
            record.args = tuple(self._rx.sub(r"\1…", a) if isinstance(a, str) else a for a in record.args)
        if isinstance(record.msg, str):
            record.msg = self._rx.sub(r"\1…", record.msg)
        return True


logging.getLogger("uvicorn.access").addFilter(_MaskTokens())
