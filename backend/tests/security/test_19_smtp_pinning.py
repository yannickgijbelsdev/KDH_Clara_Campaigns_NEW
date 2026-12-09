"""SMTP to a company's own server connects to the address that passed the SSRF check.

A DNS answer that changes after the check (DNS rebinding) must not steer the
connection somewhere else: the host is resolved once and that address is used.
"""
import asyncio
import socket

import pytest

import email_util
import security as SEC


async def _fake_smtp_server(seen):
    async def handle(reader, writer):
        seen.append(writer.get_extra_info("sockname")[0])
        writer.write(b"220 test ready\r\n")
        await writer.drain()
        while line := await reader.readline():
            cmd = line[:4].upper()
            if cmd in (b"EHLO", b"HELO"):
                writer.write(b"250 test\r\n")
            elif cmd == b"QUIT":
                writer.write(b"221 bye\r\n")
                await writer.drain()
                break
            else:
                writer.write(b"250 ok\r\n")
            await writer.drain()
        writer.close()
    return await asyncio.start_server(handle, "127.0.0.1", 0)


def test_connection_uses_the_checked_address_even_if_dns_changes(monkeypatch):
    lookups = []

    async def run():
        seen = []
        server = await _fake_smtp_server(seen)
        port = server.sockets[0].getsockname()[1]
        real = socket.getaddrinfo

        def flipping_dns(host, p, *a, **kw):
            lookups.append(host)
            # First answer: the (pretend-public) test server. Any later answer: an internal address.
            ip = "127.0.0.1" if len(lookups) == 1 else "10.0.0.1"
            return real(ip, p, *a, **kw)

        monkeypatch.setattr(SEC.socket, "getaddrinfo", flipping_dns)
        monkeypatch.setattr(SEC, "_is_public", lambda a: a == "127.0.0.1")
        monkeypatch.setattr(SEC, "ALLOWED_SMTP_PORTS", set(SEC.ALLOWED_SMTP_PORTS) | {port})
        await email_util.smtp_test_connection({"host": "mail.example.test", "port": port, "security": "none"})
        server.close()
        return seen

    seen = asyncio.run(run())
    assert lookups == ["mail.example.test"]          # resolved exactly once…
    assert seen == ["127.0.0.1"]                     # …and connected to that checked address


def test_internal_addresses_are_refused_before_connecting(monkeypatch):
    def internal(host, p, *a, **kw):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.1.2.3", p))]
    monkeypatch.setattr(SEC.socket, "getaddrinfo", internal)
    with pytest.raises(Exception) as e:
        asyncio.run(email_util.smtp_test_connection({"host": "mail.example.test", "port": 587, "security": "starttls"}))
    assert "not allowed" in str(e.value.detail if hasattr(e.value, "detail") else e.value)
