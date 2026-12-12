"""Journal du pilote et bouton « Copier le diagnostic ».

Un échec provoqué produit un journal lisible (Windows, bash, WSL Debian), sans chemin ni nom d'utilisateur ; l'extension copie ce
journal depuis les Réglages et depuis l'écran de verrou. Les pilotes testés sont les sources (tests/maj-extension.*.src).
La partie Windows nécessite le réseau (le pilote vérifie sa version et télécharge le ZIP publié).

Usage : python -I -X utf8 tests/diagnostic.py [dossier_pour_les_captures]
"""
import getpass
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import launch  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp(prefix="uca-captures-"))
USER = getpass.getuser()
# Numéro du pilote courant, lu dans sa source (jamais écrit en dur : il change à chaque modification du pilote).
PILOT = re.search(r'MYUCA_PILOT_VERSION=([\d.]+)"', (ROOT / "tests" / "maj-extension.bat.src").read_text(encoding="utf-8")).group(1)
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"), flush=True)


def private(text):
    """Vrai si le texte contient un chemin absolu ou le nom d'utilisateur."""
    return bool(re.search(r"(?<![A-Za-z])[A-Za-z]:[\\/]", text) or re.search(r"(^|[\s\"'(=])/(home|Users|tmp|mnt|c)/", text, re.M) or USER.lower() in text.lower())


def make_ext(folder, version="1.0.0"):
    folder.mkdir(parents=True, exist_ok=True)
    m = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    m["version"] = version
    (folder / "manifest.json").write_text(json.dumps(m), encoding="utf-8")


def read(path):
    return path.read_text(encoding="utf-8") if path.exists() else ""


def run(cmd, env=None, timeout=240):
    return subprocess.run(cmd, env=env, capture_output=True, stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", timeout=timeout)


def windows():
    if os.name != "nt":
        print("ignoré : partie Windows")
        return
    tmp = Path(tempfile.mkdtemp(prefix="uca-diag-"))
    try:
        bat = tmp / "maj-extension.bat"
        bat.write_bytes("\r\n".join((ROOT / "tests" / "maj-extension.bat.src").read_text(encoding="utf-8").splitlines()).encode("utf-8") + b"\r\n")
        env = dict(os.environ, MYUCA_NOPAUSE="1", MYUCA_NOLAUNCH="1", MYUCA_NOINSTALL="1", LOCALAPPDATA=str(tmp / "local"))
        journal = tmp / "local" / "MyUCA" / "dernier-essai.txt"

        ext = tmp / "mon extension"
        make_ext(ext, "abc")  # numéro illisible : refusé avec un message clair, jamais une erreur .NET brute, et rien n'est modifié
        r = run(["cmd", "/c", str(bat), str(ext)], env)
        j = read(journal)
        check("Windows, échec provoqué : le pilote écrit un journal « échec » avec l'étape et l'erreur", r.returncode == 1 and "résultat : échec (code 1)" in j and "étape : dossier trouvé" in j and "erreur : aucune" not in j, j or (r.stdout + r.stderr)[-600:])
        check("Windows : version illisible : message clair (« illisible », « abc »), pas d'erreur .NET brute", "illisible" in j and "abc" in j and "System.Version" not in j and "Impossible de convertir" not in j, j)
        check("Windows : version illisible : le manifest.json du dossier est resté intact", '"version": "abc"' in read(ext / "manifest.json") or '"version":"abc"' in read(ext / "manifest.json"), read(ext / "manifest.json")[:80])
        check("Windows : le journal est copié dans le dossier de l'extension", read(ext / "pilote-journal.txt") == j and j != "", read(ext / "pilote-journal.txt"))
        check("Windows : ni chemin ni nom d'utilisateur dans le journal", j and not private(j), j)
        print(j)

        r = run(["cmd", "/c", str(bat), str(tmp / "dossier absent")], env)
        j = read(journal)
        check("Windows : extension introuvable : journal « échec (code 2) », sans chemin", r.returncode == 2 and "échec (code 2)" in j and "introuvable" in j and not private(j), j)

        make_ext(ext)
        r = run(["cmd", "/c", str(bat), str(ext)], env)
        j = read(journal)
        check("Windows : réussite : résultat, versions avant et après", r.returncode == 0 and "résultat : réussi" in j and "version avant : 1.0.0" in j and "version après : inchangée" not in j and f"pilote : {PILOT}" in j and not private(j), j or r.stdout[-600:])

        # Dossier dont le nom contient [ ] ( ) : ce ne sont pas des jokers (-LiteralPath), la mise à jour doit réussir comme ailleurs.
        odd = tmp / "Extension [UCA] (copie) #1"
        make_ext(odd)
        r = run(["cmd", "/c", str(bat), str(odd)], env)
        j = read(journal)
        check("Windows : dossier avec des crochets dans son nom : mise à jour réussie", r.returncode == 0 and "résultat : réussi" in j and "version avant : 1.0.0" in j and (odd / "background.js").exists(), j or (r.stdout + r.stderr)[-500:])

        r = run(["cmd", "/c", str(bat), str(ext)], dict(env, MYUCA_PILOT_URL="http://127.0.0.1:9/rien"))
        j = read(journal)
        check("Windows : outil bloqué (version invérifiable) : noté dans le journal", r.returncode == 5 and "échec (code 5)" in j and "outil bloqué" in j and not private(j), j or r.stdout[-600:])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


SH_SCENARIO = r"""set -u
SRC="$1"; ZIP="$2"
T="$(mktemp -d)"; command -v cygpath >/dev/null && T="$(cygpath -m "$T")"   # Git Bash : curl veut un chemin Windows dans file://
F="file://"; case "$T" in [A-Za-z]:*) F="file:///" ;; esac
export HOME="$T/home"; unset XDG_CONFIG_HOME XDG_DATA_HOME DISPLAY WAYLAND_DISPLAY
mkdir -p "$HOME" "$T/mon extension"
tr -d '\r' < "$SRC" > "$T/maj-extension.sh"
printf '{"name": "Emploi du temps UCA", "version": "1.0.0"}' > "$T/mon extension/manifest.json"
export UCA_NOINSTALL=1 UCA_YES=1 UCA_NOLAUNCH=1 UCA_PILOT_URL="$F$T/maj-extension.sh"
export UCA_LANG=fr   # les messages attendus sont en français quelle que soit la langue du système (WSL est souvent en anglais)
J="$HOME/.config/MyUCA/dernier-essai.txt"
run() { bash "$T/maj-extension.sh" "$@" >/dev/null 2>&1; echo "=== rc $?"; cat "$J"; }
UCA_URL_CHROME="$F$T/absent.zip" run "$T/mon extension"
echo "=== copie"; cat "$T/mon extension/pilote-journal.txt"
UCA_URL_CHROME="$F$T/absent.zip" run "$T/pas là"
cp "$ZIP" "$T/ok.zip"; cp "$ZIP.sig" "$T/ok.zip.sig"; UCA_URL_CHROME="$F$T/ok.zip" run "$T/mon extension"
UCA_PILOT_URL="$F$T/absent-pilote" run "$T/mon extension"
rm -rf "$T"
"""


def check_unix(label, out):
    parts = re.split(r"^=== (.*)$", out, flags=re.M)[1:]
    blocks = [(parts[i], parts[i + 1].strip()) for i in range(0, len(parts), 2)]
    if len(blocks) != 5:
        check(f"{label} : scénario exécuté", False, out[-800:])
        return
    (rc1, fail), (_, copy), (rc2, lost), (rc3, ok), (rc4, blocked) = blocks
    check(f"{label}, échec provoqué (téléchargement) : journal avec l'étape et l'erreur", rc1 == "rc 1" and "résultat : échec (code 1)" in fail and "étape : téléchargement" in fail and "téléchargement impossible" in fail, rc1 + "\n" + fail)
    check(f"{label} : le journal est copié dans le dossier de l'extension", copy == fail, copy)
    check(f"{label} : extension introuvable : « échec (code 2) »", rc2 == "rc 2" and "échec (code 2)" in lost and "introuvable" in lost, rc2 + "\n" + lost)
    check(f"{label} : réussite : résultat et versions", rc3 == "rc 0" and "résultat : réussi" in ok and "version avant : 1.0.0" in ok and "version après : inchangée" not in ok, rc3 + "\n" + ok)
    check(f"{label} : outil bloqué : noté dans le journal", rc4 == "rc 5" and "outil bloqué" in blocked, rc4 + "\n" + blocked)
    check(f"{label} : ni chemin ni nom d'utilisateur dans les journaux", not any(private(t) for t in (fail, lost, ok, blocked)), "\n".join((fail, lost, ok, blocked)))
    print(fail)


def unix():
    tmp = Path(tempfile.mkdtemp(prefix="uca-diag-sh-"))
    try:
        script = tmp / "scenario.sh"
        script.write_bytes(SH_SCENARIO.replace("\r", "").encode("utf-8"))
        src = ROOT / "tests" / "maj-extension.sh.src"
        zipf = ROOT / "extension" / "uca-extension-chrome.zip"
        bash = r"C:\Program Files\Git\bin\bash.exe" if os.name == "nt" else shutil.which("bash")
        if bash and Path(bash).exists():
            r = run([bash, script.as_posix(), src.as_posix(), zipf.as_posix()])
            check_unix("bash (Git Bash ou Linux)", r.stdout)
        if os.name == "nt" and shutil.which("wsl"):
            def wsl(p):
                s = p.resolve().as_posix()
                return "/mnt/" + s[0].lower() + s[2:]
            r = run(["wsl", "-d", "Debian", "--", "bash", wsl(script), wsl(src), wsl(zipf)])
            check_unix("WSL Debian", r.stdout)
        else:
            print("ignoré : WSL absent")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


JOURNAL = ("pilote : 2.7\r\ndate : 2026-12-02 18:00:00\r\nsystème : Windows\r\nrésultat : échec (code 1)\r\nétape : copie des fichiers\r\n"
           "erreur : accès refusé à 'C:\\Users\\jean.dupont\\Mes extensions\\uca\\core\\a.js' puis /home/jdupont/uca/b.js\r\n"
           "version avant : 1.0.0\r\nversion après : inchangée\r\nnavigateur : Chrome\r\n")
SPY = "() => { window.__copied = null; navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); }; }"


def extension():
    jf = ROOT / "pilote-journal.txt"
    previous = jf.read_bytes() if jf.exists() else None
    SHOTS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1200, "height": 900})
        errors = []
        try:
            jf.write_bytes(JOURNAL.encode("utf-8"))
            sw.evaluate("() => chrome.storage.local.set({ uca_diag_log: [{ at: Date.now(), event: 'synchro ratée', detail: 'contact a.b@etu.uca.fr' }] })")
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/settings.html")
            page.wait_for_timeout(2000)
            page.evaluate(SPY)
            page.click("#diagCopyBtn")
            page.wait_for_function("() => window.__copied !== null", timeout=8000)
            text = page.evaluate("() => window.__copied")
            check("Réglages : le diagnostic contient la version, le journal du pilote et le journal de l'extension", all(k in text for k in ("Emploi du temps UCA 1.", "étape : copie des fichiers", "synchro ratée")), text)
            check("Réglages : chemins, noms et adresses masqués", not private(text) and "dupont" not in text and "@" not in text and "<chemin>" in text, text)
            page.locator("#diagSection").scroll_into_view_if_needed()
            page.locator("#diagSection").screenshot(path=str(SHOTS / "diagnostic-reglages.png"))
            mobile = ctx.new_page()
            mobile.set_viewport_size({"width": 390, "height": 844})
            mobile.goto(f"{base}/settings.html")
            mobile.wait_for_timeout(1500)
            check("téléphone (390 px) : bouton visible, pas de défilement horizontal", mobile.locator("#diagCopyBtn").is_visible() and mobile.evaluate("() => document.documentElement.scrollWidth <= innerWidth"))
            mobile.locator("#diagSection").screenshot(path=str(SHOTS / "diagnostic-telephone.png"))
            mobile.close()

            jf.unlink()
            page.evaluate(SPY)
            page.click("#diagCopyBtn")
            page.wait_for_function("() => window.__copied !== null", timeout=8000)
            check("sans journal du pilote : le diagnostic le dit", "aucun journal dans le dossier" in page.evaluate("() => window.__copied"))

            jf.write_bytes(JOURNAL.encode("utf-8"))
            sw.evaluate("() => { globalThis.fetch = () => Promise.reject(new Error('hors ligne')); }")
            sw.evaluate("() => chrome.storage.local.set({ uca_latest_version: '99.0.0', uca_update_available: true })")
            page.wait_for_selector("#ucaGateDiag")
            page.evaluate(SPY)
            page.click("#ucaGateDiag")
            page.wait_for_function("() => window.__copied !== null", timeout=8000)
            check("écran de verrou : « Copier le diagnostic » copie le journal du pilote, verrou toujours en place", "étape : copie des fichiers" in page.evaluate("() => window.__copied") and page.locator("#ucaUpdateGate").count() == 1)
            page.screenshot(path=str(SHOTS / "diagnostic-verrou.png"))
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:300])
        finally:
            ctx.close()
            if previous is None:
                jf.unlink(missing_ok=True)
            else:
                jf.write_bytes(previous)


def main():
    windows()
    unix()
    extension()
    print(f"\ncaptures : {SHOTS}")
    print(f"{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if results and all(results) else 1)


if __name__ == "__main__":
    main()
