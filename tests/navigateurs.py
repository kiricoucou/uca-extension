"""Les séries qui protègent les connexions (sessions, cookies, connexions gardées) rejouées dans CHAQUE navigateur disponible :
Chromium (moteur de Chrome, Edge, Opera, Vivaldi), Brave, Firefox avec conteneurs, Firefox sans conteneurs (Firefox pour Android).
Un navigateur absent de la machine est signalé (SKIP), jamais compté comme réussi. Safari n'est pas testable ici (pas de Mac).
Usage : python -I -X utf8 tests/navigateurs.py
"""
import os
import subprocess
import sys
from pathlib import Path

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS))
from harness import BROWSERS  # noqa: E402
from firefox_harness import FIREFOX  # noqa: E402

SERIES = ["deux_comptes", "sessions_amis", "sessions_isolation", "logout", "cookies_partitionnes", "cookies_reprise",
          "connexion_gardee", "etat_sessions", "bandeau_session"]
results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""), flush=True)


def run(script, browser=None):
    env = dict(os.environ)
    env.pop("UCA_BROWSER", None)
    if browser:
        env["UCA_BROWSER"] = browser
    p = subprocess.run([sys.executable, "-I", "-X", "utf8", str(TESTS / f"{script}.py")], capture_output=True, text=True, encoding="utf-8", env=env, timeout=1500)
    last = [l for l in p.stdout.splitlines() if "vérifications OK" in l]
    return p.returncode == 0, (last[-1] if last else p.stdout[-200:] + p.stderr[-200:])


def main():
    for script in SERIES:
        ok, detail = run(script)
        check(f"Chromium : {script}", ok, detail)
    for name, exe in BROWSERS.items():
        if not Path(exe).exists():
            print(f"SKIP {name} : navigateur introuvable")
            continue
        for script in SERIES:
            ok, detail = run(script, name)
            check(f"{name} : {script}", ok, detail)
    if Path(FIREFOX).exists():
        for script in ("firefox_conteneurs", "firefox_echange"):
            ok, detail = run(script)
            check(f"Firefox : {script}", ok, detail)
    else:
        print("SKIP Firefox : navigateur introuvable")
    print("SKIP Safari : pas de Mac ici (paquet de faisabilité seulement)")
    ok = sum(results)
    print(f"\n{ok}/{len(results)} séries OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
