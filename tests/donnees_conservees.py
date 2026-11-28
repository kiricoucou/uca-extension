"""Garde des données : app Android (pages embarquées, partie native simulée) et PWA.

- chaque lecture des notes ajoute à la courbe et date les nouvelles notes ;
- stockage effacé ou illisible : la copie de sécurité est remise en place ;
- restaurer un fichier complète l'historique au lieu de l'écraser ;
- la PWA n'efface rien sans un choix explicite.

La partie Java/Kotlin (UserBackup.kt) est remplacée par un équivalent gardé hors de localStorage : ce test ne dit rien
du fichier écrit sur un vrai téléphone.

Usage : python -I -X utf8 tests/donnees_conservees.py [racine_a_tester]
"""
import copy
import functools
import http.server
import json
import re
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import NO_REAL_SERVERS, ROOT  # noqa: E402

BASE_DIR = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT
APP = "app/webview-app/app/src/main/assets/legacy-site/designs/professionnel/agenda.html"
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


# La « partie native » : sa copie est dans sessionStorage, qu'un effacement de localStorage ne touche pas.
NATIVE = """
window.AndroidUCA = {
  saveBackup: (j) => { try { const s = JSON.parse(JSON.parse(j).store); if (s.uca_events || s.uca_releve_notes) sessionStorage.setItem('natif_copie', j); } catch (e) {} },
  loadBackup: () => sessionStorage.getItem('natif_copie') || '',
  pendingImport: () => sessionStorage.getItem('natif_import') || '',
  finishImport: (ok, m) => { sessionStorage.removeItem('natif_import'); sessionStorage.setItem('natif_import_fin', ok + ' ' + m); },
  requestSync() {}, onEventsUpdated() {}, onDesignChanged() {}, requestClass() {}, onWidgetData() {}, requestMoodle() {},
  setMoodleCheckpoint() {}, requestMoodleLogin() {}, notifyMoodle() {},
};
"""


def releve(extra=None):
    r = copy.deepcopy(seed()["uca_releve_notes"])
    if extra is not None:
        r["ue"][0]["matieres"][1]["evals"] = [{"label": "Projet (sur 20.0)", "coeff": 1, "note": extra, "moy": 12, "maxi": 19, "mini": 6}]
        r["ue"][0]["matieres"][1]["note"] = None
    return r


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(BASE_DIR)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_address[1]}/"

with sync_playwright() as p:
    browser = p.chromium.launch(args=[NO_REAL_SERVERS])

    def new_page(native=True):
        ctx = browser.new_context(service_workers="block", viewport={"width": 420, "height": 860})
        ctx.route(re.compile(r"^https?://(?!127\.0\.0\.1)"), lambda r: r.abort())
        if native:
            ctx.add_init_script(NATIVE)
        pg = ctx.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        return ctx, pg, errors

    def store(pg):
        return pg.evaluate("() => JSON.parse(localStorage.getItem('uca_store') || '{}')")

    def deliver(pg, r):
        pg.evaluate("(r) => window.postMessage({ source: 'uca-extension', type: 'UCA_NOTES_RESULT', ok: true, releve: r }, '*')", r)
        pg.wait_for_timeout(1500)

    def load(pg, path, initial=None):
        pg.goto(BASE + path)
        if initial is not None:
            pg.evaluate("(s) => localStorage.setItem('uca_store', JSON.stringify(s))", initial)
            pg.reload()
        pg.wait_for_timeout(2000)

    start = {"uca_events": seed()["uca_events"], "uca_last_sync": seed()["uca_last_sync"], "uca_design": "professionnel",
             "uca_settings": {"coeffPresets": [2, 4], "moodleNotes": False},
             "uca_grade_notes": {"R1.01 : Init dev|DS1 (sur 20.0)": {"text": "à revoir", "at": 1, "label": "DS1"}},
             "uca_tasks": [{"id": "t1", "title": "Rendre le TP", "subject": "", "due": "2027-01-01", "done": False, "created": 1}]}

    print("== App Android : courbe et dates des notes ==")
    ctx, pg, errors = new_page()
    load(pg, APP, start)
    deliver(pg, releve())
    s = store(pg)
    check("1re lecture : un point sur la courbe", len(s.get("uca_notes_history", [])) == 1, str(s.get("uca_notes_history")))
    check("1re lecture : notes déjà là, aucune marquée nouvelle", s.get("uca_notes_seen") is not None and all(v["at"] == 0 for k, v in s["uca_notes_seen"].items() if k != "__v"), str(s.get("uca_notes_seen"))[:200])
    deliver(pg, releve(2))
    s = store(pg)
    check("nouvelle note : la courbe a deux points", len(s.get("uca_notes_history", [])) == 2, str(s.get("uca_notes_history")))
    check("nouvelle note : sa date d'apparition est retenue", (s.get("uca_notes_seen", {}).get("R1.02 : Web|Projet (sur 20.0)") or {}).get("at", 0) > 0)
    deliver(pg, releve(2))
    check("relevé identique : pas de point en double", len(store(pg).get("uca_notes_history", [])) == 2)
    pg.reload(); pg.wait_for_timeout(2000)
    before = store(pg)
    check("après rechargement : la courbe est toujours là", len(before.get("uca_notes_history", [])) == 2)

    print("== App Android : stockage perdu ou abîmé ==")
    keep = ["uca_notes_history", "uca_notes_seen", "uca_grade_notes", "uca_tasks", "uca_settings", "uca_design", "uca_releve_notes"]
    pg.evaluate("() => localStorage.setItem('uca_notif_read', '[\"a\"]')")
    pg.evaluate("() => window.dispatchEvent(new Event('pagehide'))")
    pg.evaluate("() => localStorage.clear()")
    pg.reload(); pg.wait_for_timeout(2000)
    after = store(pg)
    lost = [k for k in keep if after.get(k) != before.get(k)]
    check("stockage effacé : courbe, notes, commentaires, devoirs, réglages et design reviennent", not lost, "différents : " + ", ".join(lost))
    check("stockage effacé : les autres préférences reviennent", pg.evaluate("() => localStorage.getItem('uca_notif_read')") == '["a"]')
    pg.evaluate("() => localStorage.setItem('uca_store', '{abime')")
    pg.reload(); pg.wait_for_timeout(2000)
    check("stockage illisible : la copie est remise", len(store(pg).get("uca_notes_history", [])) == 2)
    check("stockage illisible : le contenu abîmé est gardé de côté", pg.evaluate("() => localStorage.getItem('uca_store_illisible')") == "{abime")

    print("== App Android : restaurer un fichier ==")
    old = {"format": "uca-sync", "version": 1, "exportedAt": "2026-10-01T00:00:00Z", "data": {
        "uca_events": seed()["uca_events"], "uca_notes_history": [{"at": 1000000, "avg": 9.5}, {"at": 90000000, "avg": 10.25}],
        "uca_tasks": [{"id": "t0", "title": "Ancien devoir", "subject": "", "due": "2027-01-01", "done": True, "created": 0}]}}
    pg.evaluate("(s) => sessionStorage.setItem('natif_import', s)", json.dumps(old))
    pg.reload(); pg.wait_for_timeout(4000)
    s = store(pg)
    avgs = [h["avg"] for h in s.get("uca_notes_history", [])]
    check("restauration : l'ancienne courbe s'ajoute à celle du téléphone", avgs[:2] == [9.5, 10.25] and len(avgs) == 4, str(avgs))
    check("restauration : devoirs réunis, aucun perdu", sorted(t["id"] for t in s.get("uca_tasks", [])) == ["t0", "t1"], str(s.get("uca_tasks")))
    check("restauration : confirmée et non rejouée", pg.evaluate("() => sessionStorage.getItem('natif_import_fin')") == "true " and not pg.evaluate("() => sessionStorage.getItem('natif_import')"))
    check("aucune erreur de page (app)", not errors, "; ".join(errors[:3]))
    ctx.close()

    ctx, pg, errors = new_page()
    pg.goto(BASE + APP); pg.wait_for_timeout(1500)
    check("première installation sans copie : rien n'est inventé", not store(pg).get("uca_notes_history") and not pg.evaluate("() => sessionStorage.getItem('natif_copie')"))
    ctx.close()

    print("== PWA ==")
    ctx, pg, errors = new_page(native=False)
    load(pg, "designs/professionnel/agenda.html", start)
    deliver(pg, releve())
    deliver(pg, releve(2))
    check("PWA : la courbe est enregistrée", len(store(pg).get("uca_notes_history", [])) == 2, str(store(pg).get("uca_notes_history")))
    pg.goto(BASE + "app/shell.html#compte"); pg.wait_for_timeout(2500)
    button = pg.locator('[data-act="logout"]')
    if not button.count():
        pg.locator('#bottomNav button[data-tab="compte"]').click(); pg.wait_for_timeout(800)
    pg.locator('[data-act="logout"]').first.click(); pg.wait_for_timeout(600)
    offered = pg.locator('#sheet [data-act="saveData"]').count() == 1 and pg.locator('#sheet [data-act="wipeData"]').count() == 1
    check("PWA : effacer propose d'abord d'enregistrer les données", offered)
    if offered:
        pg.locator('#sheet [data-act="closeSheet"]').click(); pg.wait_for_timeout(400)
        check("PWA : « Annuler » ne supprime rien", len(store(pg).get("uca_notes_history", [])) == 2)
        pg.locator('[data-act="logout"]').first.click(); pg.wait_for_timeout(500)
        with pg.expect_download() as dl:
            pg.locator('#sheet [data-act="saveData"]').click()
        saved = json.loads(Path(dl.value.path()).read_text(encoding="utf-8"))
        check("PWA : le fichier enregistré contient la courbe", len(saved["data"].get("uca_notes_history", [])) == 2)
        pg.locator('#sheet [data-act="wipeData"]').click(); pg.wait_for_timeout(2500)
        check("PWA : « Tout effacer » efface", not store(pg).get("uca_notes_history"))
    check("aucune erreur de page (PWA)", not errors, "; ".join(errors[:3]))
    ctx.close()
    browser.close()

srv.shutdown()
print(f"\n{sum(results)}/{len(results)} vérifications OK")
sys.exit(0 if all(results) else 1)
