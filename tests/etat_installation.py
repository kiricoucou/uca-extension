"""Page statut.html, « État de l'installation » : chaque ligne passe au rouge quand on provoque le problème.

Charge la vraie extension ; la page est servie en local. L'accord est donné au clavier dans la fenêtre de l'extension.

Usage : python -I -X utf8 tests/etat_installation.py [dossier_pour_les_captures]
"""
import json
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import ROOT, launch  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp(prefix="uca-captures-"))
IDS = ["version", "integrity", "pilot", "folder", "browser", "sync", "rights"]
JOURNAL = "pilote : 2.7\ndate : 2026-12-02 18:00:00\nsystème : Windows\nrésultat : réussi\nétape : terminé\n"
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"), flush=True)


def main():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(ROOT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}/"
    version = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]
    jf = ROOT / "pilote-journal.txt"
    previous = jf.read_bytes() if jf.exists() else None
    SHOTS.mkdir(parents=True, exist_ok=True)
    errors = []
    try:
        time.sleep(1)
        with sync_playwright() as p:
            ctx, sw, _ = launch(p, viewport={"width": 1200, "height": 1000})
            sw.evaluate("() => chrome.storage.local.remove(['uca_site_detect', 'uca_site_health'])")

            def setup(**kv):
                sw.evaluate("(d) => chrome.storage.local.set(d)", kv)

            def newpage(online=version, size=None, bridge=True):
                pg = ctx.new_page()
                if size:
                    pg.set_viewport_size(size)
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.route("**/manifest.json*", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({"version": online, "name": "UCA"})))
                pg.goto(base + "statut.html"); pg.wait_for_timeout(900)
                pg.evaluate("() => localStorage.clear()")
                return pg

            def rows(pg):
                pg.wait_for_selector("#health .hl li", timeout=15000)
                return pg.evaluate("() => Object.fromEntries([...document.querySelectorAll('#health li')].map(li => [li.dataset.id, { ok: li.classList.contains('good'), text: li.innerText }]))")

            def verify(online=version):
                pg = newpage(online)
                pg.click("#hGo")
                r = rows(pg)
                pg.close()
                return r

            def red(r, ident, word):
                return not r[ident]["ok"] and "Quoi faire" in r[ident]["text"] and word in r[ident]["text"]

            healthy = {"uca_integrity": {"checked": True, "tampered": False, "at": 0, "fullAt": 0}, "uca_pilot_ok": True, "uca_last_sync": int(time.time() * 1000), "uca_session_expired": False}
            jf.write_text(JOURNAL, encoding="utf-8")

            # refus
            pg = newpage(); pg.click("#hGo"); pg.wait_for_timeout(900)
            pg.keyboard.press("Escape"); pg.wait_for_timeout(700)
            check("refus : rien n'est lu, aucune ligne", "refusé" in pg.locator("#health").inner_text() and pg.locator("#health li").count() == 0, pg.locator("#health").inner_text())
            check("refus : rien de mémorisé", sw.evaluate("() => chrome.storage.local.get('uca_site_health').then(d => !d.uca_site_health)"))
            # accord
            pg.click("#hGo"); pg.wait_for_timeout(900)
            setup(**healthy)
            pg.keyboard.press("Tab"); pg.keyboard.press("Enter")
            r = rows(pg)
            check("accord : sept lignes", sorted(r) == sorted(IDS), str(list(r)))
            check("tout est bon : tout est vert", all(v["ok"] for v in r.values()), json.dumps(r, ensure_ascii=False)[:900])
            pg.locator("#health").screenshot(path=str(SHOTS / "etat-tout-vert.png"))
            pg.close()

            setup(**healthy)
            r = verify("99.0.0")
            check("ancienne version : ligne « Version » rouge", red(r, "version", "99.0.0"), r["version"]["text"])

            setup(**dict(healthy, uca_integrity={"checked": True, "tampered": True, "at": 0, "fullAt": 0}))
            r = verify()
            check("fichiers modifiés : ligne « Intégrité » rouge", red(r, "integrity", "réinstalle"), r["integrity"]["text"])

            jf.unlink()
            setup(**healthy)
            sw.evaluate("() => chrome.storage.local.remove('uca_pilot_ok')")
            r = verify()
            check("pilote jamais lancé : ligne « Pilote » rouge", red(r, "pilot", "lance-le"), r["pilot"]["text"])
            check("dossier jamais trouvé : ligne « Dossier » rouge", red(r, "folder", "valide le dossier"), r["folder"]["text"])
            jf.write_text(JOURNAL, encoding="utf-8")

            setup(**dict(healthy, uca_last_sync=int((time.time() - 30 * 86400) * 1000)))
            r = verify()
            check("synchro vieille d'un mois : ligne « Synchronisation » rouge", red(r, "sync", "Synchroniser"), r["sync"]["text"])
            setup(**dict(healthy, uca_session_expired=True))
            r = verify()
            check("session expirée : ligne « Synchronisation » rouge", red(r, "sync", "reconnecte-toi"), r["sync"]["text"])

            setup(**healthy)
            sw.evaluate("() => { globalThis.__contains = chrome.permissions.contains.bind(chrome.permissions); chrome.permissions.contains = (q) => Promise.resolve(!q.origins[0].includes('odin')); }")
            r = verify()
            check("accès à Odin refusé : ligne « Autorisations » rouge, qui nomme le site", red(r, "rights", "odin.iut.uca.fr"), r["rights"]["text"])
            sw.evaluate("() => { chrome.permissions.contains = globalThis.__contains; }")

            # navigateur non pris en charge (téléphone)
            phone = ctx.browser.new_context() if ctx.browser else None
            pg = newpage(size={"width": 390, "height": 844})
            pg.add_init_script("Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1' })")
            pg.reload(); pg.wait_for_timeout(900)
            pg.click("#hGo")
            r = rows(pg)
            check("téléphone : ligne « Navigateur » rouge", red(r, "browser", "ordinateur"), r["browser"]["text"])
            check("téléphone (390 px) : pas de défilement horizontal", pg.evaluate("() => document.documentElement.scrollWidth <= innerWidth"))
            pg.locator("#health").screenshot(path=str(SHOTS / "etat-telephone-rouge.png"))
            if phone:
                phone.close()
            pg.close()
            check("aucune erreur JavaScript", not errors, " | ".join(errors[:3]))
            ctx.close()

            # sans extension : sept lignes, rouges sauf le navigateur
            browser = p.chromium.launch()
            pg = browser.new_page()
            pg.goto(base + "statut.html"); pg.wait_for_timeout(900)
            pg.click("#hGo")
            r = rows(pg)
            check("sans extension : tout est rouge sauf le navigateur", sorted(r) == sorted(IDS) and [k for k, v in r.items() if v["ok"]] == ["browser"], str({k: v["ok"] for k, v in r.items()}))
            browser.close()
    finally:
        server.terminate()
        if previous is None:
            jf.unlink(missing_ok=True)
        else:
            jf.write_bytes(previous)
    print(f"\ncaptures : {SHOTS}")
    print(f"{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if results and all(results) else 1)


if __name__ == "__main__":
    main()
