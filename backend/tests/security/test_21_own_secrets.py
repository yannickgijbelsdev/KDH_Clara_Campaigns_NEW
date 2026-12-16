"""Campaigns' own keys: CAMPAIGNS_JWT_SECRET + TOKEN_ENCRYPTION_KEY, with the old shared JWT_SECRET
still accepted for old unsubscribe links / sessions and stored values moved to the new key."""
import asyncio

import jwt
from cryptography.fernet import Fernet

import auth as A
import email_util
from db import db

OLD = "shared-clara-secret-0123456789-0123456789"
NEW = "campaigns-own-secret-9876543210-9876543210"


def run(c):
    return asyncio.get_event_loop().run_until_complete(c) if False else asyncio.run(c)


def test_switch_to_own_keys(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", OLD)
    monkeypatch.delenv("CAMPAIGNS_JWT_SECRET", raising=False)
    monkeypatch.delenv("TOKEN_ENCRYPTION_KEY", raising=False)
    # before: everything with the shared key (as in production today)
    old_unsub = A.make_unsub_token("c1", "k1")
    old_session = A.create_access_token("u1", "a@b.c")
    old_pw = email_util.encrypt_secret("smtp-pass")
    old_qr = email_util.encrypt_secret("qr-token")
    run(db.companies.insert_one({"_id": "co-own", "smtp": {"password_enc": old_pw}}))
    run(db.qr_links.insert_one({"_id": "qr-own", "token_enc": old_qr}))

    # switch
    new_key = Fernet.generate_key().decode()
    monkeypatch.setenv("CAMPAIGNS_JWT_SECRET", NEW)
    monkeypatch.setenv("TOKEN_ENCRYPTION_KEY", new_key)
    assert A.get_jwt_secret() == NEW
    assert A.verify_unsub_token(old_unsub) == ("c1", "k1")           # mails already sent keep working
    assert A.decode_token(old_session)["sub"] == "u1"                # running sessions survive
    new_session = A.create_access_token("u1", "a@b.c")
    assert jwt.decode(new_session, NEW, algorithms=["HS256"])["sub"] == "u1"

    moved = run(email_util.reencrypt_stored(db))
    assert moved["smtp_passwords"] >= 1 and moved["qr_tokens"] >= 1 and moved["unreadable"] == 0
    co = run(db.companies.find_one({"_id": "co-own"}))
    qr = run(db.qr_links.find_one({"_id": "qr-own"}))
    assert Fernet(new_key.encode()).decrypt(co["smtp"]["password_enc"].encode()) == b"smtp-pass"
    assert Fernet(new_key.encode()).decrypt(qr["token_enc"].encode()) == b"qr-token"
    assert run(email_util.reencrypt_stored(db))["smtp_passwords"] == 0   # idempotent

    # later: the shared key is gone from Campaigns — new data still fine, legacy only via CAMPAIGNS_LEGACY_SECRET
    monkeypatch.delenv("JWT_SECRET")
    assert email_util.decrypt_secret(co["smtp"]["password_enc"]) == "smtp-pass"
    assert A.verify_unsub_token(old_unsub) == (None, None)
    monkeypatch.setenv("CAMPAIGNS_LEGACY_SECRET", OLD)
    assert A.verify_unsub_token(old_unsub) == ("c1", "k1")
    # a token signed with the old key is only accepted as a session, never as e.g. an MFA token
    mfa_old = jwt.encode({"sub": "u1", "type": "mfa"}, OLD, algorithm="HS256")
    try:
        A.decode_token(mfa_old)
        assert False, "old-key MFA token accepted"
    except jwt.InvalidTokenError:
        pass
