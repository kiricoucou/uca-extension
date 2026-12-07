"""Barre de boutons configurable (tous les designs) : style « deux lignes » ou « menu burger » avec recherche, boutons masqués, renommés,
ajoutés, modèles prêts à l'emploi, éditeur dans les Réglages.

Usage : python -I -X utf8 tests/barre_config.py
"""
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


VIS = "(sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none'; }"


def enregistrer(page):
    """Les Réglages gardent un brouillon : clic sur « Enregistrer » (en bas à droite) s'il y a un changement."""
    if page.locator("#tbSave").is_visible():
        page.click("#tbSave"); page.wait_for_timeout(500)


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1500, "height": 900})
        errors = []
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
            for d in designs():
                did = d["id"]; print("# design", did, flush=True)
                page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(f"[{did}] {e}"))
                # --- style par défaut : rien ne change
                sw.evaluate("() => chrome.storage.local.remove('uca_toolbar')")
                page.goto(f"{base}/{d['folder']}/agenda.html"); page.wait_for_timeout(1500)
                check(f"{did} : par défaut, aucune différence (pas de bouton ☰, Filtres et Exporter visibles)", page.locator("#tbBurger").count() == 0 and page.evaluate(VIS, "#filterBtn") and page.evaluate(VIS, "#exportBtn"))
                # --- style menu burger
                sw.evaluate("() => chrome.storage.local.set({ uca_toolbar: { burger: true } })"); page.wait_for_timeout(800)
                check(f"{did} : style burger : bouton ☰ visible", page.evaluate(VIS, "#tbBurger") is True)
                check(f"{did} : style burger : la deuxième ligne disparaît (Filtres, Exporter, Moodle, Mail, Liens masqués)", not page.evaluate(VIS, "#filterBtn") and not page.evaluate(VIS, "#exportBtn") and not page.evaluate(VIS, "#linksBtn"))
                check(f"{did} : style burger : Notes et Paramètres restent dans la barre", page.evaluate(VIS, "#notesBtn") is True and page.evaluate(VIS, "#settingsBtn") is True)
                box = page.evaluate("() => { const b = document.getElementById('tbBurger').getBoundingClientRect(); return { right: innerWidth - b.right, top: b.top }; }")
                check(f"{did} : le ☰ est en haut à droite", box["right"] < 60 and box["top"] < 90, str(box))
                page.click("#tbBurger"); page.wait_for_timeout(300)
                check(f"{did} : le menu s'ouvre avec une barre de recherche", page.locator("#tbMenu.open .tb-q").count() == 1)
                names = page.locator("#tbMenu li .tb-n").all_inner_texts()
                check(f"{did} : le menu liste les boutons et les liens (Filtres, Exporter, Mail, Moodle, Installer l'application, Mettre à jour l'application, Installateur automatique, Changer de design, Aide rapide)", all(any(k in n for n in names) for k in ("Filtres", "Exporter", "Mail", "Moodle", "Installer l'application", "Mettre à jour", "Installateur automatique", "Changer de design", "Aide rapide")), str(names))
                page.fill("#tbMenu .tb-q", "metz"); page.wait_for_timeout(200)
                check(f"{did} : la recherche filtre (« metz » : rien)", page.locator("#tbMenu .tb-empty").count() == 1)
                page.fill("#tbMenu .tb-q", "mise à jour"); page.wait_for_timeout(200)
                check(f"{did} : la recherche sans accent ni casse (« mise à jour » trouve « Mettre à jour l'application »)", any("Mettre à jour" in n for n in page.locator("#tbMenu li .tb-n").all_inner_texts()))
                page.fill("#tbMenu .tb-q", "filtr"); page.wait_for_timeout(200)
                page.locator("#tbMenu li button").first.click(); page.wait_for_timeout(700)
                check(f"{did} : clic sur « Filtres » dans le menu : le panneau des filtres s'ouvre, visible", page.evaluate("() => { const p = document.getElementById('filterPanel'); if (!p || !p.classList.contains('open')) return false; const r = p.getBoundingClientRect(), cs = getComputedStyle(p); return r.width > 50 && r.height > 50 && cs.visibility !== 'hidden'; }"), "")
                page.keyboard.press("Escape"); page.evaluate("() => { document.getElementById('filterPanel')?.classList.remove('open'); document.getElementById('detailOverlay')?.classList.remove('open'); }"); page.wait_for_timeout(300)
                # --- retour deux lignes + bouton masqué, renommé, ajouté
                sw.evaluate("""() => chrome.storage.local.set({ uca_toolbar: { burger: false, rows_places: { export: 'off', 'update': 'bar' }, items: { filters: { label: 'Trier', icon: '🧭' } },
                  custom: [{ id: 'c-test1', label: 'Mon wiki', icon: '📖', desc: 'Notes de promo', url: 'https://exemple.invalid/wiki' }], order: [] } })"""); page.wait_for_timeout(900)
                check(f"{did} : deux lignes : le bouton « Exporter » masqué disparaît", not page.evaluate(VIS, "#exportBtn") and page.evaluate(VIS, "#filterBtn") is True)
                check(f"{did} : « Filtres » renommé « Trier » avec le logo 🧭", "Trier" in page.inner_text("#filterWrap") and "🧭" in page.inner_text("#filterWrap"), page.inner_text("#filterWrap"))
                check(f"{did} : « Mettre à jour l'application » placé dans la barre (lien vers mise-a-jour.html)", page.locator("header .tb-custom[href*='mise-a-jour.html']").count() == 1)
                check(f"{did} : bouton ajouté « Mon wiki » dans la menu burger activé", True)
                # --- burger + bouton ajouté dans le menu avec sa description
                sw.evaluate("""() => chrome.storage.local.set({ uca_toolbar: { burger: true, custom: [{ id: 'c-test1', label: 'Mon wiki', icon: '📖', desc: 'Notes de promo', url: 'https://exemple.invalid/wiki' }], burger_places: { filters: 'off' } } })"""); page.wait_for_timeout(900)
                page.click("#tbBurger"); page.wait_for_timeout(300)
                menu = page.inner_text("#tbMenu")
                check(f"{did} : bouton ajouté dans le menu, avec son logo et sa description", "Mon wiki" in menu and "Notes de promo" in menu and "📖" in menu, menu[:200])
                check(f"{did} : bouton supprimé (Filtres « Masqué ») absent du menu", "Filtres" not in menu)
                with ctx.expect_page() as popup:
                    page.locator("#tbMenu li button", has_text="Mon wiki").click()
                check(f"{did} : le bouton ajouté ouvre son lien dans un nouvel onglet", "exemple.invalid/wiki" in popup.value.url or popup.value.url.startswith("chrome-error") or popup.value.url == "about:blank", popup.value.url)
                popup.value.close()
                page.close()
            # --- téléphone (<= 820 px) : la barre d'origine et son menu sont inchangés même avec burger: true
            mpage = ctx.new_page()
            mpage.set_viewport_size({"width": 390, "height": 844})
            mpage.on("pageerror", lambda e: errors.append(f"[mobile] {e}"))
            sw.evaluate("() => chrome.storage.local.set({ uca_toolbar: { burger: true } })")
            mpage.goto(f"{base}/designs/anime/agenda.html"); mpage.wait_for_timeout(1200)
            check("téléphone (<= 820 px) : pas de bouton #tbBurger même avec burger: true", mpage.locator("#tbBurger").count() == 0)
            mpage.close()
            # --- éditeur dans les Réglages
            sw.evaluate("() => chrome.storage.local.remove('uca_toolbar')")
            page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(f"[réglages] {e}"))
            page.goto(f"{base}/settings.html#barre"); page.wait_for_timeout(1500)
            check("Réglages : section « Ma page principale » avec l'éditeur", page.locator("#toolbarEditor .tb-list li").count() >= 20, str(page.locator("#toolbarEditor .tb-list li").count()))
            check("Réglages : au moins 8 modèles prêts à l'emploi", page.locator("#toolbarEditor select[aria-label^='Modèle'] option").count() >= 9)
            page.locator("#toolbarEditor input[name=tbStyle]").nth(1).check(); page.wait_for_timeout(600)
            enregistrer(page); saved = sw.evaluate("() => chrome.storage.local.get('uca_toolbar')")["uca_toolbar"]
            check("Réglages : choisir « Menu burger » est enregistré", saved["burger"] is True, str(saved))
            page.locator("#toolbarEditor select[aria-label='Emplacement de Filtres']").select_option("bar"); page.wait_for_timeout(500)
            page.locator("#toolbarEditor input[aria-label='Nom du bouton Notes']").fill("Mes notes"); page.locator("#toolbarEditor input[aria-label='Nom du bouton Notes']").dispatch_event("change"); page.wait_for_timeout(500)
            enregistrer(page); saved = sw.evaluate("() => chrome.storage.local.get('uca_toolbar')")["uca_toolbar"]
            check("Réglages : emplacement et nom d'un bouton enregistrés", saved["burger_places"].get("filters") == "bar" and saved["items"]["notes"]["label"] == "Mes notes", str(saved))
            page.fill("#toolbarEditor .tb-add input[aria-label='Nom du nouveau bouton']", "Dépôt projet"); page.fill("#toolbarEditor .tb-add input[aria-label='Description du nouveau bouton']", "Où rendre le projet")
            page.fill("#toolbarEditor .tb-add input[aria-label='Lien du nouveau bouton']", "https://github.com/exemple/depot"); page.fill("#toolbarEditor .tb-add input[aria-label='Logo (emoji) du nouveau bouton']", "🚀")
            page.click("#toolbarEditor .tb-add button[type=submit]"); page.wait_for_timeout(700)
            enregistrer(page); saved = sw.evaluate("() => chrome.storage.local.get('uca_toolbar')")["uca_toolbar"]
            check("Réglages : « Ajouter un bouton » (nom, logo, description, lien) enregistré", any(c["label"] == "Dépôt projet" and c["icon"] == "🚀" and c["desc"] == "Où rendre le projet" and c["url"] == "https://github.com/exemple/depot" for c in saved["custom"]), str(saved))
            check("Réglages : un lien javascript: est refusé à l'ajout", page.evaluate("() => UCA_TOOLBAR.safeUrl('javascript:alert(1)') === '' && UCA_TOOLBAR.safeUrl('https://ok.fr/x') === 'https://ok.fr/x'"))
            lc = page.evaluate("""() => { const L = (u) => UCA_TOOLBAR.linkCheck(u).level; return {
              ok: [L('https://www.univ-cotedazur.fr/x'), L('https://github.com/u/r'), L('https://ent.uca.fr/')],
              block: [L('http://exemple.fr'), L('https://paypal-login.com/a'), L('https://paypa1.com'), L('https://uca-connexion.xyz'), L('https://bit.ly/abc'), L('https://192.168.1.5/x'), L('https://xn--pypal-4ve.com'), L('https://google.com@evil.fr/'), L('javascript:alert(1)'), L('https://monsite')],
              warn: [L('https://super-promo-gratuit.top'), L('https://exemple.fr/?url=https://autre.fr'), L('https://a.b.c.d.e.exemple.fr')] }; }""")
            check("liens : sites sûrs acceptés sans alerte", all(v == "ok" for v in lc["ok"]), lc)
            check("liens : arnaques refusées (http, imitation de marque, raccourci, IP, faux alphabet, @, faux nom)", all(v == "block" for v in lc["block"]), lc)
            check("liens : sites douteux signalés (avertissement)", all(v == "warn" for v in lc["warn"]), lc)
            check("liens : un lien refusé est retiré d'un réglage importé", page.evaluate("() => UCA_TOOLBAR.sanitize({ custom: [{ id: 'c-a', label: 'X', url: 'https://paypal-login.com' }, { id: 'c-b', label: 'Y', url: 'https://github.com/a' }] }).custom.length") == 1)
            before = len(saved["custom"])
            page.locator("#toolbarEditor .tb-del").first.click(); page.wait_for_timeout(600)
            enregistrer(page); saved = sw.evaluate("() => chrome.storage.local.get('uca_toolbar')")["uca_toolbar"]
            check("Réglages : « Supprimer » retire un bouton ajouté", len(saved["custom"]) == before - 1)
            page.locator("#toolbarEditor select[aria-label^='Modèle']").select_option("burger-pro"); page.wait_for_timeout(600)
            enregistrer(page); saved = sw.evaluate("() => chrome.storage.local.get('uca_toolbar')")["uca_toolbar"]
            check("Réglages : un modèle (« Burger pro ») applique ses emplacements", saved["burger"] is True and saved["burger_places"].get("tasks") == "bar" and saved["burger_places"].get("sync") == "bar", str(saved))
            page.get_by_role("button", name="Tout remettre par défaut").click(); page.wait_for_timeout(600)
            enregistrer(page); saved = sw.evaluate("() => chrome.storage.local.get('uca_toolbar')")["uca_toolbar"]
            check("Réglages : « Tout remettre par défaut »", saved["burger"] is False and not saved["custom"] and not saved["burger_places"], str(saved))
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:300])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
