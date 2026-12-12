"""État de connexion de chaque session (connectée / expirée / jamais connectée), affiché dans les Paramètres et le panneau de l'agenda,
avec « Se reconnecter ». Calculé depuis les cookies de connexion de chaque session (copie ou cookies en place).
Usage : python -I -X utf8 tests/etat_sessions.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import designs, granted_copy, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, ext=granted_copy(), viewport={"width": 1280, "height": 800})
        try:
            sw.evaluate("() => chrome.storage.local.set({ uca_tour_done: true })")
            ui = ctx.new_page(); ui.goto(f"{base}/settings.html"); ui.wait_for_function("() => !!window.UCA_SESSIONS")
            ami = ui.evaluate("() => UCA_SESSIONS.createSession('Thomas').then((s) => s.id)")
            ui.evaluate("(id) => UCA_SESSIONS.switchSession('session_main')", ami)
            st = lambda: ui.evaluate("() => UCA_SESSIONS.status()")
            future, past = "Date.now() / 1000 + 86400", "Date.now() / 1000 - 3600"
            put = lambda name, exp: sw.evaluate("async () => chrome.cookies.set(Object.assign({ url: 'https://ent.uca.fr/', name: '%s', value: 'x', path: '/', secure: true }, %s))" % (name, "{ expirationDate: %s }" % exp if exp else "{}"))
            clear = lambda: sw.evaluate("async () => { await removeCookies(await ucaCookies()); }")
            s = st()
            check("au départ : principal jamais connecté, ami jamais connecté", s.get("session_main") == "never" and s.get(ami) == "never", s)
            put("TGC", future)
            s = st(); check("cookie de connexion valable : principal connecté", s.get("session_main") == "connected" and s.get(ami) == "never", s)
            sw.evaluate("() => chrome.storage.local.set({ uca_session_owners: { 'session_main|p1': 'moi@etu.uca.fr' } })")   # connexion déjà vue (synchro réussie)
            clear(); put("TGC", past)
            s = st(); check("cookie de connexion périmé : principal expiré", s.get("session_main") == "expired", s)
            clear(); put("TGC", None)
            s = st(); check("cookie de session (sans date) : compté connecté", s.get("session_main") == "connected", s)
            # l'ami se connecte, on revient au principal : la copie de l'ami est lue
            ui.evaluate("(id) => UCA_SESSIONS.switchSession(id)", ami); clear(); put("TGC", future)
            ui.evaluate("() => UCA_SESSIONS.switchSession('session_main')")
            s = st(); check("ami connecté (lu dans sa copie) pendant que le principal est affiché", s.get(ami) == "connected" and s.get("session_main") == "connected", s)
            # copie de l'ami périmée
            sw.evaluate("""async (id) => { const j = await readJars(); j[id] = (j[id] || []).map((c) => Object.assign({}, c, { session: false, expirationDate: Date.now() / 1000 - 10 })); await writeJars(j); }""", ami)
            s = st(); check("copie de l'ami périmée : ami expiré, principal intact", s.get(ami) == "expired" and s.get("session_main") == "connected", s)
            # déconnexion : tout redevient « expiré » (connexion déjà vue) ou « jamais »
            sw.evaluate("() => doLogout()")
            s = st(); check("après déconnexion : plus aucune session connectée", all(v != "connected" for v in s.values()), s)
            # interface : Paramètres
            ui.reload(); ui.wait_for_function("() => !!window.UCA_SESSIONS"); ui.wait_for_selector(".session-state", timeout=8000)
            pills = ui.locator(".session-state").all_inner_texts()
            check("Paramètres : un état par session", len(pills) == 2 and all(t in ("Connexion expirée", "Jamais connectée", "Connectée") for t in pills), pills)
            btns = ui.locator(".session-reconnect")
            check("Paramètres : « Se reconnecter » sur les sessions non connectées", btns.count() == 2, btns.count())
            # reconnect() : bascule sur la session et demande la connexion
            sw.evaluate("() => { globalThis.__asked = []; globalThis.__orig_hs = handleSync; }")
            ui.evaluate("() => { window.__msgs = []; const o = chrome.runtime.sendMessage.bind(chrome.runtime); chrome.runtime.sendMessage = (m, ...a) => { window.__msgs.push(m && m.type + ':' + (m.mode || '')); return o(m, ...a); }; }")
            ui.evaluate("(id) => UCA_SESSIONS.reconnect(id)", ami)
            msgs = ui.evaluate("() => window.__msgs")
            active = sw.evaluate("() => chrome.storage.local.get('uca_active_session_id').then((d) => d.uca_active_session_id)")
            check("reconnect : bascule sur la session puis demande la connexion", active == ami and "UCA_SYNC_REQUEST:login" in msgs, [active, msgs])
            # panneau de l'agenda (mobile et bureau)
            pg = ctx.new_page(); pg.set_viewport_size({"width": 1280, "height": 800})
            pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); pg.wait_for_timeout(1500)
            pg.locator("#sessionSwitcherBtn").evaluate("b => b.click()"); pg.wait_for_selector("#sessionSwitcherPanel .ss-item", timeout=8000)
            html = pg.locator("#sessionSwitcherPanel").inner_text()
            check("panneau de l'agenda : états affichés", ("expirée" in html or "Jamais connectée" in html) and "Se reconnecter" in html, html)
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
