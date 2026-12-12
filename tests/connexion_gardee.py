"""Connexions gardées après la fermeture du navigateur : on ferme Chrome puis on le rouvre sur le même profil.
Attendu : la session affichée retrouve ses cookies (ceux « de session » aussi) ; les autres sessions retrouvent leur copie, sans
mélange ; la copie est chiffrée ; « Forcer la reconnexion », la déconnexion et le réglage désactivé effacent tout.
Usage : python -I -X utf8 tests/connexion_gardee.py
"""
import shutil
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import granted_copy, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


PUT = """async (who) => {
  const key = { topLevelSite: 'https://uca.fr' };
  await chrome.cookies.set({ url: 'https://ent.uca.fr/', name: 'TGC', value: 'TGC-' + who, path: '/', secure: true });                          // cookie de session (sans date)
  await chrome.cookies.set({ url: 'https://odin.iut.uca.fr/', name: 'PHPSESSID', value: 'PHP-' + who, path: '/', secure: true, expirationDate: Date.now() / 1000 + 3600 });
  await chrome.cookies.set({ url: 'https://moodle2026.uca.fr/', name: 'MPART', value: 'MP-' + who, path: '/', secure: true, partitionKey: key });
}"""
LIST = "async () => (await chrome.cookies.getAll({ domain: 'uca.fr', partitionKey: {} })).map((c) => c.name + '=' + c.value).sort()"
MOI = ["MPART=MP-moi", "PHPSESSID=PHP-moi", "TGC=TGC-moi"]
AMI = ["MPART=MP-ami", "PHPSESSID=PHP-ami", "TGC=TGC-ami"]


def vault(sw):
    return sw.evaluate("() => chrome.storage.local.get('uca_cookie_vault').then((d) => d.uca_cookie_vault || null)")


def settle(sw):
    """Attend l'enregistrement de la copie (2 s après le dernier changement de cookies)."""
    sw.evaluate("() => new Promise((r) => setTimeout(r, 2600))")
    sw.evaluate("() => jarQueue.then(() => 1)")


def session(p, ext, profile, body):
    ctx, sw, base = launch(p, ext=ext, profile=profile)
    try:
        sw.evaluate("() => chrome.storage.local.set({ uca_tour_done: true })")
        return body(ctx, sw, base)
    finally:
        ctx.close()


def main():
    ext = granted_copy()
    with sync_playwright() as p:
        # --- 1. première ouverture : deux sessions, des cookies, la copie se fait toute seule
        prof = tempfile.mkdtemp()
        ami = {}

        def first(ctx, sw, base):
            ui = ctx.new_page(); ui.goto(f"{base}/settings.html"); ui.wait_for_function("() => !!window.UCA_SESSIONS")
            ami["id"] = ui.evaluate("() => UCA_SESSIONS.createSession('Thomas').then((s) => s.id)")
            ui.evaluate("() => UCA_SESSIONS.switchSession('session_main')")
            sw.evaluate("() => removeCookies(ucaCookies().then ? [] : [])")
            sw.evaluate("async () => { await removeCookies(await ucaCookies()); }")
            sw.evaluate(PUT, "moi")
            sw.evaluate("() => switchCookies('%s')" % ami["id"]); sw.evaluate(PUT, "ami")
            sw.evaluate("() => switchCookies('session_main')")
            check("avant fermeture : principal en place", sw.evaluate(LIST) == MOI, sw.evaluate(LIST))
            settle(sw)
            v = vault(sw)
            check("une copie chiffrée a été enregistrée toute seule", bool(v and v.get("data")), v)
            check("la copie est chiffrée : aucune valeur de cookie lisible", v and not any(x in v["data"] for x in ("TGC-", "PHP-", "MP-", "moi", "ami")), v)
        session(p, ext, prof, first)
        # --- 2. réouverture : tout est revenu
        def second(ctx, sw, base):
            sw.evaluate("() => new Promise((r) => setTimeout(r, 1500))"); sw.evaluate("() => jarQueue.then(() => 1)")
            now = sw.evaluate(LIST)
            check("réouverture : le principal est toujours connecté (cookie de session compris)", now == MOI, now)
            ui = ctx.new_page(); ui.goto(f"{base}/settings.html"); ui.wait_for_function("() => !!window.UCA_SESSIONS")
            st = ui.evaluate("() => UCA_SESSIONS.status()")
            check("réouverture : l'ami est connecté lui aussi (copie remise)", st.get(ami["id"]) == "connected" and st.get("session_main") == "connected", st)
            r = ui.evaluate("(id) => UCA_SESSIONS.switchSession(id).then(() => 'ok', (e) => e.message)", ami["id"])
            now = sw.evaluate(LIST)
            check("réouverture : passer sur l'ami donne SES cookies, rien du principal", r == "ok" and now == AMI, [r, now])
            ui.evaluate("() => UCA_SESSIONS.switchSession('session_main')")
            now = sw.evaluate(LIST)
            check("réouverture : retour au principal intact", now == MOI, now)
            ui.evaluate("(id) => UCA_SESSIONS.switchSession(id)", ami["id"]); settle(sw)
        session(p, ext, prof, second)
        # --- 3. deuxième fermeture avec l'ami affiché : il retrouve sa connexion
        def third(ctx, sw, base):
            sw.evaluate("() => new Promise((r) => setTimeout(r, 1500))"); sw.evaluate("() => jarQueue.then(() => 1)")
            now = sw.evaluate(LIST)
            check("fermeture avec l'ami affiché : il retrouve ses cookies", now == AMI, now)
            owner = sw.evaluate("() => chrome.storage.local.get('uca_cookie_session').then((d) => d.uca_cookie_session)")
            check("fermeture avec l'ami affiché : les cookies appartiennent à l'ami", owner == ami["id"], owner)
            ui = ctx.new_page(); ui.goto(f"{base}/settings.html"); ui.wait_for_function("() => !!window.UCA_SESSIONS")
            ui.evaluate("() => UCA_SESSIONS.switchSession('session_main')")
            check("… et le principal revient avec son propre jeu", sw.evaluate(LIST) == MOI, sw.evaluate(LIST))
            # « Forcer la reconnexion » (bouton des Paramètres)
            ui.goto(f"{base}/settings.html"); ui.wait_for_selector("#f-forceRelogin", timeout=8000)
            ui.once("dialog", lambda d: d.accept())
            ui.locator("#f-forceRelogin").click()
            ui.wait_for_timeout(1500)
            check("« Forcer la reconnexion » : plus aucun cookie", sw.evaluate(LIST) == [], sw.evaluate(LIST))
            check("« Forcer la reconnexion » : la copie est effacée", vault(sw) is None, vault(sw))
            st = sw.evaluate("() => cookieStatuses()")["states"]
            check("« Forcer la reconnexion » : aucune session connectée", all(v != "connected" for v in st.values()), st)
            settle(sw)
            held = sw.evaluate("async () => { const d = (await chrome.storage.local.get('uca_cookie_vault')).uca_cookie_vault; if (!d) return 0; const j = await openJson(d.data); return Object.values(j).reduce((n, l) => n + l.length, 0); }")
            check("…et la copie ne se reforme pas avec des cookies", held == 0, held)
        session(p, ext, prof, third)
        # --- 4. après « forcer la reconnexion » + fermeture : rien ne revient
        def fourth(ctx, sw, base):
            sw.evaluate("() => new Promise((r) => setTimeout(r, 1500))"); sw.evaluate("() => jarQueue.then(() => 1)")
            now = sw.evaluate(LIST)
            check("après reconnexion forcée et redémarrage : aucune connexion ne revient", now == [], now)
        session(p, ext, prof, fourth)
        shutil.rmtree(prof, ignore_errors=True)

        # --- 4b. cookie de session jamais échangé (le plus courant : un seul compte) : seul le navigateur le garde... jusqu'à la fermeture
        prof4 = tempfile.mkdtemp()

        def one1(ctx, sw, base):
            sw.evaluate(PUT, "moi"); settle(sw)
            raw = sw.evaluate("async () => (await chrome.cookies.getAll({ domain: 'ent.uca.fr' })).map((c) => c.name + ':' + c.session)")
            check("un seul compte : son cookie de connexion est bien « de session » (perdu à la fermeture sans la copie)", "TGC:true" in raw, raw)
        session(p, ext, prof4, one1)

        def one2(ctx, sw, base):
            sw.evaluate("() => new Promise((r) => setTimeout(r, 1500))"); sw.evaluate("() => jarQueue.then(() => 1)")
            now = sw.evaluate(LIST)
            check("un seul compte : après fermeture et réouverture, toujours connecté", now == MOI, now)
            life = sw.evaluate("async () => (await chrome.cookies.getAll({ domain: 'ent.uca.fr' })).map((c) => Math.round(((c.expirationDate || 0) - Date.now() / 1000) / 86400))")
            check("un seul compte : durée de vie bornée à 7 jours au plus", life and all(0 < d <= 7 for d in life), life)
        session(p, ext, prof4, one2)
        shutil.rmtree(prof4, ignore_errors=True)

        # --- 5. réglage désactivé : ni copie ni retour des cookies de session
        prof2 = tempfile.mkdtemp()

        def off1(ctx, sw, base):
            sw.evaluate("() => UCA_saveSettings({ keepLogin: false })"); sw.evaluate("() => new Promise((r) => setTimeout(r, 300))")
            sw.evaluate(PUT, "moi"); settle(sw)
            check("réglage désactivé : aucune copie enregistrée", vault(sw) is None, vault(sw))
        session(p, ext, prof2, off1)

        def off2(ctx, sw, base):
            sw.evaluate("() => new Promise((r) => setTimeout(r, 1500))"); sw.evaluate("() => jarQueue.then(() => 1)")
            now = sw.evaluate(LIST)
            check("réglage désactivé : après redémarrage, le cookie de session a disparu (comportement du navigateur)", "TGC=TGC-moi" not in now, now)
        session(p, ext, prof2, off2)
        shutil.rmtree(prof2, ignore_errors=True)

        # --- 6. copie corrompue ou clé perdue : aucune erreur, simple reconnexion
        prof3 = tempfile.mkdtemp()

        def bad1(ctx, sw, base):
            sw.evaluate(PUT, "moi"); settle(sw)
            sw.evaluate("() => chrome.storage.local.set({ uca_cookie_vault: { v: 1, at: 1, data: 'AAAA.BBBB' } })")
        session(p, ext, prof3, bad1)

        def bad2(ctx, sw, base):
            sw.evaluate("() => new Promise((r) => setTimeout(r, 1500))"); sw.evaluate("() => jarQueue.then(() => 1)")
            log = sw.evaluate("() => chrome.storage.local.get('uca_diag_log').then((d) => (d.uca_diag_log || []).map((l) => l.event))")
            check("copie illisible : signalée dans le diagnostic, aucun plantage", "coffre-illisible" in log, log)
            ui = ctx.new_page(); ui.goto(f"{base}/settings.html"); ui.wait_for_function("() => !!window.UCA_SESSIONS")
            check("copie illisible : l'extension reste utilisable", ui.evaluate("() => UCA_SESSIONS.getAll().then((l) => l.length)") >= 1)
        session(p, ext, prof3, bad2)
        shutil.rmtree(prof3, ignore_errors=True)
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
