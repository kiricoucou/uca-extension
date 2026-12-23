"""Annonces : une seule par jour (la plus importante), jamais pendant la visite guidée, et la visite attend l'annonce.

Usage : python -I -X utf8 tests/annonces_une_par_jour.py
"""
import json
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

results = []
REAL = json.loads((Path(__file__).resolve().parent.parent / "annonces.json").read_text(encoding="utf-8"))["annonces"][0]
SHOWN = "() => (document.querySelector('#ucaAnnoncesRoot h2') || {}).textContent || ''"
STATE = "() => new Promise((ok) => chrome.storage.local.get('uca_annonces_state', (d) => ok(d.uca_annonces_state || {})))"


def ann(i, prio):
    return {**REAL, "id": f"essai-{i}", "priorite": prio, "contenu": {**REAL["contenu"], "titre": f"Annonce {i}"}, "type": "info",
            "diffusion": {}, "actions": [{"id": "x", "texte": "Fermer", "type_action": "fermer"}]}


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1300, "height": 850})
        time.sleep(3)
        body = json.dumps({"annonces": [ann(1, 10), ann(2, 30), ann(3, 20)]})
        ctx.route("**/annonces.json.sig*", lambda r: r.fulfill(status=404, body=""))
        ctx.route("**/annonces.json*", lambda r: r.fulfill(status=200, content_type="application/json", body=body, headers={"Access-Control-Allow-Origin": "*"}))
        sw.evaluate("(d) => chrome.storage.local.set(d)", dict(seed()))
        url = f"{base}/{designs()[0]['folder']}/agenda.html"
        pg = ctx.new_page(); errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.add_init_script("window.__UCA_TEST_ANNONCES__ = true")

        def reset(state):
            sw.evaluate("(s) => chrome.storage.local.set({ uca_annonces_state: s })", state)
            pg.goto(url); pg.wait_for_timeout(2500)

        reset({"dismissed": []})
        check("la plus importante s'affiche seule", pg.evaluate(SHOWN) == "Annonce 2" and pg.locator("#ucaAnnoncesRoot .uca-ann-counter").count() == 0, pg.evaluate(SHOWN))
        pg.goto("about:blank"); pg.goto(url); pg.wait_for_timeout(2500)
        check("page rechargée sans l'avoir fermée : la même", pg.evaluate(SHOWN) == "Annonce 2", pg.evaluate(SHOWN))
        pg.locator("#ucaAnnoncesRoot .uca-ann-close-btn").click(); pg.wait_for_timeout(1500)
        check("fermée : aucune autre ne s'enchaîne", pg.evaluate(SHOWN) == "", pg.evaluate(SHOWN))
        pg.goto("about:blank"); pg.goto(url); pg.wait_for_timeout(2500)
        check("rechargée le même jour : rien", pg.evaluate(SHOWN) == "", pg.evaluate(SHOWN))
        st = pg.evaluate(STATE)
        check("l'annonce fermée est mémorisée", st.get("dismissed") == ["essai-2"], st)
        st["derniere"]["at"] -= 21 * 3600 * 1000; reset(st)
        check("le lendemain : la suivante par importance", pg.evaluate(SHOWN) == "Annonce 3", pg.evaluate(SHOWN))

        # Visite guidée ouverte : l'annonce attend sa fin.
        reset({"dismissed": ["essai-1", "essai-2", "essai-3"]})
        pg.evaluate("() => { if (!document.getElementById('uxTip')) UCA_EXTRAS.startTour({ firstTime: true, allowEscape: true }); }")
        pg.evaluate("() => new Promise((ok) => chrome.storage.local.set({ uca_annonces_state: { dismissed: [] } }, ok))"); pg.wait_for_timeout(1500)
        check("pas d'annonce pendant la visite guidée", pg.evaluate(SHOWN) == "" and pg.locator("#uxTip").count() == 1, pg.evaluate(SHOWN))
        pg.keyboard.press("Escape"); pg.wait_for_timeout(4500)
        check("l'annonce vient après la visite", pg.evaluate(SHOWN) == "Annonce 2", (pg.evaluate(SHOWN), pg.locator("#uxTip").count()))

        # Première ouverture (?tour=1) avec une annonce : l'annonce d'abord, la visite ensuite.
        sw.evaluate("() => chrome.storage.local.set({ uca_annonces_state: { dismissed: [] } })")
        pg.goto(url + "?tour=1"); pg.wait_for_timeout(3500)
        check("annonce affichée : la visite attend", pg.evaluate(SHOWN) == "Annonce 2" and pg.locator("#uxTip").count() == 0, (pg.evaluate(SHOWN), pg.locator("#uxTip").count()))
        pg.locator("#ucaAnnoncesRoot .uca-ann-close-btn").click(); pg.wait_for_timeout(2500)
        check("annonce fermée : la visite démarre", pg.locator("#uxTip").count() == 1)
        check("aucune erreur JavaScript", not errors, errors[:2])
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
