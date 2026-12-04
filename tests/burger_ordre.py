"""Ordre des boutons dans le menu burger : depuis les Paramètres et en édition en direct (6 designs).

Usage : python -I -X utf8 tests/burger_ordre.py [dossier_de_captures]
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
results = []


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
                sw.evaluate("(a) => chrome.storage.local.remove('uca_toolbar_draft').then(() => chrome.storage.local.set({ uca_design: a, uca_toolbar: { burger: true } }))", did)
                # --- Paramètres
                st = ctx.new_page(); st.on("pageerror", lambda e: errors.append(str(e)))
                st.goto(f"{base}/settings.html#barre"); st.wait_for_selector("#tbPreview")
                names = lambda: st.evaluate("() => Array.from(document.querySelectorAll('#tbMenuOrder li')).map((l) => l.dataset.id)")
                first = names()
                check(f"{did} : Paramètres : liste « Ordre dans le menu » avec les boutons du menu", len(first) >= 8 and "filters" in first and "notes" not in first, str(first))
                if not first:
                    st.close(); continue
                st.locator("#tbMenuOrder li[data-id=filters] button[title=Monter]").click(); st.wait_for_timeout(300)
                after = names()
                check(f"{did} : Paramètres : ↑ monte « Filtres » d'un rang", after.index("filters") == first.index("filters") - 1, f"{first} {after}")
                st.locator("#tbMenuOrder li[data-id=export]").drag_to(st.locator("#tbMenuOrder li[data-id=" + after[0] + "]"), target_position={"x": 20, "y": 4}); st.wait_for_timeout(400)
                after = names()
                check(f"{did} : Paramètres : glisser « Exporter » tout en haut", after[0] == "export", str(after))
                check(f"{did} : Paramètres : premier « Monter » et dernier « Descendre » inactifs", st.locator("#tbMenuOrder li").first.locator("button[title=Monter]").is_disabled() and st.locator("#tbMenuOrder li").last.locator("button[title=Descendre]").is_disabled())
                st.click("#tbSave"); st.wait_for_timeout(500)
                if SHOTS and did == "anime":
                    SHOTS.mkdir(parents=True, exist_ok=True); st.locator("#tbMenuOrder").screenshot(path=str(SHOTS / "menu-ordre-parametres.png"))
                st.close()
                pg = ctx.new_page(); pg.on("pageerror", lambda e, did=did: errors.append(f"[{did}] {e}"))
                menu = lambda: pg.evaluate("() => Array.from(document.querySelectorAll('#tbMenu li[data-menu-id]')).map((l) => l.dataset.menuId)")
                pg.goto(url); pg.wait_for_timeout(1600); pg.click("#tbBurger")
                real = menu()
                check(f"{did} : le vrai menu suit l'ordre choisi dans les Paramètres", real[:1] == ["export"] and real == [i for i in after if i in real], f"{after} / {real}")
                check(f"{did} : hors édition, pas de flèches dans le menu", pg.locator("#tbMenu .tb-mv").count() == 0)
                # --- édition en direct, dans le menu ouvert
                pg.goto(url + "?barre=edition"); pg.wait_for_selector("#tbLive"); pg.wait_for_timeout(1500)
                pg.click("#tbBurger"); start = menu()
                pg.locator(f"#tbMenu li[data-menu-id={start[2]}] .tb-mv[title=Monter]").click(); pg.wait_for_timeout(400)
                now = menu()
                check(f"{did} : édition : ↑ monte une ligne, le menu reste ouvert", now[1] == start[2] and pg.locator("#tbMenu.open").count() == 1, f"{start[:4]} {now[:4]}")
                pg.locator(f"#tbMenu li[data-menu-id={now[0]}] .tb-mv[title=Descendre]").click(); pg.wait_for_timeout(400)
                now2 = menu()
                check(f"{did} : édition : ↓ descend une ligne", now2[1] == now[0], f"{now[:4]} {now2[:4]}")
                a = pg.locator(f"#tbMenu li[data-menu-id={now2[3]}] button").first.bounding_box()
                b = pg.locator(f"#tbMenu li[data-menu-id={now2[0]}]").bounding_box()
                pg.mouse.move(a["x"] + 60, a["y"] + a["height"] / 2); pg.mouse.down(); pg.mouse.move(b["x"] + 60, b["y"] + 4, steps=10); pg.mouse.up(); pg.wait_for_timeout(500)
                now3 = menu()
                check(f"{did} : édition : glisser une ligne tout en haut", now3[0] == now2[3] and pg.locator("#tbMenu.open").count() == 1, f"{now2[:4]} {now3[:4]}")
                check(f"{did} : édition : rien d'enregistré avant le clic", (get("uca_toolbar") or {}).get("order", [])[:1] != [now3[0]])
                before = len(ctx.pages); here = pg.url
                pg.locator(f"#tbMenu li[data-menu-id=moodle] button").first.click(); pg.wait_for_timeout(500)
                check(f"{did} : édition : cliquer une ligne ne lance rien", len(ctx.pages) == before and pg.url == here)
                if SHOTS and did == "anime":
                    pg.screenshot(path=str(SHOTS / "menu-ordre-edition.png"))
                # --- la même liste que dans les Paramètres, dans le panneau d'édition
                pg.keyboard.press("Escape")
                listed = lambda sel: pg.evaluate("(s) => Array.from(document.querySelectorAll(s + ' li')).map((l) => l.dataset.id)", sel)
                panel = listed("#tbLiveMenuOrder")
                check(f"{did} : panneau d'édition : liste « Ordre dans le menu » à jour", [i for i in panel if i in now3] == now3, f"{panel} / {now3}")
                pg.locator(f"#tbLiveMenuOrder li[data-id={panel[2]}] button[title=Monter]").click(); pg.wait_for_timeout(400)
                p2 = listed("#tbLiveMenuOrder")
                check(f"{did} : panneau : ↑ monte d'un rang", p2[1] == panel[2], f"{panel[:4]} {p2[:4]}")
                pg.locator(f"#tbLiveMenuOrder li[data-id={p2[3]}]").drag_to(pg.locator(f"#tbLiveMenuOrder li[data-id={p2[0]}]"), target_position={"x": 40, "y": 3}); pg.wait_for_timeout(500)
                p3 = listed("#tbLiveMenuOrder")
                check(f"{did} : panneau : glisser tout en haut", p3[0] == p2[3], f"{p2[:4]} {p3[:4]}")
                pg.click("#tbBurger"); now3 = menu()
                check(f"{did} : panneau : le menu ☰ suit aussitôt", now3 == [i for i in p3 if i in now3], f"{p3} / {now3}")
                pg.keyboard.press("Escape")
                bar = listed("#tbLiveBarOrder")
                pg.locator(f"#tbLiveBarOrder li[data-id={bar[-1]}] button[title=Monter]").click(); pg.wait_for_timeout(500)
                xs = pg.evaluate("(ids) => ids.map((i) => document.querySelector('header [data-tb-id=\"' + i + '\"]').getBoundingClientRect().x)", listed("#tbLiveBarOrder"))
                check(f"{did} : panneau : « Ordre dans la barre » déplace aussi les boutons de la barre", len(xs) >= 2 and xs == sorted(xs) and listed("#tbLiveBarOrder")[-2] == bar[-1], f"{bar} {xs}")
                check(f"{did} : panneau : ne recouvre pas la barre", pg.evaluate("() => document.getElementById('tbLive').getBoundingClientRect().top >= document.querySelector('header').getBoundingClientRect().bottom"))
                check(f"{did} : panneau : « Enregistrer » reste à l'écran", pg.evaluate("() => { const r = document.getElementById('tbLiveSave').getBoundingClientRect(), p = document.getElementById('tbLive').getBoundingClientRect(); return p.top >= 0 && p.bottom <= innerHeight; }"))
                if SHOTS and did == "anime":
                    pg.screenshot(path=str(SHOTS / "menu-ordre-panneau.png"))
                pg.click("#tbLiveSave"); pg.wait_for_timeout(600)
                pg.goto(url); pg.wait_for_timeout(1600); pg.click("#tbBurger")
                check(f"{did} : enregistré : le menu garde ce nouvel ordre après rechargement", menu() == now3, f"{now3} / {menu()}")
                pg.close()
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:300])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
