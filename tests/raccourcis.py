"""Barre d'outils (annuler la dernière action, remettre d'origine, séparateurs) et page raccourcis.html.

Usage : python -I -X utf8 tests/raccourcis.py
"""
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

        # 1. Édition en direct : séparateurs, Annuler la dernière action, Remettre d'origine
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{base}/designs/carnet/agenda.html?barre=edition"); page.wait_for_timeout(1200)
        page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
        check("édition en direct : bouton Annuler la dernière action présent (désactivé au départ)",
              page.locator("#tbLiveUndo").count() == 1 and page.locator("#tbLiveUndo").is_disabled())
        page.locator("#tbLiveSep").select_option("notes"); page.wait_for_timeout(300)
        check("séparateur ajouté après Notes", page.locator("header .tb-sep[data-tb-sep='notes']").count() == 1)
        check("bouton Annuler la dernière action activé après modification", not page.locator("#tbLiveUndo").is_disabled())
        page.locator("#tbLiveUndo").click(); page.wait_for_timeout(300)
        check("Annuler la dernière action retire le séparateur", page.locator("header .tb-sep").count() == 0)
        page.locator("#tbLiveSep").select_option("notes"); page.wait_for_timeout(300)
        page.locator("#tbLiveReset").click(); page.wait_for_timeout(300)
        check("Remettre d'origine réinitialise la barre", page.locator("header .tb-sep").count() == 0)
        page.close()

        # 2. settings.html -> lien raccourcis.html -> saisie, combinaisons réservées, conflits, exécution agenda
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{base}/settings.html"); page.wait_for_timeout(900)
        check("Paramètres : lien vers raccourcis.html présent", page.locator("#openShortcutsLink").count() == 1)
        page.locator("#openShortcutsLink").click(); page.wait_for_timeout(700)
        check("page raccourcis.html ouverte avec aperçu des boutons",
              "raccourcis.html" in page.url and page.locator("#scPreview .sc-btn-chip").count() >= 5)

        page.locator("#scPreview .sc-btn-chip[data-action-id='notes']").click(); page.wait_for_timeout(150)
        page.locator("#scCaptureBox").focus()
        # Combinaison réservée refusée (Ctrl+W)
        page.evaluate("""() => {
          document.getElementById('scCaptureBox').dispatchEvent(new KeyboardEvent('keydown', { key: 'w', ctrlKey: true, bubbles: true, cancelable: true }));
        }""")
        page.wait_for_timeout(150)
        check("combinaison réservée (Ctrl+W) refusée", "réservé" in page.locator("#scMsg").inner_text() and page.locator("#scSaveBtn").is_disabled())

        # Combinaison valide (Alt+Shift+N)
        page.evaluate("""() => {
          document.getElementById('scCaptureBox').dispatchEvent(new KeyboardEvent('keydown', { key: 'n', altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
        }""")
        page.wait_for_timeout(150)
        check("combinaison valide (Alt+Shift+N) acceptée", "disponible" in page.locator("#scMsg").inner_text() and not page.locator("#scSaveBtn").is_disabled())
        page.locator("#scSaveBtn").click(); page.wait_for_timeout(300)

        # Conflit signalé sur un autre bouton
        page.locator("#scPreview .sc-btn-chip[data-action-id='tasks']").click(); page.wait_for_timeout(150)
        page.evaluate("""() => {
          document.getElementById('scCaptureBox').dispatchEvent(new KeyboardEvent('keydown', { key: 'n', altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
        }""")
        page.wait_for_timeout(150)
        check("conflit signalé quand le raccourci est déjà pris", "Conflit" in page.locator("#scMsg").inner_text())

        # Vérification mobile sur raccourcis.html
        page.set_viewport_size({"width": 390, "height": 760})
        page.wait_for_timeout(200)
        over = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
        check("raccourcis.html sur téléphone : aucun débordement horizontal", over <= 1, str(over))

        # Exécution du raccourci dans tous les designs
        page.set_viewport_size({"width": 1300, "height": 850})
        for design in designs():
            did = design["id"]
            page.goto(f"{base}/{design['folder']}/agenda.html"); page.wait_for_timeout(1100)
            page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            page.keyboard.press("Alt+Shift+KeyN"); page.wait_for_timeout(300)
            check(f"{did} : raccourci Alt+Shift+N ouvre les Notes au premier plan",
                  page.locator("#notesPanel").evaluate("e => e.classList.contains('open')"))

        check("aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
