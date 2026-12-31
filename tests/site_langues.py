"""Site en quatre langues : chaque page existe traduite, se charge sans erreur, sans texte français oublié ni débordement ; choix de la
langue, recherche dans le contenu, bulles des boutons du haut.

Usage : python -I -X utf8 tests/site_langues.py
"""
import re
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import site_i18n  # noqa: E402

results = []
# Mots français courants qui n'ont rien à faire dans une traduction (hors noms de boutons de l'agenda, entre guillemets ou en gras).
FRENCH = re.compile(r"\b(?:avec|sans|dans|pour|depuis|chaque|toutes?|n'est|c'est|qu'il|jamais|aussi|ensuite|puis|même|déjà|être|cette|ces|leur|vers|sont|était)\b", re.I)
QUOTED = re.compile(r"[«“][^»”]{0,220}[»”]|\([^)]{0,90}\)")


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {str(detail)[:500]}"))


# Mots français de l'agenda : aucun ne doit rester dans la démo d'une page traduite.
DEMO_FRENCH = re.compile(r"(?<![\w'])(?:cours|semaine|jours?|notes?|devoirs?|moyenne|matière|absences? déclarées|synchroniser|paramètres|aujourd'hui|décembre|janvier|lundi|mardi|mercredi|jeudi|vendredi|salle|sur \d+|masquer|évaluation|prochain|fermer|exporter)(?!\w)", re.I)
SEEN = "() => { const o = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const p = n.parentElement; if (p && !/SCRIPT|STYLE/.test(p.tagName) && p.getClientRects().length && n.nodeValue.trim()) o.push(n.nodeValue.trim()); } return o; }"


def images_and_demo(c, base, lang):
    """Captures dans la langue, aussi une fois agrandies ; démo traduite, sans changer un seul nombre."""
    pg = c.new_page(); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(base + lang + "/installer.html"); pg.wait_for_timeout(400)
    srcs = pg.eval_on_selector_all("img", "l => l.map(i => i.getAttribute('src')).concat([...document.querySelectorAll('[data-full]')].map(e => e.dataset.full))")
    shots = [x for x in srcs if x and x.endswith(".webp") and "/mac-" not in x]   # mac-* : vraies captures d'un Mac en français, pas de version traduite
    check(f"{lang} : toutes les captures de la page Installer sont dans la langue", len(shots) > 50 and all(x.startswith("img/") for x in shots), [x for x in shots if not x.startswith("img/")][:5])
    pairs = [[f"{base}{lang}/{x}", next((base + d + "/" + Path(x).name for d in ("aide-install/img", "telecharger/shots", "extension/tuto") if (ROOT / d / Path(x).name).exists()), "")] for x in sorted(set(shots))]
    wrong = pg.evaluate("""async (l) => { const size = (u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i.naturalWidth + 'x' + i.naturalHeight); i.onerror = () => ok('absente'); i.src = u; });
        const r = await Promise.all(l.map(async ([a, b]) => [a, await size(a), await size(b)])); return r.filter(([, a, b]) => a !== b || a === 'absente'); }""", pairs)
    check(f"{lang} : chaque capture existe, avec les dimensions de la française", not wrong, wrong[:5])
    pg.goto(base + lang + "/"); pg.locator("#demo").scroll_into_view_if_needed()
    frame = lambda: next((f for f in pg.frames if "/designs/" in f.url), None)   # noqa: E731
    pg.wait_for_function("() => { const f = document.querySelector('#demo iframe'); return f.contentDocument && f.contentDocument.__ucaLang; }", timeout=20000)
    f = frame(); pg.wait_for_timeout(500)
    left = [t for t in f.evaluate(SEEN) if DEMO_FRENCH.search(t)]
    check(f"{lang} : démo traduite (agenda)", not left and f.evaluate("document.documentElement.lang") == lang, left[:6])
    f.evaluate("document.querySelector('#notesBtn').click()"); pg.wait_for_timeout(900)
    left = [t for t in f.evaluate(SEEN) if DEMO_FRENCH.search(t)]
    check(f"{lang} : démo traduite (fenêtre Notes)", not left, left[:6])
    odd = f.evaluate("""() => { const t = document.__ucaLang.tr, n = (s) => (s.match(/\\d+(?:[.,]\\d+)?/g) || []).sort().join(' ');
        return ['DS2 : 7 sur 20. Voir le détail', 'TP noté : 13 sur 20. Voir le détail', 'Année 1 (BUT 1) — moy. 13,81 / 20', '3 UE validées, 0 non validée', 'Seuil de validation : 10 / 20 (trait pointillé). Vert : validée · orange : sous 10.',
          'R1.03 : Mathématiques discrètes — Ta note : 8,64 / 20', 'Nouvelle note : DS2 (sur 20.0)', 'ven. 25 déc. 10:15 — Horaire : 10:15–12:15 → 10:15–11:45'].map(s => [s, t(s)]).filter(([a, b]) => n(a) !== n(b) || a === b); }""")
    check(f"{lang} : la traduction garde chaque note et chaque heure", not odd, odd)
    want = {"en": ["1 day ago", "3 days ago", "1 class", "6 classes"], "es": ["hace 1 día", "hace 3 días", "1 clase", "6 clases"], "uk": ["1 день тому", "3 дні тому", "1 пара", "6 пар"]}[lang]
    got = pg.evaluate("(l) => fetch('demo.json').then((r) => r.json()).then((d) => ['il y a 1 jour', 'il y a 3 jours', '1 cours', '6 cours'].map(UcaLang.make(l, d)))", lang)
    check(f"{lang} : les mots s'accordent avec le nombre", got == want, got)
    check(f"{lang} : démo sans erreur", not errors, errors[:3])
    pg.close()


def main(only=None):
    if only is None:   # une langue par processus, en même temps : trois fois plus rapide
        parts = [subprocess.Popen([sys.executable, "-I", "-X", "utf8", __file__, p], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8") for p in [*site_i18n.LANGS, "choix"]]
        out = [p.communicate()[0] for p in parts]
        lines = [l for o in out for l in o.splitlines() if not re.match(r"\d+/\d+ vérif|^$", l)]
        print("\n".join(lines)); ok, bad = sum(l.startswith("PASS") for l in lines), sum(l.startswith("FAIL") for l in lines)
        crash = any(p.returncode not in (0, 1) for p in parts) or any("Traceback" in o for o in out)
        print(f"\n{ok}/{ok + bad} vérifications OK"); sys.exit(1 if bad or crash else 0)
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(ROOT / "tools/site_i18n.py"), "--check"], capture_output=True, text=True, encoding="utf-8")
    if only == "choix": check("pages traduites à jour, aucun texte sans traduction (tools/site_i18n.py --check)", r.returncode == 0, r.stdout[-400:])
    port = 8847 + [*site_i18n.LANGS, "choix"].index(only)
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(ROOT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}/"
    try:
        __import__("time").sleep(0.6)
        with sync_playwright() as p:
            b = p.chromium.launch()

            def ctx(w, h):
                c = b.new_context(viewport={"width": w, "height": h}); c.route(re.compile(r"^https?://(?!127\.0\.0\.1)"), lambda r: r.abort())
                return c
            big, small = ctx(1333, 800), ctx(390, 800)
            for lang in [only] if only in site_i18n.LANGS else []:
                images_and_demo(big, base, lang)
                errors, missing, over, lost, langs = [], [], [], [], []
                for name in site_i18n.PAGES:
                    for c in (big, small):
                        pg = c.new_page(); pg.on("pageerror", lambda e: errors.append(f"{name} {e}"))
                        pg.on("response", lambda x: missing.append(f"{name} : {x.url.replace(base, '')}") if x.status >= 400 else None)
                        pg.goto(base + lang + "/" + name, wait_until="load"); pg.wait_for_timeout(350)
                        if pg.evaluate("document.documentElement.scrollWidth > innerWidth + 1"):
                            over.append(f"{name} {pg.viewport_size['width']}px")
                        if c is big:
                            langs.append(pg.evaluate("document.documentElement.lang"))
                            text = pg.evaluate("""() => { const o = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                              while (w.nextNode()) { const e = w.currentNode.parentElement; if (e && !e.closest('script,style,code,pre,.nv-lang,.mock,.win,[data-lang]')) o.push(w.currentNode.data.trim()); } return o.filter(Boolean); }""")
                            lost += [f"{name} : {t[:90]}" for t in text if len(FRENCH.findall(QUOTED.sub("", t))) >= 2]
                        pg.close()
                check(f"{lang} : {len(site_i18n.PAGES)} pages sans erreur JavaScript", not errors, errors[:3])
                check(f"{lang} : aucun fichier manquant", not missing, sorted(set(missing))[:6])
                check(f"{lang} : pas de débordement, ordinateur et téléphone", not over, over)
                check(f"{lang} : langue déclarée sur chaque page", set(langs) == {lang}, langs)
                check(f"{lang} : pas de phrase française oubliée", not lost, lost[:8])
                bad = []
                for name in site_i18n.PAGES:
                    s = (ROOT / lang / name).read_text(encoding="utf-8")
                    for h in re.findall(r'<a [^>]*href="([^"]+)"', re.sub(r"<script[\s\S]*?</script>", "", s)):
                        path = re.split(r"[?#]", h)[0]
                        if re.match(r"[a-z]+:", h) or not path:
                            continue
                        t = (ROOT / lang / path)
                        if not (t / "index.html" if t.is_dir() else t).exists():
                            bad.append(f"{name} → {h}")
                check(f"{lang} : tous les liens mènent à un fichier", not bad, bad[:5])
                nav = (ROOT / lang / "site-nav.js").read_text(encoding="utf-8")   # le test tourne à la racine du serveur : un « ../ » de trop n'y donnerait pas d'erreur
                check(f"{lang} : images du menu sans « ../ » en trop, écran de chargement traduit", "'../" not in nav and "Chargement du site" not in nav)

            if only != "choix":
                b.close(); return finish()
            # ---- choix de la langue : même page, même partie, retenu
            pg = ctx(1333, 800).new_page(); pg.goto(base + "aide.html#faq"); pg.wait_for_timeout(500)
            pg.click(".nv-lang button"); flags = pg.locator(".nv-lpop a svg.nv-flag").count()
            check("bouton de langue : quatre langues avec leur drapeau", flags == 4 and pg.locator(".nv-lpop a").all_inner_texts() == ["Français", "English", "Español", "Українська"], flags)
            pg.click(".nv-lpop a[data-lang=uk]"); pg.wait_for_load_state(); check("choix : la même page s'ouvre traduite", pg.url.startswith(base + "uk/aide.html"), pg.url)
            pg.goto("about:blank"); pg.goto(base + "installer.html?x=1#zip"); pg.wait_for_timeout(600)
            check("langue retenue : un lien venu d'ailleurs s'ouvre dans cette langue, paramètres gardés", pg.url == base + "uk/installer.html?x=1#zip", pg.url)
            pg.click(".nv-lang button"); pg.click(".nv-lpop a[data-lang=fr]"); pg.wait_for_load_state(); pg.wait_for_timeout(300); check("retour au français", pg.url == base + "installer.html?x=1#zip", pg.url)

            # ---- mise à jour lancée par l'extension, sur un site déjà passé en anglais
            c2 = b.new_context(user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/157 Safari/537.36"); c2.route(re.compile(r"^https?://(?!127\.0\.0\.1)"), lambda r: r.abort()); q = c2.new_page()
            q.goto(base + "en/aide.html"); q.evaluate("localStorage.setItem('uca-site-lang', 'en')"); q.goto("about:blank")
            with q.expect_download(timeout=9000) as d:
                q.goto(base + "extension/?auto=1#maj")
            check("bouton « mettre à jour » de l'extension : page dans sa langue et pilote téléchargé", "/en/mise-a-jour.html" in q.url and d.value.suggested_filename.startswith("maj-extension-v"), q.url); c2.close()

            # ---- recherche dans le contenu, dans chaque langue
            pg.evaluate("localStorage.removeItem('uca-site-lang')")
            for lang, q, want in (("", "desktop.ini", "installer.html#"), ("", "mot de passe", "#"), ("en/", "weight", "synchro-moodle.html#"), ("es/", "contraseña", "#"), ("uk/", "пароль", "#")):
                pg.goto(base + lang + "campus.html"); pg.wait_for_timeout(500); pg.keyboard.press("/"); pg.fill("#nvSearch", q); pg.wait_for_timeout(500)
                hrefs = pg.eval_on_selector_all("#nvRes a", "l => l.map(a => a.href)")
                check(f"recherche « {q} » ({lang or 'fr'}) : des réponses dans le contenu", any(want in h and h.startswith(base + lang) for h in hrefs), hrefs[:4])
            pg.locator("#nvRes a[href*='#q-']").first.click(); pg.wait_for_timeout(900)
            check("un résultat ouvre la réponse et la montre", pg.evaluate("() => { const t = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (!t) return false; const r = t.getBoundingClientRect(); return (t.tagName !== 'DETAILS' || t.open) && r.top > 40 && r.top < innerHeight; }"), pg.url)

            # ---- bulles : nom et description au survol, refermées ensuite
            pg.goto(base + "installer.html"); pg.wait_for_timeout(600); seen = []
            for i in range(pg.locator(".topbar .nav a").count()):
                pg.locator(".topbar .nav a").nth(i).hover(); pg.wait_for_timeout(280); seen.append(pg.inner_text(".nv-tip.on").split("\n"))
            check("bulles : nom et courte description de chaque bouton", [x[0] for x in seen] == ["Installer", "Aide", "Campus", "Démo"] and all(len(x) == 2 and x[1] for x in seen), seen)
            pg.mouse.move(500, 600); pg.wait_for_timeout(450); check("bulles : refermées quand la souris s'en va", not pg.is_visible(".nv-tip"))
            check("barre des parties dans la barre du haut, sans la couper", pg.evaluate("() => { const o = document.querySelector('.topbar .wrap .pb ol'); return o && o.scrollWidth <= o.clientWidth + 1 && document.querySelector('.topbar').offsetHeight < 80; }"))
            b.close()
    finally:
        server.terminate()
    finish()


def finish():
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)
