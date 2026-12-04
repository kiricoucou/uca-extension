"""Simulateur d'objectif : compositions prédéfinies d'évaluations fictives, utilisables même quand le relevé n'a plus rien à venir.

Usage : python -I -X utf8 tests/simulateur_compositions.py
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
    return {"label": label, "key": label, "coeff": coeff, "note": note, "moy": 11 if note is not None else None, "maxi": 19 if note is not None else None, "mini": 4 if note is not None else None}


RELEVE = {"ue": [
    {"label": "UE 1.1 Réaliser", "coeff": 5, "note": None, "matieres": [
        {"label": "R1.01 : Dev", "coeff": 3, "note": None, "evals": [ev("DS1", 1, 14), ev("TP", 2, 9)]},
        {"label": "R1.02 : Web", "coeff": 2, "note": None, "evals": [ev("Projet", 2, 12)]}]},
    {"label": "UE 1.2 Optimiser", "coeff": 4, "note": None, "matieres": [
        {"label": "R1.03 : Maths", "coeff": 2, "note": None, "evals": [ev("DS1", 3, 8), ev("DS2", 3, 7)]}]},
]}


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1400, "height": 900})
        errors = []
        try:
            data = seed(); data["uca_releve_notes"] = RELEVE
            sw.evaluate("(d) => chrome.storage.local.set(d)", data)
            page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/designs/professionnel/agenda.html"); page.wait_for_timeout(1500)
            page.click("#notesBtn"); page.wait_for_timeout(700)
            check("relevé sans évaluation à venir : le sélecteur de composition est quand même là", page.locator("#simPreset").count() == 1)
            n = page.locator("#simPreset option").count()
            check("beaucoup de compositions prédéfinies (au moins 14, plus « Mon relevé » et « Personnalisée »)", n >= 14, str(n))
            txt = page.inner_text("#notesPanel")
            check("message : « choisis une composition ci-dessus pour simuler » (plus de cul-de-sac)", "choisis une composition ci-dessus pour simuler" in txt and page.locator("#simOut").count() == 0, txt[-300:])
            page.select_option("#simPreset", "ds1"); page.wait_for_timeout(500)
            check("composition « 1 DS final par matière (coeff 2) » : le simulateur apparaît avec les matières et les UE", page.locator("#simScope").count() == 1 and page.locator("#simScope option").count() >= 4, str(page.locator("#simScope option").all_inner_texts()))
            out = page.inner_text("#simOut")
            check("résultat : « Il faut au moins … pour atteindre … » sur les évaluations fictives", "pour atteindre" in out or "Impossible" in out or "déjà atteint" in out, out)
            check("le résultat mentionne les évaluations simulées (3 matières × coeff 2 = coeff 6 en moyenne générale)", "3 évaluations à venir (coeff 6)" in out or "coeff 6" in out, out)
            check("mention claire : fictif, rien n'est enregistré", "Rien n'est enregistré" in page.inner_text("#notesPanel"))
            stored = sw.evaluate("() => chrome.storage.local.get('uca_releve_notes')")["uca_releve_notes"]
            check("le vrai relevé n'est jamais modifié par la simulation", json.dumps(stored, sort_keys=True) == json.dumps(RELEVE, sort_keys=True))
            page.select_option("#simPreset", "tpdsproj"); page.wait_for_timeout(500)
            out2 = page.inner_text("#simOut")
            check("autre composition (TP 1 + DS 2 + projet 2) : 9 évaluations fictives (coeff 15) en moyenne générale", "9 évaluations à venir (coeff 15)" in out2, out2)
            page.select_option("#simPreset", "custom"); page.wait_for_timeout(500)
            page.fill("#simCustomN", "4"); page.locator("#simCustomN").dispatch_event("change"); page.wait_for_timeout(800)
            page.fill("#simCustomCoeff", "2"); page.locator("#simCustomCoeff").dispatch_event("change"); page.wait_for_timeout(800)
            out3 = page.inner_text("#simOut")
            check("composition personnalisée : 4 évaluations de coeff 2 par matière (12 au total, coeff 24)", "12 évaluations à venir (coeff 24)" in out3, out3)
            page.select_option("#simPreset", "none"); page.wait_for_timeout(500)
            check("retour à « Mon relevé tel quel » : plus rien à simuler, message de départ", "choisis une composition" in page.inner_text("#notesPanel"))
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:200])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
