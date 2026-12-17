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
