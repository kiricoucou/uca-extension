"""Construit le paquet Safari (iPhone, iPad, Mac) dans dist/safari/ et dist/uca-extension-safari-<version>.zip.

Usage : python -I -X utf8 tests/build_safari.py
Le ZIP se dépose dans App Store Connect (Xcode Cloud > Safari Web Extension Packager), sans Mac.
Sur un Mac, le dossier dist/safari/ peut être chargé comme extension temporaire (réglages Développeur de Safari).

Paquet de magasin : l'App Store interdit le code téléchargé, donc pas de mise à jour via GitHub
(store-build.txt, comme pour Firefox) et core/selfupdate.js est retiré.
"""
import json
import shutil
import sys
import zipfile

sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parent))
from build_firefox import ROOT, should_copy, store_manifest   # noqa: E402

DIST = ROOT / "dist" / "safari"
EXCLUDE = {"core/selfupdate.js"}


def safari_manifest(firefox: dict) -> dict:
    """Manifeste Safari dérivé du manifeste Firefox (même arrière-plan en background.scripts)."""
    m = store_manifest(firefox, firefox=False)
    del m["browser_specific_settings"]
    m["background"]["persistent"] = False          # obligatoire sur iOS
    m["action"].pop("default_area", None)          # propre à Firefox
    m["permissions"] = m["permissions"] + ["unlimitedStorage"]   # sinon 5 Mo
    return m


def main():
    if DIST.exists():
        shutil.rmtree(DIST)
    for src in ROOT.rglob("*"):
        if src.is_dir() or not should_copy(src):
            continue
        rel = src.relative_to(ROOT)
        if rel.as_posix() in EXCLUDE:
            continue
        dest = DIST / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest)

    manifest = safari_manifest(json.loads((ROOT / "manifest.firefox.json").read_text(encoding="utf-8")))
    (DIST / "store-build.txt").write_text("paquet des magasins : pas de vérification de mise à jour via GitHub\n", encoding="utf-8")
    (DIST / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    zip_path = ROOT / "dist" / f"uca-extension-safari-{manifest['version']}.zip"
    files = sorted(f for f in DIST.rglob("*") if f.is_file())
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        for f in files:
            z.write(f, f.relative_to(DIST).as_posix())

    # Contrôles du paquet produit.
    assert "file:" not in json.dumps(manifest), "Safari ignore les URL file://"
    assert not (DIST / "core" / "selfupdate.js").exists(), "mise à jour automatique interdite sur l'App Store"
    for script in manifest["background"]["scripts"] + [manifest["action"]["default_popup"]]:
        assert (DIST / script).is_file(), f"fichier du manifeste absent : {script}"

    print(f"dossier : {DIST} ({len(files)} fichiers)")
    print(f"paquet  : {zip_path} ({zip_path.stat().st_size // 1024} Ko)")


if __name__ == "__main__":
    main()
