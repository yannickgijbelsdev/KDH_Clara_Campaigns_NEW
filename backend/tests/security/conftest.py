"""Test setup for the security tests.

The app runs in-process against an in-memory MongoDB (mongomock-motor), so
these tests need no server, database or real mail. Run them from backend/:

    pip install mongomock-motor pytest
    pytest tests/security
"""
import os
import sys
import types
import pathlib

import pytest

BACKEND = pathlib.Path(__file__).resolve().parents[2]
REPO = BACKEND.parent

# Settings the app reads at import time. No real secrets.
os.environ.setdefault("MONGO_URL", "mongodb://unused")
os.environ.setdefault("DB_NAME", "clara_security_tests")
os.environ.setdefault("JWT_SECRET", "test-secret-not-used-anywhere-else-0123456789")
os.environ["CORS_ORIGINS"] = "https://campaigns.koodh.com"
os.environ.setdefault("FRONTEND_URL", "https://campaigns.koodh.com")
os.environ.setdefault("PUBLIC_BASE_URL", "https://campaigns.koodh.com")
os.environ["DISABLE_SCHEDULER"] = "1"
os.environ.pop("ADMIN2_EMAIL", None)
os.environ.pop("ADMIN2_PASSWORD", None)

from mongomock_motor import AsyncMongoMockClient  # noqa: E402

_fake_db_module = types.ModuleType("db")
_fake_db_module.client = AsyncMongoMockClient()
_fake_db_module.db = _fake_db_module.client[os.environ["DB_NAME"]]
sys.modules["db"] = _fake_db_module
sys.path.insert(0, str(BACKEND))

import auth as A  # noqa: E402
import pyotp  # noqa: E402
import server  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

FRONTEND = "https://campaigns.koodh.com"


@pytest.fixture
def db():
    return _fake_db_module.db


@pytest.fixture
def client(db, monkeypatch):
    """A fresh app client with an empty database and mail captured."""
    import asyncio
    for name in asyncio.run(db.list_collection_names()):
        asyncio.run(db[name].delete_many({}))
    sent = []

    async def fake_send_email(*, to, subject, html):
        sent.append({"to": to, "subject": subject, "html": html})

    async def fake_smtp(*, cfg, subject, html, to_email, to_name=""):
        sent.append({"to": to_email, "subject": subject, "html": html, "smtp": cfg["host"]})

    monkeypatch.setattr(server.email_util, "send_email", fake_send_email)
    monkeypatch.setattr(server.email_util, "send_newsletter_via_smtp", fake_smtp)
    monkeypatch.setattr(server.storage, "init_storage", lambda *a, **k: True)
    monkeypatch.setattr(server.storage, "put_object",
                        lambda key, data, ctype: {"path": key, "url": f"https://cdn.example/{key}"})
    with TestClient(server.app, base_url="https://testserver") as c:
        c.sent_mail = sent
        yield c


@pytest.fixture
def make_user(client, db):
    """Create a user with 2FA set up. Returns (email, password, totp_secret)."""
    counter = {"n": 0}

    def _make(email=None, password="Correct-Horse-1", role="user", mfa=True):
        import asyncio
        counter["n"] += 1
        email = email or f"user{counter['n']}@example.com"
        secret = A.make_totp_secret()
        res = asyncio.run(db.users.insert_one({
            "email": email, "name": "Test User", "password_hash": A.hash_password(password),
            "totp_secret": secret, "mfa_enabled": mfa, "role": role, "onboarded": True,
            "license": {"plan": "pro", "active": True}, "created_at": "2026-01-01T00:00:00+00:00"}))
        asyncio.run(db.companies.insert_one({"name": f"WS {counter['n']}", "owner_id": str(res.inserted_id),
                                             "created_at": "2026-01-01T00:00:00+00:00"}))
        return email, password, secret
    return _make


def totp_code(secret, offset_steps=0):
    totp = pyotp.TOTP(secret)
    import time
    return totp.at(time.time() + 30 * offset_steps)


@pytest.fixture
def login(client):
    """Log in through password + 2FA. Uses the next time step when the
    current one was already used (codes can't be replayed)."""
    def _login(email, password, secret, step_offset=0):
        r = client.post("/api/auth/login", json={"email": email, "password": password})
        assert r.status_code == 200, r.text
        token = r.json()["mfa_token"]
        r = client.post("/api/auth/mfa/verify", json={"mfa_token": token, "code": totp_code(secret, step_offset)})
        assert r.status_code == 200, r.text
        return client.cookies.get("access_token")
    return _login
