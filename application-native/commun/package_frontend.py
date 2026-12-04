"""Copie dans dist/ les fichiers du dépôt dont l'application de bureau a besoin (mêmes chemins
relatifs qu'à la racine du dépôt : app/shell.html garde ses "../core/...", rien à réécrire).
Même esprit que tests/sync_app_site.py (l'app Android), en plus simple : ici on copie des
fichiers web tels quels, aucun n'est transformé.

Usage (depuis application-native/commun) : python -I -X utf8 package_frontend.py [--check]
"""
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent  # racine du dépôt
DIST = HERE / "dist"

# Dossiers copiés en entier.
DIRS = ["core", "designs", "vendor", "icons"]
# Fichiers racine.
FILES = [
    "app.webmanifest",
    "manifest.json",   # lu par core/env.js (comparaison de version) : sans lui, chaque page recevrait une erreur 500 en boucle
    "site-nav.js",
    "choose.html",
    "choose.js",
    "annonces.json",
    "version.json",
    "settings.html",
    "settings.js",
    "nouveautes.html",
    "aide.html",
    "lieux-map.html",
    "site.css",
    "site-theme.css",
    "site-fx.js",
    "confidentialite.html",
]
# Dans app/ : tout sauf le projet Android (app/webview-app), qui n'a rien à faire ici.
APP_EXCLUDE = {"webview-app"}


def iter_app_files():
    for p in sorted((ROOT / "app").rglob("*")):
        if p.is_dir():
            continue
        if p.relative_to(ROOT / "app").parts[0] in APP_EXCLUDE:
            continue
        yield p


def shipped(p):
    """Fichiers cachés (.impeccable : chemins locaux, sessions) et notes .md : jamais dans l'application."""
    rel = p.relative_to(ROOT).parts
    return not any(x.startswith(".") for x in rel) and p.suffix.lower() != ".md"


def wanted_files():
    out = []
    for d in DIRS:
        out += [p for p in sorted((ROOT / d).rglob("*")) if p.is_file() and shipped(p)]
    out += [ROOT / f for f in FILES]
    out += [p for p in iter_app_files() if shipped(p)]
    return out


def main():
    check = "--check" in sys.argv
    wanted = wanted_files()
    changed, missing = [], []
    for src in wanted:
        rel = src.relative_to(ROOT)
        dst = DIST / rel
        if check:
            if not dst.exists() or dst.read_bytes() != src.read_bytes():
                missing.append(str(rel))
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        if not dst.exists() or dst.stat().st_mtime < src.stat().st_mtime or dst.read_bytes() != src.read_bytes():
            shutil.copy2(src, dst)
            changed.append(str(rel))
    if check:
        if missing:
            print(f"{len(missing)} fichier(s) à copier ou à mettre à jour :")
            for m in missing[:20]:
                print("  " + m)
            sys.exit(1)
        print(f"dist/ à jour ({len(wanted)} fichiers).")
        return
    # Fichiers en trop dans dist/ (supprimés depuis la racine) : retirés.
    wanted_rel = {str(p.relative_to(ROOT)) for p in wanted}
    removed = 0
    if DIST.exists():
        for p in sorted(DIST.rglob("*")):
            if p.is_file() and str(p.relative_to(DIST)) not in wanted_rel:
                p.unlink(); removed += 1
    print(f"{len(changed)} fichier(s) copié(s), {removed} retiré(s) ({len(wanted)} au total).")


if __name__ == "__main__":
    main()
