"""Firefox (vrai navigateur, protocole BiDi) : une session = un conteneur. Plus d'échange de cookies : le principal reste dans le magasin
par défaut, chaque ami a son conteneur ; les lectures (Odin), les onglets et les fenêtres de connexion s'ouvrent dans le conteneur de la
session affichée ; la copie chiffrée remet les cookies de chaque conteneur après un redémarrage.
Usage : python -I -X utf8 tests/build_firefox.py && python -I -X utf8 tests/firefox_conteneurs.py
"""
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from firefox_harness import FIREFOX, firefox  # noqa: E402

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {str(detail)[:260]}" if detail and not ok else ""))


ACCOUNTS = {"moi": "moi.principal@etu.uca.fr", "ami": "ami.thomas@etu.uca.fr"}


def handler(method, url, cookies):
    """Faux Odin / messagerie : le compte affiché est celui du cookie reçu."""
    who = cookies.get("PHPSESSID") or cookies.get("ZM") or cookies.get("TGC")
    host = re.match(r"https://([^/]+)", url).group(1)
    html = ("Content-Type", "text/html; charset=utf-8")
    if who in ACCOUNTS:
        if host == "odin.iut.uca.fr":
            return 200, [html], f"<!doctype html><title>Odin</title><h1>Odin</h1><div>Adresse mail : {ACCOUNTS[who]}</div><p>Notes et absences</p>"
        return 200, [html], f"<!doctype html><title>{host}</title><h1>{host}</h1><p id='who'>{ACCOUNTS[who]}</p>"
    return 200, [html], "<!doctype html><title>Connexion</title><h1>Non connecté</h1>"


SESSIONS = [{"id": "session_main", "name": "Mon compte principal"}, {"id": "session_ami", "name": "Thomas"}]


def setup(ff):
    ff.api("storage.local.set", {"uca_sessions": SESSIONS, "uca_active_session_id": "session_main", "uca_tour_done": True})


def put(ff, name, value, store=None, host="odin.iut.uca.fr"):
    args = {"url": f"https://{host}/", "name": name, "value": value, "path": "/", "secure": True}
    if store:
        args["storeId"] = store
    return ff.api("cookies.set", args)


def names(ff, store=None):
    q = {"domain": "uca.fr"}
    if store:
        q["storeId"] = store
    return sorted(f"{c['name']}={c['value']}" for c in ff.api("cookies.getAll", q))


def main():
    if not Path(FIREFOX).exists():
        print("SKIP Firefox : navigateur introuvable (" + FIREFOX + ")")
        return
    subprocess.run([sys.executable, "-I", "-X", "utf8", str(Path(__file__).resolve().parent / "build_firefox.py")], check=True, capture_output=True)   # paquet à jour
    prof = tempfile.mkdtemp()
    with firefox(handler=handler, profile=prof, prefs={"privacy.userContext.enabled": False}) as ff:
        setup(ff)
        check("l'extension voit l'API des conteneurs (même désactivés dans les réglages de Firefox)", ff.fn("containersOn") is True)
        store = ff.fn("storeFor", "session_ami")
        check("la session de l'ami a son conteneur", isinstance(store, str) and store.startswith("firefox-container-"), store)
        check("le conteneur est créé une seule fois", ff.fn("storeFor", "session_ami") == store)
        check("le compte principal reste dans le magasin par défaut", ff.fn("storeFor", "session_main") is None)
        ident = [c for c in ff.api("contextualIdentities.query", {}) if c["cookieStoreId"] == store]
        check("le conteneur porte le nom de la session", ident and "Thomas" in ident[0]["name"], ident)
        # --- isolation
        put(ff, "PHPSESSID", "moi")
        put(ff, "PHPSESSID", "ami", store)
        r = ff.fn("switchCookies", "session_ami")
        check("changer de session : accepté, sans échange de cookies", r.get("ok") is True, r)
        check("le principal garde ses cookies (magasin par défaut)", names(ff) == ["PHPSESSID=moi"], names(ff))
        check("l'ami garde les siens (conteneur), rien du principal", names(ff, store) == ["PHPSESSID=ami"], names(ff, store))
        for _ in range(3):
            ff.fn("switchCookies", "session_main"); ff.fn("switchCookies", "session_ami")
        check("après plusieurs allers-retours : aucun mélange", names(ff) == ["PHPSESSID=moi"] and names(ff, store) == ["PHPSESSID=ami"], [names(ff), names(ff, store)])
        st = ff.fn("cookieStatuses")["states"]
        check("états : les deux sessions sont connectées en même temps", st.get("session_main") == "connected" and st.get("session_ami") == "connected", st)
        # --- lectures dans le bon conteneur (identité lue sur Odin)
        ff.api("storage.local.set", {"uca_active_session_id": "session_ami"})
        ident_ami = ff.fn("readIdentity", timeout=90)
        ff.api("storage.local.set", {"uca_active_session_id": "session_main"})
        ident_moi = ff.fn("readIdentity", timeout=90)
        check("lecture d'Odin avec la session de l'ami : SON compte", ident_ami == ACCOUNTS["ami"], ident_ami)
        check("lecture d'Odin avec le principal : SON compte", ident_moi == ACCOUNTS["moi"], ident_moi)
        # --- onglets ouverts pour une session : bon conteneur
        ff.api("storage.local.set", {"uca_active_session_id": "session_ami"})
        opts = ff.fn("inStore", {"url": "https://mail.uca.fr/zimbra/mail", "active": False})
        check("inStore (ami affiché) : cookieStoreId du conteneur de l'ami", opts.get("cookieStoreId") == store, opts)
        put(ff, "ZM", "moi", None, "mail.uca.fr"); put(ff, "ZM", "ami", store, "mail.uca.fr")
        tab = ff.api("tabs.create", opts)
        time.sleep(3)
        tabs = {t["id"]: t for t in ff.api("tabs.query", {})}
        check("l'onglet de messagerie de l'ami est bien dans son conteneur", tabs[tab["id"]].get("cookieStoreId") == store, tabs.get(tab["id"]))
        seen = [u for (_, u, c) in ff.log if "mail.uca.fr/zimbra" in u and c.get("ZM")]
        check("la messagerie a reçu le cookie de l'ami, jamais celui du principal", seen and all(c.get("ZM") == "ami" for (_, u, c) in ff.log if "mail.uca.fr/zimbra" in u and c.get("ZM")), ff.log[-4:])
        ff.api("storage.local.set", {"uca_active_session_id": "session_main"})
        opts = ff.fn("inStore", {"url": "https://mail.uca.fr/zimbra/mail"})
        check("inStore (principal affiché) : magasin par défaut", "cookieStoreId" not in opts, opts)
        # --- bandeau : suit le conteneur de l'onglet
        ctxs = ff.call("browsingContext.getTree", {})["contexts"]
        ctx = next((c["context"] for c in ctxs if "mail.uca.fr" in c["url"]), None)
        kind = None
        for _ in range(10):
            r = ff.call("script.evaluate", {"expression": "(() => { const b = document.getElementById('uca-session-banner'); return b ? b.dataset.kind + ':' + b.shadowRoot.textContent : 'aucun'; })()", "target": {"context": ctx}, "awaitPromise": False})
            kind = r["result"].get("value")
            if kind and kind != "aucun": break
            time.sleep(1)
        check("onglet du conteneur de l'ami : bandeau avec son nom", kind and kind.startswith("friend:") and "Thomas" in kind, kind)
        # --- copie chiffrée puis redémarrage
        put(ff, "TGC", "moi", None, "ent.uca.fr"); put(ff, "TGC", "ami", store, "ent.uca.fr")
        ff.api("storage.local.set", {"uca_cookie_vault_probe": 1})
        time.sleep(3.5)
        ff.fn("saveVault")
        v = ff.api("storage.local.get", "uca_cookie_vault")["uca_cookie_vault"]
        check("copie chiffrée enregistrée, sans valeur lisible", v and v.get("data") and "ami" not in v["data"] and "moi" not in v["data"], v)
        mapping = ff.api("storage.local.get", "uca_session_containers")["uca_session_containers"]
    # --- redémarrage de Firefox sur le même profil : les cookies de session sont supprimés par Firefox, la copie les remet
    with firefox(handler=handler, profile=prof, prefs={"privacy.userContext.enabled": False}) as ff:
        time.sleep(3)
        store2 = ff.api("storage.local.get", "uca_session_containers")["uca_session_containers"].get("session_ami")
        check("redémarrage : le conteneur de l'ami est toujours lié à sa session", store2 == mapping.get("session_ami"), [store2, mapping])
        for _ in range(20):
            if names(ff) and names(ff, store2): break
            time.sleep(1)
        check("redémarrage : le principal retrouve sa connexion", "TGC=moi" in names(ff), names(ff))
        check("redémarrage : l'ami retrouve la sienne, dans son conteneur", "TGC=ami" in names(ff, store2), names(ff, store2))
        check("redémarrage : aucun mélange", all("ami" not in n for n in names(ff)) and all("moi" not in n for n in names(ff, store2)), [names(ff), names(ff, store2)])
        # --- « Forcer la reconnexion » : tous les conteneurs
        ff.fn("doLogout", timeout=90)
        check("déconnexion : plus aucun cookie, conteneurs compris", names(ff) == [] and names(ff, store2) == [], [names(ff), names(ff, store2)])
        v = ff.api("storage.local.get", "uca_cookie_vault").get("uca_cookie_vault")
        check("déconnexion : la copie est effacée", v is None, v)
        # --- suppression d'une session : son conteneur disparaît
        ff.fn("forgetSessionCookies", "session_ami")
        left = [c["cookieStoreId"] for c in ff.api("contextualIdentities.query", {})]
        check("suppression de la session : son conteneur est supprimé", store2 not in left, left)
        check("suppression de la session : la liaison est oubliée", "session_ami" not in (ff.api("storage.local.get", "uca_session_containers").get("uca_session_containers") or {}))
    shutil.rmtree(prof, ignore_errors=True)
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
