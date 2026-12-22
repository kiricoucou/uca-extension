"""Une annonce affichée par-dessus le tutoriel se ferme (« Compris ! », croix, Échap), et le tutoriel reste utilisable ensuite.
Le tutoriel bloque les clics hors de sa bulle : il ne doit pas bloquer ceux des fenêtres posées au-dessus de lui.

Usage : python -I -X utf8 tests/annonce_tutoriel.py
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
ANN = "(a) => UCA_ANNONCES.showQueue([a], 0)"
SHOWN = "() => !!document.getElementById('ucaAnnoncesRoot')"
TIP = "() => (document.querySelector('#uxTip .ux-prog-meta') || {}).textContent || ''"


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


def main():
    with sync_playwright() as p:
        for vp, tag in (({"width": 412, "height": 860}, "téléphone"), ({"width": 1300, "height": 850}, "PC")):
            ctx, sw, base = launch(p, viewport=vp)
            time.sleep(3)
            sw.evaluate("(d) => chrome.storage.local.set(d)", dict(seed()))
            pg = ctx.new_page(); errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); pg.wait_for_timeout(1500)
            pg.evaluate("() => { document.getElementById('ucaAnnoncesRoot')?.remove(); if (!document.getElementById('uxTip')) UCA_EXTRAS.startTour({ firstTime: true }); }")
            pg.wait_for_selector("#uxTip")
            for how in ("Compris !", "croix", "Échap"):
                pg.reload(); pg.wait_for_timeout(1500)
                pg.evaluate("() => { document.getElementById('ucaAnnoncesRoot')?.remove(); if (!document.getElementById('uxTip')) UCA_EXTRAS.startTour({ firstTime: true }); }")
                pg.evaluate(ANN, {**REAL, "id": "essai-" + how}); pg.wait_for_timeout(300)
                if how == "Échap":
                    pg.keyboard.press("Escape")
                else:
                    b = pg.locator("#ucaAnnoncesRoot .uca-ann-actions .uca-ann-btn").last if how == "Compris !" else pg.locator("#ucaAnnoncesRoot .uca-ann-close-btn").first
                    box = b.bounding_box(timeout=3000)
                    pg.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
                pg.wait_for_timeout(500)
                check(f"{tag}, {how} : l'annonce se ferme", not pg.evaluate(SHOWN))
                check(f"{tag}, {how} : le tutoriel est toujours là", "Étape 1" in pg.evaluate(TIP), pg.evaluate(TIP))
            pg.locator("#uxTip .ux-nav-r").click(timeout=3000); pg.wait_for_timeout(300)
            check(f"{tag} : le tutoriel avance ensuite", "Étape 2" in pg.evaluate(TIP), pg.evaluate(TIP))
            check(f"{tag} : aucune erreur JavaScript", not errors, errors[:2])
            ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
