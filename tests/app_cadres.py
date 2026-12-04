"""App Android : aucun cadre tiers dans la WebView de l'agenda (AndroidUCA est injecté dans toutes les frames).

Pages réellement embarquées dans l'APK, servies en local. La partie Kotlin n'est pas exécutée ici.

Usage : python -I -X utf8 tests/app_cadres.py
"""
import functools
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parent.parent / "app" / "webview-app" / "app" / "src" / "main" / "assets" / "legacy-site"
ANN = [{"id": "t", "contenu": {"titre": "Vidéo", "media": {"type": "youtube", "url": "https://www.youtube.com/embed/abc123?rel=0"}}}]
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"), flush=True)


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(SITE)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    with sync_playwright() as p:
        browser = p.chromium.launch()
        try:
            for folder in sorted(d.name for d in (SITE / "designs").iterdir() if (d / "agenda.html").exists()):
                page = browser.new_page()
                page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base) else r.abort())
                page.add_init_script("window.AndroidUCA = {};")
                page.goto(f"{base}/designs/{folder}/agenda.html")
                for _ in range(100):   # wait_for_function est bloqué par la CSP de la page (pas d'eval)
                    if page.evaluate("() => !!window.UCA_ANNONCES"):
                        break
                    page.wait_for_timeout(100)
                page.evaluate("(a) => window.UCA_ANNONCES.showQueue(a, 0)", ANN)
                page.wait_for_selector("#ucaAnnoncesRoot")
                link = page.locator("#ucaAnnoncesRoot a.uca-ann-video-link")
                href = link.get_attribute("href") if link.count() == 1 else None
                frames = page.locator("#ucaAnnoncesRoot iframe").count()
                check(f"{folder} : app : pas de cadre, un lien vers la vidéo", frames == 0 and href == "https://www.youtube.com/watch?v=abc123", f"cadres={frames} lien={href}")
                blocked = page.evaluate("""() => new Promise((res) => {
                  document.addEventListener('securitypolicyviolation', (e) => res(e.effectiveDirective));
                  const f = document.createElement('iframe'); f.src = 'https://www.youtube.com/embed/x'; document.body.appendChild(f);
                  setTimeout(() => res('aucun blocage'), 3000); })""")
                check(f"{folder} : app : la politique de la page bloque un cadre YouTube", blocked == "frame-src", blocked)
                page.close()
        finally:
            browser.close()
            server.shutdown()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if results and ok == len(results) else 1)


main()
