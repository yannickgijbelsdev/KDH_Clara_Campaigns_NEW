"""Smaller points from the review."""
import asyncio

import email_util
import pytest


def test_category_update_cannot_read_other_company(client, db, make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    res = asyncio.run(db.categories.insert_one({"name": "Secret", "company_id": "someone-else"}))
    r = client.put(f"/api/categories/{res.inserted_id}", json={"name": "x"})
    assert r.status_code == 404
    assert "Secret" not in r.text


def test_footer_website_is_escaped_and_http_only():
    html = email_util.personalize_html("<p>x</p>", "t", "https://b", {"website": 'javascript:alert(1)'})
    assert "javascript:" not in html
    html = email_util.personalize_html("<p>x</p>", "t", "https://b", {"website": 'https://a.example/"><script>'})
    assert "<script>" not in html


def test_branding_refuses_non_http_website(client, make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    assert client.put("/api/company/branding", json={"website": "javascript:alert(1)"}).status_code == 400
    assert client.put("/api/company/branding", json={"website": "koodh.com"}).json()["website"] == "https://koodh.com"


@pytest.mark.parametrize("path", ["/docs", "/openapi.json"])
def test_api_docs_not_public(client, path):
    assert client.get(path).status_code == 404


def test_members_cannot_change_smtp_or_wipe_contacts(client, db, make_user, login):
    owner_email, *_ = make_user()
    owner = asyncio.run(db.users.find_one({"email": owner_email}))
    comp = asyncio.run(db.companies.find_one({"owner_id": str(owner["_id"])}))
    email, pw, secret = make_user()
    member = asyncio.run(db.users.find_one({"email": email}))
    asyncio.run(db.companies.update_one({"_id": comp["_id"]}, {"$set": {"member_ids": [str(member["_id"])]}}))
    login(email, pw, secret)
    h = {"X-Company-Id": str(comp["_id"])}
    assert client.delete("/api/contacts", headers=h).status_code == 403
    assert client.post("/api/subscribe/regenerate-key", headers=h).status_code == 403
    assert client.delete("/api/company/smtp", headers=h).status_code == 403


def test_repo_has_no_agent_notes_or_reports():
    import subprocess
    from conftest import REPO
    tracked = subprocess.run(["git", "ls-files", "memory", "test_reports", ".emergent"], cwd=REPO,
                             capture_output=True, text=True).stdout.strip()
    assert tracked == ""
