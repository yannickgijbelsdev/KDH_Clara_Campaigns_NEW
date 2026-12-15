"""3. Campaign HTML can't run scripts inside the app."""
import re

from conftest import REPO

SRC = REPO / "frontend" / "src"


def _js_files():
    return [p for p in SRC.rglob("*.js")] + [p for p in SRC.rglob("*.jsx")]


def test_every_preview_iframe_is_sandboxed():
    found = 0
    for f in _js_files():
        for tag in re.findall(r"<iframe\b[^>]*>", f.read_text(), flags=re.S):
            found += 1
            m = re.search(r'sandbox="([^"]*)"', tag)
            assert m, f"{f.name}: iframe without sandbox"
            flags = m.group(1).split()
            if 'data-testid="support-live-frame"' in tag:
                # Koodh Support's live chat/call widget: Noxdock's own app on its own domain (noxdock.com), not
                # customer HTML. It needs scripts; "same-origin" there is Noxdock's origin, never Campaigns'.
                assert set(flags) <= {"allow-scripts", "allow-same-origin", "allow-forms", "allow-popups"}, f"{f.name}: widget sandbox too wide"
                assert "allow-top-navigation" not in tag
                continue
            # sandbox="" runs no scripts at all; never scripts plus same-origin.
            assert "allow-scripts" not in flags, f"{f.name}: sandbox allows scripts"
            assert "allow-same-origin" not in flags, f"{f.name}: sandbox allows same origin"
    assert found >= 3


def test_inline_html_is_sanitized():
    for f in _js_files():
        for m in re.finditer(r"dangerouslySetInnerHTML=\{\{\s*__html:\s*([^}]+)\}\}", f.read_text()):
            assert m.group(1).strip().startswith("safeHtml("), f"{f.name}: unsanitized HTML"
    lib = (SRC / "lib" / "safeHtml.js").read_text()
    assert "DOMPurify.sanitize" in lib


def test_session_token_not_stored_in_browser_storage():
    for f in _js_files():
        text = f.read_text()
        assert not re.search(r"localStorage\.setItem\(\s*[\"']clara_token", text), f.name
    api = (SRC / "lib" / "api.js").read_text()
    assert "Authorization" not in api, "the API client must not send a bearer token"
