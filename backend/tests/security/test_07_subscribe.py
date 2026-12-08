"""7. The public form needs a confirmation and can't be flooded."""
import asyncio
import re


def _company(db):
    asyncio.run(db.companies.insert_one({"name": "Koodh", "api_key": "clr_test", "owner_id": "o1"}))
    return asyncio.run(db.companies.find_one({"api_key": "clr_test"}))


def test_unsubscribed_contact_stays_unsubscribed(client, db):
    c = _company(db)
    asyncio.run(db.contacts.insert_one({"company_id": str(c["_id"]), "email": "an@example.com", "status": "unsubscribed"}))
    r = client.post("/api/public/subscribe/clr_test", json={"email": "an@example.com", "first_name": "An"})
    assert r.status_code == 200
    assert asyncio.run(db.contacts.find_one({"email": "an@example.com"}))["status"] == "unsubscribed"


def test_new_signup_is_pending_until_confirmed(client, db):
    _company(db)
    r = client.post("/api/public/subscribe/clr_test", json={"email": "new@example.com"})
    assert r.status_code == 200
    assert asyncio.run(db.contacts.find_one({"email": "new@example.com"}))["status"] == "pending"
    mail = [m for m in client.sent_mail if m["to"] == "new@example.com"]
    assert mail, "a confirmation email is sent"
    link = re.search(r'href="([^"]+/api/public/confirm/[^"]+)"', mail[0]["html"]).group(1)
    path = link.split("campaigns.koodh.com", 1)[1]
    assert client.get(path).status_code == 200
    assert asyncio.run(db.contacts.find_one({"email": "new@example.com"}))["status"] == "subscribed"


def test_pending_contacts_get_no_campaigns(client, db):
    import server
    c = _company(db)
    asyncio.run(db.contacts.insert_one({"company_id": str(c["_id"]), "email": "p@example.com", "status": "pending"}))
    camp = {"_id": __import__("bson").ObjectId(), "html": "<p>x</p>"}
    res = asyncio.run(server._start_send(camp, str(c["_id"]), None, {"id": "u1"}))
    assert res.get("error") == "No recipients selected"


def test_subscribe_is_rate_limited_per_ip(client, db):
    _company(db)
    codes = [client.post("/api/public/subscribe/clr_test", json={"email": f"x{i}@example.com"}).status_code
             for i in range(12)]
    assert 429 in codes
