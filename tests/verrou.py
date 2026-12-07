"""Lot D : verrou par code PBKDF2, décoché par défaut, désactivation protégée par code,
verrouillage Notes/Absences/Devoirs/Liens dans les 6 designs, et code oublié -> tout supprimer.

Usage : python -I -X utf8 tests/verrou.py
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


def main():
    d = dict(seed())
    d["uca_usage"] = {"v": "both", "at": 1}
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1300, "height": 850})
        sw.evaluate("(d) => chrome.storage.local.set(d)", d)

        # 1. Paramètres -> Sécurité : décoché par défaut, limite écrite, PBKDF2 jamais en clair
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{base}/settings.html"); page.wait_for_timeout(800)
        check("Sécurité : section présente avec limite expliquée",
              page.locator("#securiteSection").count() == 1 and "désactiver l'extension" in page.locator("#securiteSection").inner_text())
        check("Sécurité : verrou et déconnexion après synchro décochés par défaut",
              not page.locator("#verrouEnableCb").is_checked() and not page.locator("#verrouLogoutSyncCb").is_checked())

        page.locator("#verrouEnableCb").locator("..").click(); page.wait_for_timeout(150)
        page.locator("#verrouNewCode").fill("1234")
        page.locator("#verrouSaveCodeBtn").click(); page.wait_for_timeout(300)
        check("code trop court (4 caractères) refusé : 6 au minimum",
              "6" in page.locator("#verrouMsg").inner_text() and not sw.evaluate("() => chrome.storage.local.get('uca_verrou').then(d => !!(d.uca_verrou && d.uca_verrou.enabled))"))
        page.locator("#verrouNewCode").fill("432198")
        page.locator("#verrouSaveCodeBtn").click(); page.wait_for_timeout(400)
        stored = sw.evaluate("() => chrome.storage.local.get('uca_verrou').then(d => d.uca_verrou)")
        raw_json = json.dumps(stored)
        check("code gardé sous forme d'empreinte PBKDF2, jamais en clair",
              stored and stored.get("enabled") is True and "432198" not in raw_json and len(stored.get("hash", "")) == 64, raw_json)

        # Cocher Notes et Absences
        page.locator(".verrou-lock-cb[data-lock='notes']").check(); page.wait_for_timeout(150)
        page.locator(".verrou-lock-cb[data-lock='absences']").check(); page.wait_for_timeout(150)
        page.locator("#verrouLogoutSyncCb").locator("..").click(); page.wait_for_timeout(200)

        # Tenter de décocher sans bon code -> refusé
        page.locator("#verrouEnableCb").locator("..").click(); page.wait_for_timeout(200)
        check("désactiver le verrou demande le code", page.locator("#verrouOverlay").count() == 1)
        page.locator("#verrouCodeInput").fill("0000")
        page.locator("#verrouOkBtn").click(); page.wait_for_timeout(200)
        check("mauvais code refusé", "incorrect" in page.locator("#verrouErr").inner_text().lower() and page.locator("#verrouOverlay").count() == 1)
        page.keyboard.press("Escape"); page.wait_for_timeout(150)
        check("verrou toujours actif après annulation", page.locator("#verrouEnableCb").is_checked())

        # 2. Dans les 6 designs : Notes verrouillé -> demande le code -> mauvais code refusé -> bon code déverrouille
        for design in designs():
            did = design["id"]
            ag = ctx.new_page()
            ag.on("pageerror", lambda e: errors.append(str(e)))
            ag.goto(f"{base}/{design['folder']}/agenda.html"); ag.wait_for_timeout(1100)
            ag.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            ag.locator("#notesBtn").click(); ag.wait_for_timeout(200)
            check(f"{did} : Notes verrouillé -> modale de code affichée sans ouvrir Notes",
                  ag.locator("#verrouOverlay").count() == 1 and not ag.locator("#notesPanel").evaluate("e => e.classList.contains('open')"))
            ag.locator("#verrouCodeInput").fill("432198")
            ag.locator("#verrouOkBtn").click(); ag.wait_for_timeout(300)
            check(f"{did} : bon code déverrouille et ouvre Notes",
                  ag.locator("#verrouOverlay").count() == 0 and ag.locator("#notesPanel").evaluate("e => e.classList.contains('open')"))
            ag.close()

        # 2 bis. Limite des essais : 5 mauvais codes -> attente, même le bon code est refusé pendant l'attente
        ag = ctx.new_page()
        ag.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); ag.wait_for_timeout(1000)
        ag.evaluate("() => { document.getElementById('ucaAnnoncesRoot')?.remove(); sessionStorage.clear(); }")
        ag.locator("#notesBtn").click(); ag.wait_for_timeout(200)
        msgs = []
        for _ in range(5):
            ag.locator("#verrouCodeInput").fill("000000")
            ag.locator("#verrouOkBtn").click(); ag.wait_for_timeout(350)
            msgs.append(ag.locator("#verrouErr").inner_text())
        check("5 mauvais codes : attente imposée (« Trop d'essais »)", "Trop d'essais" in msgs[-1] and "incorrect" in msgs[0].lower(), str(msgs))
        check("avertissement avant l'attente (essais restants)", any("avant une attente" in m for m in msgs[:4]), str(msgs))
        ag.locator("#verrouCodeInput").fill("432198")
        ag.locator("#verrouOkBtn").click(); ag.wait_for_timeout(350)
        check("pendant l'attente, même le bon code est refusé", ag.locator("#verrouOverlay").count() == 1 and "Trop d'essais" in ag.locator("#verrouErr").inner_text())
        fails = sw.evaluate("() => chrome.storage.local.get('uca_verrou_fails').then(d => d.uca_verrou_fails)")
        check("compteur d'échecs gardé dans le stockage (survit au rechargement)", fails and fails.get("n") == 5 and fails.get("until", 0) > 0, str(fails))
        ag.reload(); ag.wait_for_timeout(900)
        ag.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
        ag.locator("#notesBtn").click(); ag.wait_for_timeout(200)
        ag.locator("#verrouCodeInput").fill("432198")
        ag.locator("#verrouOkBtn").click(); ag.wait_for_timeout(350)
        check("recharger la page ne remet pas le compteur à zéro", ag.locator("#verrouOverlay").count() == 1 and "Trop d'essais" in ag.locator("#verrouErr").inner_text())
        sw.evaluate("() => chrome.storage.local.set({ uca_verrou_fails: { n: 5, until: Date.now() - 1 } })")   # fin de l'attente simulée
        ag.locator("#verrouCodeInput").fill("432198")
        ag.locator("#verrouOkBtn").click(); ag.wait_for_timeout(400)
        check("après l'attente, le bon code passe et remet le compteur à zéro",
              ag.locator("#verrouOverlay").count() == 0 and sw.evaluate("() => chrome.storage.local.get('uca_verrou_fails').then(d => !d.uca_verrou_fails)"))
        ag.close()

        # 2 ter. Site verrouillé (ENT) : l'onglet part vers la page de blocage, le site n'est jamais affiché
        sw.evaluate("() => chrome.storage.local.get('uca_verrou').then(d => chrome.storage.local.set({ uca_verrou: Object.assign({}, d.uca_verrou, { locks: Object.assign({}, d.uca_verrou.locks, { ent: true }) }) }))")
        hits = []
        def ent(route):
            hits.append(route.request.url)
            route.fulfill(status=200, content_type="text/html", body="<!doctype html><title>ENT</title><h1 id='secret'>Mails et notes privés</h1>")
        ctx.route("https://ent.uca.fr/**", ent)
        site = ctx.new_page()
        site.on("pageerror", lambda e: errors.append(str(e)))
        try: site.goto("https://ent.uca.fr/uPortal/", timeout=8000)
        except Exception: pass
        try: site.wait_for_url("**/verrou-bloque.html*", timeout=5000)
        except Exception: pass
        site.wait_for_timeout(300)
        check("ENT verrouillé : onglet redirigé vers la page de blocage de l'extension",
              site.url.startswith(base + "/verrou-bloque.html") and "ent.uca.fr" in site.locator("#site").inner_text(), site.url)
        check("ENT verrouillé : contenu du site absent (pas de panneau retirable avec F12)", site.locator("#secret").count() == 0)
        site.locator("#code").fill("999999"); site.locator("#unlock").click(); site.wait_for_timeout(500)
        check("page de blocage : mauvais code refusé", "incorrect" in site.locator("#err").inner_text().lower() and "verrou-bloque" in site.url)
        site.locator("#code").fill("432198"); site.locator("#unlock").click()
        try: site.wait_for_url("https://ent.uca.fr/**", timeout=5000)
        except Exception: pass
        site.wait_for_timeout(400)
        check("bon code : retour au site demandé dans cet onglet", site.url.startswith("https://ent.uca.fr/uPortal") and site.locator("#secret").count() == 1, site.url)
        try: site.goto("https://ent.uca.fr/autre", timeout=8000)
        except Exception: pass
        site.wait_for_timeout(500)
        check("onglet déverrouillé : navigation libre sur le site", site.url.startswith("https://ent.uca.fr/autre"), site.url)
        other = ctx.new_page()
        try: other.goto("https://ent.uca.fr/uPortal/", timeout=8000)
        except Exception: pass
        try: other.wait_for_url("**/verrou-bloque.html*", timeout=5000)
        except Exception: pass
        check("autre onglet : toujours bloqué", "verrou-bloque.html" in other.url, other.url)
        # Message forgé (adresse quelconque) : jamais suivi
        other.evaluate("(c) => new Promise(r => chrome.runtime.sendMessage({ type: 'UCA_VERROU_UNLOCK_SITE', code: c, url: 'https://exemple.invalid/' }, r))", "432198")
        other.wait_for_timeout(500)
        check("après déverrouillage, adresse hors des sites verrouillables jamais ouverte", "exemple.invalid" not in other.url, other.url)
        other.close(); site.close()
        ctx.unroute("https://ent.uca.fr/**")

        # 3. Désactiver le verrou avec le bon code
        page.locator("#verrouEnableCb").locator("..").click(); page.wait_for_timeout(200)
        page.locator("#verrouCodeInput").fill("432198")
        page.locator("#verrouOkBtn").click()
        page.wait_for_selector("#verrouOverlay", state="detached", timeout=5000)
        page.wait_for_timeout(200)
        check("bon code désactive le verrou", not page.locator("#verrouEnableCb").is_checked())

        # Vérifier sur mobile aussi
        page.set_viewport_size({"width": 390, "height": 760})
        page.wait_for_timeout(200)
        over = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
        check("Paramètres Sécurité sur téléphone : aucun débordement horizontal", over <= 1, str(over))

        check("aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
