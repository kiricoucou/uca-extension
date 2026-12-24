"""Site public : l'agenda en ligne n'est accessible que sur iPhone et iPad ; ordinateur et Android sont renvoyés vers la
page d'installation. La démo de la page d'accueil et les applications (pont AndroidUCA) ne sont pas touchées.
Le site public est simulé : les requêtes vers kiricoucou.github.io sont servies depuis le dépôt, sans réseau.

Usage : python -I -X utf8 tests/web_iphone_seul.py
"""
import mimetypes
import sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BASE = "https://kiricoucou.github.io/uca-extension/"
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36"
PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"
PAGES = ["app/", "app/index.html?source=pwa", "app/shell.html", "app/simulation.html", "app/import.html", "designs/anime/agenda.html",
         "designs/lumen/agenda.html?demo=1", "choose.html", "settings.html"]
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


def serve(route):
    u = urlparse(route.request.url)
    if u.netloc != "kiricoucou.github.io":
        return route.abort()
    rel = u.path.replace("/uca-extension/", "", 1).lstrip("/")
    f = ROOT / (rel + "index.html" if rel.endswith("/") or not rel else rel)
    if not f.is_file():
        return route.fulfill(status=404, body="absent")
    route.fulfill(status=200, body=f.read_bytes(), content_type=mimetypes.guess_type(f.name)[0] or "application/octet-stream")


def visit(browser, ua, page_path, bridge=False):
    ctx = browser.new_context(user_agent=ua, service_workers="block")
    ctx.route("**/*", serve)
    if bridge:
        ctx.add_init_script("window.AndroidUCA = {};")
    page = ctx.new_page()
    page.goto(BASE + page_path)
    page.wait_for_timeout(900)
    url = page.url
    ctx.close()
    return url


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for who, ua in (("PC", PC), ("Android", ANDROID)):
            for path in PAGES:
                url = visit(browser, ua, path)
                check(f"{who} : {path} renvoie à la page d'installation", url == BASE + "installer.html", url)
        for path in PAGES:
            url = visit(browser, IPHONE, path)
            check(f"iPhone : {path} reste accessible", not url.endswith("installer.html"), url)
        check("application de bureau ou Android (pont) : non concernée", not visit(browser, PC, "designs/anime/agenda.html", bridge=True).endswith("installer.html"))
        check("page d'installation : pas de boucle", visit(browser, PC, "appli.html") == BASE + "installer.html")
        ctx = browser.new_context(user_agent=PC, service_workers="block", viewport={"width": 1300, "height": 900})
        ctx.route("**/*", serve)
        page = ctx.new_page()
        page.goto(BASE + "index.html")
        page.locator("#demo").scroll_into_view_if_needed()
        page.wait_for_timeout(2500)
        frames = [f.url for f in page.frames if "agenda.html" in f.url]
        check("accueil : la démo interactive s'affiche toujours sur PC", frames and "demo=1" in frames[0] and page.url == BASE + "index.html", str([f.url for f in page.frames]))
        ctx.close()
        browser.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
