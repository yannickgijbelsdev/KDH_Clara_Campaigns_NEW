"""1. No leaked default admin password; the seed never overwrites a password."""
import ast
import asyncio
import os
import subprocess

import pytest

import auth as A
import server
from conftest import BACKEND, REPO


def test_old_admin_password_not_in_repo():
    """Give the old password via OLD_ADMIN_PASSWORD (never written in the repo)."""
    old = os.environ.get("OLD_ADMIN_PASSWORD")
    if not old:
        pytest.skip("Set OLD_ADMIN_PASSWORD to scan the repository for it.")
    r = subprocess.run(["git", "grep", "-n", "-F", "-e", old], cwd=REPO, capture_output=True, text=True)
    assert r.returncode == 1 and not r.stdout, "the old admin password is still in tracked files"


def test_seed_has_no_built_in_credentials():
    tree = ast.parse((BACKEND / "server.py").read_text())
    for node in ast.walk(tree):
        if isinstance(node, ast.AsyncFunctionDef) and node.name == "_seed_admin":
            assert [a.arg for a in node.args.args] == ["email_env", "pw_env"]
            assert not node.args.defaults
        if isinstance(node, ast.Call) and getattr(node.func, "id", None) == "_seed_admin":
            args = [a.value for a in node.args if isinstance(a, ast.Constant)]
            assert args == ["ADMIN2_EMAIL", "ADMIN2_PASSWORD"], "the seed call may only name env variables"


def test_no_seed_without_env(client, db, monkeypatch):
    monkeypatch.delenv("ADMIN2_EMAIL", raising=False)
    monkeypatch.delenv("ADMIN2_PASSWORD", raising=False)
    asyncio.run(server._seed_admin("ADMIN2_EMAIL", "ADMIN2_PASSWORD"))
    assert asyncio.run(db.users.count_documents({})) == 0


def test_restart_does_not_change_existing_password(client, db, make_user, monkeypatch):
    email, password, _ = make_user(email="admin@example.com", role="admin")
    before = asyncio.run(db.users.find_one({"email": email}))["password_hash"]
    # Without ADMIN2_PASSWORD (the old fallback case) ...
    monkeypatch.setenv("ADMIN2_EMAIL", email)
    monkeypatch.delenv("ADMIN2_PASSWORD", raising=False)
    asyncio.run(server._seed_admin("ADMIN2_EMAIL", "ADMIN2_PASSWORD"))
    # ... and even with a different ADMIN2_PASSWORD set.
    monkeypatch.setenv("ADMIN2_PASSWORD", "Some-Other-Password-9")
    asyncio.run(server._seed_admin("ADMIN2_EMAIL", "ADMIN2_PASSWORD"))
    after = asyncio.run(db.users.find_one({"email": email}))["password_hash"]
    assert after == before
    assert A.verify_password(password, after)


def test_seed_creates_admin_once_from_env(client, db, monkeypatch):
    monkeypatch.setenv("ADMIN2_EMAIL", "new-admin@example.com")
    monkeypatch.setenv("ADMIN2_PASSWORD", "Fresh-Admin-Password-1")
    asyncio.run(server._seed_admin("ADMIN2_EMAIL", "ADMIN2_PASSWORD"))
    u = asyncio.run(db.users.find_one({"email": "new-admin@example.com"}))
    assert u and u["role"] == "admin"
