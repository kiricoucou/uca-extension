"""Icônes de la barre : elles restent après avoir déplacé des boutons, et une case permet de les afficher ou non (6 designs).

Usage : python -I -X utf8 tests/barre_icones.py [dossier_de_captures]
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
results = []
# boutons à texte : chacun doit montrer une icône quand la case est cochée, aucune quand elle ne l'est pas
BUTTONS = ["#notesBtn", "#tasksBtn", "header > a[href*='moodle.uca.fr']", "header > a[href*='mail.uca']", "#filterBtn", "#exportBtn", "#settingsBtn", "#designBtn", "#syncBtn"]
ICONS = """(sels) => sels.filter((s) => { const b = document.querySelector(s); if (!b) return false;
  const seen = (e) => e.getBoundingClientRect().width > 3 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden';
  const picture = Array.from(b.querySelectorAll('svg, img, .tb-ico')).some(seen);
  const emoji = /\\p{Extended_Pictographic}/u.test(b.innerText);
  return !(picture || emoji); })"""
SHOWN = """(sels) => sels.filter((s) => { const b = document.querySelector(s); if (!b) return false;
  return Array.from(b.querySelectorAll('svg, img, .tb-ico')).some((e) => e.getBoundingClientRect().width > 3 && getComputedStyle(e).display !== 'none') || /\\p{Extended_Pictographic}/u.test(b.innerText); })"""
# l'ordre de la photo : boutons déplacés, ceux du HTML d'avant le saut de ligne passent en bas et inversement
MOVED = {"order": ["today", "notes", "tasks", "moodle", "mail", "filters", "export", "help", "settings", "design", "account", "bell", "sync", "absences", "links"], "firstRow": 0}


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"), flush=True)


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1500, "height": 900})
        errors = []
        get = lambda k: sw.evaluate("(k) => chrome.storage.local.get(k).then((d) => d[k] || null)", k)
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
            for d in designs():
                did = d["id"]; print("# design", did, flush=True)
                url = f"{base}/{d['folder']}/agenda.html"
                for width in (1500, 1280):
                    sw.evaluate("(a) => chrome.storage.local.remove(['uca_toolbar', 'uca_toolbar_draft']).then(() => chrome.storage.local.set({ uca_design: a }))", did)
                    pg = ctx.new_page(); pg.set_viewport_size({"width": width, "height": 800}); pg.on("pageerror", lambda e, did=did: errors.append(f"[{did}] {e}"))
                    pg.goto(url); pg.wait_for_timeout(1800)
                    fit0 = pg.evaluate("() => Number(document.querySelector('header').dataset.fit || 0)")
                    missing = pg.evaluate(ICONS, BUTTONS)
                    check(f"{did} {width} : barre d'origine : toutes les icônes", not missing, f"niveau {fit0} {missing}")
                    sw.evaluate("(c) => chrome.storage.local.set({ uca_toolbar: c })", MOVED); pg.reload(); pg.wait_for_timeout(1800)
                    fit = pg.evaluate("() => Number(document.querySelector('header').dataset.fit || 0)")
                    missing = pg.evaluate(ICONS, BUTTONS)
                    check(f"{did} {width} : boutons déplacés : toutes les icônes restent", not missing, f"niveau {fit} {missing}")
                    check(f"{did} {width} : boutons déplacés : la barre n'est pas resserrée à tort", fit <= max(fit0, 2) + 1, f"avant {fit0}, après {fit}")
                    if SHOTS and width == 1280 and did == "studio":
                        SHOTS.mkdir(parents=True, exist_ok=True); pg.screenshot(path=str(SHOTS / "icones-oui.png"), clip={"x": 0, "y": 0, "width": width, "height": 150})
                    pg.close()
                # --- la case, dans les Paramètres
                sw.evaluate("() => chrome.storage.local.remove(['uca_toolbar', 'uca_toolbar_draft'])")
                st = ctx.new_page(); st.on("pageerror", lambda e: errors.append(str(e)))
                st.goto(f"{base}/settings.html#barre"); st.wait_for_selector("#tbPreview")
                box = st.locator("#tbIcons")
                check(f"{did} : Paramètres : case « Afficher les icônes », cochée par défaut", box.count() == 1 and box.is_checked())
                if not box.count():
                    st.close(); continue
                box.uncheck(); st.wait_for_timeout(300); st.click("#tbSave"); st.wait_for_timeout(500); st.close()
                check(f"{did} : décoché puis enregistré", (get("uca_toolbar") or {}).get("icons") is False)
                pg = ctx.new_page(); pg.set_viewport_size({"width": 1500, "height": 800}); pg.on("pageerror", lambda e, did=did: errors.append(f"[{did}] {e}"))
                pg.goto(url); pg.wait_for_timeout(1800)
                shown = pg.evaluate(SHOWN, BUTTONS)
                check(f"{did} : case décochée : plus d'icônes sur les boutons à texte", not shown, str(shown))
                empty = pg.evaluate("() => Array.from(document.querySelectorAll('header [data-tb-id]')).filter((e) => e.offsetWidth > 0 && !e.innerText.trim() && !Array.from(e.querySelectorAll('svg, img')).some((i) => i.getBoundingClientRect().width > 3)).map((e) => e.dataset.tbId)")
                check(f"{did} : case décochée : aucun bouton vide", not empty, str(empty))
                if SHOTS and did == "studio":
                    pg.screenshot(path=str(SHOTS / "icones-non.png"), clip={"x": 0, "y": 0, "width": 1500, "height": 150})
                # --- la même case en édition en direct
                pg.goto(url + "?barre=edition"); pg.wait_for_selector("#tbLive"); pg.wait_for_timeout(1500)
                pg.check("#tbLiveIcons"); pg.wait_for_timeout(600)
                missing = pg.evaluate(ICONS, BUTTONS)
                check(f"{did} : édition en direct : recocher remet les icônes tout de suite, sans enregistrer", not missing and get("uca_toolbar")["icons"] is False, str(missing))
                pg.click("#tbLiveSave"); pg.wait_for_timeout(500)
                check(f"{did} : « Enregistrer » garde les icônes", get("uca_toolbar").get("icons") is True)
                pg.close()
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:300])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
