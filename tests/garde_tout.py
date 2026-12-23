"""« ↻ Tout » (synchro des sessions d'amis) : une page uca.fr ouverte pendant l'échange de cookies ne part jamais avec la
connexion de l'ami, un ami au compte jamais identifié n'est pas synchronisé, et rien ne reste bloqué ensuite.

Usage : python -I -X utf8 tests/garde_tout.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import deux_comptes as dc  # noqa: E402
from harness import granted_copy, launch  # noqa: E402

check = dc.check
RULES = "() => chrome.declarativeNetRequest.getSessionRules().then((r) => r.length)"


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, ext=granted_copy(), viewport={"width": 1280, "height": 800})
        dc.fake_servers(ctx)
        sw.evaluate("() => chrome.storage.local.set({ uca_settings: { moodleNotes: false }, uca_tour_done: true })")
        sw.evaluate("() => { globalThis.secondaryAdeLink = async () => null; }")
        ui = ctx.new_page(); ui.goto(f"{base}/settings.html"); ui.wait_for_function("() => !!window.UCA_SESSIONS")
        sync = lambda: sw.evaluate("() => handleSync('resync').then(() => 'ok', (e) => e.message)")
        sw.evaluate(dc.LOGIN, "moi"); check("compte principal synchronisé", sync() == "ok")
        friend = ui.evaluate("async () => (await UCA_SESSIONS.createSession('Thomas')).id")
        sw.evaluate(dc.LOGIN, "ami"); check("ami synchronisé une première fois", sync() == "ok")
        ui.evaluate("() => UCA_SESSIONS.switchSession('session_main')")
        zm = "() => chrome.cookies.get({ url: 'https://mail.uca.fr/', name: 'ZM_AUTH_TOKEN' }).then((c) => c && c.value)"
        tout = "() => syncSecondarySessionsBackground(true)"

        check("sans onglet ouvert : l'ami est bien synchronisé", sw.evaluate(tout) == 1)
        check("ensuite : mon compte est remis et plus rien n'est bloqué", sw.evaluate(zm) == "moi" and sw.evaluate(RULES) == 0, (sw.evaluate(zm), sw.evaluate(RULES)))

        # Pire moment : un onglet de messagerie s'ouvre alors que les cookies de l'ami sont en place.
        r = sw.evaluate("""async () => {
          const seen = []; let cookie = null, rules = 0;
          const real = self.trySilentResync;
          self.trySilentResync = async (id) => {
            cookie = (await chrome.cookies.get({ url: 'https://mail.uca.fr/', name: 'ZM_AUTH_TOKEN' }) || {}).value;
            rules = (await chrome.declarativeNetRequest.getSessionRules()).length;
            const t = await chrome.tabs.create({ url: 'https://mail.uca.fr/zimbra/mail', active: false });
            for (let i = 0; i < 25; i++) {
              await new Promise((ok) => setTimeout(ok, 40));
              try { seen.push((await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => (document.getElementById('who') || {}).textContent || '' }))[0].result); } catch (e) { seen.push(''); }
            }
            await new Promise((ok) => setTimeout(ok, 1500));
            const last = (await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => (document.getElementById('who') || {}).textContent || '' }).catch(() => [{}]))[0].result;
            seen.push(last); self.__mailTab = t.id; self.__last = last;
            return real(id);
          };
          const n = await syncSecondarySessionsBackground(true);
          self.trySilentResync = real;
          await chrome.tabs.remove(self.__mailTab);
          return { n, cookie, rules, last: self.__last, seen: [...new Set(seen)] };
        }""")
        check("le scénario est bien le pire cas (cookies de l'ami en place, garde active)", r["cookie"] == "ami" and r["rules"] == 1, r)
        check("la messagerie n'a jamais montré le compte de l'ami", not any(dc.ACCOUNTS["ami"]["mail"] in s for s in r["seen"]), r)
        check("l'onglet est rechargé tout seul avec mon compte", r["last"] == dc.ACCOUNTS["moi"]["mail"], r)
        check("synchro abandonnée, mon compte remis, plus de blocage", r["n"] == 0 and sw.evaluate(zm) == "moi" and sw.evaluate(RULES) == 0, (r["n"], sw.evaluate(zm), sw.evaluate(RULES)))

        # Ami dont le compte n'a jamais été identifié : rien n'est deviné.
        sw.evaluate("(id) => chrome.storage.local.get('uca_session_owners').then((d) => { const o = d.uca_session_owners; delete o[id]; return chrome.storage.local.set({ uca_session_owners: o }); })", friend)
        n = sw.evaluate(tout); owners = sw.evaluate("() => chrome.storage.local.get('uca_session_owners').then((d) => d.uca_session_owners)")
        check("compte jamais identifié : ignoré, aucun compte attribué", n == 0 and friend not in owners, (n, owners))
        ctx.close()
    print(f"\n{sum(dc.results)}/{len(dc.results)} vérifications OK")
    sys.exit(0 if all(dc.results) else 1)


if __name__ == "__main__":
    main()
