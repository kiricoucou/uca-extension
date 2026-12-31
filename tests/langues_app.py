"""Langue des applications (core/lang.js) : l'extension entière affichée en anglais, espagnol et ukrainien, sans phrase française
oubliée, sans toucher aux données (matières, enseignants, notes personnelles), et le réglage « Langue ».
Usage : python -I -X utf8 tests/langues_app.py [en|es|uk] [--liste]"""
import re
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import ROOT, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {str(detail)[:900]}"))


FRENCH = re.compile(r"(?<![\w'])(?:le|les|des|une|du|dans|avec|ton|tes|est|sur|cours|semaine|jours?|devoirs?|moyenne|matière|absences? déclarées|synchroniser|paramètres|aujourd'hui|décembre|janvier|lundi|mardi|mercredi|jeudi|vendredi|salle|masquer|évaluation|prochain|fermer|exporter|aucune?|ajouter|choisi[sr]|choisissez|arrêts?|supprimer|enregistrer)(?!\w)", re.I)
SEEN = """() => { const o = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) { const p = n.parentElement; if (p && !/SCRIPT|STYLE|TEXTAREA/.test(p.tagName) && !p.closest('[data-notr]') && n.nodeValue.trim()) o.push(n.nodeValue.trim()); }
  document.querySelectorAll('[title],[aria-label],[placeholder]').forEach((e) => { for (const a of ['title', 'aria-label', 'placeholder']) if (e.getAttribute(a)) o.push(e.getAttribute(a)); });
  return [document.title, ...o]; }"""
# Données (Odin, étudiant) et noms propres : elles restent telles quelles.
DATA = re.compile(r"R\d\.\d\d|SAE|SAÉ|UE RT|UE \d|DUPONT|MARTIN|Amphi|Français|Licence Ouverte|Emploi du temps UCA|Mathématiques|Réseau|Développement|Système|Anglais|github|Clermont|Cézeaux| / [A-ZÉÈ]|Projet|kiricoucou", re.I)


def texts(pg, seen):
    for t in pg.evaluate(SEEN):
        t = re.sub(r"\s+", " ", t)
        if FRENCH.search(t) and not DATA.search(t): seen.setdefault(t, pg.url.split("/", 3)[-1][:60])


def crawl(ctx, base, lang):
    seen, errors = {}, []
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e))); pg.on("dialog", lambda d: d.dismiss())
    pg.set_viewport_size({"width": 1360, "height": 900})
    for path in ("settings.html", "choose.html", "simuler.html", "raccourcis.html", "mon-installation.html", "transport.html", "designs/studio/popup.html", "designs/anime/popup.html", "designs/carnet/popup.html", "designs/studio/aide.html", "designs/studio/confidentialite.html"):
        pg.goto(f"{base}/{path}"); pg.wait_for_timeout(700); texts(pg, seen)
    for design in ("studio", "anime", "carnet", "lumen", "professionnel", "quai"):
        pg.goto(f"{base}/designs/{design}/agenda.html"); pg.wait_for_timeout(900); texts(pg, seen)
        if design != "studio": continue
        for sel in ("#notesBtn", "#absBtn", "#tasksBtn", "#filterBtn", "#exportBtn", "#activityBtn", "#linksBtn", "#sessionsBtn", "#cahierBtn"):
            if pg.locator(sel).count():
                pg.evaluate("(s) => document.querySelector(s).click()", sel); pg.wait_for_timeout(500); texts(pg, seen)
                pg.keyboard.press("Escape")
        ev = pg.locator(".ev, .event, [data-key]").first
        if ev.count(): ev.click(force=True); pg.wait_for_timeout(400); texts(pg, seen); pg.keyboard.press("Escape")
        for b in pg.locator(".view-btn, [data-view]").all()[:8]:
            try: b.click(timeout=800, force=True); pg.wait_for_timeout(250); texts(pg, seen)
            except Exception: pass
    pg.set_viewport_size({"width": 390, "height": 800}); pg.goto(f"{base}/designs/studio/agenda.html"); pg.wait_for_timeout(800)
    if pg.locator("#mobileMenuBtn, #menuBtn").count(): pg.locator("#mobileMenuBtn, #menuBtn").first.click(force=True); pg.wait_for_timeout(400)
    texts(pg, seen); pg.close()
    return seen, errors


def main():
    want = [a for a in sys.argv[1:] if a in ("en", "es", "uk")] or ["en", "es", "uk"]
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(ROOT / "tools/lang_app.py"), "--check"], capture_output=True, text=True, encoding="utf-8")
    check("core/lang*.js à jour avec les traductions (tools/lang_app.py --check)", r.returncode == 0, r.stdout)
    with sync_playwright() as p:
        ctx, sw, base = launch(p)
        sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
        for lang in want:
            sw.evaluate("(l) => chrome.storage.local.get('uca_settings').then((d) => chrome.storage.local.set({ uca_settings: Object.assign({}, d.uca_settings, { language: l }) }))", lang)
            pg = ctx.new_page(); pg.goto(base + "/settings.html"); pg.wait_for_timeout(900)
            check(f"{lang} : la langue enregistrée s'applique (page rechargée une fois)", pg.evaluate("document.documentElement.lang") == lang, pg.evaluate("document.documentElement.lang"))
            pg.close()
            seen, errors = crawl(ctx, base, lang)
            if "--liste" in sys.argv: print("\n".join(f"{v} | {k}" for k, v in seen.items()))
            check(f"{lang} : aucune phrase française oubliée dans l'extension", not seen, f"{len(seen)} : {list(seen)[:12]}")
            check(f"{lang} : aucune erreur JavaScript", not errors, errors[:3])
            got = sw.evaluate("async () => { await UCA_LANG.ready(); return [UCA_LANG.lang, UCA_LANG.tr('Nouvelle note : 12 / 20'), UCA_LANG.tr('R1.03 Mathématiques discrètes'), UCA_LANG.tr('Réviser avec Paul')]; }")
            check(f"{lang} : notifications traduites, intitulés et notes personnelles intacts", got[0] == lang and "Nouvelle" not in got[1] and got[2:] == ["R1.03 Mathématiques discrètes", "Réviser avec Paul"], got)
        pg = ctx.new_page(); pg.goto(base + "/settings.html"); pg.wait_for_timeout(500)
        names = pg.locator("#f-language button").all_inner_texts()
        check("réglage « Langue » : un drapeau par langue, la langue en cours marquée", len(names) == 5 and names[1:] == ["Français", "English", "Español", "Українська"]
              and pg.locator("#f-language svg.fl").count() == 4 and pg.locator("#f-language [aria-pressed=true]").get_attribute("data-lang") == want[-1], names)
        pg.locator("#f-language [data-lang=fr]").click()
        pg.wait_for_timeout(1500)
        check("réglage « Langue » : le français revient tout de suite", pg.locator("h1").inner_text() == "Paramètres", pg.locator("h1").inner_text())
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
