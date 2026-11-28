"""Application Android : changements d'emploi du temps et absences en notifications, cloche de l'agenda (pages
embarquées, partie native simulée). La pastille des écrans natifs et l'affichage des notifications ne sont pas testés ici.

Usage : python -I -X utf8 tests/notifs_app.py
"""
import functools
import http.server
import json
import re
import sys
import threading
from datetime import date, timedelta
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import NO_REAL_SERVERS, ROOT  # noqa: E402

SITE = ROOT / "app" / "webview-app" / "app" / "src" / "main" / "assets" / "legacy-site"
results = []
DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


BRIDGE = """
window.__changes = []; window.__opened = 0;
window.AndroidUCA = {
  notifyChanges: (j) => window.__changes.push(JSON.parse(j)), unreadCount: () => 3, openNotifications: () => { window.__opened++; },
  requestSync() {}, onEventsUpdated() {}, onDesignChanged() {}, requestClass() {}, onWidgetData() {},
};
"""


def odin(courses):
    """Texte tel que le natif le livre : [(jours à partir de demain, début, fin, intitulé, salle)]."""
    out = []
    for offset in sorted({c[0] for c in courses}):
        d = date.today() + timedelta(days=offset)
        out.append(f"{DAYS[d.weekday()]} {d.day} {MONTHS[d.month - 1]} {d.year}")
        for _, start, end, title, room in (c for c in courses if c[0] == offset):
            out.append(f"{start} - {end}\n{title}\nEnseignant : M. Exemple\nSalle : {room}")
    return "\n".join(out)


BASE_WEEK = [(1, "08:00", "10:00", "Réseaux TD", "A1"), (2, "10:00", "12:00", "Anglais TD", "B2"), (3, "14:00", "16:00", "Maths CM", "C3")]

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(SITE)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_address[1]}/"

with sync_playwright() as p:
    browser = p.chromium.launch(args=[NO_REAL_SERVERS])
    for design in sorted(d.name for d in (SITE / "designs").iterdir() if (d / "agenda.html").exists()):
        ctx = browser.new_context(service_workers="block", viewport={"width": 360, "height": 780}, is_mobile=True, has_touch=True)
        ctx.route(re.compile(r"^https?://(?!127\.0\.0\.1)"), lambda r: r.abort())
        ctx.add_init_script(BRIDGE)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + "choose.html")
        state = dict(seed(), uca_design=design, uca_usage={"v": "both", "at": 1}, uca_absences={"declarees": 2, "justifiees": 1, "nonJustifiees": 1})
        for key in ("uca_activity", "uca_edt_changes", "uca_odin_snapshot"):
            state.pop(key, None)
        page.evaluate("(s) => localStorage.setItem('uca_store', JSON.stringify(s))", state)
        page.goto(BASE + f"designs/{design}/agenda.html")
        page.wait_for_timeout(2000)

        def deliver(payload):
            page.evaluate("(m) => window.postMessage(Object.assign({ source: 'uca-extension' }, m), '*')", payload)
            page.wait_for_timeout(900)

        def sync(courses):
            deliver({"type": "UCA_SYNC_RESULT", "ok": True, "text": odin(courses), "silent": True})

        store = lambda: page.evaluate("() => JSON.parse(localStorage.getItem('uca_store'))")
        changes = lambda: page.evaluate("() => window.__changes")

        sync(BASE_WEEK)
        check(f"{design} : première lecture : aucune notification", changes() == [] and len(store().get("uca_odin_snapshot", [])) == 3, json.dumps(changes())[:300])
        sync(BASE_WEEK)
        check(f"{design} : même emploi du temps : aucune notification", changes() == [], json.dumps(changes())[:300])
        moved = [(1, "08:00", "10:00", "Réseaux TD", "Z9"), BASE_WEEK[1], BASE_WEEK[2]]
        sync(moved)
        got = changes()
        check(f"{design} : salle changée : une notification", len(got) == 1 and got[0][0]["type"] == "edt" and "Salle changée" in got[0][0]["title"] and "Z9" in got[0][0]["text"], json.dumps(got, ensure_ascii=False)[:400])
        check(f"{design} : le changement est dans le journal et sur l'agenda", any(e["kind"] == "edt" for e in store().get("uca_activity", [])) and len(store().get("uca_edt_changes", [])) >= 1)
        sync(moved)
        check(f"{design} : pas de notification en double", len(changes()) == 1)
        deliver({"type": "UCA_ABSENCES_RESULT", "ok": True, "absences": {"declarees": 2, "justifiees": 2, "nonJustifiees": 0}})
        check(f"{design} : absence justifiée : pas de « nouvelle absence »", len(changes()) == 1)
        deliver({"type": "UCA_ABSENCES_RESULT", "ok": True, "absences": {"declarees": 3, "justifiees": 2, "nonJustifiees": 1}})
        got = changes()
        check(f"{design} : nouvelle absence : une notification", len(got) == 2 and got[1][0]["title"] == "Nouvelle absence", json.dumps(got, ensure_ascii=False)[-300:])

        bell = page.locator("#appBell")
        check(f"{design} : cloche présente avec le nombre non lu", bell.count() == 1 and page.locator("#appBellCount").inner_text() == "3")
        box = bell.bounding_box() if bell.count() else None
        width = page.evaluate("() => document.documentElement.scrollWidth")
        check(f"{design} : cloche entière à l'écran (360 px), sans défilement horizontal", box and box["x"] >= 0 and box["x"] + box["width"] <= 360 and width <= 361, f"{box} / {width}")
        bell.click()
        check(f"{design} : toucher la cloche ouvre les notifications", page.evaluate("() => window.__opened") == 1)
        page.evaluate("() => window.UCA_setUnread(0)")
        check(f"{design} : plus rien à lire : pastille masquée", page.locator("#appBellCount").is_hidden())
        page.evaluate("() => window.UCA_setUnread(150)")
        check(f"{design} : au-delà de 99 : « 99+ »", page.locator("#appBellCount").inner_text() == "99+")
        check(f"{design} : aucune erreur de page", not errors, "; ".join(errors[:3]))
        ctx.close()
    browser.close()

srv.shutdown()
print(f"\n{sum(results)}/{len(results)} vérifications OK")
sys.exit(0 if all(results) else 1)
