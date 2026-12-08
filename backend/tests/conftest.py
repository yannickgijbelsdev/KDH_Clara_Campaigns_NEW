"""Shared settings for the backend tests.

Passwords never live in this repository. Tests that log in as the admin read
the password from the CAMPAIGNS_TEST_ADMIN_PASSWORD environment variable.

The test_*.py files directly in this folder are older end-to-end tests that
call a running server (REACT_APP_BACKEND_URL) and its MongoDB. They only run
when CAMPAIGNS_LIVE_TESTS=1. The security tests in security/ run on their own.
"""
import os
import pytest

ADMIN_TEST_PASSWORD = os.environ.get("CAMPAIGNS_TEST_ADMIN_PASSWORD", "")


@pytest.fixture
def admin_password():
    if not ADMIN_TEST_PASSWORD:
        pytest.skip("Set CAMPAIGNS_TEST_ADMIN_PASSWORD to run tests that log in as the admin.")
    return ADMIN_TEST_PASSWORD


# The live-server tests need a running backend and its database; without
# CAMPAIGNS_LIVE_TESTS=1 they are not even collected.
if os.environ.get("CAMPAIGNS_LIVE_TESTS") != "1":
    collect_ignore_glob = ["test_*.py", "backend_test.py"]
