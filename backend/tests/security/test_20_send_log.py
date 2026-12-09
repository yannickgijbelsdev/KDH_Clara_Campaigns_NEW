"""Live send log: which newsletter went to which address, when, and whether it worked."""
import asyncio
import time

from bson import ObjectId

FRONT = "https://campaigns.koodh.com"


def _uid(db, email):
    return str(asyncio.run(db.users.find_one({"email": email}))["_id"])


def test_send_log_follows_the_send_and_hides_addresses_from_viewers(client, db, make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    ws = str(asyncio.run(db.companies.find_one({"owner_id": _uid(db, email)}))["_id"])
    h = {"Origin": FRONT, "X-Company-Id": ws}
    for i in range(3):
        assert client.post("/api/contacts", json={"email": f"reader{i}@example.com", "first_name": f"R{i}"}, headers=h).status_code == 200
    camp = client.post("/api/campaigns", json={"name": "Dec", "subject": "Hello", "html": "<p>Hi</p>"}, headers=h).json()
    assert client.post(f"/api/campaigns/{camp['id']}/send", json={}, headers=h).status_code == 200

    log = None
    for _ in range(50):
        log = client.get(f"/api/campaigns/{camp['id']}/send-log", headers=h).json()
        if log["campaign"]["status"] == "sent":
            break
        time.sleep(0.1)
    assert log["campaign"]["status"] == "sent" and log["total"] == 3
    assert log["sent"] + log["failed"] == 3 and log["queued"] == 0
    assert {e["email"] for e in log["entries"]} == {f"reader{i}@example.com" for i in range(3)}
    assert all(e["at"] and e["status"] in ("sent", "failed") for e in log["entries"])

    # A viewer sees that it went out, not to whom.
    client.cookies.clear()
    e2, p2, s2 = make_user()
    login(e2, p2, s2)
    mid = _uid(db, e2)
    asyncio.run(db.companies.update_one({"_id": ObjectId(ws)}, {"$addToSet": {"member_ids": mid}, "$set": {f"member_roles.{mid}": "viewer"}}))
    v = client.get(f"/api/campaigns/{camp['id']}/send-log", headers={"Origin": FRONT, "X-Company-Id": ws}).json()
    assert v["total"] == 3 and all("•••@example.com" in e["email"] and e["name"] is None for e in v["entries"])
    # And nobody outside the workspace sees anything.
    client.cookies.clear()
    e3, p3, s3 = make_user()
    login(e3, p3, s3)
    assert client.get(f"/api/campaigns/{camp['id']}/send-log", headers={"Origin": FRONT, "X-Company-Id": ws}).status_code == 404


def test_sending_now_lists_running_and_just_finished_sends_of_this_workspace_only(client, db, make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    ws = str(asyncio.run(db.companies.find_one({"owner_id": _uid(db, email)}))["_id"])
    h = {"Origin": FRONT, "X-Company-Id": ws}
    assert client.get("/api/sending", headers=h).json() == {"campaigns": []}
    client.post("/api/contacts", json={"email": "one@example.com"}, headers=h)
    camp = client.post("/api/campaigns", json={"name": "Dec", "subject": "Hi", "html": "<p>x</p>"}, headers=h).json()
    client.post(f"/api/campaigns/{camp['id']}/send", json={}, headers=h)
    for _ in range(50):
        rows = client.get("/api/sending", headers=h).json()["campaigns"]
        if rows and rows[0]["status"] == "sent":
            break
        time.sleep(0.1)
    assert rows[0]["id"] == camp["id"] and rows[0]["total"] == 1 and rows[0]["sent"] + rows[0]["failed"] == 1
    client.cookies.clear()
    e2, p2, s2 = make_user()
    login(e2, p2, s2)
    assert client.get("/api/sending", headers={"Origin": FRONT}).json() == {"campaigns": []}


def test_send_log_pages_through_everyone_200_at_a_time(client, db, make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    ws = str(asyncio.run(db.companies.find_one({"owner_id": _uid(db, email)}))["_id"])
    h = {"Origin": FRONT, "X-Company-Id": ws}
    camp = client.post("/api/campaigns", json={"name": "Big", "subject": "Hi", "html": "<p>x</p>"}, headers=h).json()
    asyncio.run(db.campaigns.update_one({"_id": ObjectId(camp["id"])}, {"$set": {"status": "sent", "send_total": 450}}))
    asyncio.run(db.deliveries.insert_many([
        {"track_id": f"t{i:04d}", "campaign_id": camp["id"], "company_id": ws, "email": f"p{i}@example.com",
         "status": "failed" if i % 50 == 0 else "sent", "created_at": f"2026-12-09T10:{i // 60:02d}:{i % 60:02d}+00:00"}
        for i in range(450)]))
    url = f"/api/campaigns/{camp['id']}/send-log"
    p1 = client.get(url, headers=h).json()
    assert (p1["page"], p1["pages"], p1["matching"], len(p1["entries"])) == (1, 3, 450, 200)
    assert p1["entries"][0]["email"] == "p449@example.com"            # newest first
    p3 = client.get(url, params={"page": 3}, headers=h).json()
    assert len(p3["entries"]) == 50 and p3["entries"][-1]["email"] == "p0@example.com"
    seen = {e["email"] for p in (1, 2, 3) for e in client.get(url, params={"page": p}, headers=h).json()["entries"]}
    assert len(seen) == 450                                             # everyone, once
    f = client.get(url, params={"status": "failed"}, headers=h).json()
    assert f["matching"] == 9 and all(e["status"] == "failed" for e in f["entries"])
    assert client.get(url, params={"status": "bogus"}, headers=h).status_code == 422
    assert client.get(url, params={"page": 99}, headers=h).json()["page"] == 3
