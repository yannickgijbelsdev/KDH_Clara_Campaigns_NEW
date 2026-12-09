"""Workspace roles: what a person may do in a workspace.

One table for the web app and the AI connector (mcp_server.py), so a Viewer
is a Viewer everywhere.

Rights
  read      see newsletters, results, dashboard, branding, QR scans
  contacts  see names and email addresses of contacts
  drafts    create newsletters, upload images for them
  edit      change unsent newsletters
  send      test emails, send, schedule and unschedule
  delete    delete newsletters
  manage    contacts (add, import, edit, delete), categories, branding, SMTP test,
            subscribe form and API settings, time zone, QR codes
  owner     API key, SMTP server, wiping all contacts
"""

from fastapi import HTTPException

ROLE_RIGHTS = {
    "owner": {"read", "contacts", "drafts", "edit", "send", "delete", "manage", "owner"},
    "manager": {"read", "contacts", "drafts", "edit", "send", "delete", "manage"},
    "editor": {"read", "contacts", "drafts", "edit"},
    "viewer": {"read"},
}
ROLE_LABELS = {"owner": "Owner", "manager": "Manager", "editor": "Editor", "viewer": "Viewer"}
MEMBER_ROLES = ("manager", "editor", "viewer")

RIGHT_WORDS = {
    "read": "view this workspace",
    "contacts": "see contacts",
    "drafts": "create newsletters",
    "edit": "edit newsletters",
    "send": "send or schedule newsletters",
    "delete": "delete newsletters",
    "manage": "change contacts or workspace settings",
    "owner": "change this setting (owner only)",
}

# (method, route) → the right it needs. Routes that are not listed: GET needs
# "read", anything else "manage" — so a new route is closed to editors and
# viewers until someone decides otherwise.
ROUTE_RIGHTS = {
    ("POST", "/api/campaigns"): "drafts",
    ("POST", "/api/upload/image"): "drafts",
    ("PUT", "/api/campaigns/{campaign_id}"): "edit",
    ("DELETE", "/api/campaigns/{campaign_id}"): "delete",
    ("POST", "/api/campaigns/{campaign_id}/send"): "send",
    ("POST", "/api/campaigns/{campaign_id}/test"): "send",
    ("POST", "/api/campaigns/{campaign_id}/schedule"): "send",
    ("POST", "/api/campaigns/{campaign_id}/unschedule"): "send",
    ("GET", "/api/contacts"): "contacts",
    ("GET", "/api/contacts/{contact_id}/history"): "contacts",
    ("GET", "/api/subscribe/settings"): "manage",  # holds the API key
    ("DELETE", "/api/contacts"): "owner",
    ("PUT", "/api/company/smtp"): "owner",
    ("DELETE", "/api/company/smtp"): "owner",
    ("POST", "/api/subscribe/regenerate-key"): "owner",
}


def workspace_role(user: dict, company: dict) -> str:
    """Owner and platform admins: owner. Members: their role (members from before roles existed: manager)."""
    if user.get("role") == "admin" or company.get("owner_id") == user.get("id"):
        return "owner"
    role = (company.get("member_roles") or {}).get(user.get("id"))
    return role if role in MEMBER_ROLES else "manager"


def right_for(method: str, path: str) -> str:
    return ROUTE_RIGHTS.get((method.upper(), path)) or ("read" if method.upper() in ("GET", "HEAD") else "manage")


def can(role: str, right: str) -> bool:
    return right in ROLE_RIGHTS.get(role, set())


def require(role: str, right: str, workspace_name: str = ""):
    if not can(role, right):
        where = f" in {workspace_name}" if workspace_name else ""
        raise HTTPException(status_code=403, detail=f"You're a {ROLE_LABELS.get(role, role)}{where}, so you can't {RIGHT_WORDS.get(right, right)}. "
                                                    "Ask the workspace owner if you need this.")
