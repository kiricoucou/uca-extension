"""Tests dédiés au Lot E : pilote sans confirmation avec /id, refus version plus ancienne même avec /force,
lecture version publiée avant d'annoncer, taille annoncée, reprise HTTP Range, place libre, langue FR/EN,
bannière « Mise à jour réussie : x → y » et page « Mon installation » avec feux vert/orange/rouge.

Usage : python -I -X utf8 tests/lot_e.py
"""
import functools
import http.server
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import ROOT, launch  # noqa: E402

PKG = ROOT / "extension" / "uca-extension-chrome.zip"
results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""), flush=True)


def find_bash():
    for c in ("C:/Program Files/Git/bin/bash.exe", "C:/Program Files (x86)/Git/bin/bash.exe"):
        if os.path.exists(c):
            return c
    return shutil.which("bash")


def make_range_server(site_dir: Path, fail_first_zip_at=None):
    state = {"zip_reqs": 0, "ranges": [], "head_reqs": 0}
    raw_zip = (site_dir / "uca-extension-chrome.zip").read_bytes()

    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=str(site_dir), **kw)

        def log_message(self, *a):
            pass

        def do_HEAD(self):
            if self.path.split("?")[0].endswith("uca-extension-chrome.zip"):
                state["head_reqs"] += 1
                self.send_response(200)
                self.send_header("Content-Type", "application/zip")
                self.send_header("Content-Length", str(len(raw_zip)))
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("ETag", '"test-etag-1"')
                self.end_headers()
                return
            super().do_HEAD()

        def do_GET(self):
            clean = self.path.split("?")[0]
            if clean.endswith("uca-extension-chrome.zip"):
                state["zip_reqs"] += 1
                rng = self.headers.get("Range")
                if rng and rng.startswith("bytes="):
                    state["ranges"].append(rng)
                    start = int(rng.split("=")[1].split("-")[0])
                    chunk = raw_zip[start:]
                    self.send_response(206)
                    self.send_header("Content-Type", "application/zip")
                    self.send_header("Content-Range", f"bytes {start}-{len(raw_zip)-1}/{len(raw_zip)}")
                    self.send_header("Content-Length", str(len(chunk)))
                    self.send_header("ETag", '"test-etag-1"')
                    self.end_headers()
                    self.wfile.write(chunk)
                    return
                if fail_first_zip_at and state["zip_reqs"] == 1:
                    cut = fail_first_zip_at
                    self.send_response(200)
                    self.send_header("Content-Type", "application/zip")
                    self.send_header("Content-Length", str(len(raw_zip)))
                    self.send_header("ETag", '"test-etag-1"')
                    self.end_headers()
                    self.wfile.write(raw_zip[:cut])
                    self.wfile.flush()
                    self.connection.close()
                    return
            super().do_GET()

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/", state


def test_windows_pilot():
    if os.name != "nt":
        print("ignoré : tests Windows")
        return
    tmp = Path(tempfile.mkdtemp(prefix="uca-lote-win-"))
    try:
        site = tmp / "site"
        site.mkdir()
        for fn in ("uca-extension-chrome.zip", "uca-extension-chrome.zip.sig", "maj-extension.bat", "maj-extension.bat.sig"):
            shutil.copy2(ROOT / "extension" / fn, site / fn)
        pkg_ver = json.loads(zipfile.ZipFile(PKG).read("manifest.json"))["version"]
        (site / "manifest.json").write_text(json.dumps({"version": pkg_ver, "name": "Emploi du temps UCA"}), encoding="utf-8")

        raw_len = (site / "uca-extension-chrome.zip").stat().st_size
        srv, base, st = make_range_server(site, fail_first_zip_at=raw_len // 2)
        try:
            src = (ROOT / "tests" / "maj-extension.bat.src").read_text(encoding="utf-8")
            src = src.replace("https://kiricoucou.github.io/uca-extension/extension/uca-extension", base + "uca-extension")
            bat = tmp / "maj.bat"
            bat.write_bytes(("\r\n".join(src.splitlines()) + "\r\n").encode("utf-8"))

            appdata = tmp / "appdata"
            ext = tmp / "ext_by_id"
            ext.mkdir()
            m = json.loads(zipfile.ZipFile(PKG).read("manifest.json"))
            m["version"] = "1.0.0"
            (ext / "manifest.json").write_text(json.dumps(m), encoding="utf-8")
            ident = "abcdefghijklmnopabcdefghijklmnop"
            pref_dir = appdata / "Google" / "Chrome" / "User Data" / "Default"
            pref_dir.mkdir(parents=True)
            (pref_dir / "Secure Preferences").write_text(json.dumps({
                "extensions": {"settings": {ident: {"path": str(ext), "location": 4}}}
            }), encoding="utf-8")

            env_base = dict(
                os.environ,
                MYUCA_NOPAUSE="1",
                MYUCA_NOINSTALL="1",
                MYUCA_NOLAUNCH="1",
                MYUCA_URL_MANIFEST=base + "manifest.json",
                MYUCA_PILOT_URL=base + "maj-extension.bat",
                LOCALAPPDATA=str(appdata),
                APPDATA=str(tmp / "roaming"),
            )

            # 1. Free space blocked (computed from package size)
            r_disk = subprocess.run(["cmd", "/c", str(bat), "/browser", "chrome", "/id", ident],
                                    env={**env_base, "MYUCA_FAKE_FREE_BYTES": "1000"},
                                    capture_output=True, stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", timeout=120)
            check("Windows : espace disque insuffisant bloqué avant copie",
                  r_disk.returncode != 0 and "Espace disque insuffisant" in (r_disk.stdout + r_disk.stderr),
                  (r_disk.stdout + r_disk.stderr)[-300:])

            # 2. Download interrupted mid-stream -> .part kept -> second run resumes via HTTP Range!
            # Also tests /id bypasses confirmation even without MYUCA_AUTO / /yes (launched via /terminal like launcher)
            env_gui_id = {k: v for k, v in env_base.items() if k != "MYUCA_NOPAUSE"}
            env_gui_id["MYUCA_AUTO"] = "1"
            r1 = subprocess.run(["cmd", "/c", str(bat), "/browser", "chrome", "/id", ident],
                                env=env_base, capture_output=True, stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", timeout=120)
            part = appdata / "MyUCA" / "cache" / "ch.zip.part"
            check("Windows : téléchargement coupé -> fichier .part conservé et taille/version publiée lues",
                  r1.returncode != 0 and part.exists() and part.stat().st_size == raw_len // 2
                  and ("Version publiee lue : " + pkg_ver) in r1.stdout
                  and "Taille du paquet :" in r1.stdout,
                  f"rc={r1.returncode} part={part.exists() and part.stat().st_size} out={r1.stdout[-400:]!r}")

            r2 = subprocess.run(["cmd", "/c", str(bat), "/browser", "chrome", "/id", ident],
                                env=env_base, capture_output=True, stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", timeout=120)
            got_ver = json.loads((ext / "manifest.json").read_text(encoding="utf-8"))["version"]
            check("Windows : 2e lancement reprend avec HTTP Range et met à jour sans confirmation",
                  r2.returncode == 0 and got_ver == pkg_ver and len(st["ranges"]) >= 1 and "Reprise du telechargement" in r2.stdout,
                  f"rc={r2.returncode} ver={got_ver} ranges={st['ranges']} out={r2.stdout[-400:]!r}")

            # 3. Older published/package version MUST be refused even with /force
            newer_m = json.loads((ext / "manifest.json").read_text(encoding="utf-8"))
            newer_m["version"] = "99.0.0"
            (ext / "manifest.json").write_text(json.dumps(newer_m), encoding="utf-8")
            r_down = subprocess.run(["cmd", "/c", str(bat), "/force", "/browser", "chrome", "/id", ident],
                                    env=env_base, capture_output=True, stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", timeout=120)
            still_ver = json.loads((ext / "manifest.json").read_text(encoding="utf-8"))["version"]
            check("Windows : version plus ancienne refusée même avec /force",
                  r_down.returncode != 0 and still_ver == "99.0.0" and "Refusee" in r_down.stdout,
                  f"rc={r_down.returncode} ver={still_ver} out={r_down.stdout[-300:]!r}")

            # 4. English language when system/MYUCA_LANG is not French
            r_en = subprocess.run(["cmd", "/c", str(bat), "/force", "/browser", "chrome", "/id", ident],
                                  env={**env_base, "MYUCA_LANG": "en"},
                                  capture_output=True, stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", timeout=120)
            check("Windows : langue anglaise quand MYUCA_LANG=en (même sur refus)",
                  r_en.returncode != 0 and "Refused: published version" in r_en.stdout and "Published version read:" in r_en.stdout,
                  r_en.stdout[-400:])

            # 5. Installer English output check
            inst_bat = ROOT / "extension" / "installer-windows.bat"
            s = inst_bat.read_bytes().decode("utf-8").replace("\r\n", "\n")
            ps = tmp / "inst_en.ps1"
            ps.write_bytes(b"\xef\xbb\xbf" + s[s.index("\n#PS-START"):].encode("utf-8"))
            # Use local dir serving ROOT as base
            site_root = ROOT
            s2 = socket.socket(); s2.bind(("127.0.0.1", 0)); p2 = s2.getsockname()[1]; s2.close()
            srv2 = subprocess.Popen([sys.executable, "-m", "http.server", str(p2), "--bind", "127.0.0.1", "--directory", str(site_root)],
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                time.sleep(1.0)
                env_inst = dict(os.environ, MYUCA_URL=f"http://127.0.0.1:{p2}", MYUCA_AUTO="1", MYUCA_NOLAUNCH="1",
                                MYUCA_INSTALL=str(tmp / "inst_out"), MYUCA_DL=str(tmp / "dl_out"),
                                MYUCA_BROWSERS="chrome", MYUCA_CFGDIR=str(tmp / "cfg_out"), MYUCA_LANG="en")
                ri = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-File", str(ps)],
                                    env=env_inst, capture_output=True, text=True, timeout=180)
                check("Windows installateur : langue anglaise + taille annoncée + AUTO OK",
                      ri.returncode == 0 and "AUTO OK" in ri.stdout and "Package size:" in ri.stdout and "Extension folder:" in ri.stdout,
                      (ri.stdout + ri.stderr)[-400:])
            finally:
                srv2.terminate()
        finally:
            srv.shutdown()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_sh_pilot():
    bash = find_bash()
    if not bash:
        print("ignoré : bash introuvable")
        return
    tmp = Path(tempfile.mkdtemp(prefix="uca-lote-sh-"))
    try:
        sh = tmp / "maj-extension.sh"
        sh.write_bytes((ROOT / "tests" / "maj-extension.sh.src").read_bytes().replace(b"\r", b""))
        ext = tmp / "ext_sh"
        ext.mkdir()
        m = json.loads(zipfile.ZipFile(PKG).read("manifest.json"))
        m["version"] = "99.0.0"
        (ext / "manifest.json").write_text(json.dumps(m), encoding="utf-8")
        home = tmp / "home"; home.mkdir()
        env = dict(os.environ, HOME=home.as_posix(), UCA_NOINSTALL="1", UCA_YES="1",
                   UCA_URL_CHROME=PKG.as_uri(), UCA_PILOT_URL=(ROOT / "extension" / "maj-extension.sh").as_uri())

        # Older version refused even with --force
        r_down = subprocess.run([bash, sh.as_posix(), "--force", ext.as_posix()], env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
        still = json.loads((ext / "manifest.json").read_text(encoding="utf-8"))["version"]
        check("Bash pilote : version plus ancienne refusée même avec --force",
              r_down.returncode != 0 and still == "99.0.0" and "Refusée" in (r_down.stdout + r_down.stderr),
              (r_down.stdout + r_down.stderr)[-300:])

        # English mode when UCA_LANG=en
        r_en = subprocess.run([bash, sh.as_posix(), "--force", ext.as_posix()], env={**env, "UCA_LANG": "en"},
                              capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
        check("Bash pilote : anglais quand langue != fr",
              r_en.returncode != 0 and "Refused:" in (r_en.stdout + r_en.stderr) and "Package size:" in (r_en.stdout + r_en.stderr),
              (r_en.stdout + r_en.stderr)[-300:])

        # Disk space check when UCA_FAKE_FREE_BYTES is tiny
        m["version"] = "1.0.0"
        (ext / "manifest.json").write_text(json.dumps(m), encoding="utf-8")
        r_disk = subprocess.run([bash, sh.as_posix(), ext.as_posix()], env={**env, "UCA_FAKE_FREE_BYTES": "1000", "UCA_LANG": "en"},
                                capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)
        check("Bash pilote : espace disque insuffisant refusé",
              r_disk.returncode != 0 and "Not enough free disk space" in (r_disk.stdout + r_disk.stderr),
              (r_disk.stdout + r_disk.stderr)[-300:])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def test_extension_pages():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1200, "height": 900})
        errors = []
        try:
            # 1. Post-update banner "Mise à jour réussie : x → y" on agenda & settings
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(str(e)))
            # Fermer les onglets ouverts par onInstalled pour éviter qu'ils ne consomment uca_just_updated avant notre page
            page.wait_for_timeout(1200)
            for other in list(ctx.pages):
                if other != page:
                    other.close()
            cur = sw.evaluate("() => chrome.runtime.getManifest().version")
            sw.evaluate("async (v) => { await chrome.storage.local.set({ uca_just_updated: { from: '1.48.0', to: v, at: Date.now() } }); }", cur)
            page.goto(f"{base}/designs/studio/agenda.html")
            page.wait_for_selector("#ucaUpdatedBanner", timeout=10000)
            banner_txt = page.inner_text("#ucaUpdatedBanner")
            check("Agenda : bannière « Mise à jour réussie : 1.48.0 → version » affichée après rechargement",
                  f"Mise à jour réussie : 1.48.0 → {cur}" in banner_txt, banner_txt)
            cleared = sw.evaluate("() => chrome.storage.local.get('uca_just_updated').then(d => !d.uca_just_updated)")
            check("Agenda : uca_just_updated effacé après affichage", cleared)

            # 2. Settings link + Mon installation page with green/orange/red lights reusing UCA_HEALTH
            page.goto(f"{base}/settings.html")
            page.wait_for_timeout(800)
            check("Paramètres : lien « Mon installation » présent", page.locator("#openMyInstallLink").count() == 1)
            page.click("#openMyInstallLink")
            page.wait_for_selector("#miList li[data-id]", timeout=8000)
            check("Mon installation : 7 lignes d'état affichées", page.locator("#miList li[data-id]").count() == 7)

            # Healthy -> green
            sw.evaluate("() => chrome.storage.local.set({ uca_integrity: { checked: true, tampered: false }, uca_pilot_ok: true, uca_last_sync: new Date().toISOString(), uca_session_expired: false, uca_latest_version: chrome.runtime.getManifest().version })")
            page.click("#miRefreshBtn")
            page.wait_for_timeout(800)
            ov = page.inner_text("#miOverallText")
            levels = page.evaluate("() => [...document.querySelectorAll('#miList li')].map(el => [el.dataset.id, el.dataset.level])")
            lv_map = dict(levels)
            check("Mon installation : feu vert quand tout est sain (version, integrity, sync, rights)",
                  lv_map.get("version") == "green" and lv_map.get("integrity") == "green" and lv_map.get("sync") == "green" and lv_map.get("rights") == "green",
                  str(lv_map))

            # Old sync & skipped integrity -> orange
            old_iso = "2025-01-01T10:00:00.000Z"
            sw.evaluate("(d) => chrome.storage.local.set(d)", {
                "uca_integrity": {"checked": False, "skipped": True, "tampered": False},
                "uca_last_sync": old_iso,
                "uca_latest_version": "",
            })
            page.click("#miRefreshBtn")
            page.wait_for_timeout(800)
            lv_map2 = dict(page.evaluate("() => [...document.querySelectorAll('#miList li')].map(el => [el.dataset.id, el.dataset.level])"))
            check("Mon installation : feu orange quand intégrité ignorée / synchro ancienne / hors ligne",
                  lv_map2.get("integrity") == "orange" and lv_map2.get("sync") == "orange" and lv_map2.get("version") == "orange",
                  str(lv_map2))

            # Modified integrity & outdated -> red
            sw.evaluate("(d) => chrome.storage.local.set(d)", {
                "uca_integrity": {"checked": True, "tampered": True},
                "uca_latest_version": "99.0.0",
                "uca_session_expired": True,
            })
            page.click("#miRefreshBtn")
            page.wait_for_timeout(800)
            lv_map3 = dict(page.evaluate("() => [...document.querySelectorAll('#miList li')].map(el => [el.dataset.id, el.dataset.level])"))
            check("Mon installation : feu rouge quand fichiers modifiés / version obsolète / session expirée",
                  lv_map3.get("integrity") == "red" and lv_map3.get("version") == "red" and lv_map3.get("sync") == "red"
                  and "lv-red" in page.locator("#miOverall").get_attribute("class"),
                  str(lv_map3))

            check("Mon installation : aucune erreur JavaScript", not errors, "; ".join(errors)[:200])
        finally:
            ctx.close()


def main():
    test_windows_pilot()
    test_sh_pilot()
    test_extension_pages()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
