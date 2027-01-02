"""Refait, dans chaque langue, les captures qui viennent du site et de l'application web : <langue>/img/<nom>.webp.

- inst-01 et zip-01 : la page Installer traduite, avec le bouton entouré ;
- home, home-studio, etudes, lieux, agenda-… : l'application (app/shell.html) et l'agenda de chaque design, avec des cours inventés
  (tests/fixtures.py), traduits par demo-lang.js comme la démo de l'accueil.

Usage : python -I -X utf8 tools/gen_captures_site.py [nom …]
"""
import datetime
import functools
import http.server
import io
import json
import sys
import threading
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests"))
LANGS = ["en", "es", "uk"]
MONDAY, THURSDAY = datetime.datetime(2026, 11, 9, 10, 32), datetime.datetime(2026, 11, 12, 13, 31)
# nom : (onglet, design, thème, moment)
SHOTS = {"home": ("home", "anime", "dark", MONDAY), "home-studio": ("home", "studio", "light", MONDAY), "etudes": ("etudes", "anime", "dark", MONDAY), "lieux": ("lieux", "anime", "dark", MONDAY),
         "agenda-anime": ("agenda", "anime", "dark", MONDAY), "agenda-carnet": ("agenda", "carnet", "light", MONDAY), "agenda-professionnel": ("agenda", "professionnel", "light", MONDAY), "agenda-studio": ("agenda", "studio", "light", THURSDAY), "agenda-studio-sombre": ("agenda", "studio", "dark", THURSDAY)}
PAGES = {"inst-01": None, "zip-01": "zip"}
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def data(now, design):
    import fixtures

    class Day(datetime.date):
        @classmethod
        def today(cls):
            return cls(now.year, now.month, now.day)
    real = fixtures.datetime.date
    fixtures.datetime.date = Day
    try:
        s = fixtures.seed()
    finally:
        fixtures.datetime.date = real
    s.pop("uca_notes", None)
    return dict(s, uca_design=design, uca_usage={"v": "both", "at": 1}, uca_last_sync=now.isoformat(), uca_app_imported_at=int(now.timestamp() * 1000))


def save(png, dst):
    im = Image.open(io.BytesIO(png)).convert("RGB")
    if im.width == 1601:   # 1067 px à 150 % : un pixel de trop par rapport à la capture française
        im = im.crop((0, 0, 1600, 1075))
    im.save(dst, quality=84, method=5)


def shots(lang):
    want = set(sys.argv[1:]) or {*SHOTS, *PAGES}
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base, out, bad = f"http://127.0.0.1:{srv.server_address[1]}/", ROOT / lang / "img", []
    out.mkdir(parents=True, exist_ok=True)
    js, words = (ROOT / "demo-lang.js").read_text(encoding="utf-8"), json.loads((ROOT / lang / "demo.json").read_text(encoding="utf-8"))
    with sync_playwright() as p:
        b = p.chromium.launch()
        for name in PAGES:
            if name not in want:
                continue
            pg = b.new_page(viewport={"width": 1067, "height": 717}, device_scale_factor=1.5, color_scheme="light")
            pg.goto(base + lang + "/installer.html"); pg.wait_for_timeout(700)
            if PAGES[name]:
                pg.locator('[data-way="zip"], [data-tab="zip"], button:has-text("ZIP")').first.click()
            btn = pg.locator('a[href*="installer-windows.bat"]:visible, a[href*="uca-extension-chrome.zip"]:visible').first
            pg.evaluate("e => window.scrollBy({top: e.getBoundingClientRect().top - 570, behavior: 'instant'})", btn.element_handle()); pg.wait_for_timeout(900)
            r = btn.bounding_box()
            pg.evaluate("r => { const d = document.createElement('div'); d.style.cssText = `position:fixed;z-index:99999;left:${r.x - 11}px;top:${r.y - 10}px;width:${r.width + 22}px;height:${r.height + 20}px;border:5px solid #dc2626;border-radius:999px;box-sizing:border-box`; document.body.append(d); }", r)
            save(pg.screenshot(), out / f"{name}.webp"); pg.close()
        for name, (tab, design, theme, now) in SHOTS.items():
            if name not in want:
                continue
            ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR", timezone_id="Europe/Paris", color_scheme=theme, user_agent=IPHONE, service_workers="block")
            pg = ctx.new_page(); pg.on("pageerror", lambda e: bad.append(f"{lang} {name} : {e}"))
            if tab == "lieux":   # la carte apparaît en fondu : l'horloge doit avancer
                pg.clock.install(time=now)
            else:
                pg.clock.set_fixed_time(now)
            ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base) or "tile.openstreetmap.org" in r.request.url else r.fulfill(status=200, body=""))
            pg.goto(base + "404.html")
            pg.evaluate("([s, t]) => { localStorage.setItem('uca_store', JSON.stringify(s)); for (const k of ['uca_maps_consent', 'uca_install_seen']) localStorage.setItem(k, '1'); localStorage.setItem('uca_theme', t); }", [data(now, design), theme])
            pg.goto(base + "app/shell.html#" + tab); pg.wait_for_timeout(6000 if tab == "lieux" else 2200)
            for f in pg.frames:
                f.evaluate(js); f.evaluate("([d, l]) => UcaLang.apply(window, d, l)", [words, lang])
            pg.wait_for_timeout(500)
            save(pg.screenshot(), out / f"{name}.webp"); ctx.close()
        b.close()
    return lang, bad


if __name__ == "__main__":
    with ProcessPoolExecutor(3) as ex:
        for lang, bad in ex.map(shots, LANGS):
            print("ERR" if bad else "OK ", lang, *bad[:4])
