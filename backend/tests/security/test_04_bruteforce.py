"""4. Login and 2FA can't be brute-forced."""
import pyotp


def test_login_locks_account_whatever_the_forwarded_for(client, make_user):
    email, pw, _ = make_user()
    for i in range(5):
        r = client.post("/api/auth/login", json={"email": email, "password": "wrong"},
                        headers={"X-Forwarded-For": f"203.0.113.{i}"})
        assert r.status_code == 401
    r = client.post("/api/auth/login", json={"email": email, "password": pw},
                    headers={"X-Forwarded-For": "198.51.100.77"})
    assert r.status_code == 429


def test_forwarded_for_only_trusted_from_own_proxy(monkeypatch):
    import security as SEC
    from types import SimpleNamespace
    req = SimpleNamespace(client=SimpleNamespace(host="198.51.100.1"),
                          headers={"x-forwarded-for": "1.2.3.4"})
    assert SEC.client_ip(req) == "198.51.100.1"
    monkeypatch.setenv("TRUSTED_PROXY_IPS", "198.51.100.1")
    req.headers = {"x-forwarded-for": "6.6.6.6, 203.0.113.9"}
    assert SEC.client_ip(req) == "203.0.113.9"


def _mfa_token(client, email, pw):
    r = client.post("/api/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200
    return r.json()["mfa_token"]


def test_mfa_token_dies_after_five_wrong_codes(client, make_user):
    email, pw, secret = make_user()
    token = _mfa_token(client, email, pw)
    good = pyotp.TOTP(secret).now()
    wrong = "000000" if good != "000000" else "111111"
    for _ in range(5):
        r = client.post("/api/auth/mfa/verify", json={"mfa_token": token, "code": wrong})
        assert r.status_code == 401
    r = client.post("/api/auth/mfa/verify", json={"mfa_token": token, "code": good})
    assert r.status_code == 401
    assert "access_token" not in client.cookies


def test_totp_code_cannot_be_replayed(client, make_user):
    email, pw, secret = make_user()
    code = pyotp.TOTP(secret).now()
    r = client.post("/api/auth/mfa/verify", json={"mfa_token": _mfa_token(client, email, pw), "code": code})
    assert r.status_code == 200
    client.cookies.clear()
    r = client.post("/api/auth/mfa/verify", json={"mfa_token": _mfa_token(client, email, pw), "code": code})
    assert r.status_code == 401


def test_mfa_token_works_only_once(client, make_user):
    import time
    email, pw, secret = make_user()
    token = _mfa_token(client, email, pw)
    assert client.post("/api/auth/mfa/verify", json={"mfa_token": token, "code": pyotp.TOTP(secret).now()}).status_code == 200
    nxt = pyotp.TOTP(secret).at(time.time() + 30)
    assert client.post("/api/auth/mfa/verify", json={"mfa_token": token, "code": nxt}).status_code == 401
