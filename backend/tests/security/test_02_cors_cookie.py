"""2. Only our own frontend may call the API with the user's session."""
import os
import subprocess
import sys

from conftest import BACKEND, FRONTEND


def test_unknown_origin_gets_no_cors_headers(client):
    r = client.get("/api/auth/me", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in {k.lower() for k in r.headers}
    r = client.options("/api/contacts", headers={"Origin": "https://evil.example",
                                                 "Access-Control-Request-Method": "GET"})
    assert r.headers.get("access-control-allow-origin") is None


def test_own_frontend_is_allowed(client):
    r = client.get("/api/auth/me", headers={"Origin": FRONTEND})
    assert r.headers.get("access-control-allow-origin") == FRONTEND


def _import_server_with(cors_value):
    env = {**os.environ, "CORS_ORIGINS": cors_value}
    code = ("import sys, types\n"
            "from mongomock_motor import AsyncMongoMockClient\n"
            "m = types.ModuleType('db'); m.client = AsyncMongoMockClient(); m.db = m.client['x']\n"
            "sys.modules['db'] = m\n"
            "import server\n")
    return subprocess.run([sys.executable, "-c", code], cwd=BACKEND, env=env, capture_output=True, text=True)


def test_app_refuses_wildcard_cors():
    r = _import_server_with("*")
    assert r.returncode != 0 and "CORS_ORIGINS" in r.stderr


def test_app_refuses_empty_cors():
    r = _import_server_with("")
    assert r.returncode != 0 and "CORS_ORIGINS" in r.stderr


def test_session_cookie_is_samesite_lax(client, make_user):
    email, pw, secret = make_user()
    r = client.post("/api/auth/login", json={"email": email, "password": pw})
    import pyotp
    r = client.post("/api/auth/mfa/verify", json={"mfa_token": r.json()["mfa_token"],
                                                  "code": pyotp.TOTP(secret).now()})
    cookie = r.headers["set-cookie"].lower()
    assert "access_token=" in cookie and "httponly" in cookie and "secure" in cookie
    assert "samesite=lax" in cookie or "samesite=strict" in cookie
    # The token is not handed to page scripts.
    assert "access_token" not in r.json()


def test_bearer_header_is_not_accepted(client, make_user, login):
    email, pw, secret = make_user()
    token = login(email, pw, secret)
    client.cookies.clear()
    r = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 401
