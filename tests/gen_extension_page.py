"""Paquets de l'extension publiés dans extension/ (ZIP Chrome, Firefox et Safari, pilotes, signatures, integrity.json) et numéros
de version affichés par les pages installer.html et mise-a-jour.html.

Usage : python -I -X utf8 tests/gen_extension_page.py
"""
import hashlib
import json
import re
import subprocess
import sys
import shutil
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "extension"
ZIP = "uca-extension-chrome.zip"


def pilot_version():
    """Numéro écrit dans les deux pilotes. tests/pilote-version.json garde l'empreinte de chaque numéro : modifier un pilote
    sans changer de numéro est refusé, sinon deux fichiers différents porteraient le même nom."""
    bat = (ROOT / "tests" / "maj-extension.bat.src").read_text(encoding="utf-8")
    sh = (ROOT / "tests" / "maj-extension.sh.src").read_text(encoding="utf-8")
    a = re.search(r'MYUCA_PILOT_VERSION=([\d.]+)"', bat).group(1)
    b = re.search(r'^PILOT_VERSION="([\d.]+)"', sh, re.M).group(1)
    if a != b:
        raise SystemExit(f"pilotes de versions différentes : Windows {a}, Linux / macOS {b}")
    digest = hashlib.sha256((bat + chr(0) + sh).replace(chr(13), "").encode("utf-8")).hexdigest()
    lock = ROOT / "tests" / "pilote-version.json"
    known = json.loads(lock.read_text(encoding="utf-8")) if lock.exists() else {}
    if known.get(a, digest) != digest:
        raise SystemExit(f"le pilote a changé mais il porte toujours la version {a} : monte le numéro dans les deux fichiers .src")
    if a not in known:
        known[a] = digest
        lock.write_text(json.dumps(known, indent=2) + chr(10), encoding="utf-8")
    return a


INSTALLERS = {   # clé : (fichier publié, extension, motif du numéro dans le fichier)
    "windows": ("installer-windows.bat", "bat", r'set "UCA_INSTALLER_VERSION=([\d.]+)"'),
    "mac": ("installer-mac.command", "command", r'^INSTALLER_VERSION="([\d.]+)"'),
    "linux": ("install-linux.sh", "sh", r'^INSTALLER_VERSION="([\d.]+)"'),
}


def installer_versions():
    """Numéro écrit dans chaque installateur. tests/installateurs-version.json garde l'empreinte de chaque numéro : modifier un
    installateur sans changer son numéro est refusé, sinon deux fichiers différents porteraient le même nom."""
    lock = ROOT / "tests" / "installateurs-version.json"
    known = json.loads(lock.read_text(encoding="utf-8")) if lock.exists() else {}
    out = {}
    for key, (fname, ext, rx) in INSTALLERS.items():
        raw = (ROOT / "extension" / fname).read_bytes()
        v = re.search(rx, raw.decode("utf-8"), re.M).group(1)
        digest = hashlib.sha256(raw.replace(b"\r", b"")).hexdigest()
        slot = known.setdefault(key, {})
        if slot.get(v, digest) != digest:
            raise SystemExit(f"{fname} a changé mais porte toujours la version {v} : monte le numéro dans le fichier")
        slot.setdefault(v, digest)
        out[key] = v
    lock.write_text(json.dumps(known, indent=2) + chr(10), encoding="utf-8")
    return out


def installer_name(key, iv):
    fname, ext, _ = INSTALLERS[key]
    return fname.replace("." + ext, f"-v{iv[key]}.{ext}")


def name_installer_links(iv):
    """Page Installer (écrite à la main) : mêmes numéros que les installateurs publiés."""
    for page in ("installer.html",):
        f = ROOT / page
        raw = f.read_bytes().decode("utf-8")
        line = "var INSTALLER_VERSIONS = " + json.dumps(iv) + ";"
        new, n = re.subn(r"var INSTALLER_VERSIONS = \{[^}]*\};", line, raw)
        if n != 1:
            raise SystemExit(f"{page} : variable INSTALLER_VERSIONS introuvable")
        if new != raw:
            f.write_bytes(new.encode("utf-8"))


def name_pilot_links(pv):
    """Pages du site écrites à la main : même numéro que le pilote publié."""
    for page in ("mise-a-jour.html",):
        f = ROOT / page
        raw = f.read_bytes().decode("utf-8")
        new, n = re.subn(r'var PILOT_VERSION = "[\d.]+"', f'var PILOT_VERSION = "{pv}"', raw)
        if n != 1:
            raise SystemExit(f"{page} : variable PILOT_VERSION introuvable")
        if new != raw:
            f.write_bytes(new.encode("utf-8"))


def name_files_in_text(pv, iv):
    """Noms de fichiers cités dans le texte des deux pages (« maj-extension-v3.2.bat », « install-linux-v2.4.sh »)."""
    for page in ("installer.html", "mise-a-jour.html"):
        f = ROOT / page
        raw = f.read_bytes().decode("utf-8")
        new = re.sub(r"maj-extension-v[\d.]+\.(bat|command|sh)", rf"maj-extension-v{pv}.\1", raw)
        for key, (fname, ext, _) in INSTALLERS.items():
            stem = fname[: -len(ext) - 1]
            new = re.sub(re.escape(stem) + r"-v[\d.]+\." + ext, f"{stem}-v{iv[key]}.{ext}", new)
        if new != raw:
            f.write_bytes(new.encode("utf-8"))


def main():
    pv = pilot_version()
    name_pilot_links(pv)
    iv = installer_versions()
    name_installer_links(iv)
    name_files_in_text(pv, iv)
    OUT.mkdir(exist_ok=True)
    subprocess.run([sys.executable, "-I", "-X", "utf8", str(ROOT / "tests" / "build_chrome.py")], check=True, stdout=subprocess.DEVNULL)
    ver = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]
    shutil.copyfile(ROOT / "dist" / f"uca-extension-chrome-{ver}.zip", OUT / ZIP)
    subprocess.run([sys.executable, "-I", "-X", "utf8", str(ROOT / "tests" / "build_firefox.py")], check=True, stdout=subprocess.DEVNULL)
    shutil.copyfile(ROOT / "dist" / f"uca-extension-firefox-{ver}.zip", OUT / "uca-extension-firefox.zip")
    subprocess.run([sys.executable, "-I", "-X", "utf8", str(ROOT / "tests" / "build_safari.py")], check=True, stdout=subprocess.DEVNULL)
    shutil.copyfile(ROOT / "dist" / f"uca-extension-safari-{ver}.zip", OUT / "uca-extension-safari.zip")
    CRLF = chr(13) + chr(10)
    bat = CRLF.join((ROOT / "tests" / "maj-extension.bat.src").read_text(encoding="utf-8").splitlines()) + CRLF
    (OUT / "maj-extension.bat").write_bytes(bat.encode("utf-8"))
    sh = chr(10).join((ROOT / "tests" / "maj-extension.sh.src").read_text(encoding="utf-8").splitlines()) + chr(10)   # LF seulement
    for name in ("maj-extension.sh", "maj-extension.command"):
        (OUT / name).write_bytes(sh.encode("utf-8"))
    import zipfile
    with zipfile.ZipFile(OUT / ZIP, "a", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("maj-extension.bat", bat.encode("utf-8"))
        for name in ("maj-extension.sh", "maj-extension.command"):
            zi = zipfile.ZipInfo(name); zi.compress_type = zipfile.ZIP_DEFLATED; zi.external_attr = 0o755 << 16
            zf.writestr(zi, sh.encode("utf-8"))
        zf.writestr("nettoyer-dossier-extension.bat", (OUT / "nettoyer-dossier-extension.bat").read_bytes())
    # Signature du ZIP (mise à jour automatique : l'extension refuse tout paquet non signé par le projet).
    ks = ROOT / "app" / "webview-app" / "keystore" / "keystore.properties"
    sigf = OUT / (ZIP + ".sig")
    if ks.exists():
        j = str(ROOT / "tools" / "SignBundle.java")
        subprocess.run(["java", j, "sign-ext", str(OUT / ZIP), str(sigf), str(ks)], check=True, stdout=subprocess.DEVNULL)
        subprocess.run(["java", j, "verify-ext", str(OUT / ZIP), str(sigf), str(ks)], check=True, stdout=subprocess.DEVNULL)
        ff = OUT / "uca-extension-firefox.zip"   # les pilotes et installateurs refusent tout paquet non signé
        subprocess.run(["java", j, "sign-ext", str(ff), str(OUT / (ff.name + ".sig")), str(ks)], check=True, stdout=subprocess.DEVNULL)
        subprocess.run(["java", j, "verify-ext", str(ff), str(OUT / (ff.name + ".sig")), str(ks)], check=True, stdout=subprocess.DEVNULL)
        sf = OUT / "uca-extension-safari.zip"
        for mode in ("sign-ext", "verify-ext"):
            subprocess.run(["java", j, mode, str(sf), str(OUT / (sf.name + ".sig")), str(ks)], check=True, stdout=subprocess.DEVNULL)
        # Intégrité : empreinte SHA-256 de chaque fichier des deux paquets, signée (core/integrity.js la lit pour repérer une extension
        # modifiée à la main, même si le numéro de version de manifest.json a été changé).
        import hashlib
        def pkg_hashes(zpath):
            out = {}
            with zipfile.ZipFile(zpath) as z:
                for n in z.namelist():
                    if n.endswith("/") or n.startswith("maj-extension") or n == "nettoyer-dossier-extension.bat":
                        continue
                    out[n] = hashlib.sha256(z.read(n)).hexdigest()
            return dict(sorted(out.items()))
        integ = {"version": ver, "issued": int(time.time()), "guard": ["manifest.json", "background.js", "core/integrity.js", "core/updategate.js", "core/selfupdate.js"],
                 "packages": {"chrome": pkg_hashes(ROOT / "dist" / f"uca-extension-chrome-{ver}.zip"), "firefox": pkg_hashes(ROOT / "dist" / f"uca-extension-firefox-{ver}.zip")}}
        for need in integ["guard"]:
            assert need in integ["packages"]["chrome"], f"fichier sentinelle absent du paquet : {need}"
        (OUT / "integrity.json").write_bytes(json.dumps(integ, indent=1, ensure_ascii=False).encode("utf-8"))
        for mode in ("sign-ext", "verify-ext"):
            subprocess.run(["java", j, mode, str(OUT / "integrity.json"), str(OUT / "integrity.json.sig"), str(ks)], check=True, stdout=subprocess.DEVNULL)
        # Pilotes : signés à part (une version périmée ne se remplace que par un fichier portant cette signature).
        for name in ("maj-extension.bat", "maj-extension.sh", "maj-extension.command"):
            for mode in ("sign-pilot", "verify-pilot"):
                subprocess.run(["java", j, mode, str(OUT / name), str(OUT / (name + ".sig")), str(ks)], check=True, stdout=subprocess.DEVNULL)
    else:
        print("ATTENTION : keystore.properties introuvable, ZIP non signé : la mise à jour automatique de l'extension sera refusée.")
    mo = lambda f: f"{f.stat().st_size / 1048576:.1f}".replace(".", ",") + " Mo"
    z, a = OUT / ZIP, ROOT / "EdtUca.apk"
    sizes = {"zip": mo(z), "apk": mo(a), "both": f"{(z.stat().st_size + a.stat().st_size) / 1048576:.1f}".replace(".", ",") + " Mo"}
    for f in (ROOT / "installer.html",):
        t = f.read_text(encoding="utf-8")
        t = re.sub(r'(data-sz="(zip|apk|both)">)[^<]*', lambda m: m.group(1) + sizes[m.group(2)], t)
        f.write_text(t, encoding="utf-8")
    print("ok", ver, (OUT / ZIP).stat().st_size // 1024, "Ko")


if __name__ == "__main__":
    main()
