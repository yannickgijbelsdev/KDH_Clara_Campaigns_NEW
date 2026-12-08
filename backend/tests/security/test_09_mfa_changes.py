"""9. Replacing 2FA needs the password and a current code."""
import time

import pyotp
import pytest


@pytest.mark.parametrize("path", ["/api/auth/mfa/backup-codes", "/api/auth/mfa/reset/start"])
def test_requires_password_and_code(client, make_user, login, path):
    email, pw, secret = make_user()
    login(email, pw, secret)
    nxt = pyotp.TOTP(secret).at(time.time() + 30)
    assert client.post(path).status_code == 422
    assert client.post(path, json={"password": "wrong", "code": nxt}).status_code == 400
    assert client.post(path, json={"password": pw, "code": "123456" if nxt != "123456" else "654321"}).status_code == 400
    assert client.post(path, json={"password": pw, "code": nxt}).status_code == 200
