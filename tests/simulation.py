"""Calendrier en ligne = simulation pure : « Bienvenue », puis « Bienvenue sur la simulation » (profil et emploi du temps générés, réglages
facultatifs), puis choix du design, puis toute l'application SANS import ni synchronisation.

Une personne qui a déjà de vraies données sur l'appareil les garde : « Synchroniser » lui propose l'extension, l'application ou la simulation,
et quitter la simulation remet ses données.

Usage : python -I -X utf8 tests/simulation.py
"""
import datetime
import socket
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import NO_REAL_SERVERS, ROOT  # noqa: E402

results = []
SHOTS = ROOT.parent / ".temp"


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def store(pg):
    return pg.evaluate("() => JSON.parse(localStorage.getItem('uca_store') || '{}')")


def main():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(ROOT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}/"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(args=[NO_REAL_SERVERS])

            # ======================= visiteur sans aucune donnée : l'assistant =======================
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}); pg = ctx.new_page(); errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(base + "app/index.html"); pg.wait_for_timeout(800)
            pg.click("#gateAgenda"); pg.wait_for_url("**/app/simulation.html", timeout=15000); pg.wait_for_timeout(600)
            check("calendrier en ligne : la première chose est « Bienvenue »", pg.locator("#step1.on").count() == 1 and "Bienvenue sur Emploi du temps UCA" in pg.inner_text("#step1"), pg.inner_text("main")[:200])
            pg.screenshot(path=str(SHOTS / "sim-bienvenue.png"))
            pg.click("#next1"); pg.wait_for_timeout(500)
            t2 = pg.inner_text("#step2")
            check("la deuxième est « Bienvenue sur la simulation » : rien n'est vrai, pas d'import, pas de synchronisation", pg.locator("#step2.on").count() == 1 and "Bienvenue sur la simulation" in t2 and "Rien n'est vrai" in t2 and "ni synchronisation" in t2, t2[:300])
            pg.click("#cfg summary"); pg.wait_for_timeout(300)
            name1 = pg.inner_text("#whoName")
            pg.click("#otherBtn"); pg.wait_for_timeout(300)
            check("réglable : « Un autre profil » génère un autre étudiant fictif", pg.inner_text("#whoName") != "" and "fictif" in pg.inner_text("#whoInfo"), name1)
            pg.select_option("#selYear", "3"); pg.select_option("#selLevel", "brillant"); pg.select_option("#selAss", "parfaite"); pg.wait_for_timeout(300)
            pg.screenshot(path=str(SHOTS / "sim-bienvenue-simulation.png"), full_page=True)
            pg.click("#go"); pg.wait_for_url("**/choose.html?tab=1", timeout=20000); pg.wait_for_timeout(1500)
            st = store(pg)
            sim = st.get("uca_simulation") or {}
            check("les réglages choisis sont gardés (BUT 3, brillant, assiduité parfaite)", sim.get("year") == 3 and sim.get("level") == "brillant" and sim.get("assiduite") == "parfaite", str(sim))
            check("ensuite : le choix du design, sans l'annonce « Bienvenue » en double", pg.get_by_text("Bienvenue sur Emploi du temps UCA").count() == 0)
            pg.screenshot(path=str(SHOTS / "sim-choix-design.png"))
            ev = st.get("uca_events", [])
            dates = sorted(e["date"] for e in ev)
            check("tout est généré : plus d'un millier de cours sur trois ans de BUT", len(ev) > 1000 and (datetime.date.fromisoformat(dates[-1]) - datetime.date.fromisoformat(dates[0])).days > 900, f"{len(ev)} {dates[:1]} {dates[-1:]}")
            prof = st.get("uca_profile") or {}
            check("profil généré : nom fictif, n° étudiant, formation, courriel volontairement invalide", prof.get("name") and "BUT Informatique, 3e année" in prof.get("formation", "") and prof.get("email", "").endswith(".invalid"), str(prof))
            check("emploi du temps, notes, absences, devoirs, Moodle, changements : tout est généré", len(st["uca_releve_notes"]["ue"]) >= 4 and st["uca_absences"]["declarees"] == 1 and len(st["uca_tasks"]) >= 4 and st["uca_moodle"]["items"] and len(st["uca_edt_changes"]) == 3, str(list(st)))
            names = {e["teacher"] for e in ev if e["teacher"] and not e["teacher"].startswith("Maître")}
            check("enseignants : civilité + prénom courant + nom inventé", len(names) >= 20 and all((t.startswith("M. ") or t.startswith("Mme ")) and len(t.split()) >= 3 for t in names), str(sorted(names)[:4]))
            by_day = {}
            for e in ev:
                by_day.setdefault(e["date"], []).append(e)
            clash = sum(1 for d in by_day.values() for i, a in enumerate(d) for b in d[i + 1:] if (a["startH"], a["startM"]) == (b["startH"], b["startM"]))
            check("jamais deux cours au même moment, ni le week-end, ni un jour férié", clash == 0 and not [e for e in ev if datetime.date.fromisoformat(e["date"]).weekday() >= 5] and not any(e["date"][5:] in ("05-01", "07-14", "12-25") for e in ev), str(clash))
            cm = [e for e in ev if e["title"].endswith(" CM")]; tp = [e for e in ev if e["title"].endswith(" TP")]
            check("logique des salles : CM en amphi, TP en salle informatique", all(e["room"].startswith("Amphi") for e in cm) and all(e["room"].startswith("Labo") for e in tp))

            # --- design choisi (comme le fait la page de choix), puis l'application complète
            pg.evaluate("() => window.chrome.runtime.sendMessage({ type: 'UCA_SET_DESIGN', id: 'quai' })"); pg.wait_for_timeout(600)
            pg.goto(base + "app/index.html"); pg.wait_for_timeout(2500)
            check("avec un design choisi : on arrive dans l'application (pas de nouvel assistant)", "shell.html" in pg.url, pg.url)
            banner = pg.inner_text("#sessionBanner") if pg.locator("#sessionBanner:not([hidden])").count() else ""
            check("bandeau « Simulation » en haut de l'application", "Simulation" in banner, banner)
            pg.locator('#bottomNav button[data-tab="compte"]').click(); pg.wait_for_timeout(800)
            compte = pg.inner_text("#screen")
            check("Compte : profil généré affiché ; aucun import, pas d'envoi vers un autre appareil, pas de réglage de synchronisation",
                  prof["name"] in compte and "Importer" not in compte and "Envoyer vers un autre appareil" not in compte and "Se déconnecter" not in compte, compte[:500])
            check("Compte : on peut régénérer ou reconfigurer la simulation", pg.locator('a[href="simulation.html"]').count() >= 1)
            pg.screenshot(path=str(SHOTS / "sim-compte.png"))
            pg.goto(base + "designs/quai/agenda.html"); pg.wait_for_timeout(2000)
            check("agenda : aucun bouton Synchroniser ni Importer", not pg.locator("#syncBtn").is_visible() and not pg.locator("#appImportBtn").is_visible())
            res = pg.evaluate("() => new Promise((r) => { chrome.runtime.onMessage.addListener((m) => { if (m && m.type === 'UCA_SYNC_RESULT') r(m); }); chrome.runtime.sendMessage({ type: 'UCA_SYNC_REQUEST', mode: 'resync' }); setTimeout(() => r(null), 3000); })")
            check("même en forçant : la synchronisation est refusée (rien à synchroniser)", res and res.get("ok") is False and "Simulation" in res.get("error", ""), str(res))
            check("agenda : toujours sur l'agenda, jamais renvoyé vers une page d'import", "agenda.html" in pg.url, pg.url)
            badge = pg.evaluate("() => { const b = document.querySelector('.ue-count'); return b ? b.className : '' }")
            check("badge ✓/✗ des UE : fond clair coloré selon le bilan", "ue-s-" in badge, badge)
            pg.screenshot(path=str(SHOTS / "sim-agenda.png"))
            check("aucune erreur JavaScript (assistant, application, agenda)", not errors, str(errors[:3]))
            ctx.close()

            # ======================= quelqu'un qui a déjà de vraies données =======================
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}); pg = ctx.new_page()
            pg.goto(base + "app/shell.html"); pg.wait_for_timeout(500)
            real = dict(seed()); real["uca_usage"] = {"v": "both", "at": 1}
            pg.evaluate("(d) => localStorage.setItem('uca_store', JSON.stringify(d))", real)
            pg.goto(base + "designs/professionnel/agenda.html"); pg.wait_for_timeout(1200)
            label = pg.inner_text("#syncBtn")
            check("vraies données, sans extension : le bouton s'appelle « Synchroniser » et un bouton « Importer » reste à côté", "Synchroniser" in label and pg.locator("#appImportBtn").count() == 1, label)
            pg.click("#syncBtn"); pg.wait_for_timeout(1200)
            check("Synchroniser mène à la page « Synchroniser » (extension, APK, application de bureau, import, simulation)", pg.url.endswith("app/synchroniser.html") and all(k in pg.inner_text("main") for k in ("extension", "Android", "Windows", "simulation")), pg.url)
            links = pg.eval_on_selector_all("a.opt", "els => els.map(a => a.getAttribute('href'))")
            check("liens : extension, APK, application de bureau, import", links == ["../installer.html#windows", "../installer.html#android", "../installer.html#native", "import.html"], str(links))
            check("« Créer une simulation » ouvre l'assistant, et prévient que les données actuelles sont mises de côté", pg.get_attribute("#createBtn", "href") == "simulation.html" and pg.locator("#stashWarn:not(.hidden)").count() == 1)
            pg.goto(base + "app/simulation.html"); pg.wait_for_timeout(500)
            pg.click("#next1"); pg.click("#go"); pg.wait_for_url("**/choose.html?tab=1", timeout=20000); pg.wait_for_timeout(1000)
            check("la simulation remplace l'affichage, les vraies données sont mises de côté", bool(store(pg).get("uca_simulation")) and pg.evaluate("() => !!localStorage.getItem('uca_store_avant_simulation')"))
            pg.goto(base + "app/synchroniser.html"); pg.wait_for_timeout(800)
            pg.click("#quitBtn"); pg.wait_for_timeout(1500)
            st3 = store(pg)
            check("quitter la simulation : les vraies données sont remises, plus de simulation", not st3.get("uca_simulation") and len(st3.get("uca_events", [])) == len(real["uca_events"]), f"{len(st3.get('uca_events', []))} {len(real['uca_events'])}")
            ctx.close(); browser.close()
    finally:
        server.terminate()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
