"""Captures des deux styles de menu (assistant de première utilisation, choose.html) : « menu ☰ » et « deux lignes », prises sur la
vraie extension avec les données de démonstration. Résultat : onboarding/menu-*.jpg.
Usage : python -I -X utf8 tests/gen_menu_previews.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import ROOT, launch  # noqa: E402

OUT = ROOT / "onboarding"


def main():
    OUT.mkdir(exist_ok=True)
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1280, "height": 760})
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", dict(seed(), uca_tour_done=True, uca_design="studio"))
            for burger, name in ((False, "menu-rows"), (True, "menu-burger")):
                sw.evaluate("(b) => chrome.storage.local.set({ uca_toolbar: { burger: b } })", burger)
                pg = ctx.new_page()
                pg.goto(f"{base}/designs/studio/agenda.html"); pg.wait_for_timeout(2500)
                pg.evaluate("() => { document.querySelectorAll('#ucaAnnoncesRoot, #uxTip, #uxNews, .toast').forEach((n) => n.remove()); }")
                pg.wait_for_timeout(300)
                pg.screenshot(path=str(OUT / f"{name}-1.jpg"), quality=72, type="jpeg")
                if burger:
                    pg.locator("#tbBurger").click(); pg.wait_for_timeout(600)
                    pg.screenshot(path=str(OUT / f"{name}-2.jpg"), quality=72, type="jpeg")
                pg.close()
        finally:
            ctx.close()
    print(sorted((f.name, f.stat().st_size // 1024) for f in OUT.glob("*.jpg")))


if __name__ == "__main__":
    main()
