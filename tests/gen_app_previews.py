"""Images de la liste « Design de l'agenda » de l'application Android (assets/design-previews/<id>.jpg).

Chaque image vient de la page embarquée du design, avec la même journée et les mêmes cours inventés (fixtures.py),
pour que les designs se comparent à contenu égal. À relancer quand un design change d'apparence.

Usage : python -I -X utf8 tests/gen_app_previews.py
"""
import datetime
import functools
import http.server
import io
import re
import sys
import threading
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import NO_REAL_SERVERS, ROOT  # noqa: E402

ASSETS = ROOT / "app" / "webview-app" / "app" / "src" / "main" / "assets"
SITE = ASSETS / "legacy-site"
OUT = ASSETS / "design-previews"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main():
    OUT.mkdir(exist_ok=True)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(SITE)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}/"
    # Un mardi de la semaine des cours inventés : la journée affichée est toujours remplie.
    today = datetime.date.today()
    tuesday = datetime.datetime.combine(today - datetime.timedelta(days=today.weekday() - 1), datetime.time(7, 40))
    with sync_playwright() as p:
        browser = p.chromium.launch(args=[NO_REAL_SERVERS])
        for design in sorted(d.name for d in (SITE / "designs").iterdir() if (d / "agenda.html").exists()):
            ctx = browser.new_context(service_workers="block", viewport={"width": 360, "height": 640},
                                      device_scale_factor=2, is_mobile=True, has_touch=True, locale="fr-FR",
                                      color_scheme="dark")  # comme dans l'application, qui force le thème sombre
            ctx.route(re.compile(r"^https?://(?!127\.0\.0\.1)"), lambda r: r.abort())
            page = ctx.new_page()
            page.clock.set_fixed_time(tuesday)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "choose.html")
            state = dict(seed(), uca_design=design, uca_usage={"v": "both", "at": 1}, uca_last_sync=tuesday.isoformat())
            page.evaluate("(s) => localStorage.setItem('uca_store', JSON.stringify(s))", state)
            page.goto(base + f"designs/{design}/agenda.html")
            page.wait_for_timeout(2500)
            if errors:
                sys.exit(f"{design} : erreur dans la page : {errors[0]}")
            # La page de test n'a pas de partie native : on remet la ligne que l'application affiche après une synchro.
            page.evaluate("""(t) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
                while ((n = w.nextNode())) if (n.nodeValue.includes('Aucune donnée')) n.nodeValue = t; }""",
                          f"Dernière synchro : {tuesday:%d/%m/%Y %H:%M}")
            shot = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
            shot.resize((540, 960), Image.LANCZOS).save(OUT / f"{design}.jpg", quality=82, optimize=True)
            print(f"{design}.jpg : {(OUT / f'{design}.jpg').stat().st_size // 1024} Ko")
            ctx.close()
        browser.close()
    srv.shutdown()


if __name__ == "__main__":
    main()
