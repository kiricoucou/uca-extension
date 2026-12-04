"""Deux comptes UCA qui coexistent (compte principal + ami) et connexion qui ne reste plus bloquée.

- un compte ami n'utilise jamais la session ENT du navigateur : fenêtre privée si possible, sinon la session principale est mise de côté,
  l'ami se connecte dans une session vierge, ses cookies sont effacés et ceux du principal remis en place (mêmes valeurs, mêmes attributs) ;
- une nouvelle demande de connexion reprend la main sur une fenêtre de connexion restée en attente ;
- le bouton « Session expirée » montre ce qui se passe (progression, refus, annulation) au lieu de rester muet.

Usage : python -I -X utf8 tests/sessions_amis.py
"""
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1200, "height": 800})
        try:
            time.sleep(1.5)
            # ---------------- échange de session : le principal est remis en place tel quel
            sw.evaluate("""async () => {
              const exp = Math.floor(Date.now() / 1000) + 86400;
              await chrome.cookies.set({ url: 'https://ent.uca.fr/cas/', name: 'TGC', value: 'principal-secret', path: '/cas/', secure: true, httpOnly: true, sameSite: 'no_restriction' });
              await chrome.cookies.set({ url: 'https://odin.iut.uca.fr/', name: 'PHPSESSID', value: 'principal-odin', path: '/', secure: true, httpOnly: true, expirationDate: exp });
            }""")
            res = sw.evaluate("""async () => {
              const out = {};
              out.during = await withIsolatedSession(async () => {
                const vierge = (await getLogoutCookies('full')).length;
                await chrome.cookies.set({ url: 'https://ent.uca.fr/cas/', name: 'TGC', value: 'ami-secret', path: '/cas/', secure: true, httpOnly: true });
                const ami = (await chrome.cookies.getAll({ domain: 'ent.uca.fr' })).map((c) => c.value);
                return { vierge, ami };
              });
              const ent = await chrome.cookies.getAll({ domain: 'ent.uca.fr' }), odin = await chrome.cookies.getAll({ domain: 'odin.iut.uca.fr' });
              out.ent = ent.map((c) => ({ n: c.name, v: c.value, h: c.httpOnly, s: c.secure, p: c.path, session: c.session }));
              out.odin = odin.map((c) => ({ n: c.name, v: c.value, h: c.httpOnly, s: c.secure, p: c.path, session: c.session }));
              return out;
            }""")
            check("session ami : l'ami démarre dans une session vierge (aucun cookie du principal)", res["during"]["vierge"] == 0, str(res["during"]))
            check("session ami : après la connexion de l'ami, ses cookies ont disparu", all(c["v"] != "ami-secret" for c in res["ent"]) and "ami-secret" not in str(res["odin"]), str(res))
            check("session principale : cookies remis avec les mêmes valeurs (le principal reste connecté)", any(c["n"] == "TGC" and c["v"] == "principal-secret" for c in res["ent"]) and any(c["n"] == "PHPSESSID" and c["v"] == "principal-odin" for c in res["odin"]), str(res))
            check("session principale : attributs conservés (HttpOnly, Secure, chemin, cookie de session)", all(c["h"] and c["s"] for c in res["ent"] + res["odin"]) and any(c["p"] == "/cas/" for c in res["ent"]) and any(c["n"] == "TGC" and c["session"] for c in res["ent"]), str(res))
            err = sw.evaluate("""async () => {
              try { await withIsolatedSession(async () => { await chrome.cookies.set({ url: 'https://ent.uca.fr/cas/', name: 'TGC', value: 'ami-2', path: '/cas/', secure: true }); throw new Error('connexion de l ami annulée'); }); } catch (e) { /* attendu */ }
              const c = await chrome.cookies.getAll({ domain: 'ent.uca.fr' });
              return c.map((x) => x.value);
            }""")
            check("même si la connexion de l'ami échoue ou est annulée, le principal est remis en place", "principal-secret" in err and "ami-2" not in err, str(err))

            # ---------------- compte ami : fenêtre privée si possible, sinon échange de session
            r = sw.evaluate("""async () => {
              const log = { calls: [], during: null };
              const realFull = fullLogin, realSec = isSecondaryProfile, realInc = incognitoAllowed, realOk = syncSucceeded;
              isSecondaryProfile = async () => true; syncSucceeded = async () => {};
              fullLogin = async (priv) => { log.calls.push(!!priv); log.during = (await getLogoutCookies('full')).length; return '12 novembre 2026 cours'; };
              incognitoAllowed = async () => false; await handleSync('login');
              const sans = { calls: log.calls.slice(), during: log.during };
              log.calls.length = 0; incognitoAllowed = async () => true; await handleSync('login');
              const avec = { calls: log.calls.slice() };
              fullLogin = realFull; isSecondaryProfile = realSec; incognitoAllowed = realInc; syncSucceeded = realOk;
              const apres = (await chrome.cookies.getAll({ domain: 'ent.uca.fr' })).map((c) => c.value);
              return { sans, avec, apres };
            }""")
            check("compte ami sans navigation privée : connexion dans une session vierge (échange de session), pas de fenêtre privée", r["sans"]["calls"] == [False] and r["sans"]["during"] == 0, str(r["sans"]))
            check("compte ami avec navigation privée autorisée : fenêtre privée (autre jar de cookies, sessions réellement simultanées)", r["avec"]["calls"] == [True], str(r["avec"]))
            check("après les deux connexions d'amis, le principal est toujours là", "principal-secret" in r["apres"], str(r["apres"]))

            # ---------------- une nouvelle connexion reprend la main sur une attente bloquée
            page = ctx.new_page(); errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/settings.html"); page.wait_for_timeout(800)
            sw.evaluate("""() => {
              globalThis.__calls = []; globalThis.__aborted = false;
              globalThis.__realHandle = handleSync;
              handleSync = async (mode) => { globalThis.__calls.push(mode); };
              syncInProgress = true; lastSyncRequestAt = 0;
              loginAbort = () => { globalThis.__aborted = true; setTimeout(() => { syncInProgress = false; }, 300); };
            }""")
            page.evaluate("() => chrome.runtime.sendMessage({ type: 'UCA_SYNC_REQUEST', mode: 'login' })")
            page.wait_for_timeout(1800)
            got = sw.evaluate("() => ({ calls: globalThis.__calls, aborted: globalThis.__aborted, busy: syncInProgress })")
            check("connexion bloquée en attente : une nouvelle demande abandonne l'ancienne et démarre", got["aborted"] and got["calls"] == ["login"], str(got))
            sw.evaluate("() => { handleSync = globalThis.__realHandle; syncInProgress = false; loginAbort = null; }")
            sw.evaluate("() => { globalThis.__calls = []; syncInProgress = true; lastSyncRequestAt = 0; loginAbort = null; }")
            seen = page.evaluate("() => new Promise((res) => { chrome.runtime.onMessage.addListener((m) => { if (m && m.type === 'UCA_SYNC_RESULT') res(m); }); chrome.runtime.sendMessage({ type: 'UCA_SYNC_REQUEST', mode: 'login' }); setTimeout(() => res(null), 3000); })")
            check("synchronisation vraiment en cours (sans fenêtre à abandonner) : message clair, pas de silence", seen and seen["ok"] is False and "déjà en cours" in seen["error"], str(seen))
            sw.evaluate("() => { syncInProgress = false; }")
            page.close()

            # ---------------- le bouton « Session expirée » montre la progression, les refus, les annulations
            sw.evaluate("async () => { await chrome.storage.local.set({ uca_session_expired: true }); }")
            page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/designs/professionnel/agenda.html"); page.wait_for_timeout(1800)
            check("session expirée : le bouton de reconnexion est affiché", page.locator("#ucaSessionFab").count() == 1)
            sw.evaluate("() => { globalThis.__realHandle2 = handleSync; handleSync = async () => { await new Promise((r) => setTimeout(r, 1500)); throw new Error('Test : connexion refusée par le serveur'); }; lastSyncRequestAt = 0; syncInProgress = false; }")
            page.click("#ucaSessionFab"); page.wait_for_timeout(250)
            check("clic : « Ouverture de la connexion… » aussitôt", "Ouverture de la connexion" in page.inner_text("#ucaSessionFab"), page.inner_text("#ucaSessionFab"))
            sw.evaluate("() => chrome.runtime.sendMessage({ type: 'UCA_SYNC_PROGRESS', stage: 'login-waiting' })")
            page.wait_for_timeout(300)
            check("progression : « Connecte-toi dans la fenêtre ouverte… » quand la fenêtre attend", "Connecte-toi dans la fenêtre ouverte" in page.inner_text("#ucaSessionFab"), page.inner_text("#ucaSessionFab"))
            page.wait_for_timeout(2200)
            txt = page.inner_text("#ucaSessionFab")
            check("refus : la raison réelle s'affiche et le bouton est de nouveau cliquable (plus de blocage)", "Test : connexion refusée par le serveur" in txt and page.is_enabled("#ucaSessionFab"), txt)
            sw.evaluate("() => { handleSync = globalThis.__realHandle2; }")
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:200])
            page.close()
        finally:
            sw.evaluate("async () => { await chrome.storage.local.remove('uca_session_expired'); }")
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
