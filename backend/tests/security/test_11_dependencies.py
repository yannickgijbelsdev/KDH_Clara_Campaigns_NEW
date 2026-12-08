"""11. No known-vulnerable dependencies."""
import shutil
import subprocess
import tempfile

import pytest

from conftest import BACKEND

REQ = BACKEND / "requirements.txt"


def test_python_jose_and_ecdsa_removed():
    names = {l.split("==")[0].strip().lower() for l in REQ.read_text().splitlines() if l.strip()}
    assert "python-jose" not in names and "ecdsa" not in names


def test_pip_audit_clean():
    exe = shutil.which("pip-audit")
    if not exe:
        pytest.skip("pip-audit is not installed")
    # Direct-URL packages (Emergent's own wheels) can't be audited from PyPI.
    lines = [l for l in REQ.read_text().splitlines() if l.strip() and " @ " not in l
             and not l.lower().startswith("emergentintegrations")]
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as f:
        f.write("\n".join(lines) + "\n")
    r = subprocess.run([exe, "-r", f.name], capture_output=True, text=True, timeout=900)
    if r.returncode != 0 and "Failed to" in (r.stderr or ""):
        pytest.skip("pip-audit could not reach the package index")
    assert r.returncode == 0, r.stdout + r.stderr
