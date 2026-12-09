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


def test_links_in_the_email_reach_the_tracker_unescaped_and_redirect(client, db):
    """A real send: the href is HTML-escaped in the email, the tracker must still find the link."""
    from urllib.parse import parse_qs, urlparse
    import email_util
    html = ('<a href="https://www.instagram.com/studio.wonderland.show">IG</a>'
            '<a href="https://www.linkedin.com/company/koodh/?a=1&amp;b=2">LI</a>')
    _delivery(db, html)
    sent = email_util.personalize_html(html, "t1", "https://campaigns.koodh.com")
    for href in __import__("re").findall(r'href="(https://campaigns\.koodh\.com/api/track/click/t1\?u=[^"]+)"', sent):
        u = parse_qs(urlparse(href).query)["u"][0]
        r = client.get("/api/track/click/t1", params={"u": u}, follow_redirects=False)
        assert r.headers["location"] in ("https://www.instagram.com/studio.wonderland.show", "https://www.linkedin.com/company/koodh/?a=1&b=2")
    # Emails sent before the fix carry "&amp;" in u: still fine.
    r = client.get("/api/track/click/t1", params={"u": "https://www.linkedin.com/company/koodh/?a=1&amp;b=2"}, follow_redirects=False)
    assert r.headers["location"] == "https://www.linkedin.com/company/koodh/?a=1&b=2"


def test_links_in_a_test_email_work_but_only_for_links_in_that_newsletter(client, db):
    from datetime import datetime, timezone
    res = asyncio.run(db.campaigns.insert_one({"name": "c", "html": '<a href="https://www.facebook.com/wonderland">FB</a>', "company_id": "x"}))
    asyncio.run(db.test_sends.insert_one({"track_id": "test1", "campaign_id": str(res.inserted_id), "company_id": "x",
                                          "created_at": datetime.now(timezone.utc)}))
    r = client.get("/api/track/click/test1", params={"u": "https://www.facebook.com/wonderland"}, follow_redirects=False)
    assert r.headers["location"] == "https://www.facebook.com/wonderland"
    r = client.get("/api/track/click/test1", params={"u": "https://evil.example"}, follow_redirects=False)
    assert "evil.example" not in r.headers["location"]
    assert asyncio.run(db.deliveries.count_documents({})) == 0   # a test click is not counted anywhere
