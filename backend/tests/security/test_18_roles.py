"""Workspace roles hold in the web app itself, not only for the AI connector.

An admin who makes someone a Viewer expects that person to only look. Every
workspace route checks the role through scope(): writes that aren't listed in
roles.ROUTE_RIGHTS are for owners and managers only.
"""
import asyncio

import pytest
from bson import ObjectId

import roles as R

FRONT = "https://campaigns.koodh.com"


def _signed_in(make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    return email


def _uid(db, email):
    return str(asyncio.run(db.users.find_one({"email": email}))["_id"])


@pytest.fixture
def team(client, db, make_user, login):
    """An owner's workspace with a campaign and a contact, and a second person signed in as member."""
    owner = _signed_in(make_user, login)
    ws = str(asyncio.run(db.companies.find_one({"owner_id": _uid(db, owner)}))["_id"])
    h = {"Origin": FRONT, "X-Company-Id": ws}
    camp = client.post("/api/campaigns", json={"name": "N", "subject": "S", "html": "<p>x</p>"}, headers=h).json()
    assert client.post("/api/contacts", json={"email": "ann@example.com", "name": "Ann"}, headers=h).status_code == 200
    asyncio.run(db.companies.update_one({"_id": ObjectId(ws)}, {"$set": {"api_key": "secret-api-key-123",
                                                                       "smtp": {"host": "smtp.example.com", "username": "mailer"}}}))
    client.cookies.clear()
    member = _signed_in(make_user, login)
    mid = _uid(db, member)
    asyncio.run(db.companies.update_one({"_id": ObjectId(ws)}, {"$addToSet": {"member_ids": mid}}))

    def as_role(role):
        asyncio.run(db.companies.update_one({"_id": ObjectId(ws)}, {"$set": {f"member_roles.{mid}": role}}))
    return {"ws": ws, "h": h, "camp": camp["id"], "as_role": as_role}


def _writes(t):
    c = t["camp"]
    return [
        ("post", "/api/campaigns", {"name": "x", "html": "<p>x</p>"}, "drafts"),
        ("put", f"/api/campaigns/{c}", {"name": "y", "html": "<p>y</p>"}, "edit"),
        ("post", f"/api/campaigns/{c}/test", {"email": "me@example.com"}, "send"),
        ("post", f"/api/campaigns/{c}/send", {}, "send"),
        ("post", f"/api/campaigns/{c}/schedule", {"scheduled_at": "2099-01-01T10:00:00Z"}, "send"),
        ("delete", f"/api/campaigns/{c}", None, "delete"),
        ("post", "/api/contacts", {"email": "bob@example.com"}, "manage"),
        ("post", "/api/contacts/import", {"contacts": [{"email": "eve@example.com"}]}, "manage"),
        ("put", "/api/company/branding", {"brand_primary": "#000000"}, "manage"),
        ("post", "/api/categories", {"name": "VIP"}, "manage"),
        ("put", "/api/subscribe/settings", {"website": "https://example.com"}, "manage"),
        ("put", "/api/company/timezone", {"timezone": "Europe/Brussels"}, "manage"),
        ("post", "/api/qr", {"api_link": "https://clr.koodh.com/api/public/qr/abc/stats?token=x"}, "manage"),
        ("delete", "/api/contacts", None, "owner"),
        ("post", "/api/subscribe/regenerate-key", {}, "owner"),
        ("put", "/api/company/smtp", {"host": "smtp.example.com"}, "owner"),
    ]


def _call(client, method, url, body, h):
    kw = {"headers": h}
    if body is not None:
        kw["json"] = body
    return getattr(client, method)(url, **kw) if method != "delete" else client.request("DELETE", url, **kw)


@pytest.mark.parametrize("role", ["viewer", "editor"])
def test_members_can_only_do_what_their_role_allows(client, team, role):
    team["as_role"](role)
    h = {"Origin": FRONT, "X-Company-Id": team["ws"]}
    for method, url, body, right in _writes(team):
        r = _call(client, method, url, body, h)
        if R.can(role, right):
            assert r.status_code != 403, (role, method, url, r.text)
        else:
            assert r.status_code == 403, (role, method, url, r.status_code, r.text)
            assert R.ROLE_LABELS[role] in r.json()["detail"]
    # Looking is always fine.
    for url in ("/api/campaigns", f"/api/campaigns/{team['camp']}", "/api/dashboard", "/api/analytics", "/api/company/branding"):
        assert client.get(url, headers=h).status_code == 200, url


def test_viewers_dont_see_contacts_settings_or_keys(client, team):
    team["as_role"]("viewer")
    h = {"Origin": FRONT, "X-Company-Id": team["ws"]}
    assert client.get("/api/contacts", headers=h).status_code == 403
    assert client.get("/api/subscribe/settings", headers=h).status_code == 403
    smtp = client.get("/api/company/smtp", headers=h).json()
    assert "host" not in smtp and "username" not in smtp and "configured" in smtp
    stats = client.get(f"/api/campaigns/{team['camp']}/stats", headers=h).json()
    assert stats["recipients"] == [] and stats["recipients_hidden"] is True
    # The workspace list never carries keys or mail settings.
    mine = {c["id"]: c for c in client.get("/api/companies", headers={"Origin": FRONT}).json()}[team["ws"]]
    assert mine["role"] == "viewer" and "api_key" not in mine and "smtp" not in mine and "member_roles" not in mine


def test_editors_write_but_dont_send_or_delete(client, team):
    team["as_role"]("editor")
    h = {"Origin": FRONT, "X-Company-Id": team["ws"]}
    assert client.post("/api/campaigns", json={"name": "Draft", "html": "<p>x</p>"}, headers=h).status_code == 200
    assert client.get("/api/contacts", headers=h).status_code == 200
    assert client.post(f"/api/campaigns/{team['camp']}/send", json={}, headers=h).status_code == 403


def test_members_without_a_role_and_managers_keep_full_access(client, team):
    h = {"Origin": FRONT, "X-Company-Id": team["ws"]}
    for role in (None, "manager"):
        if role:
            team["as_role"](role)
        assert client.put("/api/company/branding", json={"brand_primary": "#111111"}, headers=h).status_code == 200
        assert client.post("/api/contacts", json={"email": f"m{role}@example.com"}, headers=h).status_code == 200
        # …but owner-only settings stay with the owner.
        assert client.post("/api/subscribe/regenerate-key", json={}, headers=h).status_code == 403


def test_every_unlisted_write_route_is_closed_to_editors():
    # Fail closed: a route nobody thought about needs "manage".
    assert R.right_for("POST", "/api/some/new/route") == "manage"
    assert R.right_for("GET", "/api/some/new/route") == "read"
    assert not R.can("editor", "manage") and not R.can("viewer", "contacts")


def test_admin_workspace_list_keeps_owner_and_counts(client, db, make_user, login):
    owner = _signed_in(make_user, login)
    ws = str(asyncio.run(db.companies.find_one({"owner_id": _uid(db, owner)}))["_id"])
    client.cookies.clear()
    email, pw, secret = make_user(role="admin")
    login(email, pw, secret)
    rows = {c["id"]: c for c in client.get("/api/admin/companies", headers={"Origin": FRONT}).json()}
    assert rows[ws]["owner_id"] == _uid(db, owner) and rows[ws]["campaigns"] == 0 and "api_key" not in rows[ws]
