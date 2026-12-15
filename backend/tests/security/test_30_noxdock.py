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
