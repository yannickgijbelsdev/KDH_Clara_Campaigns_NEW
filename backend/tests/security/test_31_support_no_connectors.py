"""Koodh Support accounts (temporary Noxdock grant) can't make or use AI connectors, which would outlive the grant."""
import asyncio

import mcp_server as M

FRONT = "https://campaigns.koodh.com"


def test_support_account_cannot_create_connector(client, db, make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    asyncio.run(db.users.update_one({"email": email}, {"$set": {"is_noxdock_support": True}}))
    r = client.post("/api/mcp/tokens", json={"name": "Claude", "scopes": ["read"]}, headers={"Origin": FRONT})
    # get_current_user may already end the session (grant inactive); either way no connector is made
    assert r.status_code in (401, 403)
    assert asyncio.run(db.mcp_tokens.count_documents({})) == 0


def test_existing_connector_of_support_account_is_refused(client, db, make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    r = client.post("/api/mcp/tokens", json={"name": "Claude", "scopes": ["read"]}, headers={"Origin": FRONT})
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    assert asyncio.run(M._token_and_user(token)) is not None
    asyncio.run(db.users.update_one({"email": email}, {"$set": {"is_noxdock_support": True}}))
    assert asyncio.run(M._token_and_user(token)) is None
