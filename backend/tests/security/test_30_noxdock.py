"""Koodh Support on Noxdock: Help → Koodh Support goes to Noxdock as the signed-in person, and a
Noxdock agent becomes manager of one workspace only while Noxdock says the grant is active."""
import asyncio
import time

import jwt
import pytest
from bson import ObjectId

import auth as A
import noxdock as NX

FRONT = "https://campaigns.koodh.com"
SECRET = "nx-test-secret"


@pytest.fixture
def nx(monkeypatch):
    monkeypatch.setenv("NOXDOCK_URL", "https://noxdock.test")
    monkeypatch.setenv("NOXDOCK_SECRET", SECRET)
    NX._grant_cache.clear()
    st = {"calls": [], "active": True}

    async def fake_customer(user, site, method, path, *, json_body=None, files=None, raw=False, page_url="", timeout=30):
        st["calls"].append({"user": user["id"], "site": site, "method": method, "path": path, "json": json_body})
        if path == "/tickets" and method == "GET":
            return {"tickets": [{"id": "nx1", "subject": "Spam", "status": "waiting", "unread": True, "agent": "Lotte"}]}
        if path == "/files":
            return {"id": "f1", "name": "image", "type": "image/png", "size": 9}
        return {"id": "nx1", "subject": "Spam", "status": "open", "unread": False,
                "messages": [{"id": "m1", "by_kind": "customer", "by_name": "Me", "text": "Help", "attachments": [], "at": "x"}]}

    async def fake_signed(method, path, payload=None, timeout=20):
        return {"active": st["active"]}

    monkeypatch.setattr(NX, "as_customer", fake_customer)
    monkeypatch.setattr(NX, "signed", fake_signed)
    return st


def _signin(make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    return email


def test_tickets_go_to_noxdock_as_the_signed_in_person(client, make_user, login, nx):
    _signin(make_user, login)
    r = client.post("/api/support/tickets", headers={"Origin": FRONT}, json={"subject": "Spam bij Gmail", "description": "Komt in spam",
                                                                           "workspace_id": "000000000000000000000000"})
    assert r.status_code == 200
    call = nx["calls"][-1]
    assert call["path"] == "/tickets" and call["site"] is None            # not their workspace: not passed on
    lst = client.get("/api/support/tickets").json()
    assert lst["unread"] == 1 and lst["tickets"][0]["status"] == "searching"
    assert client.get("/api/support/status").json()["live"] is True


def _sso(company_id, grant="g1", secret=SECRET):
    now = int(time.time())
    return jwt.encode({"aud": "noxdock-sso", "iss": "noxdock", "grant_id": grant, "staff": {"name": "Lotte Peeters", "email": "lotte@koodh.com"},
                       "tenant": {"id": company_id, "name": "Bakkerij"}, "ticket": {"id": "t1"}, "iat": now, "exp": now + 60}, secret, "HS256")


def test_agent_is_manager_of_one_workspace_until_the_grant_ends(client, db, nx):
    cid = asyncio.run(db.companies.insert_one({"name": "Bakkerij", "owner_id": "someone", "member_ids": []})).inserted_id
    assert client.get("/api/noxdock/sso", params={"token": _sso(str(cid), secret="bad")}, follow_redirects=False).status_code == 401
    r = client.get("/api/noxdock/sso", params={"token": _sso(str(cid))}, follow_redirects=False)
    assert r.status_code == 303 and "access_token=" in r.headers.get("set-cookie", "")
    user = asyncio.run(db.users.find_one({"is_noxdock_support": True}))
    assert user["name"] == "Lotte Peeters (Koodh Support)" and user.get("role") != "admin"
    company = asyncio.run(db.companies.find_one({"_id": cid}))
    uid = str(user["_id"])
    assert uid in company["member_ids"] and company["member_roles"][uid] == "manager"
    assert client.get("/api/auth/me").status_code == 200
    nx["active"] = False
    NX._grant_cache.clear()
    assert client.get("/api/auth/me").status_code == 401
    company = asyncio.run(db.companies.find_one({"_id": cid}))
    assert uid not in company["member_ids"] and uid not in (company.get("member_roles") or {})


def test_support_account_has_no_password_login(client, db, nx):
    cid = asyncio.run(db.companies.insert_one({"name": "B", "owner_id": "x", "member_ids": []})).inserted_id
    client.get("/api/noxdock/sso", params={"token": _sso(str(cid))}, follow_redirects=False)
    user = asyncio.run(db.users.find_one({"is_noxdock_support": True}))
    r = client.post("/api/auth/login", json={"email": user["email"], "password": "x" * 12}, headers={"Origin": FRONT})
    assert r.status_code in (401, 422, 429)              # .invalid address isn't even accepted as an email
    # and even under a normal address, a support account never logs in with a password
    asyncio.run(db.users.update_one({"_id": user["_id"]}, {"$set": {"email": "agent@example.com", "password_hash": A.hash_password("Known-Passw0rd!")}}))
    r = client.post("/api/auth/login", json={"email": "agent@example.com", "password": "Known-Passw0rd!"}, headers={"Origin": FRONT})
    assert r.status_code == 401


def _from_noxdock(client, payload, secret=SECRET):
    import hashlib
    import hmac
    import json as _json
    body = _json.dumps(payload).encode()
    ts = int(time.time())
    msg = f"{ts}\nPOST\n/api/noxdock/sync\n{hashlib.sha256(body).hexdigest()}".encode()
    sig = hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()
    return client.post("/api/noxdock/sync", content=body, headers={"Authorization": f"Noxdock noxdock:{ts}:{sig}", "Content-Type": "application/json"})


def test_status_follows_the_noxdock_account(client, db, make_user, login, nx, monkeypatch):
    email, pw, secret = make_user()
    login(email, pw, secret)
    assert client.get("/api/noxdock/presence").json()["linked"] is False
    assert client.put("/api/noxdock/presence", json={"status": "dnd"}, headers={"Origin": FRONT}).status_code == 404
    row = {"email": email.upper(), "linked": True, "status": "focus", "focus_until": "2099-01-01T10:00:00+00:00"}
    assert _from_noxdock(client, {"staff": [row]}, secret="bad").status_code == 401
    assert _from_noxdock(client, {"staff": [row]}).json()["applied"] == 1
    p = client.get("/api/noxdock/presence").json()
    assert p["linked"] is True and p["status"] == "focus" and p["focus"]["until"].startswith("2099")
    reported = []
    monkeypatch.setattr(NX, "report_status_later", lambda e, s, u=None: reported.append((e, s)))
    assert client.put("/api/noxdock/presence", json={"status": "away"}, headers={"Origin": FRONT}).json()["status"] == "away"
    assert reported == [(email, "away")]
    assert client.get("/api/noxdock/status").json()["linked"] is True
    _from_noxdock(client, {"full": True, "staff": []})
    assert client.get("/api/noxdock/presence").json()["linked"] is False


def test_photo_comes_from_noxdock(client, db, make_user, login, nx, monkeypatch):
    import asyncio as aio
    import base64
    import storage
    import support as SUPM
    email, pw, secret = make_user()
    login(email, pw, secret)
    _from_noxdock(client, {"staff": [{"email": email, "linked": True, "status": "online"}]})
    put = []
    monkeypatch.setattr(storage, "put_object", lambda path, data, ctype: put.append(path) or {"path": path, "url": f"https://obj.test/{path}"})

    async def fake_signed(method, path, payload=None, timeout=20):
        return {"avatar": {"type": "image/jpeg", "data": base64.b64encode(b"\\xff\\xd8").decode(), "hash": "h1h1h1h1h1h1h1h1"}}
    monkeypatch.setattr(NX, "signed", fake_signed)
    u = aio.run(db.users.find_one({"email": email}))
    aio.run(SUPM.store_photo(u["_id"], email, "h1h1h1h1h1h1h1h1"))
    u = aio.run(db.users.find_one({"email": email}))
    assert u["noxdock_avatar_hash"] == "h1h1h1h1h1h1h1h1" and u["avatar_path"] == put[0]
    assert client.post("/api/auth/avatar", files={"file": ("a.png", b"x", "image/png")}, headers={"Origin": FRONT}).status_code == 409


def _signed_post(client, path, payload, secret=SECRET):
    import hashlib
    import hmac
    import json as _json
    body = _json.dumps(payload).encode()
    ts = int(time.time())
    msg = f"{ts}\nPOST\n{path}\n{hashlib.sha256(body).hexdigest()}".encode()
    sig = hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()
    return client.post(path, content=body, headers={"Authorization": f"Noxdock noxdock:{ts}:{sig}", "Content-Type": "application/json"})


def test_noxdock_looks_up_accounts_and_workspaces_by_email(client, db, make_user, nx):
    email, _, _ = make_user(email="contact@bakkerij.be")
    u = asyncio.run(db.users.find_one({"email": email}))
    cid = asyncio.run(db.companies.insert_one({"name": "Bakkerij Smets", "owner_id": str(u["_id"]), "member_ids": []})).inserted_id
    payload = {"emails": ["CONTACT@bakkerij.be", "nobody@example.com"]}
    assert _signed_post(client, "/api/noxdock/accounts", payload, secret="wrong").status_code == 401
    assert client.post("/api/noxdock/accounts", json=payload).status_code == 401
    r = _signed_post(client, "/api/noxdock/accounts", payload)
    assert r.status_code == 200, r.text
    acc = r.json()["accounts"]
    assert len(acc) == 1 and acc[0]["email"] == "contact@bakkerij.be"
    assert {"tenant_id": str(cid), "tenant_name": "Bakkerij Smets", "role": "owner"} in acc[0]["tenants"]
    assert "password" not in r.text and "totp" not in r.text


def test_noxdock_lists_campaigns_workspaces(client, db, nx):
    cid = asyncio.run(db.companies.insert_one({"name": "Radio GRK nieuwsbrief", "owner_id": "x", "member_ids": []})).inserted_id
    assert client.post("/api/noxdock/tenants", json={}).status_code == 401
    assert _signed_post(client, "/api/noxdock/tenants", {}, secret="wrong").status_code == 401
    r = _signed_post(client, "/api/noxdock/tenants", {"q": "grk"})
    assert r.status_code == 200, r.text
    assert {"tenant_id": str(cid), "tenant_name": "Radio GRK nieuwsbrief", "detail": ""} in r.json()["tenants"]
    assert _signed_post(client, "/api/noxdock/tenants", {"q": "zzz-none"}).json()["tenants"] == []


def test_sign_in_on_own_account_from_noxdock(client, db, make_user, nx):
    import uuid as _u
    email, _, _ = make_user(email="yannick@koodh.com")
    now = int(time.time())

    def tok(**kw):
        return jwt.encode({"aud": "noxdock-login", "iss": "noxdock", "email": email, "sub": "s1", "jti": _u.uuid4().hex, "iat": now, "exp": now + 60, **kw},
                          SECRET, algorithm="HS256")
    assert client.get("/api/noxdock/login", params={"token": tok()}, follow_redirects=False).status_code == 403     # not linked yet
    asyncio.run(db.users.update_one({"email": email}, {"$set": {"noxdock_linked": True}}))
    good = tok()
    r = client.get("/api/noxdock/login", params={"token": good}, follow_redirects=False)
    assert r.status_code == 303 and "set-cookie" in r.headers
    assert client.get("/api/noxdock/login", params={"token": good}, follow_redirects=False).status_code == 401      # once only
    assert client.get("/api/noxdock/login", params={"token": tok(aud="noxdock-sso")}, follow_redirects=False).status_code == 401
    assert client.get("/api/noxdock/login", params={"token": tok(exp=now + 3600)}, follow_redirects=False).status_code == 401


def test_staff_password_sign_in_closed_once_linked(client, db, make_user, nx, monkeypatch):
    email, password, _ = make_user(email="lien@koodh.com")
    asyncio.run(db.users.update_one({"email": email}, {"$set": {"noxdock_linked": True}}))
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 403 and "Noxdock" in r.json()["detail"]
    assert client.post("/api/auth/login", json={"email": email, "password": "fout-wachtwoord"}).status_code == 401
    monkeypatch.delenv("NOXDOCK_SECRET")
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200


# ── platform admins and Koodh Support only through Noxdock ────────────────
@pytest.fixture
def staff(client, db, nx):
    import uuid as _u
    NX._closed.update(at=0.0, value=False)

    def sign_in(email, **claims):
        now = int(time.time())
        t = jwt.encode({"aud": "noxdock-login", "iss": "noxdock", "email": email, "sub": "s1", "jti": _u.uuid4().hex, "iat": now, "exp": now + 60, **claims},
                       SECRET, algorithm="HS256")
        return client.get("/api/noxdock/login", params={"token": t}, follow_redirects=False)
    yield sign_in
    NX._closed.update(at=0.0, value=False)


def _link(db, email, on=True):
    asyncio.run(db.users.update_one({"email": email}, {"$set": {"noxdock_linked": True}} if on else {"$unset": {"noxdock_linked": ""}}))


def test_every_other_way_closes_after_the_first_noxdock_sign_in(client, db, make_user, login, staff):
    boss, pw, secret = make_user(email="boss@koodh.com", role="admin")
    other, pw2, secret2 = make_user(email="other@koodh.com", role="admin")
    owner, pw3, secret3 = make_user(email="owner@bakkerij.be")
    old = login(other, pw2, secret2)                                             # nothing closed before it works
    half = client.post("/api/auth/login", json={"email": other, "password": pw2}).json()["mfa_token"]
    _link(db, owner)
    assert staff(owner).status_code == 303                                       # a colleague without platform rights closes nothing
    client.cookies.set("access_token", old)
    assert client.get("/api/auth/me").status_code == 200
    _link(db, owner, on=False)
    _link(db, boss)
    client.cookies.clear()
    assert staff(boss).status_code == 303
    assert client.get("/api/auth/me").json()["user"]["email"] == boss
    client.cookies.clear()
    client.cookies.set("access_token", old)
    assert client.get("/api/auth/me").status_code == 401                         # the password session of before is over
    client.cookies.clear()
    r = client.post("/api/auth/login", json={"email": other, "password": pw2})
    assert r.status_code == 403 and "Noxdock" in r.json()["detail"] and "linked" in r.json()["detail"]
    from conftest import totp_code
    r = client.post("/api/auth/mfa/verify", json={"mfa_token": half, "code": totp_code(secret2, 1)})
    assert r.status_code == 403 and "Noxdock" in r.json()["detail"]              # half-way through signing in: no
    login(owner, pw3, secret3)                                                   # owners of a workspace: as before
    assert client.get("/api/auth/me").status_code == 200


def test_noxdock_session_ends_when_the_link_goes(client, db, make_user, staff):
    boss, _, _ = make_user(email="boss@koodh.com", role="admin")
    _link(db, boss)
    staff(boss)
    assert client.get("/api/auth/me").status_code == 200
    r = _from_noxdock(client, {"full": True, "staff": [], "lookup": ["BOSS@koodh.com", "nobody@koodh.com", 4]})
    assert r.json()["found"] == [boss]                                           # Noxdock may link the same address
    assert client.get("/api/auth/me").status_code == 401


def test_new_authenticator_keeps_the_noxdock_session(client, db, make_user, staff):
    from conftest import totp_code
    boss, pw, secret = make_user(email="boss@koodh.com", role="admin")
    _link(db, boss)
    staff(boss)
    h = {"Origin": FRONT}
    new = client.post("/api/auth/mfa/reset/start", json={"password": pw, "code": totp_code(secret)}, headers=h).json()["secret"]
    assert client.post("/api/auth/mfa/reset/confirm", json={"code": totp_code(new)}, headers=h).status_code == 200
    assert client.get("/api/auth/me").status_code == 200


def test_ai_connector_of_an_admin_needs_a_noxdock_colleague(client, db, make_user, staff):
    import mcp_server as M
    boss, _, _ = make_user(email="boss@koodh.com", role="admin")
    u = asyncio.run(db.users.find_one({"email": boss}))
    tok = M.TOKEN_PREFIX + "x"
    asyncio.run(db.mcp_tokens.insert_one({"id": "m1", "user_id": str(u["_id"]), "token_hash": M._hash(tok), "expires_at": "2099-01-01T00:00:00+00:00"}))
    assert asyncio.run(M._token_and_user(tok))
    asyncio.run(db.settings.insert_one({"_id": "noxdock_signin", "closed_at": "2026-12-28T00:00:00+00:00"}))
    NX._closed.update(at=0.0, value=False)
    assert asyncio.run(M._token_and_user(tok)) is None
    _link(db, boss)
    assert asyncio.run(M._token_and_user(tok))


def test_start_page_the_way_back_and_the_marked_browser(client, db, make_user, staff):
    assert client.get("/api/noxdock/start").json() == {"enabled": True, "url": "https://noxdock.test/open/campaigns"}
    boss, _, _ = make_user(email="boss@koodh.com", role="admin")
    _link(db, boss)
    assert staff(boss, next="/campaigns?x=1").headers["location"] == "/campaigns?x=1"
    for bad in ("https://evil.test", "//evil.test", "/\\evil.test", "javascript:1", "/x\r\ny"):
        assert staff(boss, next=bad).headers["location"] == "/"
    now = int(time.time())
    t = jwt.encode({"aud": "noxdock-login", "iss": "noxdock", "email": boss, "jti": "mark", "iat": now, "exp": now + 60}, SECRET, algorithm="HS256")
    r = client.get("/api/noxdock/login", params={"token": t}, headers={"X-Forwarded-Host": "campaigns.koodh.com"}, follow_redirects=False)
    assert any(v.startswith("koodh_staff=1") and "Domain=.koodh.com" in v for v in r.headers.get_list("set-cookie"))


def _agent(email, app="campaigns", secret=SECRET, aud="noxdock-agent", ttl=120):
    now = int(time.time())
    return "nox_" + jwt.encode({"aud": aud, "iss": "noxdock", "app": app, "email": email, "iat": now, "exp": now + ttl}, secret, "HS256")


def _mcp(c, token, method="tools/list", params=None):
    return c.post("/api/mcp", json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}, headers={"Authorization": f"Bearer {token}"})


def test_an_agent_of_noxdock_works_with_the_account_of_its_colleague(client, make_user, db, nx):
    mail, _, _ = make_user()
    other = asyncio.run(db.companies.insert_one({"name": "Not mine", "owner_id": "someone", "member_ids": []})).inserted_id
    assert _mcp(client, _agent(mail)).status_code == 401                      # not linked to a colleague
    asyncio.run(db.users.update_one({"email": mail}, {"$set": {"noxdock_linked": True}}))
    assert "send_campaign" in _mcp(client, _agent(mail.upper())).text
    r = _mcp(client, _agent(mail), "tools/call", {"name": "list_campaigns", "arguments": {"workspace": str(other)}}).json()["result"]
    assert r["isError"] and "No workspace" in r["content"][0]["text"]
    for bad in (_agent(mail, app="clara"), _agent(mail, secret="nope"), _agent(mail, aud="noxdock-login"), _agent(mail, ttl=3600), _agent(mail, ttl=-5), _agent(".*"), "nox_"):
        assert _mcp(client, bad).status_code == 401
    asyncio.run(db.users.update_one({"email": mail}, {"$set": {"disabled": True}}))
    assert _mcp(client, _agent(mail)).status_code == 401
