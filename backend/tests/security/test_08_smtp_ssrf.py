"""8. SMTP settings can't be used to reach the internal network."""
import socket

import pytest

import security as SEC


@pytest.fixture
def public_dns(monkeypatch):
    real = socket.getaddrinfo

    def fake(host, port, *a, **k):
        if host == "smtp.example.com":
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]
        if host == "internal.example.com":
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.1.2.3", port))]
        return real(host, port, *a, **k)
    monkeypatch.setattr(SEC.socket, "getaddrinfo", fake)


def _smtp(host, port=587):
    return {"host": host, "port": port, "security": "starttls", "username": "u",
            "password": "pw", "from_email": "news@example.com", "from_name": "News"}


@pytest.mark.parametrize("host", ["127.0.0.1", "10.0.0.1", "169.254.169.254", "localhost", "internal.example.com", "[::1]"])
def test_internal_hosts_are_refused(client, make_user, login, public_dns, host):
    email, pw, secret = make_user()
    login(email, pw, secret)
    r = client.put("/api/company/smtp", json=_smtp(host))
    assert r.status_code == 400


def test_only_mail_ports(client, make_user, login, public_dns):
    email, pw, secret = make_user()
    login(email, pw, secret)
    assert client.put("/api/company/smtp", json=_smtp("smtp.example.com", 22)).status_code == 400
    assert client.put("/api/company/smtp", json=_smtp("smtp.example.com", 587)).status_code == 200


def test_test_mail_error_is_generic(client, make_user, login, public_dns, monkeypatch):
    import server
    email, pw, secret = make_user()
    login(email, pw, secret)
    assert client.put("/api/company/smtp", json=_smtp("smtp.example.com")).status_code == 200

    async def boom(**kw):
        raise ConnectionRefusedError("Connect call failed ('93.184.216.34', 587) internal detail")
    monkeypatch.setattr(server.email_util, "send_newsletter_via_smtp", boom)
    r = client.post("/api/company/smtp/test")
    assert r.status_code == 400
    assert "93.184" not in r.text and "internal detail" not in r.text
