"""QR tracking from Clara: the API link can't be abused, tokens stay secret, workspaces stay apart."""
import asyncio

from fastapi import HTTPException

import qr_tracking as Q

FRONT = "https://campaigns.koodh.com"
TOKEN = "AbCdEfGhIjKlMnOpQrStUv123456"
LINK = f"https://clr.koodh.com/api/public/qr/k7m2p9qa/stats?token={TOKEN}"


def _stats(code="k7m2p9qa"):
    return {"qr": {"code": code, "label": "Poster Brussels", "target_url": "https://koodh.com", "tracking_enabled": True,
                   "tracking_url": f"https://clr.koodh.com/api/q/{code}"},
            "totals": {"scans": 12, "unique_scans": 9, "last_scan_at": "2026-12-08T10:00:00+00:00"},
            "by_day": [{"date": "2026-12-07", "scans": 5, "unique": 4}, {"date": "2026-12-08", "scans": 7, "unique": 5}],
            "by_device": [{"value": "mobile", "scans": 10, "unique": 8}], "by_os": [], "by_browser": [],
            "by_country": [{"value": "Belgium", "scans": 12, "unique": 9}], "by_city": [], "recent_scans": []}


def _fake_clara(monkeypatch, calls):
    async def fake(host, code, token, days=90):
        calls.append((host, code, token))
        if token != TOKEN:
            raise HTTPException(status_code=400, detail="Clara refused this link.")
        return _stats(code)
    monkeypatch.setattr(Q, "_fetch", fake)
    Q._cache.clear()


def _signin(make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)


def test_only_clara_api_links_are_accepted(client, make_user, login, monkeypatch):
    calls = []
    _fake_clara(monkeypatch, calls)
    _signin(make_user, login)
    bad = [
        "http://clr.koodh.com/api/public/qr/k7m2p9qa/stats?token=" + TOKEN,        # no https
        "https://evil.example/api/public/qr/k7m2p9qa/stats?token=" + TOKEN,        # other host
        "https://clr.koodh.com.evil.example/api/public/qr/k7m2p9qa/stats?token=" + TOKEN,
        "https://user@clr.koodh.com/api/public/qr/k7m2p9qa/stats?token=" + TOKEN,
        "https://clr.koodh.com:8443/api/public/qr/k7m2p9qa/stats?token=" + TOKEN,
        "https://clr.koodh.com/api/admin/users?token=" + TOKEN,                    # other path
        "https://clr.koodh.com/api/public/qr/../../admin/stats?token=" + TOKEN,
        "https://clr.koodh.com/api/public/qr/k7m2p9qa/stats",                      # no token
        "https://127.0.0.1/api/public/qr/k7m2p9qa/stats?token=" + TOKEN,
    ]
    for link in bad:
        r = client.post("/api/qr", json={"api_link": link}, headers={"Origin": FRONT})
        assert r.status_code == 400, link
    assert calls == []  # nothing was fetched for a refused link


def test_token_is_checked_stored_encrypted_and_never_returned(client, db, make_user, login, monkeypatch):
    calls = []
    _fake_clara(monkeypatch, calls)
    _signin(make_user, login)
    r = client.post("/api/qr", json={"api_link": LINK.replace(TOKEN, "Wrong" + TOKEN[5:])}, headers={"Origin": FRONT})
    assert r.status_code == 400
    r = client.post("/api/qr", json={"api_link": LINK}, headers={"Origin": FRONT})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["name"] == "Poster Brussels" and out["scans"] == 12
    stored = asyncio.run(db.qr_links.find_one({"id": out["id"]}))
    assert TOKEN not in str(stored)
    assert TOKEN not in client.get("/api/qr").text
    assert TOKEN not in client.get(f"/api/qr/{out['id']}/stats").text


def test_workspaces_cannot_see_each_others_qr_codes(client, make_user, login, monkeypatch):
    _fake_clara(monkeypatch, [])
    _signin(make_user, login)
    qid = client.post("/api/qr", json={"api_link": LINK}, headers={"Origin": FRONT}).json()["id"]
    client.cookies.clear()
    _signin(make_user, login)
    assert client.get(f"/api/qr/{qid}/stats").status_code == 404
    assert client.delete(f"/api/qr/{qid}", headers={"Origin": FRONT}).status_code == 404
    assert client.get("/api/qr").json()["items"] == []


def test_overview_adds_up_all_codes(client, make_user, login, monkeypatch):
    _fake_clara(monkeypatch, [])
    _signin(make_user, login)
    client.post("/api/qr", json={"api_link": LINK}, headers={"Origin": FRONT})
    client.post("/api/qr", json={"api_link": LINK.replace("k7m2p9qa", "z8x3c4vb")}, headers={"Origin": FRONT})
    ov = client.get("/api/qr/overview?days=30").json()
    assert ov["codes"] == 2 and ov["period_scans"] == 24
    assert ov["by_day"][-1] == {"date": "2026-12-08", "scans": 14, "unique": 10}


def test_adding_the_same_code_twice_keeps_one(client, make_user, login, monkeypatch):
    _fake_clara(monkeypatch, [])
    _signin(make_user, login)
    a = client.post("/api/qr", json={"api_link": LINK}, headers={"Origin": FRONT}).json()
    b = client.post("/api/qr", json={"api_link": LINK}, headers={"Origin": FRONT}).json()
    assert a["id"] == b["id"] and len(client.get("/api/qr").json()["items"]) == 1
