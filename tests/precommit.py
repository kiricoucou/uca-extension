"""Vérifications rapides pré-commit (< 10 s, sans navigateur).

Contrôle :
- syntaxe JavaScript (`node --check`)
- validité JSON (manifestes, config, designs)
- parité Chrome / Firefox / legacy-site (`tests/parity.py`)
- conformité des designs (`tests/check_design.py`)
- actualités à jour (`tests/gen_news.py --check`)
- pages traduites à jour (`tools/site_i18n.py --check`)
- signatures de annonces.json et version.json (`tests/signatures.js`)
- fins de ligne (.sh / .command en LF, .bat / .bat.src en CRLF)

Usage : python -I -X utf8 tests/precommit.py
"""
import json
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def js_files():
    pats = [
        "background.js", "content-bridge.js", "settings.js", "choose.js",
        "sw.js", "site-demo.js", "demo-lang.js", "mon-installation.js", "raccourcis.js",
    ]
    files = [ROOT / p for p in pats if (ROOT / p).exists()]
    for folder in ("core", "app"):
        files.extend(sorted((ROOT / folder).glob("*.js")))
    files.extend(sorted((ROOT / "designs").glob("*/design.js")))
    return files


def check_js():
    for f in js_files():
        r = subprocess.run(["node", "--check", str(f)], capture_output=True, text=True, encoding="utf-8")
        if r.returncode != 0:
            print(f"FAIL syntaxe JS : {f.relative_to(ROOT)}\n{r.stderr}")
            return False
    return True


def check_json():
    for name in ("manifest.json", "manifest.firefox.json", "designs/designs.json", "version.json", "app.webmanifest"):
        p = ROOT / name
        if not p.exists():
            continue
        try:
            json.loads(p.read_text(encoding="utf-8"))
        except Exception as e:
            print(f"FAIL JSON invalide : {name} ({e})")
            return False
    return True


def check_line_endings():
    ok = True
    lf_globs = [ROOT / ".githooks" / "pre-commit", *(ROOT / "tests").glob("*.sh.src"), *(ROOT / "extension").glob("*.sh"), *(ROOT / "extension").glob("*.command")]
    for p in lf_globs:
        if not p.exists():
            continue
        if b"\r\n" in p.read_bytes():
            print(f"FAIL CRLF interdit (doit être LF) : {p.relative_to(ROOT)}")
            ok = False
    crlf_globs = [*(ROOT / "tests").glob("*.bat.src"), *(ROOT / "extension").glob("*.bat")]
    for p in crlf_globs:
        if not p.exists():
            continue
        raw = p.read_bytes()
        if re.search(rb"(?<!\r)\n", raw):
            print(f"FAIL LF détecté (doit être CRLF) : {p.relative_to(ROOT)}")
            ok = False
    return ok


def run_script(*args):
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    if r.returncode != 0:
        print(f"FAIL {' '.join(args)}:\n{r.stdout}{r.stderr}")
        return False
    return True


def check_signatures():
    r = subprocess.run(["node", str(ROOT / "tests" / "signatures.js")], capture_output=True, text=True, encoding="utf-8")
    if r.returncode != 0:
        print(r.stdout + r.stderr)
    return r.returncode == 0


def main():
    t0 = time.time()
    ok = (
        check_js()
        and check_json()
        and check_line_endings()
        and check_signatures()
        and run_script("tests/parity.py")
        and run_script("tests/check_design.py")
        and run_script("tests/gen_news.py", "--check")
        and run_script("tools/site_i18n.py", "--check")
    )
    dt = time.time() - t0
    if ok:
        print(f"OK   precommit ({dt:.2f} s)")
        return 0
    print(f"FAIL precommit ({dt:.2f} s)")
    return 1


if __name__ == "__main__":
    sys.exit(main())
