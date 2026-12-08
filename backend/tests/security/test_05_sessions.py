"""5. Sessions can be revoked."""
import asyncio

import server
import time

import pyotp


def _old_token_is_dead(client, token):
    client.cookies.clear()
    client.cookies.set("access_token", token, domain="testserver")
    return client.get("/api/auth/me").status_code == 401


def test_logout_revokes_token(client, make_user, login):
    email, pw, secret = make_user()
    token = login(email, pw, secret)
    assert client.get("/api/auth/me").status_code == 200
    assert client.post("/api/auth/logout").status_code == 200
    assert _old_token_is_dead(client, token)


def test_password_change_revokes_token(client, make_user, login):
    email, pw, secret = make_user()
    token = login(email, pw, secret)
    r = client.put("/api/auth/password", json={"current_password": pw, "new_password": "New-Password-123"})
    assert r.status_code == 200
    assert _old_token_is_dead(client, token)


def test_password_reset_revokes_token(client, db, make_user, login):
    email, pw, secret = make_user()
    token = login(email, pw, secret)
    user = asyncio.run(db.users.find_one({"email": email}))
    asyncio.run(db.password_reset_tokens.insert_one({
        "token_hash": server._token_hash("reset-abc"), "user_id": str(user["_id"]), "used": False,
        "expires_at": "2999-01-01T00:00:00+00:00"}))
    client.cookies.clear()
    assert client.post("/api/auth/reset-password", json={"token": "reset-abc", "password": "Reset-Password-1"}).status_code == 200
    assert _old_token_is_dead(client, token)


def test_mfa_reset_revokes_other_sessions(client, make_user, login):
    email, pw, secret = make_user()
    first = login(email, pw, secret)
    r = client.post("/api/auth/mfa/reset/start",
                    json={"password": pw, "code": pyotp.TOTP(secret).at(time.time() + 30)})
    assert r.status_code == 200, r.text
    new_secret = r.json()["secret"]
    r = client.post("/api/auth/mfa/reset/confirm", json={"code": pyotp.TOTP(new_secret).now()})
    assert r.status_code == 200, r.text
    assert _old_token_is_dead(client, first)


def test_token_lifetime_is_short():
    import auth as A
    assert A.ACCESS_TOKEN_HOURS <= 24
