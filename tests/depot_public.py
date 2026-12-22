"""Dépôt public de distribution (tools/publier_depot_public.py) : le dossier fabriqué contient l'extension, le site et les paquets
signés, jamais les sources privées ni un secret ; l'extension qui s'y trouve se charge et s'ouvre.
Usage : python -I -X utf8 tests/depot_public.py
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def main():
    out = Path(tempfile.mkdtemp(prefix="uca-depot-")) / "depot"
    # Cible hors du dépôt : refusée ? non, autorisée ; dans le dépôt source (hors dist) : refusée.
    bad = subprocess.run([sys.executable, "-I", "-X", "utf8", str(ROOT / "tools" / "publier_depot_public.py"), "--cible", str(ROOT / "tests" / "x")], capture_output=True, text=True)
    check("cible dans le dépôt source : refusée", bad.returncode != 0 and "Refus" in bad.stderr + bad.stdout, bad.stdout + bad.stderr)
    # Cibles dangereuses : la fonction de contrôle est appelée seule (jamais le script entier sur un vrai dossier).
    sys.path[:0] = [str(ROOT / "tools"), str(ROOT / "tests")]
    from publier_depot_public import target_refusal
    perso = Path(tempfile.mkdtemp(prefix="uca-perso-")).resolve()
    (perso / "souvenir.txt").write_text("precieux", encoding="utf-8")
    for label, target in (("dossier non vide sans clone", perso), ("parent du dépôt", ROOT.parent), ("dossier personnel", Path.home().resolve())):
        check(f"cible refusée : {label}", target_refusal(target) != "")
    (perso / ".git").mkdir()
    (perso / ".git" / "config").write_text('[remote "origin"]\n\turl = https://github.com/kiricoucou/uca-extension.git\n', encoding="utf-8")
    check("clone du dépôt public : accepté", target_refusal(perso) == "", target_refusal(perso))
    r = subprocess.run([sys.executable, "-I", "-X", "utf8", str(ROOT / "tools" / "publier_depot_public.py"), "--cible", str(out), "--sans-verification"], capture_output=True, text=True)
    check("le dossier est fabriqué", r.returncode == 0 and out.exists(), r.stdout + r.stderr)
    files = {p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file()}
    for need in ("manifest.json", "background.js", "choose.js", "NOTICE.md", "LICENSE.md", "README.md", "version.json", "annonces.json", "EdtUca.apk",
                 "extension/uca-extension-chrome.zip", "extension/uca-extension-chrome.zip.sig", "extension/integrity.json", "ota-bundle.zip",
                 "core/agenda.js", "designs/designs.json", "onboarding/menu-burger-1.jpg", ".github/workflows/pages.yml", "index.html"):
        check(f"présent : {need}", need in files)
    for no in ("tests", "tools", "application-native", "app/webview-app", ".git", "dist", "store", "keystore.properties", "copie-dev.txt", "manifest.firefox.json"):
        check(f"absent : {no}", not any(f == no or f.startswith(no + "/") for f in files), [f for f in files if f.startswith(no)][:3])
    check("aucune clé ni coffre de signature", not any(f.endswith((".jks", ".keystore", ".pem", ".key", ".properties")) for f in files))
    check("aucun fichier de test ou de compilation", not any(f.endswith((".pyc", ".log", ".kt", ".rs", ".gradle.kts")) for f in files))
    wf = (out / ".github" / "workflows" / "pages.yml").read_text(encoding="utf-8")
    check("le site se publie tel quel (aucun script de copie)", "upload-pages-artifact" in wf and "pages-files" not in wf)
    m = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    check("même manifeste que la source", m == json.loads((ROOT / "manifest.json").read_text(encoding="utf-8")))
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
