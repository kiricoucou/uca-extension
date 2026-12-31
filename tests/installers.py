"""Teste les installateurs (extension/installer-windows.bat, install-linux.sh, installer-mac.command) contre un serveur local,
sans ouvrir de navigateur ni toucher aux vrais profils : crochets de test des scripts (MYUCA_AUTO / MYUCA_NOLAUNCH / MYUCA_FFPROFILE /
MYUCA_CFGDIR pour Windows ; UCA_YES / UCA_NO_OPEN / UCA_BASE_URL pour Linux et macOS, avec des « stubs » open / osascript / defaults).

Usage : python -I -X utf8 tests/installers.py        (Windows : les 3 ; ailleurs : Linux et macOS seulement, via bash)
"""
import re
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = 8793
URL = f"http://localhost:{PORT}"
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("OK   " if ok else "FAIL ") + name + (f" : {detail}" if detail and not ok else ""))


def find_bash():
    """Git Bash sous Windows (le bash.exe de System32 est WSL : autres chemins), bash ailleurs."""
    if os.name == "nt":
        for c in ("C:/Program Files/Git/bin/bash.exe", "C:/Program Files (x86)/Git/bin/bash.exe"):
            if os.path.exists(c):
                return c
        return None
    return shutil.which("bash")


def version():
    return json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]


def test_windows(tmp):
    if os.name != "nt":
        return
    bat = ROOT / "extension" / "installer-windows.bat"
    s = bat.read_bytes().decode("utf-8").replace("\r\n", "\n")
    ps = tmp / "inst.ps1"
    ps.write_bytes(b"\xef\xbb\xbf" + s[s.index("\n#PS-START"):].encode("utf-8"))
    ff = tmp / "ff"; ff.mkdir()
    env = dict(os.environ, MYUCA_URL=URL, MYUCA_AUTO="1", MYUCA_NOLAUNCH="1", MYUCA_INSTALL=str(tmp / "inst"), MYUCA_DL=str(tmp / "dl"),
               MYUCA_BROWSERS="chrome,edge,brave,vivaldi,firefox", MYUCA_FFPROFILE=str(ff), MYUCA_FFEDITION="aurora", MYUCA_CFGDIR=str(tmp / "cfg"), MYUCA_FFDIR=str(tmp / "ffglobal-std"), MYUCA_ACCEPT_UNSIGNED="1")
    r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-File", str(ps)], env=env, capture_output=True, text=True, timeout=180)
    check("windows : installateur (mode automatique) termine sans erreur", r.returncode == 0 and "AUTO OK" in r.stdout, (r.stdout + r.stderr)[-400:])
    check("windows : paquet Chrome installé", (tmp / "inst" / "extension_uca_chrome" / "manifest.json").exists())
    check("windows : paquet Firefox installé", (tmp / "inst" / "extension_uca_firefox" / "manifest.json").exists())
    check("windows : ZIP téléchargés dans le dossier choisi", (tmp / "dl" / "uca-extension-chrome.zip").exists())
    check("windows : version installée = version publiée", f'"version": "{version()}"' in (tmp / "inst" / "extension_uca_chrome" / "manifest.json").read_text(encoding="utf-8"))
    check("windows : .xpi + user.js dans le profil Firefox", (ff / "extensions").exists() and "signatures.required" in (ff / "user.js").read_text(encoding="utf-8"))
    check("windows : dossier mémorisé pour maj-extension.bat", (tmp / "cfg" / "dossier-extension.txt").exists())
    check("windows : sans droits administrateur, aucune écriture dans le dossier global de Firefox", not (tmp / "ffglobal-std").exists())
    check("windows : le journal indique le dossier de l'extension", "Dossier de l'extension : " in r.stdout, r.stdout[-300:])

    # mode administrateur (simulé : MYUCA_FAKEADMIN=1) : Firefox installé pour tous les profils, dossiers visibles par défaut
    ffa = tmp / "ffa"; ffa.mkdir()
    env2 = dict(env, MYUCA_FAKEADMIN="1", MYUCA_BROWSERS="firefox", MYUCA_FFPROFILE=str(ffa), MYUCA_FFDIR=str(tmp / "ffglobal"), MYUCA_INSTALL=str(tmp / "inst-admin"), MYUCA_DL=str(tmp / "dl-admin"))
    r2 = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-File", str(ps)], env=env2, capture_output=True, text=True, timeout=180)
    check("windows (administrateur simulé) : installation sans erreur", r2.returncode == 0 and "AUTO OK" in r2.stdout, (r2.stdout + r2.stderr)[-400:])
    glob = tmp / "ffglobal"
    check("windows (administrateur) : .xpi dans distribution\\extensions (tous les profils)", any((glob / "distribution" / "extensions").glob("*.xpi")))
    check("windows (administrateur) : préférences Firefox globales écrites", "xpinstall.signatures.required" in ((glob / "defaults" / "pref" / "uca-prefs.js").read_text(encoding="ascii") if (glob / "defaults" / "pref" / "uca-prefs.js").exists() else ""))
    check("windows (administrateur) : le journal le dit", "TOUS les profils" in r2.stdout, r2.stdout[-300:])

    # sans accord explicite : la vérification de signature de Firefox n'est jamais coupée, ni dans le profil ni pour tous
    ffn = tmp / "ffn"; ffn.mkdir()
    env3 = dict(env2, MYUCA_ACCEPT_UNSIGNED="0", MYUCA_FFPROFILE=str(ffn), MYUCA_FFDIR=str(tmp / "ffglobal-non"), MYUCA_INSTALL=str(tmp / "inst-non"), MYUCA_DL=str(tmp / "dl-non"))
    r3 = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-File", str(ps)], env=env3, capture_output=True, text=True, timeout=180)
    check("windows : sans accord, signature Firefox conservée (profil et machine)", r3.returncode == 0 and not (ffn / "user.js").exists() and not (tmp / "ffglobal-non").exists(), (r3.stdout + r3.stderr)[-300:])


def test_linux(tmp):
    bash = find_bash()
    if not bash:
        return
    home = tmp / "lhome"; (home / ".mozilla" / "firefox" / "abc.default").mkdir(parents=True)
    (home / ".mozilla" / "firefox" / "profiles.ini").write_text("[Install1]\nDefault=abc.default\n\n[Profile0]\nName=d\nIsRelative=1\nPath=abc.default\nDefault=1\n")
    bind = tmp / "lbin"; bind.mkdir()
    (bind / "google-chrome").write_text('#!/bin/sh\necho "Google Chrome 130.0.0.0"\n'); (bind / "google-chrome").chmod(0o755)
    (bind / "firefox-developer-edition").write_text('#!/bin/sh\necho "Mozilla Firefox 130.0 Developer Edition"\n'); (bind / "firefox-developer-edition").chmod(0o755)
    env = dict(os.environ, HOME=home.as_posix(), PATH=bind.as_posix() + os.pathsep + os.environ["PATH"], UCA_YES="1", UCA_NO_OPEN="1", UCA_BASE_URL=URL + "/extension", UCA_DIR=(tmp / "lext").as_posix(), UCA_ACCEPT_UNSIGNED="1")
    r = subprocess.run([bash, (ROOT / "extension" / "install-linux.sh").as_posix()], env=env, capture_output=True, text=True, timeout=120)
    check("linux : installateur termine sans erreur", r.returncode == 0, (r.stdout + r.stderr)[-300:])
    check("linux : extension Chrome installée", (tmp / "lext" / "manifest.json").exists())
    check("linux : extension Firefox installée (.xpi permanent)", any((home / ".mozilla/firefox/abc.default/extensions").glob("*.xpi")))
    check("linux : dossier de l'extension affiché avec la remarque sur les fichiers cachés", "Dossier de l'extension" in r.stdout and "Ctrl+H" in r.stdout, r.stdout[-400:])


def test_mac(tmp):
    bash = find_bash()
    if not bash:
        return
    home = tmp / "mhome"
    for a in ("Brave Browser.app", "Google Chrome.app", "Firefox Developer Edition.app"):
        (home / "Applications" / a).mkdir(parents=True)
    prof = home / "Library" / "Application Support" / "Firefox"; (prof / "Profiles" / "p1").mkdir(parents=True)
    (prof / "profiles.ini").write_text("[Install1]\nDefault=Profiles/p1\n")
    bind = tmp / "mbin"; bind.mkdir(); log = tmp / "mac-calls.log"
    for c in ("osascript", "open", "pbcopy"):
        (bind / c).write_text(f'#!/bin/sh\necho "{c} $*" >> "{log.as_posix()}"\n'); (bind / c).chmod(0o755)
    (bind / "defaults").write_text("#!/bin/sh\necho 157\n"); (bind / "defaults").chmod(0o755)
    (bind / "uname").write_text("#!/bin/sh\necho Darwin\n"); (bind / "uname").chmod(0o755)
    env = dict(os.environ, HOME=home.as_posix(), PATH=bind.as_posix() + os.pathsep + os.environ["PATH"], UCA_YES="1", UCA_BASE_URL=URL, UCA_FAKE_OS="Darwin", UCA_ACCEPT_UNSIGNED="1")
    r = subprocess.run([bash, (ROOT / "extension" / "installer-mac.command").as_posix()], env=env, capture_output=True, text=True, timeout=120)
    check("mac : installateur termine sans erreur", r.returncode == 0, (r.stdout + r.stderr)[-300:])
    calls = log.read_text() if log.exists() else ""
    check("mac : Chrome ouvert en mode guidé (chrome://extensions + merci)", "-a Google Chrome --args chrome://extensions" in calls and "merci.html" in calls, calls[-300:])
    check("mac : Brave chargé avec --load-extension", "-n -a Brave Browser" in calls and "--load-extension=" in calls)
    check("mac : Firefox Developer Edition : .xpi dans le profil", any((prof / "Profiles" / "p1" / "extensions").glob("*.xpi")))


def test_mac_safari(tmp):
    bash = find_bash()
    if not bash:
        return
    home = tmp / "shome"; (home / "Applications" / "Safari.app").mkdir(parents=True)
    bind = tmp / "sbin"; bind.mkdir(); log = tmp / "safari-calls.log"
    for c in ("osascript", "open", "pbcopy"):
        (bind / c).write_text(f'#!/bin/sh\necho "{c} $*" >> "{log.as_posix()}"\n'); (bind / c).chmod(0o755)
    (bind / "osascript").write_text(f'#!/bin/sh\necho "osascript $*" >> "{log.as_posix()}"\ncase "$*" in *"choose from list"*) [ -n "$PICK" ] && echo "Google Chrome" ;; esac\nexit 0\n'); (bind / "osascript").chmod(0o755)
    (bind / "defaults").write_text("#!/bin/sh\necho 157\n"); (bind / "defaults").chmod(0o755)
    env = dict(os.environ, HOME=home.as_posix(), PATH=bind.as_posix() + os.pathsep + os.environ["PATH"], UCA_YES="1", UCA_BASE_URL=URL, UCA_FAKE_OS="Darwin", UCA_LANG="fr")
    run = lambda **e: subprocess.run([bash, (ROOT / "extension" / "installer-mac.command").as_posix()], env={**env, **e}, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
    r = run(UCA_YES="0"); calls = log.read_text(encoding="utf-8") if log.exists() else ""
    check("mac, Safari seul : refus expliqué, Chrome ou Edge conseillé", r.returncode == 1 and "Safari n'est pas proposé" in r.stdout and "Google Chrome ou Microsoft Edge" in calls, (r.stdout + r.stderr + calls)[-400:])
    (home / "Applications" / "Google Chrome.app").mkdir(); log.unlink(missing_ok=True)
    r = run(); calls = log.read_text(encoding="utf-8") if log.exists() else ""
    check("mac, Chrome et Safari : seul Chrome est installé", r.returncode == 0 and (home / "Desktop/extension_uca_chrome/manifest.json").exists() and not (home / "Desktop/extension_uca_safari").exists() and "-a Safari" not in calls, (r.stdout + r.stderr)[-300:])
    log.unlink(missing_ok=True); run(UCA_YES="0", UCA_NO_OPEN="1"); ask = next((l for l in log.read_text(encoding="utf-8").splitlines() if "choose from list" in l), "")
    check("mac : liste des navigateurs sans Safari", '{"Google Chrome"}' in ask and '"Safari"' not in ask, ask)

    # Dernière étape : seulement les navigateurs choisis, avec leur logo.
    res = home / 'Applications/Google Chrome.app/Contents/Resources'; res.mkdir(parents=True); (res / 'app.icns').write_text('x')
    calls = log.read_text(encoding='utf-8')
    log.unlink(); run(UCA_YES='0', UCA_NO_OPEN='1', PICK='1'); calls = log.read_text(encoding='utf-8')
    check('mac : dernière étape de Chrome seulement, avec son logo', 'chrome://extensions' in calls and 'Google Chrome.app/Contents/Resources/app.icns' in calls and 'about:debugging' not in calls and 'edge://' not in calls, calls[-700:])

    # Une extension Safari déjà installée (installateur 1.5) continue d'être mise à jour par le pilote.
    dest = home / "Desktop" / "extension_uca_safari"
    import zipfile
    zipfile.ZipFile(ROOT / "extension" / "uca-extension-safari.zip").extractall(dest)
    man = dest / "manifest.json"
    if not man.exists():
        return
    man.write_text(re.sub(r'("version": )"[\d.]+"', r'\1"1.0.0"', man.read_text(encoding="utf-8")), encoding="utf-8")
    env.update(UCA_URL_SAFARI=URL + "/extension/uca-extension-safari.zip", UCA_PILOT_URL=URL + "/extension/maj-extension.command", UCA_NOINSTALL="1", UCA_NOLAUNCH="1")
    r2 = subprocess.run([bash, (ROOT / "extension" / "maj-extension.command").as_posix(), "--yes", dest.as_posix()], env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
    check("mac, Safari : le pilote met à jour avec le paquet Safari", r2.returncode == 0 and '"1.0.0"' not in man.read_text(encoding="utf-8") and '"persistent"' in man.read_text(encoding="utf-8"), (r2.stdout + r2.stderr)[-400:])


def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--directory", str(ROOT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.2)
    tmp = Path(tempfile.mkdtemp(prefix="uca-inst-"))
    try:
        for fn in (test_windows, test_linux, test_mac, test_mac_safari):
            sub = tmp / fn.__name__; sub.mkdir()
            fn(sub)
    finally:
        srv.terminate(); shutil.rmtree(tmp, ignore_errors=True)
    for f in ("installer-mac.command", "install-linux.sh"):
        check(f"{f} : fins de ligne LF (pas de CRLF)", b"\r" not in (ROOT / "extension" / f).read_bytes())
    check("installer-windows.bat : fins de ligne CRLF", b"\r\n" in (ROOT / "extension" / "installer-windows.bat").read_bytes())
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
