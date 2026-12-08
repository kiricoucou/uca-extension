"""APK, contrôle en arrière-plan : la page invisible notif-bg.html range les données lues comme l'agenda et signale à
l'application les changements de cours et les absences, une seule fois.

Usage : python -I -X utf8 tests/notif_fond.py
"""
import json
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from android_sync import edt_text, free_port, NO_REAL_SERVERS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "app" / "webview-app" / "app" / "src" / "main" / "assets"
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


STUB = """
window.AndroidUCA = {
  notifyChanges(j) { const l = JSON.parse(localStorage.getItem('t_notifs') || '[]'); localStorage.setItem('t_notifs', JSON.stringify(l.concat(JSON.parse(j)))); },
  onEventsUpdated(j) { localStorage.setItem('t_events', String(JSON.parse(j).length)); },
  saveBackup(j) { localStorage.setItem('t_backup', '1'); }, loadBackup() { return ''; },
};
"""


def main():
    port = free_port()
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(SITE)],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}/"
    bridge = (SITE / "android-bridge.js").read_text(encoding="utf-8")
    before = [(1, "08:00 - 10:00", "R1.01 TD Initiation", "Martin Alice", "B1-12"), (2, "14:00 - 16:00", "SAE1.01 TP Projet", "Martin Alice", "B2-03")]
    after = [(1, "08:00 - 10:00", "R1.01 TD Initiation", "Martin Alice", "C3-99"), (2, "14:00 - 16:00", "SAE1.01 TP Projet", "Martin Alice", "B2-03")]
    releve = {"ue": [{"label": "UE 1", "coeff": 1, "matieres": [{"label": "R1.01 : Dev", "coeff": 1, "evals": [{"label": "DS1 (sur 20)", "coeff": 1, "note": 14}]}]}]}
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(args=[NO_REAL_SERVERS])
            ctx = browser.new_context()
            ctx.add_init_script(STUB)
            errors = []

            def run(messages):
                page = ctx.new_page()
                page.on("pageerror", lambda e: errors.append(str(e)))
                for _ in range(30):
                    try:
                        page.goto(base + "legacy-site/notif-bg.html")
                        break
                    except Exception:
                        page.wait_for_timeout(200)
                page.evaluate(bridge)
                for m in messages:
                    page.evaluate("(m) => window.__ucaDeliver(m)", json.dumps(m))
                    page.wait_for_timeout(300)
                page.wait_for_timeout(1000)
                store = page.evaluate("() => JSON.parse(localStorage.getItem('uca_store') || '{}')")
                notifs = page.evaluate("() => JSON.parse(localStorage.getItem('t_notifs') || '[]')")
                page.evaluate("() => localStorage.removeItem('t_notifs')")
                events = page.evaluate("() => localStorage.getItem('t_events')")
                page.close()
                return store, notifs, events

            sched = lambda rows: {"type": "UCA_SYNC_RESULT", "ok": True, "silent": True, "text": edt_text(rows)}
            absence = lambda n: {"type": "UCA_ABSENCES_RESULT", "ok": True, "absences": {"declarees": n, "justifiees": 0, "nonJustifiees": n}}
            notes = {"type": "UCA_NOTES_RESULT", "ok": True, "releve": releve}

            store, notifs, events = run([sched(before), absence(0), notes])
            check("premier contrôle : données rangées, aucune annonce", len(store.get("uca_events", [])) == 2 and store.get("uca_releve_notes") and not notifs, str(notifs))
            check("rappels de cours reprogrammés", events == "2", str(events))
            store, notifs, _ = run([sched(after), absence(1), notes])
            edt = [n for n in notifs if n["type"] == "edt"]
            ab = [n for n in notifs if n["type"] == "absence"]
            check("salle changée annoncée, avec la clé du cours", len(edt) == 1 and edt[0]["key"].endswith("R1.01 TD Initiation"), str(notifs))
            check("nouvelle absence annoncée", len(ab) == 1, str(notifs))
            check("l'agenda a les données à jour (toucher la notification les montre)", any(e["room"] == "C3-99" for e in store["uca_events"]) and store["uca_absences"]["declarees"] == 1)
            _, notifs, _ = run([sched(after), absence(1), notes])
            check("contrôle suivant sans changement : aucun doublon", not notifs, str(notifs))
            store, notifs, _ = run([{"type": "UCA_SYNC_RESULT", "ok": True, "silent": True, "text": "page vide"}])
            check("page illisible : emploi du temps conservé", len(store.get("uca_events", [])) == 2 and not notifs)
            # Alertes du soir (calculées sur le téléphone) : veille, examen à J-1, devoir de demain, justificatif ; une seule fois.
            import datetime
            now = datetime.datetime.now().replace(hour=18, minute=0, second=0, microsecond=0)
            soir = int(now.timestamp() * 1000)
            demain = (now + datetime.timedelta(days=1)).strftime("%Y-%m-%d")
            run([sched([(1, "08:00 - 10:00", "R1.01 Examen Initiation", "Martin Alice", "B1-12"), (1, "10:15 - 12:15", "R1.02 CM Systèmes", "Durand Paul", "Amphi A")])])
            page = ctx.new_page(); page.goto(base + "legacy-site/notif-bg.html")
            page.evaluate("(d) => { const s = JSON.parse(localStorage.getItem('uca_store')); s.uca_tasks = [{ id: 'k1', title: 'Rendre le TP', due: d, done: false }]; s.uca_settings = { justifDays: 3 }; s.uca_absences = { declarees: 1, nonJustifiees: 1, declarations: [{ debut: new Date(Date.now() - 2 * 86400000).toISOString(), fin: new Date(Date.now() - 2 * 86400000).toISOString() }] }; localStorage.setItem('uca_store', JSON.stringify(s)); localStorage.removeItem('t_notifs'); }", demain)
            page.close()
            _, notifs, _ = run([{"type": "UCA_DIGEST", "now": soir}])
            kinds = sorted(n["type"] for n in notifs)
            check("soir : veille, examen demain, devoir demain, justificatif", kinds == ["absence", "digest", "exam", "task"], str(notifs))
            check("chaque alerte désigne son élément", all(n.get("key") for n in notifs) and next(n for n in notifs if n["type"] == "task")["key"] == "k1", str(notifs))
            _, notifs, _ = run([{"type": "UCA_DIGEST", "now": soir + 3600000}])
            check("alertes du soir : pas de doublon", not notifs, str(notifs))
            check("aucune erreur JavaScript", not errors, "; ".join(errors[:3]))
            browser.close()
    finally:
        server.terminate()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
