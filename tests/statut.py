"""Page statut.html : détection de la version par l'extension (avec autorisation de l'utilisateur), puis mise à jour directe
depuis la page, ou redirection vers le fichier .bat / .command / .sh si l'utilisateur refuse.

Charge la vraie extension (harness) ; la fenêtre d'autorisation de l'extension est dans une racine fermée : on y répond au
clavier (Échap = Refuser, Tab puis Entrée = Autoriser), des touches vraies, comme un utilisateur.
Le dossier de l'extension est simulé par le dossier privé du navigateur (OPFS) ; le ZIP et sa signature sont servis depuis le dépôt.

Usage : python -I -X utf8 tests/statut.py
"""
import json
import socket
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import ROOT, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


def main():
    port = free_port()
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(ROOT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}/"
    local = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]
    errors = []
    zip_bytes = (ROOT / "extension" / "uca-extension-chrome.zip").read_bytes()
    sig_text = (ROOT / "extension" / "uca-extension-chrome.zip.sig").read_text(encoding="utf-8")
    try:
        time.sleep(1)
        with sync_playwright() as p:
            ctx, sw, ext_url = launch(p)
            sw.evaluate("() => chrome.storage.local.remove('uca_site_detect')")

            def newpage(online="9.99.0"):
                pg = ctx.new_page()
                pg.on("pageerror", lambda e: errors.append(str(e)))
                if online:
                    pg.route("**/manifest.json*", lambda r: r.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps({"version": online, "name": "UCA"})))
                pg.goto(base + "statut.html"); pg.wait_for_timeout(700)
                return pg

            def state(pg):
                return pg.locator("#main").inner_text()

            # 1) départ : rien n'est lu sans le bouton
            pg = newpage()
            check("version en ligne affichée", pg.locator("#vOnline").inner_text() == "9.99.0", pg.locator("#vOnline").inner_text())
            check("détection désactivée au départ, bouton « Activer la détection »", pg.locator("#go").inner_text() == "Activer la détection" and pg.locator("#vLocal").inner_text() == "—")
            check("aucune autorisation mémorisée par l'extension avant le clic", sw.evaluate("() => new Promise(r => chrome.storage.local.get('uca_site_detect', d => r(d.uca_site_detect === true)))") is False)

            # 2) refus de la détection
            pg.click("#go"); pg.wait_for_timeout(800)
            check("la fenêtre de l'extension est en attente (message « une fenêtre s'ouvre »)", "ton extension" in state(pg))
            pg.keyboard.press("Escape"); pg.wait_for_timeout(700)
            check("refus : « Détection refusée », version non lue", "Détection refusée" in state(pg) and pg.locator("#vLocal").inner_text() == "—", state(pg)[:80])
            check("refus : rien de mémorisé", sw.evaluate("() => new Promise(r => chrome.storage.local.get('uca_site_detect', d => r(d.uca_site_detect === true)))") is False)

            # 3) un clic simulé par la page ne vaut pas autorisation (clic non « trusted »)
            pg.click("#go"); pg.wait_for_timeout(800)
            pg.evaluate("() => { /* la racine est fermée : la page ne peut même pas atteindre les boutons */ document.body.click(); }")
            pg.wait_for_timeout(300)
            check("la page ne peut pas valider à la place de l'utilisateur", sw.evaluate("() => new Promise(r => chrome.storage.local.get('uca_site_detect', d => r(d.uca_site_detect === true)))") is False)

            # 4) autorisation de la détection : Tab (vers « Autoriser ») puis Entrée
            pg.keyboard.press("Tab"); pg.keyboard.press("Enter"); pg.wait_for_timeout(900)
            check("autorisé : la version installée s'affiche", pg.locator("#vLocal").inner_text() == local, pg.locator("#vLocal").inner_text())
            check("version plus ancienne que celle en ligne : « Mise à jour disponible »", "Mise à jour disponible" in state(pg) and "Mettre à jour" in state(pg), state(pg)[:100])
            check("l'autorisation de détection est mémorisée par l'extension", sw.evaluate("() => new Promise(r => chrome.storage.local.get('uca_site_detect', d => r(d.uca_site_detect === true)))") is True)
            check("le bouton de désactivation apparaît", pg.locator("#revokeWrap").is_visible())

            # 5) le site ne demande jamais l'accès au dossier de l'extension : « Mettre à jour » mène au fichier signé du système
            pg.click("#upd"); pg.wait_for_timeout(500)
            check("aucune demande d'accès au dossier de l'extension", not pg.evaluate("() => document.getElementById('ask').open"))
            check("message « Direction le fichier de mise à jour »", "Direction le fichier de mise à jour" in state(pg), state(pg)[:100])
            pg.wait_for_url("**/mise-a-jour.html#*", timeout=6000); pg.wait_for_timeout(1500)
            check("amené au pilote plus bas sur la page, onglet de son système", pg.evaluate("() => Math.abs(document.getElementById('pilote').getBoundingClientRect().top) < 320") and (pg.url.endswith("mise-a-jour.html#windows") or "mise-a-jour.html#" in pg.url), pg.url)
            pg.close()

            # 6) la détection mémorisée : à la réouverture, version lue sans nouvelle fenêtre
            pg = newpage()
            check("réouverture : détection automatique sans nouvelle question", pg.locator("#vLocal").inner_text() == local, pg.locator("#vLocal").inner_text())

            # 7) sécurité : le site n'écrit plus jamais dans le dossier de l'extension (plus de mise à jour directe depuis la page)
            pg.close()
            statut_src = (ROOT / "mise-a-jour.html").read_text(encoding="utf-8")
            check("la page ne demande plus de dossier (showDirectoryPicker) et n'écrit aucun fichier (createWritable)", "showDirectoryPicker" not in statut_src and "createWritable" not in statut_src)
            check("canWrite est fixé à false : « Mettre à jour » mène toujours au fichier signé", "var canWrite = false" in statut_src)
            check("le site efface son ancienne base de mise à jour (uca_selfupdate)", 'deleteDatabase("uca_selfupdate")' in statut_src)
            ctx.close()
    finally:
        server.terminate()
    check("aucune erreur JavaScript de la page", not errors, " | ".join(errors[:3]))
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
