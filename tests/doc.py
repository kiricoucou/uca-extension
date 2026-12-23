"""La documentation donne-t-elle accès à toute l'application et à toutes ses informations ?

1. Navigation : depuis l'accueil, en suivant seulement les liens affichés, quelles pages atteint-on,
   et y a-t-il des liens ou des ancres cassés ?
2. Contenu : chaque fonction, réglage, autorisation et adresse contactée est-il expliqué ?
   (recherche de mots-clés dans le texte des pages d'aide : un indice, pas une relecture)
3. Depuis l'extension chargée : chaque design donne-t-il accès à l'aide, aux Paramètres,
   aux Liens et à la confidentialité ?

Usage : python -I -X utf8 tests/doc.py
Sort avec un code 1 si une vérification échoue.
"""
import functools
import http.server
import json
import re
import sys
import threading
from pathlib import Path
from urllib.parse import unquote, urldefrag, urlparse

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import NO_REAL_SERVERS, ROOT, designs, launch  # noqa: E402

PUBLIC = "https://kiricoucou.github.io/uca-extension/"
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_address[1]}/"


def to_path(url):
    """Chemin dans le dépôt d'un lien interne (local ou adresse publique du site), sinon None."""
    url = urldefrag(url)[0]
    for prefix in (BASE, PUBLIC):
        if url.startswith(prefix):
            path = unquote(urlparse(url[len(prefix):]).path)
            return path + "index.html" if path == "" or path.endswith("/") else path
    return None


def crawl(page, start):
    seen, queue = {}, [start]
    links = []  # (page source, lien complet)
    while queue:
        path = queue.pop(0)
        if path in seen or not path.endswith(".html"):
            continue
        if not (ROOT / path).is_file():
            continue
        try:
            page.goto(BASE + path, wait_until="load")
            page.wait_for_timeout(500)
        except Exception as e:  # noqa: BLE001
            seen[path] = {"error": str(e), "ids": set(), "text": ""}
            continue
        if to_path(page.url) != path:  # redirection immédiate : on suit la destination
            target = to_path(page.url)
            seen[path] = {"ids": set(), "text": ""}
            if target:
                queue.append(target)
            continue
        info = page.evaluate("""() => ({
            ids: [...document.querySelectorAll('[id],a[name]')].map(e => e.id || e.name),
            hrefs: [...document.querySelectorAll('a[href],area[href]')].map(a => a.href),
            text: document.body.textContent })""")
        seen[path] = {"ids": set(info["ids"]), "text": info["text"]}
        for href in info["hrefs"]:
            target = to_path(href)
            if target is not None:
                links.append((path, href))
                queue.append(target)
    return seen, links


with sync_playwright() as p:
    browser = p.chromium.launch(args=[NO_REAL_SERVERS])
    context = browser.new_context(viewport={"width": 1400, "height": 900}, service_workers="block")
    # Aucune requête hors du serveur local.
    context.route(re.compile(r"^https?://(?!127\.0\.0\.1)"), lambda r: r.abort())
    page = context.new_page()

    print("\n== 1. Navigation depuis l'accueil ==")
    seen, links = crawl(page, "index.html")
    missing = sorted({f"{src} → {to_path(h)}" for src, h in links if not (ROOT / to_path(h)).exists()})
    check("aucun lien interne vers un fichier absent", not missing, "; ".join(missing))
    bad_anchor = set()
    for src, href in links:
        target, frag = to_path(href), urldefrag(href)[1]
        if frag and "=" not in frag and target in seen and seen[target]["ids"] and unquote(frag) not in seen[target]["ids"] \
                and f'data-tab="{unquote(frag)}"' not in (ROOT / target).read_text(encoding="utf-8"):   # onglet ouvert par l'adresse
            bad_anchor.add(f"{src} → {target}#{frag}")
    check("aucune ancre cassée (#section)", not bad_anchor, "; ".join(sorted(bad_anchor)))
    print(f"     pages atteintes depuis l'accueil : {len(seen)}")
    for name in ["aide.html", "installation.html", "install.html", "app/index.html", "extension/index.html",
                 "telecharger/index.html", "mise-a-jour.html", "nouveautes.html", "statut.html",
                 "confidentialite.html", "synchro-moodle.html", "appli.html", "app-download.html",
                 "transport.html", "lieux-map.html", "don.html", "en/index.html"]:
        check(f"accessible depuis l'accueil : {name}", name in seen)
    all_html = sorted(str(f.relative_to(ROOT)).replace("\\", "/") for pat in ("*.html", "app/*.html", "en/*.html", "extension/*.html", "telecharger/*.html")
                      for f in ROOT.glob(pat))
    print("     pages publiées non atteintes par un lien :", ", ".join(h for h in all_html if h not in seen) or "aucune")

    print("\n== 2. Contenu expliqué dans la documentation ==")
    docs = ["aide.html", "synchro-moodle.html", "installation.html", "mise-a-jour.html",
            "confidentialite.html", "statut.html", "extension/index.html", "install.html", "app/install.html",
            "appli.html", "app-download.html"]
    corpus = {}
    for name in docs:
        page.goto(BASE + name)
        page.wait_for_timeout(600)
        corpus[name] = page.evaluate("() => document.body.textContent").lower().replace("’", "'")
    # Les nouveautés sont un historique, pas un mode d'emploi : comptées à part.
    page.goto(BASE + "nouveautes.html")
    page.wait_for_timeout(500)
    news = page.evaluate("() => document.body.textContent").lower().replace("’", "'")

    features = {
        "Agenda : vue Liste": r"vue liste|vues?\s*:?\s*liste|liste, jour",
        "Agenda : vues Jour à Mois": r"6 jours.{0,40}semaine.{0,20}mois",
        "Agenda : zoom": r"zoom",
        "Agenda : filtres": r"filtres",
        "Agenda : export .ics": r"\.ics",
        "Agenda : détail d'un cours et note personnelle": r"note personnelle",
        "Agenda : couleur par matière": r"couleur d'une matière|couleur par matière",
        "Agenda : raccourcis clavier": r"raccourcis clavier",
        "Agenda : changements d'emploi du temps": r"changements? d'emploi du temps",
        "Agenda : cloche Activité": r"cloche",
        "Synchronisation Odin": r"synchroniser",
        "Synchronisation automatique": r"synchro automatique|synchronisation automatique",
        "Déconnexion": r"déconnecter|déconnexion",
        "Absences : panneau": r"absences",
        "Absences : alerte réglable": r"alerte.{0,40}absences|trop d'absences",
        "Notes : relevé et moyenne": r"moyenne générale",
        "Notes : couleurs des notes récentes": r"orange",
        "Notes : Mes compétences": r"mes compétences",
        "Notes : examens à venir": r"examens à venir",
        "Notes : simulateur d'objectif": r"simulateur",
        "Notes : projection du semestre et matières à prioriser": r"projection du semestre|matières à prioriser",
        "Notes : graphique d'évolution": r"graphique",
        "Notes : graphique en grand (1.47.5)": r"graphique en grand|plein écran.{0,60}graphique|graphique.{0,60}plein écran",
        "Notes : UE cliquables (1.47.5)": r"ue cliquable|(cliqu|appui|touche)[^.]{0,40}\bue\b",
        "Notes : commentaires personnels (1.47.5)": r"commentaires? (personnel|sur (une |les )?notes?)",
        "Notes Moodle : validation": r"notes moodle",
        "Notes Moodle : coefficients fréquents (1.47.5)": r"coefficients? (fréquents|souvent)",
        "Devoirs et examens": r"devoirs",
        "Rappels de cours": r"rappel avant chaque cours",
        "Pastille sur l'icône": r"pastille",
        "Liens Moodle et Mail": r"moodle et mail|messagerie",
        "Menu Liens": r"(bouton|menu|panneau) « ?liens",
        "Envoi vers le téléphone : lien chiffré": r"chiffr",
        "Envoi vers le téléphone : QR code": r"qr",
        "Envoi vers le téléphone : fichier": r"\.ucasync",
        "Partage d'un jour ou d'une semaine en image": r"(partage|partager).{0,80}image",
        "Sauvegarde et restauration des données": r"sauvegarde.{0,120}(restaur|import)|restaur.{0,120}sauvegarde",
        "Hors connexion": r"hors (ligne|connexion)",
        "Transports": r"transports",
        "Carte des lieux": r"carte",
        "Réglage : vue à l'ouverture": r"vue à l'ouverture",
        "Réglage : masquer le week-end": r"masquer le week-end",
        "Réglage : blocs compacts": r"blocs.{0,20}compacts",
        "Réglage : nouvelles notes en orange (durée)": r"orange",
        "Réglage : design automatique clair/sombre": r"clair.{0,60}sombre",
        "Réglage : notification « prochain cours »": r"prochain cours",
        "Réglage : conserver les notifications de la cloche": r"conserver les notifications|durée de conservation",
        "Réglage : statut des sites": r"statut des sites",
        "Réglage : vérifier les mises à jour": r"vérifier les mises à jour",
        "Réglage : diagnostic": r"diagnostic",
        "Réglage : réinitialiser l'agenda": r"réinitialiser",
        "Réglage : tout supprimer": r"tout supprimer|effacer toutes mes données",
        "Installer : installateur automatique": r"installateur",
        "Installer : ZIP en mode développeur": r"mode développeur",
        "Installer : Firefox": r"firefox",
        "Installer : Android (APK)": r"\bapk\b",
        "Installer : iPhone": r"iphone",
        "Mettre à jour : extension": r"mise à jour|mettre à jour",
        "Mettre à jour : application Android": r"(application android|apk).{0,200}(mise à jour|mettre à jour)|(mise à jour|mettre à jour).{0,200}(application android|apk)",
        "Versions : magasins non disponibles": r"web store|play store|app store",
        "Projet non officiel": r"non officiel",
        "Signaler un problème": r"signaler un problème",
    }
    for label, pattern in features.items():
        where = [n for n, t in corpus.items() if re.search(pattern, t, re.S)]
        only_news = not where and bool(re.search(pattern, news, re.S))
        check(f"doc : {label}", bool(where), "seulement dans les Nouveautés" if only_news else "introuvable dans la documentation")

    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    privacy = corpus["confidentialite.html"]
    hosts = sorted({urlparse(h.replace("*.", "")).netloc for h in manifest["host_permissions"]})
    for host in hosts:
        shown = host in privacy or (re.match(r"moodle20\d\d\.", host) and re.search(r"moodle2026\.uca\.fr \(puis les années suivantes\)", privacy))
        check(f"confidentialité : adresse autorisée expliquée : {host}", bool(shown))
    words = {"scripting": r"scripting|lit le contenu des pages", "storage": r"stockage local", "cookies": r"cookie",
             "alarms": r"alarms|alarme|rappel|arrière-plan", "notifications": r"notification"}
    for perm in manifest["permissions"]:
        check(f"confidentialité : autorisation expliquée : {perm}", bool(re.search(words.get(perm, perm.lower()), privacy)))
    browser.close()

    print("\n== 3. Depuis l'extension chargée (données factices, 5 designs) ==")
    ctx, sw, ext = launch(p, viewport={"width": 1400, "height": 900})
    ctx.route(re.compile(r"^https?://"), lambda r: r.abort())
    sw.evaluate("(s) => chrome.storage.local.set(s)", seed())
    ag = ctx.new_page()
    for d in designs():
        did, folder = d["id"], d["folder"]
        agenda = f"{ext}/{folder}/agenda.html"
        ag.goto(agenda)
        ag.wait_for_timeout(1500)
        check(f"{did} : agenda → bouton Aide visible", ag.locator('a[href$="aide.html"]:visible').count() > 0)
        visible = ag.locator("#settingsBtn").is_visible()
        check(f"{did} : agenda → bouton Paramètres visible", visible)
        if visible:
            before = len(ctx.pages)
            ag.locator("#settingsBtn").click()
            ag.wait_for_timeout(1500)
            check(f"{did} : Paramètres s'ouvre", any("settings.html" in x.url for x in ctx.pages), ag.url)
            for extra in ctx.pages[before:]:
                extra.close()
            ag.goto(agenda)
            ag.wait_for_timeout(1500)
        ag.locator("#linksBtn").click()
        ag.wait_for_timeout(400)
        labels = " | ".join(ag.locator("#linksPanel .xp-phone").all_inner_texts())
        check(f"{did} : panneau Liens → aide du site et confidentialité", "Aide" in labels and "confidentialité" in labels, labels)
        ag.goto(f"{ext}/{folder}/aide.html")
        ag.wait_for_timeout(500)
        hrefs = ag.evaluate("() => [...document.querySelectorAll('a[href]')].map(a => a.href)")
        check(f"{did} : aide → retour à l'agenda", any(h.endswith(f"{folder}/agenda.html") for h in hrefs))
        check(f"{did} : aide → confidentialité", any(h.endswith("confidentialite.html") for h in hrefs))
        if not any(h.endswith("/uca-extension/aide.html") for h in hrefs):
            print(f"     remarque : l'aide du design {did} n'a pas de lien direct vers l'aide complète (elle passe par le panneau Liens)")
    ctx.close()

srv.shutdown()
print(f"\n{sum(results)}/{len(results)} vérifications OK")
sys.exit(0 if all(results) else 1)
