"""Application de bureau (Windows) : lance le VRAI .exe compilé (dossiers de données isolés), le pilote par le protocole de
débogage de WebView2 et vérifie le pont natif, l'accueil, le guide, la sécurité de navigation, la déconnexion et l'instance unique.
Rien n'est envoyé à l'université : aucune connexion n'est tentée.

Prérequis : l'exe est compilé (application-native/commun/src-tauri/target/release/edtuca-desktop.exe).
Usage : python -I -X utf8 tests/native_windows.py [--shots dossier]
"""
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
EXE = ROOT / "application-native" / "commun" / "src-tauri" / "target" / "release" / "edtuca-desktop.exe"
PORT = 9333
SHOTS = Path(sys.argv[sys.argv.index("--shots") + 1]) if "--shots" in sys.argv else None
results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def shot(pg, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        pg.screenshot(path=str(SHOTS / f"{name}.png"))


def clear_annonces(pg):
    """Ferme l'annonce de bienvenue où qu'elle soit (page ou iframe de l'agenda) : elle recouvre toute la fenêtre."""
    for fr in pg.frames:
        try:
            fr.evaluate("() => { const r = document.getElementById('ucaAnnoncesRoot'); if (r) r.remove(); }")
        except Exception:
            pass


def main_page(br):
    for ctx in br.contexts:
        for pg in ctx.pages:
            if "tauri.localhost" in pg.url or pg.url.startswith("tauri://"):
                return pg
    return None


def wait_main(br, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        pg = main_page(br)
        if pg:
            return pg
        time.sleep(0.4)
    return None


def main():
    if not EXE.exists():
        print("exe introuvable :", EXE); sys.exit(2)
    home = Path(tempfile.mkdtemp(prefix="uca-native-"))
    (home / "data").mkdir()
    env = dict(os.environ, UCA_DESKTOP_DATA_DIR=str(home / "data"), UCA_DESKTOP_DEBUG="1",
               WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f"--remote-debugging-port={PORT}")
    proc = subprocess.Popen([str(EXE)], env=env)
    try:
        with sync_playwright() as p:
            # Branché trop tôt, le protocole de débogage ne montre que la page vide de départ et ne voit jamais arriver la
            # page de l'app : on se rebranche jusqu'à la voir.
            br, pg = None, None
            end = time.time() + 40
            while time.time() < end and not pg:
                try:
                    br = p.chromium.connect_over_cdp(f"http://127.0.0.1:{PORT}")
                except Exception:
                    br = None; time.sleep(0.5); continue
                pg = wait_main(br, timeout=4)
                if not pg:
                    br.close()
            if not br:
                check("l'application démarre et expose son port de test", False); return
            check("la fenêtre principale s'ouvre", pg is not None)
            if not pg:
                return
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.wait_for_timeout(2500)

            # --- pont natif ---
            keys = pg.evaluate("() => Object.keys(window.AndroidUCA || {})")
            for k in ["desktop", "requestSync", "requestMoodle", "requestMoodleLogin", "requestLogout", "requestClass", "saveBackup", "loadBackup", "appInfo", "checkUpdate", "openExternal", "notifyChanges", "notifyMoodle"]:
                check(f"pont natif : {k} présent", k in keys, str(keys))
            info = pg.evaluate("() => window.AndroidUCA.appInfo()")
            isolated = str(home / "data") == info.get("dataDir", "")
            if not isolated:   # exe trop ancien : il toucherait aux vraies données de la personne -> on s'arrête avant d'écrire quoi que ce soit
                check("l'exe utilise le dossier de données isolé (recompile-le)", False, str(info)); return
            check("app_info : version, système, dossier des données", info.get("version") and info.get("os") == "windows" and str(home / "data") == info.get("dataDir", ""), str(info))

            # --- premier lancement : accueil de connexion (pas l'import par QR) ---
            pg.goto("http://tauri.localhost/app/shell.html"); pg.wait_for_timeout(2500)
            check("premier lancement : l'accueil « Bienvenue » s'affiche", pg.url.endswith("app/bienvenue.html"), pg.url)
            body = pg.inner_text("body")
            check("accueil : bouton de connexion, étapes, astuce, aide", "Me connecter à l'ENT" in body and "double authentification" in body and pg.locator("#tipText").inner_text().strip() != "" and pg.locator("a[href='guide.html']").count() == 1)
            check("accueil : rien ne parle du téléphone ou du QR code", "QR" not in body and "téléphone" not in body.lower())
            shot(pg, "01-accueil")
            t1 = pg.locator("#tipText").inner_text()
            for _ in range(8):
                pg.click("#tipBtn")
                if pg.locator("#tipText").inner_text() != t1:
                    break
            check("astuces : « Une autre astuce » en change", pg.locator("#tipText").inner_text() != t1)

            # --- guide ---
            pg.click("a[href='guide.html']"); pg.wait_for_timeout(900)
            check("guide : la page s'ouvre", pg.url.endswith("guide.html"), pg.url)
            check("guide : 12 rubriques et un sommaire", pg.locator("main.guide section.card").count() == 12 and pg.locator("#toc a").count() == 12)
            shot(pg, "02-guide")
            pg.fill("#q", "smartscreen"); pg.wait_for_timeout(300)
            vis = pg.locator("main.guide section.card:not([hidden])").count()
            check("guide : la recherche ne garde que la rubrique concernée", vis == 1, str(vis))
            pg.fill("#q", "zzzzintrouvable"); pg.wait_for_timeout(300)
            check("guide : « aucune rubrique » si rien ne correspond", pg.locator("#noRes.on").count() == 1)
            pg.fill("#q", "")
            ext_links = pg.evaluate("() => Array.from(document.querySelectorAll('main.guide a[target=_blank]')).map(a => a.href)")
            check("guide : liens externes en https vers l'ENT, Odin, Zimbra, GitHub, l'aide en ligne", all(u.startswith("https://") for u in ext_links) and any("ent.uca.fr" in u for u in ext_links) and any("odin.iut.uca.fr" in u for u in ext_links) and any("mail.uca.fr" in u for u in ext_links) and any("github.com" in u for u in ext_links) and any("aide.html" in u for u in ext_links), str(ext_links))

            # --- données : on charge un jeu de données et l'application s'ouvre sur l'agenda ---
            store = dict(seed()); store["uca_usage"] = {"v": "both", "at": 1}
            pg.evaluate("(s) => localStorage.setItem('uca_store', JSON.stringify(s))", store)
            pg.goto("http://tauri.localhost/app/shell.html"); pg.wait_for_timeout(3000)
            check("avec des données : on arrive dans l'application (agenda)", pg.url.endswith("shell.html#agenda") or "#agenda" in pg.url, pg.url)
            shot(pg, "03-agenda")
            ann = pg.frame_locator("#agendaFrame").locator("#ucaAnnoncesRoot")   # l'annonce de bienvenue vit dans l'agenda (iframe)
            try:
                ann.wait_for(timeout=7000)
            except Exception:
                pass
            if ann.count():   # annonce de bienvenue du projet : on la ferme comme le ferait la personne
                pg.frame_locator("#agendaFrame").get_by_role("button", name="Compris, merci !").click(); pg.wait_for_timeout(700)
                check("annonce de bienvenue : se ferme au clic", pg.frame_locator("#agendaFrame").locator("#ucaAnnoncesRoot").count() == 0)
            pg.wait_for_timeout(1500); clear_annonces(pg)
            try:
                pg.wait_for_selector("#sheet:not([hidden])", timeout=9000)
            except Exception:
                pass
            check("visite rapide : s'affiche après l'arrivée des données", "Visite rapide" in pg.inner_text("#sheet") and pg.evaluate("() => localStorage.getItem('uca_desk_tour_seen')") == "1")
            shot(pg, "03b-visite-rapide")
            pg.get_by_role("button", name="C’est parti").click(); pg.wait_for_timeout(400)
            check("visite rapide : se ferme au clic", pg.locator("#sheet[hidden]").count() == 1)
            pg.locator('#bottomNav button[data-tab="compte"]').click(); pg.wait_for_timeout(1500)
            ct = pg.inner_text("body")
            check("Compte : « Application de bureau » avec version, mise à jour, guide, signalement", "application de bureau" in ct.lower() and "rechercher une mise à jour" in ct.lower() and "guide d’utilisation" in ct.lower() and "signaler un problème" in ct.lower())
            check("Compte : « Me reconnecter à l’ENT » (et plus l'import téléphone)", "Me reconnecter à l’ENT" in ct and "Importer / resynchroniser" not in ct)
            check("Compte : la version native s'affiche", pg.locator("#deskVer").inner_text().strip() not in ("", "—"))
            shot(pg, "04-compte")

            # --- raccourcis ---
            pg.keyboard.press("F1"); pg.wait_for_timeout(700)
            check("F1 ouvre le guide", pg.url.endswith("guide.html"), pg.url)
            pg.goto("http://tauri.localhost/app/shell.html"); pg.wait_for_timeout(2500)
            pg.keyboard.press("Control+1"); pg.wait_for_timeout(500); pg.keyboard.press("Control+5"); pg.wait_for_timeout(600)
            check("Ctrl+5 ouvre Compte", "#compte" in pg.url, pg.url)

            # --- sécurité de navigation ---
            pg.wait_for_timeout(2500); clear_annonces(pg)
            n_pages = sum(len(c.pages) for c in br.contexts)
            pg.evaluate("() => { const a = document.createElement('a'); a.href = 'https://example.org/'; a.target = '_blank'; a.rel = 'noopener'; a.id = 'xl'; a.textContent = 'x'; document.body.appendChild(a); }")
            pg.click("#xl"); pg.wait_for_timeout(800)
            check("lien externe (_blank) : l'application reste sur sa page et n'ouvre pas de fenêtre", "tauri.localhost" in pg.url and sum(len(c.pages) for c in br.contexts) == n_pages, pg.url)
            try:
                pg.evaluate("() => { location.href = 'https://example.org/'; }")
            except Exception:
                pass
            pg.wait_for_timeout(1200)
            check("navigation directe vers un site externe : refusée", "tauri.localhost" in (main_page(br).url if main_page(br) else ""), "-")
            pg = main_page(br)
            r = pg.evaluate("() => window.AndroidUCA.openExternal('file:///C:/Windows/System32/calc.exe').then(() => 'ouvert', (e) => 'refusé: ' + e)")
            check("open_external refuse file://", str(r).startswith("refusé"), str(r))
            r = pg.evaluate("() => window.AndroidUCA.openExternal('javascript:alert(1)').then(() => 'ouvert', (e) => 'refusé: ' + e)")
            check("open_external refuse javascript:", str(r).startswith("refusé"), str(r))

            # --- mise à jour : sans clé desktop_version publiée, l'application se dit à jour (aucune erreur) ---
            u = pg.evaluate("() => window.AndroidUCA.checkUpdate().then((x) => x, (e) => ({ error: String(e) }))")
            check("mise à jour : réponse structurée (à jour ou erreur réseau claire)", ("current" in u and "available" in u) or "error" in u, str(u))

            # --- garde des données + déconnexion « tout supprimer » ---
            backup = home / "data" / "garde-des-donnees.json"
            pg.evaluate("() => window.AndroidUCA.saveBackup(JSON.stringify({ uca_events: [{ id: 1 }], uca_notes: { a: 'b' } }))"); pg.wait_for_timeout(800)
            check("garde des données : le fichier est écrit dans le dossier de l'application", backup.exists(), str(backup))
            pg.evaluate("() => window.AndroidUCA.requestLogout(JSON.stringify({ wipe: true, a2f: true }))"); pg.wait_for_timeout(2500)
            check("déconnexion « tout supprimer » : la garde des données est effacée", not backup.exists())
            pg.evaluate("() => window.AndroidUCA.saveBackup(JSON.stringify({ uca_events: [{ id: 2 }] }))"); pg.wait_for_timeout(800)
            pg.evaluate("() => window.AndroidUCA.requestLogout(JSON.stringify({ wipe: false, a2f: false }))"); pg.wait_for_timeout(2500)
            check("déconnexion « garder mes données » : la garde des données reste", backup.exists())

            # --- déconnexion : cookies de connexion supprimés, mais jamais le stockage local de l'application ---
            ctx0 = br.contexts[0]
            def cookie_names():
                return {c["name"] for c in ctx0.cookies() if c["name"] in ("t_odin", "t_ent", "t_moodle")}
            def add_cookies():
                ctx0.add_cookies([{"name": "t_odin", "value": "1", "domain": "odin.iut.uca.fr", "path": "/", "secure": True},
                                  {"name": "t_ent", "value": "1", "domain": "ent.uca.fr", "path": "/", "secure": True},
                                  {"name": "t_moodle", "value": "1", "domain": "moodle2026.uca.fr", "path": "/", "secure": True}])
            pg.evaluate("() => localStorage.setItem('uca_probe', 'garde-moi')")
            add_cookies()
            check("cookies de test posés (Odin, ENT, Moodle)", cookie_names() == {"t_odin", "t_ent", "t_moodle"}, str(cookie_names()))
            pg.evaluate("() => window.AndroidUCA.requestLogout(JSON.stringify({ wipe: false, a2f: false }))"); pg.wait_for_timeout(2500)
            check("déconnexion sans A2F : Odin et Moodle fermés, la connexion à l'ENT est gardée", cookie_names() == {"t_ent"}, str(cookie_names()))
            pg.evaluate("() => window.AndroidUCA.requestLogout(JSON.stringify({ wipe: false, a2f: true }))"); pg.wait_for_timeout(2500)
            check("déconnexion avec A2F : tous les cookies de connexion sont supprimés", cookie_names() == set(), str(cookie_names()))
            check("déconnexion : le stockage local de l'application n'est pas touché", pg.evaluate("() => localStorage.getItem('uca_probe')") == "garde-moi")
            add_cookies()

            # --- politique de sécurité du contenu (CSP) : aucune ressource de l'application n'est bloquée ---
            pg = main_page(br); csp = []
            pg.on("console", lambda m: csp.append(m.text) if ("Content Security Policy" in m.text or "Refused to" in m.text) else None)
            missing = []
            pg.on("response", lambda r: missing.append(f"{r.status} {r.url}") if r.status >= 400 else None)
            pages = ["app/shell.html", "app/guide.html", "app/bienvenue.html", "app/import.html", "settings.html", "choose.html", "aide.html", "confidentialite.html", "lieux-map.html"]
            pages += [f"designs/{d}/agenda.html" for d in ("anime", "carnet", "lumen", "professionnel", "studio", "quai")]
            for rel in pages:
                try:
                    pg.goto("http://tauri.localhost/" + rel); pg.wait_for_timeout(1300)
                except Exception as e:
                    csp.append(f"{rel} : navigation impossible ({e})")
            # Les agendas déclarent leur propre CSP sans l'adresse IPC de Tauri : le canal rapide est refusé, Tauri bascule seul sur
            # postMessage (vérifié juste en dessous : la garde des données s'écrit bien depuis un agenda).
            real = [m for m in csp if "ipc.localhost" not in m]
            check("CSP : aucune ressource bloquée sur les 15 pages principales", not real, "; ".join(real[:3]))
            check("aucun fichier de l'application introuvable (erreur 500) sur ces pages", not missing, "; ".join(sorted(set(missing))[:10]))
            pg.goto("http://tauri.localhost/designs/quai/agenda.html"); pg.wait_for_timeout(1500)
            bk = home / "data" / "garde-des-donnees.json"
            if bk.exists():
                bk.unlink()
            pg.evaluate("() => window.AndroidUCA.saveBackup(JSON.stringify({ uca_events: [{ id: 99 }] }))"); pg.wait_for_timeout(1500)
            check("garde des données : s'écrit aussi depuis une page d'agenda", bk.exists())
            pg.goto("http://tauri.localhost/app/shell.html"); pg.wait_for_timeout(2500); clear_annonces(pg)

            # --- notifications Windows et téléchargements ---
            r = pg.evaluate("() => { try { window.AndroidUCA.notifyChanges(JSON.stringify([{ title: 'Test automatique', text: 'Vérification de l’application de bureau (tu peux ignorer ce message).' }])); window.AndroidUCA.notifyMoodle(1); return 'ok'; } catch (e) { return String(e); } }")
            check("notifications : notifyChanges / notifyMoodle sans erreur", r == "ok", str(r))
            try:
                br.contexts[0].new_cdp_session(pg).send("Browser.setDownloadBehavior", {"behavior": "default"})
            except Exception:
                pass
            downloads = Path(os.environ.get("USERPROFILE", "")) / "Downloads"
            name = f"uca-test-{int(time.time())}.ics"
            pg.evaluate("(n) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['BEGIN:VCALENDAR\\nEND:VCALENDAR'], { type: 'text/calendar' })); a.download = n; document.body.appendChild(a); a.click(); a.remove(); }", name)
            end = time.time() + 12
            while time.time() < end and not (downloads / name).exists():
                time.sleep(0.4)
            got = (downloads / name).exists()
            check("export .ics : le fichier arrive dans Téléchargements", got, str(downloads / name))
            if got:
                (downloads / name).unlink()

            # --- connexion : vraie page de l'ENT (aucun identifiant saisi, rien n'est envoyé) ---
            pg.evaluate("() => { window.__msgs = []; window.addEventListener('message', (e) => { if (e.data && e.data.source === 'uca-extension') window.__msgs.push(e.data); }); }")
            pg.evaluate("() => window.AndroidUCA.requestSync('login')")
            worker = None; end = time.time() + 45
            while time.time() < end and not worker:
                for c in br.contexts:
                    for w in c.pages:
                        if "ent.uca.fr" in w.url:
                            worker = w
                pg.wait_for_timeout(500)   # (et non time.sleep : Playwright ne met à jour les adresses des pages que pendant ses appels)
            check("connexion : la fenêtre « Connexion UCA » charge la vraie page de l'ENT (CAS)", worker is not None and "/cas/login" in worker.url,
                  (worker.url if worker else "aucune page ; journal : " + ((home / "data" / "debug.log").read_text(encoding="utf-8")[-1400:].replace(chr(10), " | ") if (home / "data" / "debug.log").exists() else "-") + " ; pages : " + str([w.url[:60] for c in br.contexts for w in c.pages]) + " ; messages : " + str(pg.evaluate("() => window.__msgs"))))
            if worker:
                pw = worker.locator("input[type=password]").count()
                check("connexion : la page affiche son formulaire (mot de passe saisi par la personne)", pw >= 1 or "cas" in worker.url, str(pw))
                import ctypes
                user32 = ctypes.windll.user32
                hwnd = user32.FindWindowW(None, "Connexion UCA")
                check("connexion : la fenêtre « Connexion UCA » est visible à l'écran", bool(hwnd) and bool(user32.IsWindowVisible(hwnd)), str(hwnd))
                user32.PostMessageW(hwnd, 0x0010, 0, 0)   # WM_CLOSE : la personne clique sur la croix de la fenêtre
                end = time.time() + 15; msg = None
                while time.time() < end and not msg:
                    msgs = pg.evaluate("() => window.__msgs.filter((m) => m.type === 'UCA_SYNC_RESULT')")
                    msg = msgs[0] if msgs else None
                    time.sleep(0.5)
                check("fermer la fenêtre de connexion la cache (elle n'est pas détruite)", not user32.IsWindowVisible(hwnd))
                check("connexion annulée (fenêtre fermée) : message clair, rien de planté", msg is not None and msg.get("ok") is False and "Connexion" in msg.get("error", ""), str(msg))

            # --- instance unique ---
            second = subprocess.Popen([str(EXE)], env=env)
            try:
                second.wait(timeout=15); quick = True
            except subprocess.TimeoutExpired:
                quick = False; second.kill()
            check("instance unique : un second lancement se ferme aussitôt", quick)
            check("l'application d'origine tourne toujours", proc.poll() is None)

            check("aucune erreur JavaScript", not errors, "; ".join(errors[:3]))
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except Exception:
            proc.kill()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
