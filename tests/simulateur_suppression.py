"""Page « Simuler ma moyenne » : supprimer puis rétablir un vrai contrôle, sans toucher au relevé enregistré.

Usage : python -I -X utf8 tests/simulateur_suppression.py
"""
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


def ev(label, coeff, note):
    return {"label": label, "key": label, "coeff": coeff, "note": note, "moy": 11, "maxi": 19, "mini": 4}


# Notes de jury présentes sur la matière et l'UE : elles doivent être recalculées après une suppression.
RELEVE = {"ue": [{"label": "UE 1.1", "coeff": 5, "note": 10, "matieres": [
    {"label": "R1.01 : Dev", "coeff": 1, "note": 10, "evals": [ev("DS1", 1, 16), ev("TP", 1, 4)]}]}]}


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1200, "height": 900})
        errors = []
        try:
            data = seed(); data["uca_releve_notes"] = RELEVE; data["uca_scales"] = {}; data["uca_moodle"] = None
            sw.evaluate("(d) => chrome.storage.local.set(d)", data)
            page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/simuler.html"); page.wait_for_selector("table.sim-tbl")
            avg = lambda: page.inner_text("#kpiAvg")
            check("départ : 10 / 20", avg() == "10 / 20", avg())
            check("un bouton « Supprimer » par vrai contrôle", page.locator("button.sim-del:text('Supprimer')").count() == 2)
            page.click("button[aria-label='Supprimer TP dans la simulation']")
            check("TP supprimé : moyenne simulée 16", avg() == "16 / 20", avg())
            check("écart affiché", "+6" in page.inner_text("#kpiAvgDiff"), page.inner_text("#kpiAvgDiff"))
            check("compteur de suppressions à 1", page.inner_text("#kpiRemoved") == "1")
            row = page.locator("tr.sim-removed")
            check("ligne barrée avec sa vraie note", row.count() == 1 and "4" in row.inner_text() and "Rétablir" in row.inner_text(), row.all_inner_texts())
            page.click("button[aria-label='Rétablir TP dans la simulation']")
            check("rétabli : retour à 10", avg() == "10 / 20", avg())
            page.click("button[aria-label='Supprimer DS1 dans la simulation']")
            page.click("button[aria-label='Supprimer TP dans la simulation']")
            check("tous supprimés : plus de moyenne", avg() == "—", avg())
            page.click("#simResetBtn")
            check("Réinitialiser rétablit tout", avg() == "10 / 20" and page.locator("tr.sim-removed").count() == 0 and page.inner_text("#kpiRemoved") == "0")
            stored = sw.evaluate("() => chrome.storage.local.get('uca_releve_notes')")["uca_releve_notes"]
            check("relevé enregistré intact", json.dumps(stored, sort_keys=True) == json.dumps(RELEVE, sort_keys=True))
            page.click("button[aria-label='Supprimer TP dans la simulation']")
            if len(sys.argv) > 1: page.locator("table.sim-tbl").screenshot(path=sys.argv[1])
            page.set_viewport_size({"width": 390, "height": 800})
            page.locator("tr.sim-removed").scroll_into_view_if_needed()
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:200])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
