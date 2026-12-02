"""Installateurs Windows de l'application de bureau (.exe NSIS et .msi WiX) : installation silencieuse dans un dossier temporaire,
lancement de l'application installée (données isolées), désinstallation, et contrôle du contenu et des propriétés du .msi
sans l'installer (extraction administrative).

Prérequis : `cargo tauri build` (application-native/commun/build_release.ps1) a produit les deux installateurs.
Usage : python -I -X utf8 tests/native_installers.py
"""
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BUNDLE = ROOT / "application-native" / "commun" / "src-tauri" / "target" / "release" / "bundle"
BUILT_EXE = ROOT / "application-native" / "commun" / "src-tauri" / "target" / "release" / "edtuca-desktop.exe"
PORT = 9336
results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def run(cmd, timeout=240, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, **kw)


def msi_properties(msi):
    ps = ("[Console]::OutputEncoding = [Text.Encoding]::UTF8; $i = New-Object -ComObject WindowsInstaller.Installer; $db = $i.GetType().InvokeMember('OpenDatabase','InvokeMethod',$null,$i,@('" + str(msi) + "',0));"
          "foreach ($p in 'ProductName','ProductVersion','Manufacturer','ALLUSERS','ProductLanguage'){"
          "$v = $db.OpenView(\"SELECT Value FROM Property WHERE Property='$p'\"); $v.Execute(); $r = $v.Fetch();"
          "if ($r) { \"$p=\" + $r.StringData(1) } }")
    out = run(["powershell", "-NoProfile", "-Command", ps]).stdout
    return dict(line.split("=", 1) for line in out.splitlines() if "=" in line)


def main():
    nsis = sorted((BUNDLE / "nsis").glob("*-setup.exe"), key=lambda p: p.stat().st_mtime)
    msi = sorted((BUNDLE / "msi").glob("*.msi"), key=lambda p: p.stat().st_mtime)
    check("les deux installateurs existent (.exe NSIS et .msi)", nsis and msi, f"{BUNDLE}")
    if not (nsis and msi):
        return
    setup, msi_file = nsis[-1], msi[-1]
    print("  ", setup.name, setup.stat().st_size // 1024, "Ko ;", msi_file.name, msi_file.stat().st_size // 1024, "Ko")
    check("l'exécutable de l'installateur est plus récent que le dernier build de l'application", setup.stat().st_mtime >= BUILT_EXE.stat().st_mtime - 600)

    home = Path(tempfile.mkdtemp(prefix="uca-inst-"))

    # ---------------- NSIS : installation silencieuse dans un dossier temporaire ----------------
    target = home / "installe"
    r = run([str(setup), "/S", f"/D={target}"], timeout=300)
    time.sleep(3)
    exe = target / "edtuca-desktop.exe"
    check("NSIS : installation silencieuse réussie (code 0)", r.returncode == 0, f"{r.returncode} {r.stderr[:200]}")
    check("NSIS : l'application et son désinstallateur sont installés", exe.exists() and (target / "uninstall.exe").exists(), str(list(target.glob('*'))[:6]) if target.exists() else "dossier absent")
    if exe.exists():
        check("NSIS : l'exécutable installé est celui qui a été compilé", exe.stat().st_size == BUILT_EXE.stat().st_size)
        data = home / "data"; data.mkdir()
        env = dict(os.environ, UCA_DESKTOP_DATA_DIR=str(data), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f"--remote-debugging-port={PORT}")
        proc = subprocess.Popen([str(exe)], env=env)
        try:
            with sync_playwright() as p:
                br = None
                for _ in range(60):
                    try:
                        br = p.chromium.connect_over_cdp(f"http://127.0.0.1:{PORT}"); break
                    except Exception:
                        time.sleep(0.5)
                page = None
                for _ in range(40):
                    for c in br.contexts if br else []:
                        for w in c.pages:
                            if "tauri.localhost" in w.url:
                                page = w
                    if page:
                        break
                    time.sleep(0.5)
                check("NSIS : l'application installée démarre et affiche son accueil", page is not None and ("bienvenue" in page.url or "shell" in page.url), page.url if page else "aucune fenêtre")
                if page:
                    page.wait_for_timeout(1500)
                    check("NSIS : l'application installée a le pont natif de bureau", page.evaluate("() => !!(window.AndroidUCA && window.AndroidUCA.desktop)"))
        finally:
            proc.terminate()
            time.sleep(2)
        # désinstallation silencieuse
        r = run([str(target / "uninstall.exe"), "/S", f"_?={target}"], timeout=120)
        time.sleep(3)
        # avec _?= le désinstallateur ne s'efface pas lui-même : on le retire pour vérifier le reste
        left = [p.name for p in target.glob("*")] if target.exists() else []
        check("NSIS : la désinstallation retire l'application", not (target / "edtuca-desktop.exe").exists(), str(left))
        try:
            for f in target.glob("*"):
                f.unlink()
            target.rmdir()
        except Exception:
            pass

    # ---------------- MSI : propriétés et contenu, sans installer ----------------
    props = msi_properties(msi_file)
    check("MSI : produit « Emploi du temps UCA », version 1.0.0, langue française", props.get("ProductName") == "Emploi du temps UCA" and props.get("ProductVersion") == "1.0.0" and props.get("ProductLanguage") == "1036", str(props))
    check("MSI : éditeur renseigné", "Projet étudiant" in props.get("Manufacturer", ""), str(props))
    admin = home / "msi"
    r = run(["msiexec", "/a", str(msi_file), "/qn", f"TARGETDIR={admin}"], timeout=240)
    time.sleep(2)
    found = list(admin.rglob("edtuca-desktop.exe")) if admin.exists() else []
    check("MSI : l'extraction administrative contient l'exécutable", bool(found), f"code {r.returncode} ; {r.stderr[:160]}")
    if found:
        check("MSI : l'exécutable du .msi est celui qui a été compilé", found[0].stat().st_size == BUILT_EXE.stat().st_size)

    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
