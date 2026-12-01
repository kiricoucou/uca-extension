"""Plusieurs comptes dans l'app web (PWA / iPhone) : section « Comptes » de l'écran Compte, données séparées par compte.

Usage : python -I -X utf8 tests/comptes_app.py
"""
import socket
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import NO_REAL_SERVERS, ROOT  # noqa: E402

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def main():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(ROOT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}/"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(args=[NO_REAL_SERVERS])
            ctx = browser.new_context(viewport={"width": 390, "height": 844}); pg = ctx.new_page(); errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(base + "app/shell.html"); pg.wait_for_timeout(600)
            pg.evaluate("(d) => { const s = Object.assign({}, d); s.uca_usage = { v: 'both', at: 1 }; localStorage.setItem('uca_store', JSON.stringify(s)); localStorage.setItem('uca_install_seen', '1'); }", seed())
            first = pg.evaluate("() => JSON.parse(localStorage.getItem('uca_store')).uca_events.length")
            pg.goto(base + "app/shell.html#compte"); pg.wait_for_timeout(1500)
            if not pg.locator("#profBox").count():
                pg.locator('#bottomNav button[data-tab="compte"]').click(); pg.wait_for_timeout(700)
            check("Compte : la section « Comptes » existe avec un compte actif", pg.locator("#profBox").count() == 1 and "actif" in pg.inner_text("#profBox"))
            pg.fill("#profNew", "Camille")
            pg.locator('[data-act="profAdd"]').click(); pg.wait_for_timeout(1200)
            st = pg.evaluate("() => JSON.parse(localStorage.getItem('uca_store'))")
            check("ajouter : nouveau compte actif, sans les cours de l'autre", st["uca_active_profile"] == "p2" and not st.get("uca_events"))
            check("ajouter : les cours du premier sont rangés à part", len(st["uca_profile_data_p1"]["uca_events"]) == first)
            check("ajouter : on est envoyé vers l'import", "import.html" in pg.url, pg.url)
            # Un compte vide renvoie vers l'import (normal) : on le remplit comme le ferait un import.
            pg.evaluate("(d) => { const s = JSON.parse(localStorage.getItem('uca_store')); s.uca_events = d.uca_events.slice(0, 1); s.uca_last_sync = 'B'; localStorage.setItem('uca_store', JSON.stringify(s)); }", seed())
            pg.goto(base + "app/shell.html#compte"); pg.wait_for_timeout(1500)
            if not pg.locator("#profBox").count():
                pg.locator('#bottomNav button[data-tab="compte"]').click(); pg.wait_for_timeout(700)
            check("la liste montre deux comptes", pg.locator("#profBox .prof-row").count() == 2)
            pg.locator('[data-act="profSwitch"]').first.click(); pg.wait_for_timeout(900)
            st = pg.evaluate("() => JSON.parse(localStorage.getItem('uca_store'))")
            check("repasser au premier : ses cours reviennent", st["uca_active_profile"] == "p1" and len(st.get("uca_events") or []) == first)
            pg.goto(base + "app/shell.html#compte"); pg.wait_for_timeout(1500)
            if not pg.locator("#profBox").count():
                pg.locator('#bottomNav button[data-tab="compte"]').click(); pg.wait_for_timeout(700)
            d = pg.locator('[data-act="profDelete"]').first
            d.click(); d.click(); pg.wait_for_timeout(900)
            st = pg.evaluate("() => JSON.parse(localStorage.getItem('uca_store'))")
            check("supprimer (deux clics) : un seul compte reste, sans reste de données", len(st["uca_profiles"]) == 1 and not any(k.startswith("uca_profile_data_") for k in st))
            check("aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
            browser.close()
    finally:
        server.terminate()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
