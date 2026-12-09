"""Help → Koodh Support: the browser can never act as someone else or see the bridge key."""
import support as SUP

FRONT = "https://campaigns.koodh.com"


def _signin(make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    return email


def _stub(monkeypatch, calls):
    monkeypatch.setenv("CLARA_SUPPORT_KEY", "k" * 32)

    async def fake(method, path, *, params=None, json=None):
        calls.append((method, path, params, json))
        return {"tickets": [], "unread": 2} if method == "GET" else {"id": "t1", "status": "open", "messages": []}
    monkeypatch.setattr(SUP, "_clara", fake)


def test_off_until_a_key_is_set(client, make_user, login, monkeypatch):
    monkeypatch.delenv("CLARA_SUPPORT_KEY", raising=False)
    _signin(make_user, login)
    st = client.get("/api/support/status").json()
    assert st["enabled"] is False and st["email"]
    assert client.post("/api/support/tickets", json={"subject": "Help me", "description": "Broken"}, headers={"Origin": FRONT}).status_code == 503


def test_needs_a_session(client):
    assert client.get("/api/support/tickets").status_code == 401
    assert client.post("/api/support/tickets", json={"subject": "abc", "description": "abc"}, headers={"Origin": FRONT}).status_code == 401


def test_tickets_always_go_out_as_the_signed_in_person(client, make_user, login, monkeypatch):
    calls = []
    _stub(monkeypatch, calls)
    email = _signin(make_user, login)
    r = client.post("/api/support/tickets", headers={"Origin": FRONT}, json={
        "subject": "Help me", "description": "Broken", "user": {"id": "someone-else"},
        "page_url": "javascript:alert(1)", "workspace_id": "000000000000000000000000"})
    assert r.status_code == 200
    _, path, _, body = calls[-1]
    assert path == "/tickets" and body["user"]["email"] == email and body["user"]["id"] != "someone-else"
    assert body["page_url"] == "" and body["workspace"] == ""   # unsafe url dropped; not their workspace
    client.get("/api/support/tickets/t1")
    assert calls[-1][2] == {"user": body["user"]["id"]}
    assert "k" * 32 not in client.get("/api/support/status").text


def test_ticket_ids_are_checked_before_forwarding(client, make_user, login, monkeypatch):
    calls = []
    _stub(monkeypatch, calls)
    _signin(make_user, login)
    assert client.get("/api/support/tickets/..%2F..%2Fadmin").status_code == 404
    assert calls == []
