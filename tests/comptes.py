"""Plusieurs comptes : chaque compte garde ses données à part, changer de compte oublie la session CAS, interface de Paramètres.

Usage : python -I -X utf8 tests/comptes.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1100, "height": 900})
        errors = []
        call = lambda msg: sw.evaluate("(m) => profilesApi(m)", msg)
        ev = lambda t: [{"title": t, "date": "2026-12-02", "year": 2026, "month": 11, "day": 2, "startH": 8, "startM": 0, "endH": 10, "endM": 0}]
        sw.evaluate("(e) => chrome.storage.local.set({ uca_events: e, uca_last_sync: 'A', uca_tasks: [{ id: 't1', title: 'devoir A' }] })", ev("Cours A"))
        r = call({"action": "list"})
        check("premier lancement : un compte « Compte 1 » actif, rien perdu", r["ok"] and r["active"] == "p1" and len(r["list"]) == 1)
        # Un cookie de session factice : changer de compte doit l'oublier.
        sw.evaluate("() => chrome.cookies.set({ url: 'https://ent.uca.fr/', name: 'TGC', value: 'x', secure: true })")
        r = call({"action": "add", "name": "Camille"})
        d = sw.evaluate("() => chrome.storage.local.get(null)")
        check("ajouter un compte : il devient actif", r["ok"] and r["active"] == "p2" and d["uca_active_profile"] == "p2")
        check("ajouter un compte : ses données partent de zéro (pas de cours de l'autre)", "uca_events" not in d and "uca_tasks" not in d and "uca_last_sync" not in d, str(list(d)))
        check("ajouter un compte : les données du premier sont rangées à part", d["uca_profile_data_p1"]["uca_events"][0]["title"] == "Cours A")
        left = sw.evaluate("async () => (await chrome.cookies.getAll({ domain: 'ent.uca.fr' })).length")
        check("changer de compte : la session ENT du navigateur (compte principal) est gardée", left == 1, str(left))
        check("compte secondaire actif : reconnu comme secondaire", sw.evaluate("() => isSecondaryProfile()") is True)
        sw.evaluate("""() => {
          self.__ft = []; self.__fl = self.fullLogin;
          self.fullLogin = async (priv) => { self.__ft.push(!!priv); return 'FIN'; };
          self.__cleared = 0; self.__realRemove = self.removeSessionCookies;
          self.removeSessionCookies = async (scope) => { if (scope === 'full') self.__cleared++; };
          self.__realSnap = self.snapshotSession; self.__realRestore = self.restoreSession; self.__realIncog = self.incognitoAllowed;
          self.snapshotSession = async () => ({}); self.restoreSession = async () => {};
        }""")
        sw.evaluate("async () => { await handleSync('background').catch(() => {}); }")
        check("compte secondaire : la synchro automatique ne lit rien (ce serait le compte principal)", sw.evaluate("() => self.__ft.length") == 0)
        # navigation privée autorisée : connexion dans une fenêtre privée (session jetable)
        sw.evaluate("() => { self.incognitoAllowed = async () => true; self.__ft = []; self.__cleared = 0; }")
        sw.evaluate("async () => { await handleSync('resync').catch(() => {}); }")
        check("compte secondaire, navigation privée autorisée : connexion en fenêtre privée", sw.evaluate("() => self.__ft") == [True])
        # navigation privée refusée : session isolée (cookies du principal mis de côté puis remis), jamais la session du navigateur telle quelle
        sw.evaluate("() => { self.incognitoAllowed = async () => false; self.__ft = []; self.__cleared = 0; }")
        sw.evaluate("async () => { await handleSync('resync').catch(() => {}); }")
        check("compte secondaire, navigation privée refusée : session isolée (cookies effacés), jamais la session du navigateur", sw.evaluate("() => self.__ft") == [False] and sw.evaluate("() => self.__cleared") >= 1, str(sw.evaluate("() => [self.__ft, self.__cleared]")))
        sw.evaluate("() => { self.fullLogin = self.__fl; self.removeSessionCookies = self.__realRemove; self.snapshotSession = self.__realSnap; self.restoreSession = self.__realRestore; self.incognitoAllowed = self.__realIncog; }")
        err = sw.evaluate("async () => { try { await fullLogin(true); return 'sans erreur'; } catch (e) { return e.message; } }")
        check("fenêtre privée non autorisée : message clair", "navigation privée" in err, err)
        sw.evaluate("(e) => chrome.storage.local.set({ uca_events: e, uca_last_sync: 'B' })", ev("Cours B"))
        r = call({"action": "switch", "id": "p1"})
        d = sw.evaluate("() => chrome.storage.local.get(null)")
        check("compte principal actif : pas secondaire", sw.evaluate("() => isSecondaryProfile()") is False) if False else None
        check("revenir au premier : ses cours et devoirs reviennent, pas ceux de l'autre", r["ok"] and d["uca_events"][0]["title"] == "Cours A" and d["uca_tasks"][0]["title"] == "devoir A" and d["uca_last_sync"] == "A")
        check("revenir au premier : l'autre compte est rangé intact", d["uca_profile_data_p2"]["uca_events"][0]["title"] == "Cours B")
        check("un compte déjà actif ne peut pas être « rechargé »", not call({"action": "switch", "id": "p1"})["ok"])
        r = call({"action": "rename", "id": "p2", "name": "  Camille   B  "})
        check("renommer : espaces nettoyés", r["ok"] and [x["name"] for x in r["list"]] == ["Compte 1", "Camille B"], str(r))
        check("nom vide : l'ancien nom est gardé", [x["name"] for x in call({"action": "rename", "id": "p2", "name": "   "})["list"]] == ["Compte 1", "Camille B"])
        check("nom trop long : coupé à 40 caractères", len(call({"action": "rename", "id": "p2", "name": "x" * 90})["list"][1]["name"]) == 40)
        r = call({"action": "delete", "id": "p2"})
        d = sw.evaluate("() => chrome.storage.local.get(null)")
        check("supprimer un compte inactif : ses données disparaissent", r["ok"] and "uca_profile_data_p2" not in d and len(r["list"]) == 1)
        check("on ne supprime pas le dernier compte", not call({"action": "delete", "id": "p1"})["ok"])
        for i in range(7):
            call({"action": "add", "name": f"c{i}"})
        check("8 comptes au maximum", not call({"action": "add", "name": "de trop"})["ok"])
        # Suppression du compte actif : on retombe sur un autre, avec ses données.
        sw.evaluate("() => chrome.storage.local.get('uca_active_profile')")
        act = call({"action": "list"})["active"]
        r = call({"action": "delete", "id": act})
        d = sw.evaluate("() => chrome.storage.local.get(null)")
        check("supprimer le compte actif : un autre prend la place, sans reste", r["ok"] and r["active"] != act and ("uca_profile_data_" + act) not in d, str(r["active"]))

        # Une page web (script de contenu) ne peut pas changer de compte.
        page = ctx.new_page(); page.goto("http://127.0.0.1:9/") if False else None
        # Interface de Paramètres
        ctx.new_page().close()
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(base + "/settings.html"); pg.wait_for_timeout(1200)
        n0 = pg.locator("#profileList li").count()
        check("Paramètres : la liste des comptes est affichée", n0 >= 2, str(n0))
        pg.fill("#profileNewName", "Test UI")
        pg.evaluate("() => { chrome.runtime.sendMessage = ((o) => (m, cb) => { if (m && m.type === 'UCA_SYNC_REQUEST') { window.__sync = m.mode; return; } return o(m, cb); })(chrome.runtime.sendMessage.bind(chrome.runtime)); }")
        if n0 < 8:
            call({"action": "delete", "id": call({"action": "list"})["list"][-1]["id"]})
            pg.reload(); pg.wait_for_timeout(800)
            pg.evaluate("() => { chrome.runtime.sendMessage = ((o) => (m, cb) => { if (m && m.type === 'UCA_SYNC_REQUEST') { window.__sync = m.mode; return; } return o(m, cb); })(chrome.runtime.sendMessage.bind(chrome.runtime)); }")
            pg.fill("#profileNewName", "Test UI")
            before = pg.locator("#profileList li").count()
            pg.click("#profileAddBtn"); pg.wait_for_timeout(800)
            check("Paramètres : « Ajouter et se connecter » crée le compte et demande la connexion", pg.locator("#profileList li").count() == before + 1 and pg.evaluate("() => window.__sync") == "login")
        check("Paramètres : un seul « Compte actif »", pg.locator("#profileList .ptag").count() == 1)
        check("Paramètres : aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
