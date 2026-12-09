"""AI connector (MCP): every protection the connector promises, tested as an attack or a misuse."""
import asyncio
import json

from bson import ObjectId

import mcp_server as M

FRONT = "https://campaigns.koodh.com"


def _signed_in(make_user, login, **kw):
    email, pw, secret = make_user(**kw)
    login(email, pw, secret)
    return email


def _ws(db, email):
    u = asyncio.run(db.users.find_one({"email": email}))
    return str(asyncio.run(db.companies.find_one({"owner_id": str(u["_id"])}))["_id"])


def _connector(client, **body):
    r = client.post("/api/mcp/tokens", json={"name": "Claude", "scopes": ["read", "drafts"], **body}, headers={"Origin": FRONT})
    assert r.status_code == 200, r.text
    return r.json()


def _rpc(client, token, method, params=None, id_=1, via_path=False, headers=None):
    msg = {"jsonrpc": "2.0", "id": id_, "method": method, "params": params or {}}
    if via_path:
        return client.post(f"/api/mcp/c/{token}", json=msg, headers=headers or {})
    return client.post("/api/mcp", json=msg, headers={"Authorization": f"Bearer {token}", **(headers or {})})


def _call(client, token, name, args=None):
    r = _rpc(client, token, "tools/call", {"name": name, "arguments": args or {}})
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    text = res["content"][0]["text"]
    return res["isError"], (text if res["isError"] else json.loads(text))


def test_token_is_shown_once_and_stored_as_hash(client, db, make_user, login):
    _signed_in(make_user, login)
    c = _connector(client)
    assert c["token"].startswith("cmp_") and c["url"].endswith(c["token"])
    stored = asyncio.run(db.mcp_tokens.find_one({"id": c["id"]}))
    assert "token" not in stored and stored["token_hash"] != c["token"]
    listed = client.get("/api/mcp/tokens").json()["tokens"]
    assert all("token" not in t and "token_hash" not in t for t in listed)


def test_no_connector_without_signing_in(client):
    assert client.post("/api/mcp/tokens", json={"name": "x"}, headers={"Origin": FRONT}).status_code == 401


def test_bad_expired_or_removed_tokens_are_refused(client, db, make_user, login):
    _signed_in(make_user, login)
    c = _connector(client)
    assert _rpc(client, "cmp_" + "x" * 40, "tools/list").status_code == 401
    assert _rpc(client, "", "tools/list").status_code == 401
    asyncio.run(db.mcp_tokens.update_one({"id": c["id"]}, {"$set": {"expires_at": "2000-01-01T00:00:00+00:00"}}))
    assert _rpc(client, c["token"], "tools/list").status_code == 401
    c2 = _connector(client)
    client.delete(f"/api/mcp/tokens/{c2['id']}", headers={"Origin": FRONT})
    assert _rpc(client, c2["token"], "tools/list", via_path=True).status_code == 401


def test_rights_must_be_chosen_and_only_those_are_given(client, make_user, login):
    _signed_in(make_user, login)
    for body in ({"name": "x"}, {"name": "x", "scopes": []}, {"name": "x", "scopes": ["root"]}):
        r = client.post("/api/mcp/tokens", json=body, headers={"Origin": FRONT})
        assert r.status_code == 400 and "Choose" in r.json()["detail"]
    c = _connector(client, scopes=["read", "drafts"])
    r = client.put(f"/api/mcp/tokens/{c['id']}", json={"scopes": []}, headers={"Origin": FRONT})
    assert r.status_code == 400
    tools = {t["name"] for t in _rpc(client, c["token"], "tools/list").json()["result"]["tools"]}
    assert {"list_workspaces", "create_draft"} <= tools
    assert not tools & {"send_campaign", "delete_campaign", "search_contacts", "update_campaign"}
    err, text = _call(client, c["token"], "send_campaign", {"workspace": "x", "id": "y", "confirm": True})
    assert err and "isn't allowed" in text


def test_connector_cannot_reach_another_persons_workspace(client, db, make_user, login):
    other = _signed_in(make_user, login)
    other_ws = _ws(db, other)
    client.cookies.clear()
    _signed_in(make_user, login)
    c = _connector(client, scopes=["read", "drafts", "contacts"])
    ws = {w["id"] for w in _call(client, c["token"], "list_workspaces")[1]}
    assert other_ws not in ws
    err, text = _call(client, c["token"], "list_campaigns", {"workspace": other_ws})
    assert err and "No workspace" in text
    err, _ = _call(client, c["token"], "search_contacts", {"workspace": other_ws})
    assert err
    # Asking for someone else's workspace when creating the connector is ignored.
    c2 = _connector(client, workspaces=[other_ws])
    assert c2["workspaces"] == []


def test_connector_limited_to_chosen_workspaces(client, db, make_user, login):
    email = _signed_in(make_user, login)
    mine = _ws(db, email)
    second = client.post("/api/companies", json={"name": "Second"}, headers={"Origin": FRONT}).json()["id"]
    c = _connector(client, workspaces=[second])
    ids = [w["id"] for w in _call(client, c["token"], "list_workspaces")[1]]
    assert ids == [second]
    err, _ = _call(client, c["token"], "list_campaigns", {"workspace": mine})
    assert err


def test_draft_text_is_escaped_and_links_must_be_http(client, db, make_user, login):
    email = _signed_in(make_user, login)
    ws = _ws(db, email)
    c = _connector(client)
    err, out = _call(client, c["token"], "create_draft", {
        "workspace": ws, "subject": "Hi", "title": "<img src=x onerror=alert(1)>",
        "body": "Hello <script>alert(1)</script>\n\nSecond paragraph", "button_url": "https://koodh.com"})
    assert not err, out
    camp = asyncio.run(db.campaigns.find_one({"_id": ObjectId(out["id"])}))
    assert camp["status"] == "draft"
    assert "<script>" not in camp["html"] and "onerror=alert" not in camp["html"].replace("&lt;img src=x onerror=alert(1)&gt;", "")
    assert ">Second paragraph</p>" in camp["html"] and "&lt;script&gt;" in camp["html"]
    err, text = _call(client, c["token"], "create_draft", {"workspace": ws, "subject": "x", "body": "y", "button_url": "javascript:alert(1)"})
    assert err and "http" in text


def test_sending_needs_the_right_and_an_explicit_confirm(client, db, make_user, login):
    email = _signed_in(make_user, login)
    ws = _ws(db, email)
    asyncio.run(db.contacts.insert_one({"company_id": ws, "email": "reader@example.com", "status": "subscribed"}))
    c = _connector(client, scopes=["read", "drafts", "send"])
    cid = _call(client, c["token"], "create_draft", {"workspace": ws, "subject": "News", "body": "Text"})[1]["id"]
    err, text = _call(client, c["token"], "send_campaign", {"workspace": ws, "id": cid})
    assert err and "confirm" in text
    assert asyncio.run(db.deliveries.count_documents({"campaign_id": cid})) == 0
    err, out = _call(client, c["token"], "send_campaign", {"workspace": ws, "id": cid, "confirm": True})
    assert not err and out["recipients"] == 1


def test_contacts_stay_hidden_without_the_contacts_right(client, db, make_user, login):
    email = _signed_in(make_user, login)
    ws = _ws(db, email)
    c = _connector(client)
    cid = client.post("/api/campaigns", json={"name": "A", "html": "<p>x</p>"}, headers={"Origin": FRONT}).json()["id"]
    asyncio.run(db.deliveries.insert_one({"track_id": "t1", "campaign_id": cid, "company_id": ws, "email": "secret@example.com", "status": "sent"}))
    err, out = _call(client, c["token"], "get_campaign_stats", {"workspace": ws, "id": cid})
    assert not err and "secret@example.com" not in json.dumps(out)


def test_rights_can_only_be_changed_by_the_owner(client, db, make_user, login):
    _signed_in(make_user, login)
    c = _connector(client)
    client.cookies.clear()
    _signed_in(make_user, login)
    r = client.put(f"/api/mcp/tokens/{c['id']}", json={"scopes": ["read", "send", "delete"]}, headers={"Origin": FRONT})
    assert r.status_code == 404
    assert client.delete(f"/api/mcp/tokens/{c['id']}", headers={"Origin": FRONT}).status_code == 404


def test_connector_settings_refuse_other_sites_but_ai_apps_may_call(client, make_user, login):
    _signed_in(make_user, login)
    assert client.post("/api/mcp/tokens", json={"name": "x"}, headers={"Origin": "https://evil.example"}).status_code == 403
    c = _connector(client)
    client.cookies.clear()  # the AI app has no session, only the token
    r = _rpc(client, c["token"], "initialize", {"clientInfo": {"name": "claude-ai"}}, headers={"Origin": "https://claude.ai"})
    assert r.status_code == 200 and r.json()["result"]["serverInfo"]["name"] == "clara-campaigns"


def test_every_call_is_logged_for_the_owner(client, db, make_user, login):
    _signed_in(make_user, login)
    c = _connector(client)
    _rpc(client, c["token"], "initialize", {"clientInfo": {"name": "claude-ai"}})
    _call(client, c["token"], "list_workspaces")
    _call(client, c["token"], "delete_campaign", {"workspace": "x", "id": "y"})
    items = client.get("/api/mcp/activity").json()["items"]
    assert len(items) == 2 and {i["ok"] for i in items} == {True, False}
    assert all(i["client"] == "Claude" for i in items)
    st = client.get("/api/mcp/status").json()
    assert st["enabled"] and st["active"]


def test_calls_are_rate_limited_per_connector(client, make_user, login, monkeypatch):
    _signed_in(make_user, login)
    c = _connector(client)
    monkeypatch.setattr(M, "CALLS_PER_WINDOW", 2)
    assert _rpc(client, c["token"], "ping").status_code == 200
    assert _rpc(client, c["token"], "ping").status_code == 200
    assert _rpc(client, c["token"], "ping").status_code == 429


def test_tokens_are_masked_in_the_access_log():
    import logging
    rec = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s"', ("1.2.3.4", "POST", "/api/mcp/c/cmp_SECRETVALUE123"), None)
    M._MaskTokens().filter(rec)
    assert "SECRETVALUE" not in rec.getMessage()


def test_a_connector_never_does_more_than_your_role_in_the_workspace(client, db, make_user, login):
    owner = _signed_in(make_user, login)
    ws = _ws(db, owner)
    camp = client.post("/api/campaigns", json={"name": "N", "subject": "S", "html": "<p>x</p>"},
                       headers={"Origin": FRONT, "X-Company-Id": ws}).json()
    client.cookies.clear()
    member = _signed_in(make_user, login)
    member_id = str(asyncio.run(db.users.find_one({"email": member}))["_id"])
    asyncio.run(db.companies.update_one({"_id": ObjectId(ws)}, {"$addToSet": {"member_ids": member_id},
                                                              "$set": {f"member_roles.{member_id}": "viewer"}}))
    c = _connector(client, scopes=["read", "contacts", "drafts", "edit", "send", "delete"])
    listed = {w["id"]: w for w in _call(client, c["token"], "list_workspaces")[1]}
    assert listed[ws]["your_role"] == "Viewer"
    assert _call(client, c["token"], "list_campaigns", {"workspace": ws})[0] is False   # reading is fine
    for tool, args in (("create_draft", {"subject": "x", "body": "y"}), ("delete_campaign", {"id": camp["id"]}),
                       ("search_contacts", {}), ("send_campaign", {"id": camp["id"], "confirm": True})):
        err, text = _call(client, c["token"], tool, {"workspace": ws, **args})
        assert err and "Viewer" in text, (tool, text)
    assert asyncio.run(db.campaigns.count_documents({"company_id": ws})) == 1
    # As editor: drafts yes, sending and deleting still no.
    asyncio.run(db.companies.update_one({"_id": ObjectId(ws)}, {"$set": {f"member_roles.{member_id}": "editor"}}))
    assert _call(client, c["token"], "create_draft", {"workspace": ws, "subject": "x", "body": "y"})[0] is False
    err, text = _call(client, c["token"], "delete_campaign", {"workspace": ws, "id": camp["id"]})
    assert err and "Editor" in text
    stats = _call(client, c["token"], "get_campaign_stats", {"workspace": ws, "id": camp["id"]})
    assert stats[0] is False


def test_admin_sets_a_members_role(client, db, make_user, login):
    owner = _signed_in(make_user, login)
    ws = _ws(db, owner)
    client.cookies.clear()
    member = _signed_in(make_user, login)
    member_id = str(asyncio.run(db.users.find_one({"email": member}))["_id"])
    client.cookies.clear()
    _signed_in(make_user, login, role="admin")
    r = client.patch(f"/api/admin/users/{member_id}/companies", json={"company_ids": [ws], "roles": {ws: "editor"}}, headers={"Origin": FRONT})
    assert r.status_code == 200, r.text
    comp = asyncio.run(db.companies.find_one({"_id": ObjectId(ws)}))
    assert member_id in comp["member_ids"] and comp["member_roles"][member_id] == "editor"
    users = {u["id"]: u for u in client.get("/api/admin/users").json()}
    assert users[member_id]["member_roles"][ws] == "editor"
    bad = client.patch(f"/api/admin/users/{member_id}/companies", json={"company_ids": [ws], "roles": {ws: "owner"}}, headers={"Origin": FRONT})
    assert bad.status_code == 422
    client.patch(f"/api/admin/users/{member_id}/companies", json={"company_ids": []}, headers={"Origin": FRONT})
    comp = asyncio.run(db.companies.find_one({"_id": ObjectId(ws)}))
    assert member_id not in comp["member_ids"] and member_id not in (comp.get("member_roles") or {})
