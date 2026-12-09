"""Newsletter Builder: the whole-email style is validated, and AI edits never throw away Builder-only design."""
import asyncio
import json

from bson import ObjectId

FRONT = "https://campaigns.koodh.com"
H = {"Origin": FRONT}


def _setup(client, db, make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    u = asyncio.run(db.users.find_one({"email": email}))
    ws = str(asyncio.run(db.companies.find_one({"owner_id": str(u["_id"])}))["_id"])
    return ws, {**H, "X-Company-Id": ws}


def test_style_is_stored_and_only_safe_values_are_accepted(client, db, make_user, login):
    _, h = _setup(client, db, make_user, login)
    body = {"name": "N", "blocks": [], "html": "<p>x</p>", "style": {"bg": "#101820", "card": "#fff", "font": "georgia", "radius": 6}}
    r = client.post("/api/campaigns", json=body, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["style"]["font"] == "georgia"
    for bad in ({"bg": "red;background:url(x)"}, {"font": "Comic</style>"}, {"radius": 400}):
        assert client.post("/api/campaigns", json={**body, "style": bad}, headers=h).status_code == 422


def test_ai_edits_refuse_newsletters_with_builder_only_design(client, db, make_user, login):
    ws, h = _setup(client, db, make_user, login)
    tok = client.post("/api/mcp/tokens", json={"name": "Claude", "scopes": ["read", "drafts", "edit"]}, headers=H).json()["token"]

    def edit(cid):
        msg = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
               "params": {"name": "update_campaign", "arguments": {"workspace": ws, "id": cid, "body": "New text"}}}
        res = client.post("/api/mcp", json=msg, headers={"Authorization": f"Bearer {tok}"}).json()["result"]
        return res["isError"], res["content"][0]["text"]

    plain = client.post("/api/campaigns", headers=h, json={"name": "Plain", "blocks": [{"id": "a", "type": "text", "props": {"text": "Hi"}}],
                                                             "style": {"bg": "#F1F5F9", "card": "#ffffff", "font": "system", "radius": 14}}).json()
    err, out = edit(plain["id"])
    assert not err, out
    assert "New text" in asyncio.run(db.campaigns.find_one({"_id": ObjectId(plain["id"])}))["html"]

    video = client.post("/api/campaigns", headers=h, json={"name": "Video", "blocks": [
        {"id": "a", "type": "text", "props": {"text": "Hi"}}, {"id": "b", "type": "video", "props": {"url": "https://youtu.be/x"}}]}).json()
    err, out = edit(video["id"])
    assert err and "Builder" in out
    styled = client.post("/api/campaigns", headers=h, json={"name": "Styled", "blocks": [{"id": "a", "type": "text", "props": {"text": "Hi"}}],
                                                              "style": {"font": "georgia"}}).json()
    assert edit(styled["id"])[0]
