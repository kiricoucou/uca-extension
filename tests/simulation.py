"""Simulation du site : « Synchroniser » sans extension mène à la page d'installation, le bouton « Créer une simulation »
fabrique un BUT Informatique complet (2025 à 2028), la synchro y est simulée, quitter la simulation remet les données d'avant.

Usage : python -I -X utf8 tests/simulation.py
"""
import json
import socket
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import NO_REAL_SERVERS, ROOT  # noqa: E402

results = []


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
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}); pg = ctx.new_page(); errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(base + "app/shell.html"); pg.wait_for_timeout(500)
            real = dict(seed()); real["uca_usage"] = {"v": "both", "at": 1}
            pg.evaluate("(d) => localStorage.setItem('uca_store', JSON.stringify(d))", real)

            # --- « Synchroniser » du site (agenda) : plus de « Importer », on est envoyé vers la page d'installation
            pg.goto(base + "designs/professionnel/agenda.html"); pg.wait_for_timeout(1200)
            label = pg.inner_text("#syncBtn")
            check("site sans extension : le bouton s'appelle « Synchroniser » (et plus « Importer »)", "Synchroniser" in label and "Importer" not in label, label)
            check("site sans extension : un bouton « Importer » reste à côté", pg.locator("#appImportBtn").count() == 1)
            pg.click("#syncBtn"); pg.wait_for_timeout(1200)
            check("Synchroniser mène à la page « Synchroniser » du site", pg.url.endswith("app/synchroniser.html"), pg.url)
            body = pg.inner_text("main")
            check("la page propose l'extension, l'APK, l'application de bureau et la simulation", all(k in body for k in ("extension", "Android", "Windows", "Créer une simulation")), body[:300])
            links = pg.eval_on_selector_all("a.opt", "els => els.map(a => a.getAttribute('href'))")
            check("liens : extension, APK, application de bureau, import", links == ["../extension/", "../telecharger/", "../appli.html", "import.html"], str(links))
            check("la page prévient que les données actuelles sont mises de côté", pg.locator("#stashWarn:not(.hidden)").count() == 1)

            # --- créer la simulation
            pg.click("#createBtn"); pg.wait_for_url("**/index.html**", timeout=15000); pg.wait_for_timeout(2500)
            st = store(pg)
            ev = st.get("uca_events", [])
            dates = sorted(e["date"] for e in ev)
            check("simulation : plus d'un millier de cours, de septembre 2025 à juin 2028", len(ev) > 1000 and dates[0].startswith("2025-09") and dates[-1].startswith("2028-06"), f"{len(ev)} {dates[:1]} {dates[-1:]}")
            check("simulation : drapeau posé, données d'avant mises de côté", bool(st.get("uca_simulation")) and pg.evaluate("() => !!localStorage.getItem('uca_store_avant_simulation')"))
            prof = {e["teacher"] for e in ev if e["teacher"] and not e["teacher"].startswith("Maître")}
            check("enseignants : civilité + prénom courant + nom inventé", len(prof) >= 20 and all((t.startswith("M. ") or t.startswith("Mme ")) and len(t.split()) >= 3 for t in prof), str(sorted(prof)[:5]))
            by_day = {}
            for e in ev:
                by_day.setdefault(e["date"], []).append(e)
            clash = sum(1 for d in by_day.values() for i, a in enumerate(d) for b in d[i + 1:] if (a["startH"], a["startM"]) == (b["startH"], b["startM"]))
            check("emploi du temps : jamais deux cours au même moment", clash == 0, str(clash))
            cm = [e for e in ev if e["title"].endswith(" CM")]; tp = [e for e in ev if e["title"].endswith(" TP")]
            check("logique des salles : CM en amphi, TP en salle informatique", all(e["room"].startswith("Amphi") for e in cm) and all(e["room"].startswith("Labo") for e in tp), str({e["room"] for e in tp}))
            weekend = [e for e in ev if __import__("datetime").date.fromisoformat(e["date"]).weekday() >= 5]
            check("jamais de cours le week-end ni un jour férié (1er mai, 14 juillet, 25 décembre)", not weekend and not any(e["date"][5:] in ("05-01", "07-14", "12-25") for e in ev), str(len(weekend)))
            check("notes, absences, devoirs et Moodle présents", len(st["uca_releve_notes"]["ue"]) >= 4 and st["uca_absences"]["declarations"] and len(st["uca_tasks"]) >= 4 and st["uca_moodle"]["items"], str(list(st)))
            pg.goto(base + "app/shell.html"); pg.wait_for_timeout(1500)
            banner = pg.inner_text("#sessionBanner") if pg.locator("#sessionBanner:not([hidden])").count() else ""
            check("bandeau « Simulation » visible dans l'app", "Simulation" in banner, banner)

            # --- agenda : synchro simulée, le badge UE coloré
            pg.goto(base + "designs/professionnel/agenda.html"); pg.wait_for_timeout(1500)
            before = pg.evaluate("() => JSON.parse(localStorage.getItem('uca_store')).uca_last_sync")
            pg.click("#syncBtn"); pg.wait_for_timeout(3000)
            st2 = store(pg)
            check("synchro simulée : on reste sur l'agenda et la date de synchro change", "agenda.html" in pg.url and st2["uca_last_sync"] != before, pg.url)
            check("synchro simulée : un changement de salle ou d'enseignant est enregistré", len(st2.get("uca_edt_changes", [])) == 1 and len(st2.get("uca_activity", [])) >= 1, str(st2.get("uca_edt_changes")))
            badge = pg.evaluate("() => { const b = document.querySelector('.ue-count'); return b ? b.className : '' }")
            check("badge ✓/✗ des UE : fond clair coloré selon le bilan", "ue-s-" in badge, badge)

            # --- quitter : tout redevient comme avant
            pg.goto(base + "app/synchroniser.html"); pg.wait_for_timeout(800)
            check("la page propose d'ouvrir ou de quitter la simulation", pg.locator("#simOn:not(.hidden)").count() == 1)
            pg.click("#quitBtn"); pg.wait_for_timeout(1500)
            st3 = store(pg)
            check("quitter : les données d'avant sont remises, plus de simulation", not st3.get("uca_simulation") and len(st3.get("uca_events", [])) == len(real["uca_events"]) and not st3.get("uca_moodle", {}).get("items", {}).get("MDL|4107|quiz de cours"), f"{len(st3.get('uca_events', []))} {len(real['uca_events'])}")
            check("aucune erreur JavaScript", not errors, str(errors[:3]))

            ctx.close(); browser.close()
    finally:
        server.terminate()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
