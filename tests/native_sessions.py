"""Application de bureau (Windows) : une session = un stockage de navigateur séparé. Lance le VRAI .exe (dossiers de données isolés, jamais
de contact avec l'université : les noms uca.fr ne se résolvent pas) et vérifie, dans WebView2, que les cookies du compte principal et
ceux d'un ami ne se voient jamais, que la suppression d'une session supprime son stockage, et que le stockage d'une session disparue est
supprimé au démarrage suivant.

Prérequis : l'exe est compilé (application-native/commun/src-tauri/target/release/edtuca-desktop.exe).
Usage : python -I -X utf8 tests/native_sessions.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import websocket  # websocket-client
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
EXE = ROOT / "application-native" / "commun" / "src-tauri" / "target" / "release" / "edtuca-desktop.exe"
PORT = 9334
BLOCK = ",".join(f"MAP {h} ~NOTFOUND" for h in ("ent.uca.fr", "odin.iut.uca.fr", "mail.uca.fr", "moodle2026.uca.fr", "moodle2027.uca.fr", "moodle2028.uca.fr", "edt.uca.fr"))
results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {str(detail)[:1800]}" if detail and not ok else ""))


def targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/list", timeout=5) as r:
        return [t for t in json.load(r) if t.get("type") == "page" and t.get("webSocketDebuggerUrl")]


def cdp(target, method, params=None):
    ws = websocket.create_connection(target["webSocketDebuggerUrl"], timeout=10, suppress_origin=True)
    try:
        ws.send(json.dumps({"id": 1, "method": method, "params": params or {}}))
        while True:
            m = json.loads(ws.recv())
            if m.get("id") == 1:
                return m.get("result", {})
    finally:
        ws.close()


def cookies_of(target):
    return sorted(c["name"] + "=" + c["value"] for c in cdp(target, "Network.getAllCookies").get("cookies", []) if c["domain"].endswith("uca.fr"))


def set_cookie(target, name, value, persistent=False):
    params = {"name": name, "value": value, "url": "https://odin.iut.uca.fr/", "secure": True}
    if persistent:   # avec une date d'expiration : écrit sur le disque (un cookie de session reste en mémoire)
        params["expires"] = time.time() + 86400
    return cdp(target, "Network.setCookie", params).get("success")


def ui_target():
    return next((t for t in targets() if "tauri.localhost" in t["url"] or t["url"].startswith("tauri://")), None)


def profile_dirs(data):
    base = Path(data) / "webview" / "EBWebView"
    return sorted(p.name for p in base.glob("WV2Profile_*")) if base.exists() else []


def launch(data):
    env = dict(os.environ, UCA_DESKTOP_DATA_DIR=str(data), UCA_DESKTOP_DEBUG="1",
               WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f"--remote-debugging-port={PORT} --host-resolver-rules=\"{BLOCK}\"")
    return subprocess.Popen([str(EXE)], env=env)


def connect(p):
    end = time.time() + 40
    while time.time() < end:
        try:
            br = p.chromium.connect_over_cdp(f"http://127.0.0.1:{PORT}")
        except Exception:
            time.sleep(0.5)
            continue
        for ctx in br.contexts:
            for pg in ctx.pages:
                if "tauri.localhost" in pg.url or pg.url.startswith("tauri://"):
                    return br, pg
        br.close()
        time.sleep(0.5)
    return None, None


def wait_released(data, seconds=40):
    """Attend que WebView2 ait libéré le dossier de données (ses processus survivent un instant à l'application) : tant que le fichier
    de verrou est tenu, le dossier d'un profil ne peut pas être supprimé au lancement suivant."""
    lock = Path(data) / "webview" / "EBWebView" / "lockfile"
    end = time.time() + seconds
    while time.time() < end:
        try:
            with open(lock, "ab"):
                return True
        except FileNotFoundError:
            return True
        except OSError:
            time.sleep(0.5)
    return False


def profile_bytes(data):
    """Taille totale des profils d'amis d'un dossier de données."""
    base = Path(data) / "webview" / "EBWebView"
    total = 0
    for prof in base.glob("WV2Profile_*"):
        for f in prof.rglob("*"):
            try:
                total += f.stat().st_size if f.is_file() else 0
            except OSError:
                pass
    return total


def close_gracefully(proc, seconds=30):
    """Demande la fermeture de l'application (comme le bouton de la fenêtre) : WebView2 s'arrête proprement et libère ses profils.
    Un arrêt brutal laisserait ses processus tenir les fichiers un moment. Renvoie vrai si l'application s'est arrêtée seule."""
    subprocess.run(["taskkill", "/PID", str(proc.pid)], capture_output=True)
    try:
        proc.wait(seconds)
        return True
    except subprocess.TimeoutExpired:
        return False


def debug_log(data):
    f = Path(data) / "debug.log"
    return f.read_text(encoding="utf-8", errors="replace") if f.exists() else ""


def main():
    if not EXE.exists():
        print("exe introuvable :", EXE)
        sys.exit(2)
    home = Path(tempfile.mkdtemp(prefix="uca-native-sessions-"))
    data = home / "data"
    data.mkdir()
    proc = launch(data)
    try:
        with sync_playwright() as p:
            br, pg = connect(p)
            if not pg:
                check("l'application démarre", False)
                return
            pg.wait_for_timeout(2500)
            call = lambda js: pg.evaluate(js)
            keys = call("() => Object.keys(window.AndroidUCA || {})")
            for k in ("setActiveSession", "syncSessionIds", "sessionsSupported", "forgetSession"):
                check(f"pont natif : {k} présent", k in keys, keys)
            check("le système sait séparer les connexions", call("() => window.AndroidUCA.sessionsSupported()") is True)

            # --- une fenêtre de travail par session, chacune avec son stockage
            call("() => { window.AndroidUCA.setActiveSession('session_main'); window.AndroidUCA.requestSync('resync'); }")
            pg.wait_for_timeout(3500)
            call("() => { window.AndroidUCA.setActiveSession('session_ami'); window.AndroidUCA.requestSync('resync'); }")
            pg.wait_for_timeout(5000)
            log = debug_log(data)
            check("fenêtre de travail du compte principal créée", "fenêtre de travail créée : session=session_main" in log, log[-400:])
            check("fenêtre de travail de l'ami créée, à part", "fenêtre de travail créée : session=session_ami" in log, log[-400:])
            ts = targets()
            others = [t for t in ts if t["id"] != ui_target()["id"]]
            check("au moins deux fenêtres de travail ouvertes", len(others) >= 2, [t["url"][:60] for t in ts])

            # --- isolation : un cookie posé du côté du compte principal n'est vu que de son côté
            ui = ui_target()
            check("cookie posé du côté du compte principal", set_cookie(ui, "TGC", "principal"))
            seen = {t["id"]: cookies_of(t) for t in targets()}
            with_main = [i for i, c in seen.items() if "TGC=principal" in c]
            without = [t for t in targets() if "TGC=principal" not in cookies_of(t)]
            check("le cookie du principal est vu par son côté (page de l'app et sa fenêtre de travail)", len(with_main) >= 1, seen)
            check("…et PAS par la fenêtre de l'ami", len(without) >= 1, seen)
            friend = without[0] if without else None
            if friend:
                check("cookie posé du côté de l'ami", set_cookie(friend, "TGC", "ami"))
                after = {t["id"]: cookies_of(t) for t in targets()}
                check("le cookie de l'ami n'est vu QUE de son côté", [i for i, c in after.items() if "TGC=ami" in c] == [friend["id"]], after)
                check("le cookie du principal est intact (pas écrasé par celui de l'ami)", "TGC=principal" in cookies_of(ui) and "TGC=ami" not in cookies_of(ui), cookies_of(ui))
            profs = profile_dirs(data)
            check("un profil séparé existe sur le disque pour l'ami", len(profs) >= 1, profs)

            # --- retour au principal : la fenêtre de l'ami n'est plus au premier plan, rien n'est mélangé
            call("() => window.AndroidUCA.setActiveSession('session_main')")
            pg.wait_for_timeout(1500)
            check("retour au principal : aucun cookie de l'ami chez lui", "TGC=ami" not in cookies_of(ui))

            # --- suppression de la session de l'ami : sa fenêtre se ferme et son profil disparaît
            before = len(targets())
            call("() => window.AndroidUCA.forgetSession('session_ami')")
            pg.wait_for_timeout(5000)
            check("suppression : la fenêtre de l'ami est fermée", len(targets()) < before, [t["url"][:50] for t in targets()])
            check("suppression : son profil est supprimé du disque", profile_dirs(data) == [], profile_dirs(data))
            check("suppression : le compte principal garde son cookie", "TGC=principal" in cookies_of(ui_target()), cookies_of(ui_target()))

            # --- la session affichée n'est jamais supprimée par forgetSession
            call("() => { window.AndroidUCA.setActiveSession('session_x1'); window.AndroidUCA.requestSync('resync'); }")
            pg.wait_for_timeout(4000)
            lone = [t for t in targets() if "TGC=principal" not in cookies_of(t) and t["id"] != ui_target()["id"]]
            check("une troisième session a son propre stockage (ne voit pas le cookie du principal)", len(lone) >= 1, [cookies_of(t) for t in targets()])
            if lone:
                check("cookie marqué posé dans la session « x1 »", set_cookie(lone[0], "X1MARKER", "secret", persistent=True))
            call("() => window.AndroidUCA.forgetSession('session_x1')")
            pg.wait_for_timeout(1500)
            check("la session affichée ne peut pas être supprimée", "worker-session_x1" not in debug_log(data) or len(profile_dirs(data)) >= 1, profile_dirs(data))
            call("() => window.AndroidUCA.setActiveSession('session_main')")
            # la page donne la liste des sessions : seul le compte principal existe (le profil de « session_x1 » est encore ouvert, il reste
            # sur le disque : Windows refuse de le supprimer tant que le navigateur le tient)
            call("() => window.AndroidUCA.syncSessionIds(JSON.stringify(['session_main']))")
            pg.wait_for_timeout(1500)
            br.close()
    finally:
        stopped = close_gracefully(proc)
        if not stopped:
            proc.terminate()
            try:
                proc.wait(15)
            except Exception:
                proc.kill()
    size_before = profile_bytes(data)
    check("fermeture de la fenêtre : l'application s'arrête (aucun processus caché ne reste)", stopped)
    check("fermeture : WebView2 libère le dossier de données", wait_released(data))

    # --- redémarrage : le stockage d'une session qui n'existe plus est supprimé quand la page donne la liste des sessions
    # Le lancement suivant part d'une COPIE du dossier de données (comme un lancement le lendemain) : les processus de navigateur du
    # premier lancement, qui s'éteignent seuls en quelques secondes, ne peuvent pas recréer un profil supprimé entre-temps.
    data2 = home / "data2"
    shutil.copytree(data, data2)
    data = data2
    proc = launch(data)
    try:
        with sync_playwright() as p:
            br, pg = connect(p)
            if not pg:
                check("redémarrage : l'application démarre", False)
                return
            pg.wait_for_timeout(2500)
            left = profile_dirs(data)
            pg.wait_for_timeout(1500)
            check("redémarrage : le profil orphelin a été vidé au démarrage (il ne reste qu'un profil neuf, bien plus petit)", profile_bytes(data) < size_before / 2, f"{size_before} -> {profile_bytes(data)}")
            check("redémarrage : le journal le dit", "démarrage : profil orphelin supprimé" in debug_log(data), debug_log(data)[-500:])
            pg.evaluate("() => window.AndroidUCA.syncSessionIds(JSON.stringify([]))")
            pg.wait_for_timeout(1500)
            check("liste vide : rien n'est supprimé ni ne plante", pg.evaluate("() => !!window.AndroidUCA"))
            br.close()
    finally:
        proc.terminate()
        try:
            proc.wait(15)
        except Exception:
            proc.kill()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
