"""Firefox SANS conteneurs (comme Firefox pour Android, ou API absente) : repli sur l'échange de cookies, dans un vrai Firefox.
Mêmes garanties que Chrome : deux comptes sans mélange, reprise après panne, connexions gardées après redémarrage, bandeau, déconnexion.
Usage : python -I -X utf8 tests/firefox_echange.py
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
    who = cookies.get("PHPSESSID") or cookies.get("ZM") or cookies.get("TGC")
    html = ("Content-Type", "text/html; charset=utf-8")
    host = re.match(r"https://([^/]+)", url).group(1)
    if who in ACCOUNTS:
        if host == "odin.iut.uca.fr":
            return 200, [html], f"<!doctype html><title>Odin</title><div>Adresse mail : {ACCOUNTS[who]}</div>"
        return 200, [html], f"<!doctype html><title>{host}</title><p id='who'>{ACCOUNTS[who]}</p>"
    return 200, [html], "<!doctype html><title>Connexion</title><h1>Non connecté</h1>"


def put(ff, name, value, host="odin.iut.uca.fr", exp=None):
    a = {"url": f"https://{host}/", "name": name, "value": value, "path": "/", "secure": True}
    if exp:
        a["expirationDate"] = exp
    return ff.api("cookies.set", a)


def names(ff):
    return sorted(f"{c['name']}={c['value']}" for c in ff.api("cookies.getAll", {"domain": "uca.fr"}))


def main():
    if not Path(FIREFOX).exists():
        print("SKIP Firefox : navigateur introuvable")
        return
    subprocess.run([sys.executable, "-I", "-X", "utf8", str(Path(__file__).resolve().parent / "build_firefox.py")], check=True, capture_output=True)
    prof = tempfile.mkdtemp()
    with firefox(handler=handler, profile=prof, containers=False) as ff:
        ff.api("storage.local.set", {"uca_sessions": [{"id": "session_main", "name": "Moi"}, {"id": "session_ami", "name": "Thomas"}], "uca_active_session_id": "session_main", "uca_tour_done": True})
        check("sans l'API des conteneurs : repli sur l'échange de cookies", ff.fn("containersOn") is False)
        put(ff, "PHPSESSID", "moi"); put(ff, "TGC", "moi", "ent.uca.fr")
        r = ff.fn("switchCookies", "session_ami")
        check("passer sur l'ami : accepté", r.get("ok") is True, r)
        check("l'ami démarre sans aucun cookie du principal", names(ff) == [], names(ff))
        put(ff, "PHPSESSID", "ami"); put(ff, "TGC", "ami", "ent.uca.fr")
        ff.fn("switchCookies", "session_main")
        check("retour au principal : ses cookies, rien de l'ami", names(ff) == ["PHPSESSID=moi", "TGC=moi"], names(ff))
        for _ in range(4):
            ff.fn("switchCookies", "session_ami"); ff.fn("switchCookies", "session_main")
        check("après plusieurs allers-retours : aucun mélange", names(ff) == ["PHPSESSID=moi", "TGC=moi"], names(ff))
        ff.fn("switchCookies", "session_ami")
        check("… et l'ami retrouve les siens", names(ff) == ["PHPSESSID=ami", "TGC=ami"], names(ff))
        ff.fn("switchCookies", "session_main")
        # lecture d'Odin : le compte affiché est celui des cookies en place
        check("lecture d'Odin : compte du principal", ff.fn("readIdentity", timeout=90) == ACCOUNTS["moi"])
        # attributs : Secure et chemin conservés, durée bornée pour un cookie de session
        c = [x for x in ff.api("cookies.getAll", {"domain": "ent.uca.fr"}) if x["name"] == "TGC"][0]
        check("attributs conservés (Secure) et durée bornée à 7 jours", c["secure"] and c.get("expirationDate") and c["expirationDate"] - time.time() <= 7 * 86400 + 60, c)
        # états
        st = ff.fn("cookieStatuses")["states"]
        check("états des sessions", st.get("session_main") == "connected" and st.get("session_ami") == "connected", st)
        # panne en route : retour à la session de départ
        ff.fn("switchCookies", "session_ami")
        put(ff, "PHPSESSID", "ami2")
        ff.fn("switchCookies", "session_main")
        # reprise : journal laissé par un arrêt brutal -> retour au départ, jamais de mélange
        ff.api("storage.local.set", {"uca_cookie_txn": {"from": "session_main", "to": "session_ami", "step": "cleared", "at": 1}})
        ff.fn("removeCookies", ff.fn("ucaCookies"))
        ff.fn("recoverCookieTxn")
        check("arrêt brutal pendant l'échange : retour au compte principal", names(ff) == ["PHPSESSID=moi", "TGC=moi"], names(ff))
        # bandeau pendant la session de l'ami (swap : bandeau permanent)
        ff.fn("switchCookies", "session_ami"); ff.api("storage.local.set", {"uca_active_session_id": "session_ami"})
        put(ff, "ZM", "ami", "mail.uca.fr")
        ff.api("tabs.create", {"url": "https://mail.uca.fr/zimbra/mail", "active": False}); time.sleep(3)
        ctx = next((c["context"] for c in ff.call("browsingContext.getTree", {})["contexts"] if "mail.uca.fr" in c["url"]), None)
        kind = None
        for _ in range(10):
            kind = ff.call("script.evaluate", {"expression": "(() => { const b = document.getElementById('uca-session-banner'); return b ? b.dataset.kind + ':' + b.shadowRoot.textContent : 'aucun'; })()", "target": {"context": ctx}, "awaitPromise": False})["result"].get("value")
            if kind and kind != "aucun": break
            time.sleep(1)
        check("session d'ami : bandeau avec son nom sur la messagerie", kind and kind.startswith("friend:") and "Thomas" in kind, kind)
        ff.api("storage.local.set", {"uca_active_session_id": "session_main"}); ff.fn("switchCookies", "session_main")
        ff.api("tabs.remove", [t["id"] for t in ff.api("tabs.query", {"url": "https://mail.uca.fr/*"})])
        ff.fn("saveVault", timeout=60)
        time.sleep(1)
    # --- redémarrage : le principal et l'ami retrouvent leurs connexions
    with firefox(handler=handler, profile=prof, containers=False) as ff:
        time.sleep(4)
        for _ in range(20):
            if names(ff): break
            time.sleep(1)
        check("redémarrage : le principal retrouve sa connexion (cookie de session compris)", "TGC=moi" in names(ff) and "PHPSESSID=moi" in names(ff), names(ff))
        ff.api("storage.local.set", {"uca_sessions": [{"id": "session_main", "name": "Moi"}, {"id": "session_ami", "name": "Thomas"}]})
        ff.fn("switchCookies", "session_ami")
        check("redémarrage : l'ami retrouve exactement ses cookies (y compris les derniers), rien du principal", names(ff) == ["PHPSESSID=ami2", "TGC=ami", "ZM=ami"], names(ff))
        ff.fn("switchCookies", "session_main")
        check("redémarrage : retour au principal intact", names(ff) == ["PHPSESSID=moi", "TGC=moi"], names(ff))
        ff.fn("doLogout", timeout=90)
        check("déconnexion : plus aucun cookie", names(ff) == [], names(ff))
        v = ff.api("storage.local.get", "uca_cookie_vault").get("uca_cookie_vault")
        check("déconnexion : la copie est effacée", v is None, v)
    shutil.rmtree(prof, ignore_errors=True)
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
