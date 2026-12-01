"""Déconnexion (core/logout.js) : une seule fenêtre à questions dans les paramètres de l'extension, du site et de l'application
web (PWA), avec ses trois issues — garder les données avec ou sans double authentification, ou tout supprimer.

  1. Extension (vraie extension chargée) : cookies de connexion factices posés sur ent.uca.fr, odin.iut.uca.fr et
     moodle2026.uca.fr, puis chaque issue vérifiée sur les cookies ET sur les données gardées ou supprimées ;
  2. Site / application web (sans extension) : aucune session UCA à fermer ; « avec A2F » ouvre la page de déconnexion de
     l'ENT (interceptée : aucune requête réelle) ; les données sont gardées ou supprimées ;
  3. PWA : le bouton est dans Préférences et dans Compte.
Aucune requête vers les vrais serveurs de l'université. Les données sont inventées.

Usage : python -I -X utf8 tests/logout.py [dossier de captures]
"""
import socket
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import ROOT, launch  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / f"{name}.png"))


COOKIES = [("https://ent.uca.fr/", "TGC", "ent"), ("https://odin.iut.uca.fr/", "PHPSESSID", "odin"), ("https://moodle2026.uca.fr/", "MoodleSession", "moodle")]
SET_COOKIES = """async (list) => { for (const [url, name] of list) await chrome.cookies.set({ url, name, value: "x", secure: true, path: "/" }); }"""
LEFT = """async () => { const out = {}; for (const [d, k] of [["ent.uca.fr", "ent"], ["odin.iut.uca.fr", "odin"], ["moodle2026.uca.fr", "moodle"]]) out[k] = (await chrome.cookies.getAll({ domain: d })).length; return out; }"""
STORE = "() => chrome.storage.local.get(['uca_events', 'uca_releve_notes', 'uca_session_expired'])"


def dialog(page):
    return page.locator("[role=dialog][aria-labelledby=ucaLoTitle]")


def extension_part(p):
    ctx, sw, ext = launch(p, viewport={"width": 1100, "height": 800})
    seed_data = seed()

    def fresh():
        sw.evaluate("(d) => chrome.storage.local.set(d)", seed_data)
        sw.evaluate(SET_COOKIES, [[u, n] for u, n, _ in COOKIES])

    errors = []
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
    fresh()
    pg.goto(f"{ext}/settings.html"); pg.wait_for_timeout(900)
    check("extension : section « Compte » avec le bouton « Se déconnecter… » dans les paramètres", pg.locator("#compteSection #logoutBtn").is_visible() and "Se déconnecter" in pg.locator("#logoutBtn").inner_text())
    pg.locator("#logoutBtn").click(); pg.wait_for_timeout(300)
    d = dialog(pg)
    check("extension : une fenêtre s'ouvre avec les trois choix (garder, tout supprimer, annuler)", d.is_visible() and d.get_by_role("button", name="Me déconnecter et garder mes données").is_visible() and d.get_by_role("button", name="Me déconnecter et tout supprimer").is_visible() and d.get_by_role("button", name="Annuler").is_visible())
    check("extension : la fenêtre a un nom accessible et le focus est dedans", d.get_attribute("aria-modal") == "true" and pg.evaluate("() => document.getElementById('ucaLoTitle').textContent") == "Se déconnecter" and pg.evaluate("() => !!document.activeElement.closest('.uca-lo-card')"))
    shot(pg, "extension-1-choix")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check("extension : Échap ferme la fenêtre, rien n'est supprimé", dialog(pg).count() == 0 and sw.evaluate(LEFT) == {"ent": 1, "odin": 1, "moodle": 1})

    # Garder les données, AVEC double authentification : tout est fermé, les données restent.
    pg.locator("#logoutBtn").click(); pg.wait_for_timeout(200)
    dialog(pg).get_by_role("button", name="Me déconnecter et garder mes données").click(); pg.wait_for_timeout(200)
    check("extension : la question de la double authentification est posée", "double authentification" in dialog(pg).inner_text() and dialog(pg).get_by_role("button", name="Oui, redemander l'A2F").is_visible() and dialog(pg).get_by_role("button", name="Non, sans l'A2F").is_visible())
    shot(pg, "extension-2-a2f")
    dialog(pg).get_by_role("button", name="Retour").click(); pg.wait_for_timeout(150)
    check("extension : « Retour » revient au premier choix", dialog(pg).get_by_role("button", name="Annuler").is_visible())
    dialog(pg).get_by_role("button", name="Me déconnecter et garder mes données").click(); pg.wait_for_timeout(150)
    dialog(pg).get_by_role("button", name="Oui, redemander l'A2F").click(); pg.wait_for_timeout(900)
    left, st = sw.evaluate(LEFT), sw.evaluate(STORE)
    check("avec A2F : connexion ENT, Odin et Moodle fermées", left == {"ent": 0, "odin": 0, "moodle": 0}, str(left))
    check("avec A2F : données gardées, session marquée expirée", bool(st.get("uca_events")) and bool(st.get("uca_releve_notes")) and st.get("uca_session_expired") is True, str({k: bool(v) for k, v in st.items()}))
    check("avec A2F : message de fin clair", "double authentification seront redemandés" in dialog(pg).inner_text())
    shot(pg, "extension-3-fin-avec-a2f")
    dialog(pg).get_by_role("button", name="Fermer").click(); pg.wait_for_timeout(200)
    check("extension : « Fermer » referme la fenêtre", dialog(pg).count() == 0)

    # Garder les données, SANS double authentification : la connexion à l'ENT reste.
    fresh(); pg.reload(); pg.wait_for_timeout(700)
    pg.locator("#logoutBtn").click(); pg.wait_for_timeout(200)
    dialog(pg).get_by_role("button", name="Me déconnecter et garder mes données").click(); pg.wait_for_timeout(150)
    dialog(pg).get_by_role("button", name="Non, sans l'A2F").click(); pg.wait_for_timeout(900)
    left, st = sw.evaluate(LEFT), sw.evaluate(STORE)
    check("sans A2F : connexion à l'ENT gardée, Odin et Moodle fermés", left == {"ent": 1, "odin": 0, "moodle": 0}, str(left))
    check("sans A2F : données gardées", bool(st.get("uca_events")) and st.get("uca_session_expired") is True)
    check("sans A2F : message de fin sans double authentification", "sans double authentification" in dialog(pg).inner_text())
    shot(pg, "extension-4-fin-sans-a2f")
    dialog(pg).get_by_role("button", name="Fermer").click(); pg.wait_for_timeout(150)

    # Tout supprimer : confirmation, puis tout est effacé et la connexion fermée.
    fresh(); pg.reload(); pg.wait_for_timeout(700)
    pg.locator("#logoutBtn").click(); pg.wait_for_timeout(200)
    dialog(pg).get_by_role("button", name="Me déconnecter et tout supprimer").click(); pg.wait_for_timeout(200)
    check("tout supprimer : confirmation demandée, sauvegarde proposée d'abord", dialog(pg).get_by_role("button", name="Oui, tout supprimer").is_visible() and dialog(pg).get_by_role("button", name="Enregistrer d'abord un fichier de sauvegarde").is_visible())
    shot(pg, "extension-5-confirmation-suppression")
    dialog(pg).get_by_role("button", name="Retour").click(); pg.wait_for_timeout(150)
    check("tout supprimer : « Retour » n'a rien supprimé", bool(sw.evaluate(STORE).get("uca_events")) and sw.evaluate(LEFT) == {"ent": 1, "odin": 1, "moodle": 1})
    dialog(pg).get_by_role("button", name="Me déconnecter et tout supprimer").click(); pg.wait_for_timeout(150)
    dialog(pg).get_by_role("button", name="Oui, tout supprimer").click(); pg.wait_for_timeout(1800)
    left = sw.evaluate(LEFT)
    check("tout supprimer : connexion fermée partout", left == {"ent": 0, "odin": 0, "moodle": 0}, str(left))
    st = sw.evaluate(STORE)
    check("tout supprimer : cours et notes effacés", not st.get("uca_events") and not st.get("uca_releve_notes"), str({k: bool(v) for k, v in st.items()}))
    check("tout supprimer : retour au choix du design", "choose.html" in pg.url, pg.url)
    check("extension : aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
    ctx.close()


def web_part(p, base):
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1000, "height": 760})
    asked = []
    ctx.route("https://ent.uca.fr/**", lambda r: (asked.append(r.request.url), r.abort()))
    pg = ctx.new_page(); errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))

    def prepare():
        pg.goto(base + "settings.html"); pg.wait_for_timeout(500)
        pg.evaluate("(d) => { const s = Object.assign({}, d); s.uca_usage = { v: 'both', at: 1 }; localStorage.setItem('uca_store', JSON.stringify(s)); }", seed())
        pg.reload(); pg.wait_for_timeout(900)

    prepare()
    check("site : le bouton « Se déconnecter… » est dans les paramètres", pg.locator("#compteSection #logoutBtn").is_visible())
    pg.locator("#logoutBtn").click(); pg.wait_for_timeout(250)
    check("site : la note explique qu'aucune connexion UCA n'est gardée ici", "aucune connexion UCA n'est gardée" in dialog(pg).inner_text())
    shot(pg, "site-1-choix")
    dialog(pg).get_by_role("button", name="Me déconnecter et garder mes données").click(); pg.wait_for_timeout(200)
    shot(pg, "site-2-a2f")
    with ctx.expect_page() as popup:
        dialog(pg).get_by_role("button", name="Oui, redemander l'A2F").click()
    popup.value.wait_for_timeout(500)
    check("site : « avec A2F » ouvre la page de déconnexion de l'ENT dans un nouvel onglet", any("ent.uca.fr/cas/logout" in u for u in asked), str(asked))
    pg.wait_for_timeout(500)
    st = pg.evaluate("() => JSON.parse(localStorage.getItem('uca_store'))")
    check("site : données gardées, application marquée déconnectée", bool(st.get("uca_events")) and st.get("uca_session_expired") is True)
    shot(pg, "site-3-fin")
    popup.value.close()
    dialog(pg).get_by_role("button", name="Fermer").click(); pg.wait_for_timeout(150)

    prepare(); asked.clear()
    pg.locator("#logoutBtn").click(); pg.wait_for_timeout(200)
    dialog(pg).get_by_role("button", name="Me déconnecter et garder mes données").click(); pg.wait_for_timeout(150)
    dialog(pg).get_by_role("button", name="Non, sans l'A2F").click(); pg.wait_for_timeout(700)
    st = pg.evaluate("() => JSON.parse(localStorage.getItem('uca_store'))")
    check("site : « sans A2F » n'ouvre rien et garde les données", not asked and bool(st.get("uca_events")) and "Aucune connexion UCA n'a été modifiée" in dialog(pg).inner_text())
    dialog(pg).get_by_role("button", name="Fermer").click(); pg.wait_for_timeout(150)

    prepare()
    pg.locator("#logoutBtn").click(); pg.wait_for_timeout(200)
    dialog(pg).get_by_role("button", name="Me déconnecter et tout supprimer").click(); pg.wait_for_timeout(150)
    with ctx.expect_page() as popup:
        dialog(pg).get_by_role("button", name="Oui, tout supprimer").click()
    popup.value.close(); pg.wait_for_timeout(1500)
    st = pg.evaluate("() => JSON.parse(localStorage.getItem('uca_store') || '{}')")
    check("site : tout supprimer efface les données et ouvre la page de déconnexion de l'ENT", not st.get("uca_events") and any("ent.uca.fr/cas/logout" in u for u in asked), str(asked))
    check("site : aucune erreur JavaScript", not errors, "; ".join(errors[:2]))

    # PWA : Préférences et Compte.
    pwa = ctx.new_page(); errors2 = []
    pwa.on("pageerror", lambda e: errors2.append(str(e)))
    pwa.goto(base + "app/shell.html"); pwa.wait_for_timeout(600)
    pwa.evaluate("(d) => { const s = Object.assign({}, d); s.uca_usage = { v: 'both', at: 1 }; localStorage.setItem('uca_store', JSON.stringify(s)); localStorage.setItem('uca_install_seen', '1'); }", seed())
    pwa.goto(base + "app/shell.html#compte"); pwa.wait_for_timeout(1500)
    if not pwa.locator('[data-go="preferences"]').count():
        pwa.locator('#bottomNav button[data-tab="compte"]').click(); pwa.wait_for_timeout(700)
    pwa.locator('[data-go="preferences"]').first.click(); pwa.wait_for_timeout(900)
    check("PWA : Préférences contient la section « Compte » avec « Se déconnecter… »", pwa.get_by_role("button", name="Se déconnecter…").count() >= 1 and "compte" in pwa.inner_text("#screen").lower())
    shot(pwa, "pwa-1-preferences")
    pwa.get_by_role("button", name="Se déconnecter…").first.click(); pwa.wait_for_timeout(300)
    check("PWA : la même fenêtre à questions s'ouvre", dialog(pwa).is_visible() and dialog(pwa).get_by_role("button", name="Me déconnecter et garder mes données").is_visible())
    shot(pwa, "pwa-2-choix")
    dialog(pwa).get_by_role("button", name="Annuler").click(); pwa.wait_for_timeout(200)
    check("PWA : Annuler ne supprime rien", bool(pwa.evaluate("() => JSON.parse(localStorage.getItem('uca_store')).uca_events")))
    pwa.goto(base + "app/shell.html#compte"); pwa.wait_for_timeout(1500)
    if not pwa.get_by_role("button", name="Se déconnecter…").count():
        pwa.locator('#bottomNav button[data-tab="compte"]').click(); pwa.wait_for_timeout(700)
    check("PWA : l'écran Compte propose aussi « Se déconnecter… » (et garde « Effacer mes données »)", pwa.get_by_role("button", name="Se déconnecter…").count() >= 1 and pwa.locator('[data-act="logout"]').count() == 1)
    check("PWA : aucune erreur JavaScript", not errors2, "; ".join(errors2[:2]))
    b.close()


def main():
    port = free_port()
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(ROOT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        time.sleep(1)
        with sync_playwright() as p:
            extension_part(p)
            web_part(p, f"http://127.0.0.1:{port}/")
    finally:
        server.terminate()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
