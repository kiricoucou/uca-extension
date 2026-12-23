"""Prépare le dépôt PUBLIC de distribution (même nom que l'actuel : github.com/kiricoucou/uca-extension).

Principe : les sources (tests, applications Android et bureau, outils, clés, historique complet) vivent dans un dépôt PRIVÉ.
Le dépôt public ne reçoit que ce que les utilisateurs téléchargent : le site (GitHub Pages), l'extension, les paquets signés
(extension/*.zip + .sig, integrity.json, ota-bundle.*), l'APK, version.json, annonces.json. Toutes les adresses de mise à jour
(raw.githubusercontent.com/kiricoucou/uca-extension/main/..., kiricoucou.github.io/uca-extension/...) restent donc valables.

Ce script ne fait AUCUNE opération git, ne signe rien et n'envoie rien : il fabrique un dossier, à pousser toi-même.

Usage :
  python -I -X utf8 tools/publier_depot_public.py [--cible DOSSIER] [--sans-verification]
    --cible DOSSIER : dossier d'un clone du dépôt public (défaut : dist/depot-public). Son contenu est remplacé par la
                      nouvelle version (le dossier .git est conservé), pour que « git status » montre exactement ce qui change.
Ensuite, dans ce dossier : git add -A && git commit -m "Version x.y.z" && git push
"""
import argparse
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests"))
import build_firefox as pkg  # noqa: E402  (mêmes exclusions que le paquet de l'extension)

# Fichiers lus par les clients de mise à jour ou les liens du site, en plus de la liste des pages et du paquet de l'extension.
EXTRA = ["EdtUca.apk", "ota-bundle.zip", "ota-bundle.sig", "annonces.json", "annonces.json.sig", "version.json", "version.json.sig", "manifest.json", "background.js",
         "content-bridge.js", "NOTICE.md", "LICENSE.md", "robots.txt", "sitemap.xml", "llms.txt", ".nojekyll", "onboarding"]
# Ne jamais publier, quel que soit l'endroit.
FORBIDDEN_NAMES = {"keystore.properties", "SignBundle.java", "copie-dev.txt", "copie-dev.txt.sig", "LISEZ-BETA.txt", "pilote-journal.txt"}
FORBIDDEN_SUFFIXES = {".jks", ".keystore", ".pem", ".key", ".pyc", ".log"}
FORBIDDEN_DIRS = {".git", ".github", ".claude", ".impeccable", "tests", "tools", "application-native", "dist", "store", "__pycache__", "node_modules"}

WORKFLOW = """name: Publier le site
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deploy.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/upload-pages-artifact@v3
        with:
          path: .
          include-hidden-files: true
      - id: deploy
        uses: actions/deploy-pages@v4
"""

README = """# Emploi du temps UCA (My UCA) — dépôt de distribution

Ce dépôt ne contient que les fichiers publiés : le site, l'extension, les paquets signés et l'application Android.
Le code source n'est pas ouvert. © 2026 kiricoucou, tous droits réservés : voir [NOTICE.md](NOTICE.md) et [LICENSE.md](LICENSE.md).

Site : https://kiricoucou.github.io/uca-extension/
"""


def allowed(rel: Path) -> bool:
    return not (any(p in FORBIDDEN_DIRS for p in rel.parts[:-1]) or rel.name in FORBIDDEN_NAMES or rel.suffix in FORBIDDEN_SUFFIXES)


def wanted() -> set:
    files = set()

    def add(p: Path):
        if p.is_dir():
            for f in p.rglob("*"):
                if f.is_file() and allowed(f.relative_to(ROOT)):
                    files.add(f.relative_to(ROOT).as_posix())
        elif p.is_file() and allowed(p.relative_to(ROOT)):
            files.add(p.relative_to(ROOT).as_posix())

    for line in (ROOT / "pages-files.txt").read_text(encoding="utf-8").splitlines():
        if line.strip():
            add(ROOT / line.strip())
    for name in EXTRA:
        add(ROOT / name)
    for f in ROOT.rglob("*"):          # le paquet de l'extension : tout ce que charge le navigateur
        if f.is_file() and pkg.should_copy(f) and allowed(f.relative_to(ROOT)):
            files.add(f.relative_to(ROOT).as_posix())
    return files


def verify(files: set) -> list:
    problems = []
    try:
        m = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    except Exception as e:
        return [f"manifest.json illisible : {e}"]
    if str(m.get("version_name", "")).upper() == "BETA":
        problems.append("manifest.json porte la marque BETA locale : à retirer avant de publier")
    ver = m.get("version")
    for need in ("extension/uca-extension-chrome.zip", "extension/uca-extension-chrome.zip.sig", "extension/integrity.json",
                 "extension/integrity.json.sig", "version.json", "EdtUca.apk", "ota-bundle.zip", "ota-bundle.sig", "NOTICE.md"):
        if need not in files:
            problems.append(f"fichier attendu absent : {need}")
    try:
        v = json.loads((ROOT / "version.json").read_text(encoding="utf-8"))
        shown = json.dumps(v)
        if ver and ver not in shown:
            problems.append(f"version.json ne mentionne pas la version {ver} du manifeste (paquets pas à jour ?)")
    except Exception as e:
        problems.append(f"version.json illisible : {e}")
    for rel in files:                  # aucun secret dans le texte publié
        p = ROOT / rel
        if p.suffix in {".js", ".html", ".json", ".md", ".txt", ".bat", ".sh", ".command", ".css"} and p.stat().st_size < 3_000_000:
            t = p.read_text(encoding="utf-8", errors="ignore")
            if re.search(r"-----BEGIN [A-Z ]*PRIVATE KEY-----|storePassword\s*=|keyPassword\s*=|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}", t):
                problems.append(f"secret possible dans {rel}")
    return problems


def target_refusal(out: Path) -> str:
    """La cible est vidée : on n'accepte que le dossier par défaut, un dossier absent ou vide, ou un clone du dépôt public."""
    default = (ROOT / "dist" / "depot-public").resolve()
    if out == default:
        return ""
    if out == ROOT or ROOT in out.parents:
        return "est dans le dépôt source"
    home = Path.home().resolve()
    if out in ROOT.parents or out == home or out in home.parents:
        return "contient le dépôt source ou le dossier personnel"
    if not out.exists():
        return ""
    if not out.is_dir():
        return "n'est pas un dossier"
    if not any(out.iterdir()):
        return ""
    if (out / "tests").exists() or (out / "tools").exists():
        return "ressemble à un dépôt de sources"
    try:
        config = (out / ".git" / "config").read_text(encoding="utf-8", errors="ignore")
    except OSError:
        config = ""
    if not re.search(r"(?m)^\s*url\s*=\s*\S*[:/]kiricoucou/uca-extension(\.git)?/?\s*$", config):
        return "n'est ni vide ni un clone du dépôt public kiricoucou/uca-extension"
    return ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cible", default=str(ROOT / "dist" / "depot-public"))
    ap.add_argument("--sans-verification", action="store_true")
    a = ap.parse_args()
    out = Path(a.cible).resolve()
    why = target_refusal(out)
    if why:
        sys.exit(f"Refus : la cible {out} {why}.")
    files = wanted()
    problems = verify(files)
    for p in problems:
        print(("AVERTISSEMENT " if a.sans_verification else "BLOQUANT ") + p)
    if problems and not a.sans_verification:
        sys.exit("Rien n'a été écrit. Corrige, ou relance avec --sans-verification pour un essai.")
    out.mkdir(parents=True, exist_ok=True)
    for child in out.iterdir():        # remplace le contenu, garde .git
        if child.name == ".git":
            continue
        shutil.rmtree(child) if child.is_dir() else child.unlink()
    for rel in sorted(files):
        dst = out / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / rel, dst)
    (out / ".github" / "workflows").mkdir(parents=True, exist_ok=True)
    (out / ".github" / "workflows" / "pages.yml").write_text(WORKFLOW, encoding="utf-8", newline="\n")
    (out / "README.md").write_text(README, encoding="utf-8", newline="\n")
    (out / ".nojekyll").write_text("", encoding="utf-8")
    size = sum(f.stat().st_size for f in out.rglob("*") if f.is_file()) // 1024
    print(f"{len(files) + 3} fichiers, {size} Ko écrits dans {out}")
    print("Ensuite : cd dans ce dossier, puis git add -A, git commit, git push (rien n'est envoyé par ce script).")


if __name__ == "__main__":
    main()
