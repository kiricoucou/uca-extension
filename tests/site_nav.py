"""Arborescence du site : menu, recherche, barre de progression par parties, pages Installer, Mettre à jour et Campus, et
anciennes adresses (liens partagés, extensions et applications déjà installées) qui mènent toujours au bon endroit.

Usage : python -I -X utf8 tests/site_nav.py
"""
import re
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
results = []
WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/157 Safari/537.36"
EDGE = WIN + " Edg/157"
AND = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/157 Mobile Safari/537.36"
IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"
MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/157 Safari/537.36"
MENU = ["", "installer.html", "mise-a-jour.html", "aide.html", "synchro-moodle.html", "campus.html", "index.html#demo", "nouveautes.html", "confidentialite.html", "don.html"]
PAGES = ["index.html", "installer.html", "mise-a-jour.html", "campus.html", "aide.html", "synchro-moodle.html", "nouveautes.html", "confidentialite.html"]
OLD = {   # ancienne adresse -> nouvelle
    "appli.html": "installer.html", "app-download.html": "installer.html", "installation.html": "installer.html", "install.html": "installer.html",
    "telecharger/": "installer.html#android", "bureau.html": "installer.html#native", "statut.html": "mise-a-jour.html", "extension/": "installer.html",
    "installation.html#zip": "installer.html#zip", "installation.html#installateur-5": "installer.html#installateur-5", "installation.html#installateur-bloque": "installer.html#installateur-bloque",
    "extension/#installateurs": "installer.html#windows", "extension/#maj": "mise-a-jour.html#maj", "extension/?auto=1#maj": "mise-a-jour.html?auto=1#maj",
}


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {str(detail)[:300]}"))


def main():
    port = 8842
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(ROOT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}/"
    errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()

            def ctx(ua=WIN, w=1280, h=900, **k):
                c = b.new_context(viewport={"width": w, "height": h}, user_agent=ua, **k)
                c.route(re.compile(r"^https?://(?!127\.0\.0\.1)"), lambda r: r.abort())   # aucun serveur extérieur pendant les tests
                q = c.new_page(); q.on("pageerror", lambda e: errors.append(f"{q.url[-40:]} {e}"))
                return c, q

            c, pg = ctx(EDGE)
            # ---- menu et recherche
            pg.goto(base + "aide.html"); pg.wait_for_timeout(700)
            pg.locator(".nv-burger").first.click(); pg.wait_for_timeout(300)
            links = pg.evaluate("() => [...document.querySelectorAll('#nvPanel nav a')].map(a => [a.href, a.querySelector('small') && a.querySelector('small').textContent])")
            check("menu : exactement les pages prévues, dans l'ordre", [l[0].replace(base, "") for l in links] == MENU, [l[0].replace(base, "") for l in links])
            check("menu : une description courte sous chaque lien", all(l[1] and len(l[1]) < 60 for l in links), links)
            check("menu : tous les liens s'ouvrent", all(pg.request.get(l[0]).status == 200 for l in links))
            pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
            for q, want in (("telechargement appli", "installer.html"), ("apk", "installer.html"), ("pilote", "mise-a-jour.html"), ("bus", "campus.html"), ("bibliothèque", "campus.html"), ("moodle", "synchro-moodle.html")):
                pg.keyboard.press("/"); pg.wait_for_timeout(150); pg.fill("#nvSearch", q); pg.wait_for_timeout(120)
                first = pg.locator("#nvRes a").first.get_attribute("href"); pg.keyboard.press("Escape"); pg.wait_for_timeout(120)
                check(f"recherche « {q} » : {want} en premier", first.endswith(want), first)

            # ---- barre de progression
            for name in PAGES:
                pg.goto(base + name); pg.wait_for_timeout(600)
                n = pg.locator(".pb a").count()
                check(f"{name} : barre découpée en parties", 2 <= n <= 8, n)
                pg.locator(".pb a").last.click(); pg.wait_for_timeout(2300)
                r = pg.evaluate("""() => { const l = [...document.querySelectorAll('.pb a')], t = document.getElementById(decodeURIComponent(l[l.length - 1].hash.slice(1))), b = t.getBoundingClientRect(), bar = document.querySelector('.pb').getBoundingClientRect();
                  return { cur: l[l.length - 1].getAttribute('aria-current'), top: Math.round(b.top - bar.bottom), end: scrollY >= document.documentElement.scrollHeight - innerHeight - 3, one: document.querySelectorAll('.pb [aria-current]').length, seen: bar.top >= 0 && bar.top < 90 }; }""")
                check(f"{name} : un clic mène à la partie, la barre reste visible", r["cur"] and r["one"] == 1 and r["seen"] and (r["end"] or -6 <= r["top"] <= 60), r)
            pg.goto(base + "index.html"); pg.wait_for_timeout(600)
            check("accueil : parties dans l'ordre", pg.locator(".pb a").all_inner_texts() == ["Accueil", "Démo", "Fonctionnalités", "Versions", "Installer", "Questions"], pg.locator(".pb a").all_inner_texts())
            fill = "() => [...document.querySelectorAll('.pb a')].map((a) => Number(a.style.getPropertyValue('--p')))"
            check("en haut de page : barre vide", max(pg.evaluate(fill)) == 0, pg.evaluate(fill))
            pg.evaluate("() => scrollTo({ top: document.getElementById('nouveautes').offsetTop, behavior: 'instant' })"); pg.wait_for_timeout(300); f = pg.evaluate(fill)
            check("au milieu : parties passées pleines, suivantes vides", f[0] == f[1] == f[2] == 1 and f[4] == f[5] == 0, f)
            check("accueil : trois versions visibles sans bouton « afficher plus »", pg.locator("#nouveautes .news-card").count() == 3 and pg.locator("#nouveautes details, #nouveautes button").count() == 0)
            foot = pg.locator("footer.site a").all_inner_texts()
            check("bas de page : Nouveautés, Confidentialité, Soutenir, langues, GitHub", all(x in foot for x in ("Nouveautés", "Confidentialité", "Soutenir", "English", "Español", "Українська", "GitHub")), foot)
            dead = [n for n in PAGES + ["merci.html", "404.html", "en/index.html"] if re.search(r'href="[^"]*app/(index\.html)?"', (ROOT / n).read_text(encoding="utf-8"))]
            check("aucun lien vers l'agenda en ligne hors iPhone (il y renverrait vers Installer)", not dead, dead)
            c.close()

            # ---- Installer : le bon appareil, les images, un seul appareil à la fois
            for label, ua, want in (("Windows", WIN, "windows"), ("Android", AND, "android"), ("iPhone", IOS, "iphone"), ("Mac", MAC, "mac")):
                mob = want in ("android", "iphone"); c, q = ctx(ua, 390 if mob else 1280, 844 if mob else 900)
                q.goto(base + "installer.html"); q.wait_for_timeout(600)
                seen = q.evaluate("() => [...document.querySelectorAll('.dev-p')].filter((x) => x.offsetHeight).map((x) => x.id)")
                check(f"installer ({label}) : appareil reconnu, le reste caché", seen == [want], seen)
                check(f"installer ({label}) : pas de débordement", q.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"))
                if want == "windows":
                    imgs = q.evaluate("() => [...document.querySelectorAll('#installateur img, #zip img')].map((i) => i.getAttribute('src'))")
                    check("installer : 13 étapes d'installateur et 8 de ZIP, toutes les images présentes", len(imgs) == 21 and all((ROOT / i).is_file() for i in imgs), len(imgs))
                    check("installer : installateur proposé d'abord, ZIP caché", q.is_visible("#installateur-1") and not q.is_visible("#zip-1") and q.get_attribute("#dlInst", "download").startswith("installer-windows-v"))
                    q.click(".meth .seg[data-m=zip]"); check("installer : bouton ZIP : ses étapes s'affichent", q.is_visible("#zip-1") and not q.is_visible("#installateur-1"))
                    q.locator("#zip-1 .shot").click(); q.wait_for_timeout(150); check("installer : une image s'agrandit", q.is_visible("#lb img")); q.keyboard.press("Escape")
                    check("installer : .exe et .msi annoncés « en cours de fabrication »", "En cours de fabrication" in q.inner_text("#native") and q.locator("#native a[href$='.exe'], #native a[href$='.msi']").count() == 2)
                    check("installer : l'extension Chrome et Edge est la recommandation", "Recommandé" in q.inner_text("#extension") and "Chrome et Edge" in q.inner_text("#extension"))
                if want == "android":
                    check("installer (Android) : bouton APK", q.get_attribute("#dlApk", "href").endswith("EdtUca.apk"))
                if want == "iphone":
                    q.locator(".nv-burger").click(); check("iPhone : « Mon agenda » dans le menu", q.locator("#nvPanel a[href*='app/shell.html']").count() == 1)
                if want == "mac":
                    t = q.inner_text("#mac"); check("installer (Mac) : installateur et ZIP de l'extension, application native « Bientôt » sans .dmg", "Bientôt" in t and q.locator("#mac a[download]").count() == 2 and q.locator("#mac a[href*='.dmg']").count() == 0, t)
                c.close()

            # ---- anciennes adresses
            c, q = ctx()
            for old, new in OLD.items():
                q.goto("about:blank"); q.goto(base + old); q.wait_for_timeout(450)
                check(f"ancienne adresse {old} -> {new}", q.url == base + new, q.url)
            q.goto(base + "installation.html#installateur-5"); q.wait_for_timeout(700)
            check("lien vers une étape précise : l'étape est à l'écran", q.evaluate("() => { const r = document.getElementById('installateur-5').getBoundingClientRect(); return r.top > 0 && r.top < innerHeight; }"))
            with q.expect_download(timeout=8000) as d:
                q.goto("about:blank"); q.goto(base + "extension/?auto=1#maj")
            check("mise à jour lancée par l'extension : le pilote Windows se télécharge tout seul", re.match(r"maj-extension-v[\d.]+\.bat$", d.value.suggested_filename) and q.is_visible("#auto"), d.value.suggested_filename)
            c.close()

            # ---- Mettre à jour
            c, q = ctx(EDGE); q.goto(base + "mise-a-jour.html"); q.wait_for_timeout(800)
            check("mise à jour : version en ligne et pilote sur la même page", re.search(r"\d+\.\d+\.\d+", q.inner_text("#vOnline")) and q.is_visible("#browsers"), q.inner_text("#vOnline"))
            check("pilote : Edge détecté", q.get_attribute(".chip[data-b='edge']", "aria-checked") == "true" and "edge://extensions" in q.inner_text("#p-windows .rl"))
            q.click(".chip[data-b='firefox']"); check("pilote : Firefox -> commande /browser firefox", "/browser firefox /yes" in q.evaluate("document.querySelector('#p-windows .cmd-box').textContent"))
            q.locator(".tq").nth(2).click(); check("pilote : « Un souci ? » : une réponse s'affiche", q.locator(".tq").count() == 6 and q.is_visible("#tans"))
            c.close()

            # ---- Campus, sans réseau extérieur : l'image et la liste suffisent
            for w, h in ((1280, 900), (390, 844)):
                c, q = ctx(WIN, w, h); q.goto(base + "campus.html"); q.wait_for_timeout(1500)
                check(f"campus {w}px : image de la carte et dix lieux, même hors ligne", q.evaluate("() => document.querySelector('#carte img').naturalWidth > 400") and q.locator("#lieux li").count() == 10)
                check(f"campus {w}px : pas de débordement", q.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"))
                if w == 1280:
                    q.locator("#filtres button", has_text="Bibliothèques").click(); check("campus : filtre Bibliothèques", q.locator("#lieux li").count() == 2)
                    q.locator("#lieux button").first.click(); hr = q.evaluate("() => [...document.querySelectorAll('#lieux li.on a')].map((a) => a.href)")
                    check("campus : trois itinéraires vers le lieu choisi", len(hr) == 3 and all("45.76022" in x for x in hr), hr)
                    q.locator(".pb a").last.click(); q.wait_for_timeout(2500); fr = q.frame_locator("#bus")
                    check("campus : bus et tram dans la page, sans double en-tête", fr.locator("[role=tab]").count() == 3 and not fr.locator(".trans-header").is_visible() and q.evaluate("() => { const f = document.getElementById('bus'); return Math.abs(f.offsetHeight - f.contentDocument.body.scrollHeight) < 40; }"))
                c.close()
            b.close()
    finally:
        server.terminate()
    check("aucune erreur JavaScript", not errors, " | ".join(errors[:4]))
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
