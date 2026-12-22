"""Première installation : aucun design par défaut. L'assistant s'ouvre tout seul et pose trois questions, dans l'ordre : où sont les
notes (Odin, Moodle, les deux), quelle interface (menu ☰ ou deux lignes, avec captures), quel design. L'agenda s'ouvre après le choix.
Un design déjà choisi est respecté ; « Changer de design » n'affiche que les designs.

Usage : python -I -X utf8 tests/first_run.py [dossier_pour_les_captures]
"""
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import designs, launch  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def shot(pg, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        pg.screenshot(path=str(SHOTS / f"{name}.png"))


def stored(sw, key):
    return sw.evaluate("(k) => chrome.storage.local.get(k).then((d) => d[k] === undefined ? null : d[k])", key)


def wizard_tab(ctx, base, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        for pg in ctx.pages:
            if pg.url.startswith(f"{base}/choose.html"):
                return pg
        time.sleep(0.3)
    return None


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1280, "height": 800})
        try:
            sw.evaluate("() => chrome.storage.local.remove('uca_usage')")   # le banc d'essai le pose d'office : première utilisation réelle
            errors = []
            pg = wizard_tab(ctx, base)
            check("à l'installation, l'assistant s'ouvre tout seul", pg is not None, str([x.url for x in ctx.pages]))
            if not pg:
                return
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.bring_to_front(); pg.reload(); pg.wait_for_timeout(900)
            check("aucun agenda ouvert sans choix", not any(x.url.endswith("/agenda.html") for x in ctx.pages))
            check("aucun design par défaut mémorisé", stored(sw, "uca_design") is None)
            check("le popup reste le sélecteur tant que rien n'est choisi", sw.evaluate("chrome.action.getPopup({})").endswith("/choose.html"))
            # --- 1. où sont les notes
            check("étape 1 : « Où sont tes notes ? »", pg.locator("#title").inner_text() == "Où sont tes notes ?" and "1 sur 3" in pg.locator("#wizStep").inner_text())
            check("étape 1 : Odin, Moodle, les deux", pg.locator(".wiz-option").count() == 3)
            check("étape 1 : pas de bouton Retour, on peut passer", pg.locator("#wizBack").is_hidden() and pg.locator("#wizSkip").is_visible())
            shot(pg, "assistant-1-notes")
            pg.locator(".wiz-option[data-usage=odin]").click(); pg.wait_for_timeout(700)
            check("réponse « Odin » enregistrée, recherche Moodle coupée", (stored(sw, "uca_usage") or {}).get("v") == "odin" and (stored(sw, "uca_settings") or {}).get("moodleNotes") is False, [stored(sw, "uca_usage"), stored(sw, "uca_settings")])
            # --- 2. interface
            check("étape 2 : « Comment veux-tu l'interface ? »", pg.locator("#title").inner_text() == "Comment veux-tu l'interface ?" and "2 sur 3" in pg.locator("#wizStep").inner_text())
            check("étape 2 : menu ☰ et menu en 2 lignes", pg.locator(".card[data-style=burger]").count() == 1 and pg.locator(".card[data-style=rows]").count() == 1)
            loaded = pg.evaluate("() => Promise.all([...document.querySelectorAll('.card[data-style] img')].map((i) => { i.loading = 'eager'; return i.decode().then(() => i.naturalWidth > 600, () => false); }))")
            check("étape 2 : les captures s'affichent (2 pour le menu ☰, 1 pour les deux lignes)", loaded == [True, True, True], loaded)
            burger = pg.locator(".card[data-style=burger]")
            cap = burger.locator(".caption").inner_text()
            burger.locator(".nav.next").click(); pg.wait_for_timeout(600)
            check("étape 2 : on navigue entre les captures", burger.locator(".caption").inner_text() != cap, cap)
            burger.locator(".slide").nth(1).click(); pg.wait_for_timeout(300)
            check("étape 2 : une capture s'agrandit", pg.locator("#lightbox.open").count() == 1)
            pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
            shot(pg, "assistant-2-interface")
            pg.locator("#wizBack").click(); pg.wait_for_timeout(600)
            check("Retour : étape 1, la réponse donnée est mise en évidence", pg.locator(".wiz-option.current[data-usage=odin]").count() == 1)
            pg.locator(".wiz-option[data-usage=both]").click(); pg.wait_for_timeout(700)
            check("« Les deux » : recherche Moodle activée", (stored(sw, "uca_settings") or {}).get("moodleNotes") is True)
            sw.evaluate("() => chrome.storage.local.set({ uca_toolbar: { burger: false, order: ['mail', 'notes'] } })")
            pg.locator(".card[data-style=burger] .choose-btn").click(); pg.wait_for_timeout(700)
            bar = stored(sw, "uca_toolbar") or {}
            check("menu ☰ choisi, les autres réglages de la barre conservés", bar.get("burger") is True and bar.get("order") == ["mail", "notes"], bar)
            # --- 3. design
            check("étape 3 : « Choisis ton design »", pg.locator("#title").inner_text() == "Choisis ton design" and "3 sur 3" in pg.locator("#wizStep").inner_text())
            check("étape 3 : tous les designs, aucun marqué « Actuel », pas de passage", pg.locator(".card").count() == len(designs()) and pg.locator(".tag").count() == 0 and pg.locator("#wizSkip").is_hidden())
            shot(pg, "assistant-3-design")
            pg.locator(".card", has_text="Lumen").locator(".choose-btn").click()
            pg.wait_for_url("**/designs/lumen/agenda.html", timeout=8000); pg.wait_for_timeout(2500)
            check("le design choisi est mémorisé et l'agenda s'ouvre", stored(sw, "uca_design") == "lumen")
            check("le popup suit le design choisi", sw.evaluate("chrome.action.getPopup({})").endswith("/designs/lumen/popup.html"))
            check("l'agenda a bien le menu ☰ choisi", pg.locator("#tbBurger").count() == 1)
            check("l'agenda ne repose pas la question Odin / Moodle", pg.locator("#usageOverlay").count() == 0)
            shot(pg, "assistant-4-agenda")
            # --- ensuite : plus d'assistant
            pg.goto(f"{base}/choose.html?change=1&tab=1"); pg.wait_for_timeout(900)
            check("« Changer de design » : seulement les designs", pg.locator("#wizBar").is_hidden() and pg.locator(".card").count() == len(designs()))
            check("« Changer de design » : un lien pour refaire l'assistant", pg.locator("#wizRedo").count() == 1)
            pg.locator("#wizRedo").click(); pg.wait_for_timeout(900)
            check("assistant rouvert avec un design déjà choisi : étape 1", pg.locator("#title").inner_text() == "Où sont tes notes ?" and pg.locator("#wizBar").is_visible())
            pg.locator("#wizSkip").click(); pg.wait_for_timeout(400); pg.locator("#wizSkip").click(); pg.wait_for_timeout(500)
            check("assistant rouvert : le design actuel est marqué, bouton « Garder »", pg.locator(".card.current .choose-btn").inner_text() == "Garder" and pg.locator(".tag").count() == 1)
            pg.goto(f"{base}/choose.html?tab=1"); pg.wait_for_timeout(900)
            check("adresse des installateurs avec un design choisi : pas d'assistant", pg.locator("#wizBar").is_hidden())
            # --- popup sans configuration
            sw.evaluate("() => chrome.storage.local.remove('uca_design').then(() => applyDesign())")
            pop = ctx.new_page(); pop.set_viewport_size({"width": 400, "height": 600}); pop.goto(f"{base}/choose.html"); pop.wait_for_timeout(900)
            check("popup avant configuration : un bouton « Commencer » (pas les designs)", pop.locator("#wizStart").count() == 1 and pop.locator(".card").count() == 0)
            check("aucune erreur JavaScript", not errors, errors)
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if results and ok == len(results) else 1)


if __name__ == "__main__":
    main()
