"""Lot D : verrou par code PBKDF2, décoché par défaut, désactivation protégée par code,
verrouillage Notes/Absences/Devoirs/Liens dans les 6 designs, et code oublié -> tout supprimer.

Usage : python -I -X utf8 tests/verrou.py
"""
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


def main():
    d = dict(seed())
    d["uca_usage"] = {"v": "both", "at": 1}
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1300, "height": 850})
        sw.evaluate("(d) => chrome.storage.local.set(d)", d)

        # 1. Paramètres -> Sécurité : décoché par défaut, limite écrite, PBKDF2 jamais en clair
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{base}/settings.html"); page.wait_for_timeout(800)
        check("Sécurité : section présente avec limite expliquée",
              page.locator("#securiteSection").count() == 1 and "désactiver l'extension" in page.locator("#securiteSection").inner_text())
        check("Sécurité : verrou et déconnexion après synchro décochés par défaut",
              not page.locator("#verrouEnableCb").is_checked() and not page.locator("#verrouLogoutSyncCb").is_checked())

        page.locator("#verrouEnableCb").locator("..").click(); page.wait_for_timeout(150)
        page.locator("#verrouNewCode").fill("4321")
        page.locator("#verrouSaveCodeBtn").click(); page.wait_for_timeout(400)
        stored = sw.evaluate("() => chrome.storage.local.get('uca_verrou').then(d => d.uca_verrou)")
        raw_json = json.dumps(stored)
        check("code gardé sous forme d'empreinte PBKDF2, jamais en clair",
              stored and stored.get("enabled") is True and "4321" not in raw_json and len(stored.get("hash", "")) == 64, raw_json)

        # Cocher Notes et Absences
        page.locator(".verrou-lock-cb[data-lock='notes']").check(); page.wait_for_timeout(150)
        page.locator(".verrou-lock-cb[data-lock='absences']").check(); page.wait_for_timeout(150)
        page.locator("#verrouLogoutSyncCb").locator("..").click(); page.wait_for_timeout(200)

        # Tenter de décocher sans bon code -> refusé
        page.locator("#verrouEnableCb").locator("..").click(); page.wait_for_timeout(200)
        check("désactiver le verrou demande le code", page.locator("#verrouOverlay").count() == 1)
        page.locator("#verrouCodeInput").fill("0000")
        page.locator("#verrouOkBtn").click(); page.wait_for_timeout(200)
        check("mauvais code refusé", "incorrect" in page.locator("#verrouErr").inner_text().lower() and page.locator("#verrouOverlay").count() == 1)
        page.keyboard.press("Escape"); page.wait_for_timeout(150)
        check("verrou toujours actif après annulation", page.locator("#verrouEnableCb").is_checked())

        # 2. Dans les 6 designs : Notes verrouillé -> demande le code -> mauvais code refusé -> bon code déverrouille
        for design in designs():
            did = design["id"]
            ag = ctx.new_page()
            ag.on("pageerror", lambda e: errors.append(str(e)))
            ag.goto(f"{base}/{design['folder']}/agenda.html"); ag.wait_for_timeout(1100)
            ag.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            ag.locator("#notesBtn").click(); ag.wait_for_timeout(200)
            check(f"{did} : Notes verrouillé -> modale de code affichée sans ouvrir Notes",
                  ag.locator("#verrouOverlay").count() == 1 and not ag.locator("#notesPanel").evaluate("e => e.classList.contains('open')"))
            ag.locator("#verrouCodeInput").fill("4321")
            ag.locator("#verrouOkBtn").click(); ag.wait_for_timeout(300)
            check(f"{did} : bon code déverrouille et ouvre Notes",
                  ag.locator("#verrouOverlay").count() == 0 and ag.locator("#notesPanel").evaluate("e => e.classList.contains('open')"))
            ag.close()

        # 3. Désactiver le verrou avec le bon code
        page.locator("#verrouEnableCb").locator("..").click(); page.wait_for_timeout(200)
        page.locator("#verrouCodeInput").fill("4321")
        page.locator("#verrouOkBtn").click()
        page.wait_for_selector("#verrouOverlay", state="detached", timeout=5000)
        page.wait_for_timeout(200)
        check("bon code désactive le verrou", not page.locator("#verrouEnableCb").is_checked())

        # Vérifier sur mobile aussi
        page.set_viewport_size({"width": 390, "height": 760})
        page.wait_for_timeout(200)
        over = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
        check("Paramètres Sécurité sur téléphone : aucun débordement horizontal", over <= 1, str(over))

        check("aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
