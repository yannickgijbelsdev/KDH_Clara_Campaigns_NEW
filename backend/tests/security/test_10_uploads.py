"""10. Only real PNG, JPEG, GIF and WebP images can be uploaded."""
import io

import pytest
from PIL import Image

SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'


def _png():
    buf = io.BytesIO()
    Image.new("RGB", (4, 4), "red").save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.parametrize("path", ["/api/auth/avatar", "/api/company/logo", "/api/upload/image"])
def test_svg_is_refused(client, make_user, login, path):
    email, pw, secret = make_user()
    login(email, pw, secret)
    r = client.post(path, files={"file": ("x.svg", SVG, "image/svg+xml")})
    assert r.status_code == 400
    # Lying about the type doesn't help either.
    r = client.post(path, files={"file": ("x.png", SVG, "image/png")})
    assert r.status_code == 400


def test_real_png_is_accepted_and_extension_comes_from_content(client, make_user, login):
    email, pw, secret = make_user()
    login(email, pw, secret)
    r = client.post("/api/upload/image", files={"file": ("evil.html", _png(), "text/html")})
    assert r.status_code == 200, r.text
    assert r.json()["url"].endswith(".png")
