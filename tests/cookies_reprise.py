"""Échange de cookies entre sessions : erreur ou arrêt à chaque étape, reprise au démarrage, verrou des opérations longues.
Règle : en cas de problème on revient à la session de départ (celle que la page affiche) ; sans copie, on efface tout (reconnexion),
jamais de mélange entre deux comptes.
Usage : python -I -X utf8 tests/cookies_reprise.py
"""
import sys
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
  await chrome.cookies.set({ url: 'https://ent.uca.fr/', name: 'TGC', value: who, path: '/', secure: true });
  await chrome.cookies.set({ url: 'https://mail.uca.fr/', name: 'ZM', value: who, path: '/', secure: true });
  await chrome.cookies.set({ url: 'https://moodle2026.uca.fr/', name: 'MPART', value: who, path: '/', secure: true, partitionKey: key });
}"""
LIST = "async () => (await chrome.cookies.getAll({ domain: 'uca.fr', partitionKey: {} })).map((c) => c.name + '=' + c.value).sort()"
ST = "async () => { const d = await chrome.storage.local.get(['uca_cookie_session', 'uca_cookie_txn']); return { owner: d.uca_cookie_session || 'session_main', txn: !!d.uca_cookie_txn }; }"
MOI = ["MPART=moi", "TGC=moi", "ZM=moi"]
AMI = ["MPART=ami", "TGC=ami", "ZM=ami"]


def reset(sw, active="session_main"):
    sw.evaluate("async () => { await removeCookies(await ucaCookies()); await writeJars({}); await chrome.storage.local.remove(['uca_cookie_txn', 'uca_cookie_session']); }")
    sw.evaluate("(a) => chrome.storage.local.set({ uca_active_session_id: a })", active)
    sw.evaluate(PUT, "moi")


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, ext=granted_copy())
        try:
            sw.evaluate("() => { globalThis.__orig = { writeJars, removeCookies, setCookies, recoverCookieTxn }; }")
            restore = lambda: sw.evaluate("() => { Object.assign(globalThis, globalThis.__orig); }")
            # 1. erreur à chaque étape (le service worker reste vivant) : retour à la session de départ
            for label, name in (("écriture de la copie", "writeJars"), ("effacement", "removeCookies"), ("remise des cookies de l'ami", "setCookies")):
                reset(sw)
                if name == "setCookies":   # l'ami doit avoir une copie pour que la remise échoue
                    sw.evaluate("async () => { await swapCookies('session_ami'); }")
                    sw.evaluate(PUT, "ami"); sw.evaluate("() => swapCookies('session_main')")
                sw.evaluate(f"() => {{ const real = globalThis.{name}; let once = true; globalThis.{name} = async (...a) => {{ if (once) {{ once = false; throw new Error('panne'); }} return real(...a); }}; }}")
                err = sw.evaluate("() => switchCookies('session_ami').then(() => null, (e) => e.message)")
                restore()
                now, st = sw.evaluate(LIST), sw.evaluate(ST)
                check(f"erreur ({label}) : l'échange échoue", err == "panne", err)
                check(f"erreur ({label}) : retour au compte principal, rien de l'ami", now == MOI and st == {"owner": "session_main", "txn": False}, [now, st])
            # 2. arrêt brutal (la reprise de l'échec n'a pas lieu) puis reprise au démarrage
            for label, name in (("après la copie", "removeCookies"), ("après l'effacement", "setCookies")):
                reset(sw)
                sw.evaluate("() => swapCookies('session_ami')"); sw.evaluate(PUT, "ami"); sw.evaluate("() => swapCookies('session_main')")
                sw.evaluate(f"() => {{ globalThis.recoverCookieTxn = async () => false; globalThis.{name} = async () => {{ throw new Error('arrêt'); }}; }}")
                sw.evaluate("() => switchCookies('session_ami').then(() => null, () => null)")
                restore()
                st = sw.evaluate(ST)
                check(f"arrêt brutal ({label}) : un journal est resté", st["txn"], st)
                sw.evaluate("() => recoverCookieTxn()")
                now, st = sw.evaluate(LIST), sw.evaluate(ST)
                check(f"arrêt brutal ({label}) : reprise = compte principal, rien de l'ami", now == MOI and st == {"owner": "session_main", "txn": False}, [now, st])
            # 3. cookies de l'ami alors que la page affiche encore le principal (arrêt juste après l'échange)
            reset(sw)
            sw.evaluate("() => swapCookies('session_ami')"); sw.evaluate(PUT, "ami")
            check("désaccord préparé : cookies de l'ami, page sur le principal", sw.evaluate(LIST) == AMI and sw.evaluate(ST)["owner"] == "session_ami")
            sw.evaluate("() => reconcileCookies()")
            now, st = sw.evaluate(LIST), sw.evaluate(ST)
            check("démarrage : les cookies suivent la session affichée", now == MOI and st["owner"] == "session_main", [now, st])
            reset(sw)
            sw.evaluate("() => swapCookies('session_ami')"); sw.evaluate(PUT, "ami")
            sw.evaluate("() => chrome.storage.local.set({ uca_active_session_id: 'session_ami' })")
            changed = sw.evaluate("() => reconcileCookies()")
            check("démarrage : cookies et page d'accord = rien à faire", changed is False and sw.evaluate(LIST) == AMI, sw.evaluate(LIST))
            # 4. copies perdues (redémarrage du navigateur) : jamais de mélange, on efface et on se reconnecte
            reset(sw)
            sw.evaluate("() => swapCookies('session_ami')"); sw.evaluate(PUT, "ami")
            sw.evaluate("() => chrome.storage.local.set({ uca_cookie_txn: { from: 'session_main', to: 'session_ami', step: 'cleared', at: 1 } })")
            sw.evaluate("() => writeJars({})")
            sw.evaluate("() => recoverCookieTxn()")
            now = sw.evaluate(LIST)
            check("copies perdues : cookies de l'ami effacés, aucun mélange", now == [], now)
            # 5. la reprise au démarrage ne se bloque pas elle-même
            reset(sw)
            sw.evaluate("() => swapCookies('session_ami')"); sw.evaluate(PUT, "ami")
            ok = sw.evaluate("""() => Promise.race([
                (jarQueue = jarQueue.then(async () => { await recoverCookieTxn(); await reconcileCookies(); })).then(() => 'fini'),
                new Promise((r) => setTimeout(() => r('bloqué'), 5000))])""")
            check("reprise au démarrage : pas de blocage", ok == "fini" and sw.evaluate(LIST) == MOI, ok)
            # 6. verrou des opérations longues
            idle = sw.evaluate("() => busyReason()")
            check("verrou : libre au repos", idle is None, idle)
            msg = sw.evaluate("() => withBusy('Lecture de Moodle en cours', async () => busyReason())")
            check("verrou : opération longue = changement refusé avec un message clair", isinstance(msg, str) and "Moodle" in msg and "attends" in msg, msg)
            check("verrou : libéré après l'opération", sw.evaluate("() => busyReason()") is None)
            err = sw.evaluate("() => withBusy('X', async () => { throw new Error('boum'); }).then(() => null, (e) => e.message)")
            check("verrou : libéré même si l'opération échoue", err == "boum" and sw.evaluate("() => busyReason()") is None, err)
            # 7. aucun journal résiduel après un usage normal
            reset(sw)
            for _ in range(4):
                sw.evaluate("() => switchCookies('session_ami')"); sw.evaluate("() => switchCookies('session_main')")
            check("usage normal : aucun journal résiduel", sw.evaluate(ST)["txn"] is False and sw.evaluate(LIST) == MOI, sw.evaluate(LIST))
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
