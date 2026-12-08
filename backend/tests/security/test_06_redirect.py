"""6. The click tracker is not an open redirect."""
import asyncio

from conftest import FRONTEND


def test_unknown_track_id_does_not_redirect_out(client):
    r = client.get("/api/track/click/onbekend", params={"u": "https://evil.example"}, follow_redirects=False)
    assert r.status_code in (302, 307)
    assert "evil.example" not in r.headers["location"]
    assert r.headers["location"].startswith(FRONTEND)


def _delivery(db, html):
    res = asyncio.run(db.campaigns.insert_one({"name": "c", "html": html, "company_id": "x"}))
    asyncio.run(db.deliveries.insert_one({"track_id": "t1", "campaign_id": str(res.inserted_id),
                                          "clicked": False, "click_count": 0, "clicked_links": []}))


def test_link_not_in_campaign_is_refused(client, db):
    _delivery(db, '<a href="https://koodh.com/news">News</a>')
    r = client.get("/api/track/click/t1", params={"u": "https://evil.example"}, follow_redirects=False)
    assert "evil.example" not in r.headers["location"]


def test_link_in_campaign_redirects_and_counts(client, db):
    _delivery(db, '<a href="https://koodh.com/news?a=1&amp;b=2">News</a>')
    r = client.get("/api/track/click/t1", params={"u": "https://koodh.com/news?a=1&b=2"}, follow_redirects=False)
    assert r.headers["location"] == "https://koodh.com/news?a=1&b=2"
    assert asyncio.run(db.deliveries.find_one({"track_id": "t1"}))["click_count"] == 1


def test_javascript_link_is_refused(client, db):
    _delivery(db, '<a href="javascript:alert(1)">x</a>')
    r = client.get("/api/track/click/t1", params={"u": "javascript:alert(1)"}, follow_redirects=False)
    assert not r.headers["location"].startswith("javascript")
