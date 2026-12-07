"""Serveur Odin/CAS local factice pour tester toute la chaîne de synchronisation de bout en bout
(extension -> onglets Odin -> parsing HTML/texte -> stockage Chrome -> affichage dans agenda.html).

Usage : python -I -X utf8 tests/faux_odin.py
"""
import datetime
import http.server
import socketserver
import sys
import threading
import urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import designs, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


MONTHS_FR = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
]
DAYS_FR = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]


def fr_day(d):
    return f"{DAYS_FR[d.weekday()]} {d.day} {MONTHS_FR[d.month - 1]} {d.year}"


class FakeOdinState:
    def __init__(self):
        self.mode = "ok"  # "ok" | "expired" | "maintenance"
        self.logged_in = True
        today = datetime.date.today()
        d1 = today + datetime.timedelta(days=1)
        d2 = today + datetime.timedelta(days=2)
        self.d1 = d1
        self.d2 = d2

    def html_edt(self):
        return f"""<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Odin EDT</title></head><body>
<h1>Emploi du temps</h1>
<div>{fr_day(self.d1)}</div>
<div>08:30 - 10:30<br>R1.01 Initiation Dev CM<br>Enseignants : Alice Martin<br>Salle : Amphi A</div>
<div>14:00 - 16:00<br>R1.02 Examen DS Architecture<br>Enseignants : Paul Durand<br>Salle : B1-04</div>
<div>{fr_day(self.d2)}</div>
<div>10:00 - 12:00<br>SAE1.01 Projet TP<br>Enseignants : Claire Bernard<br>Salle : Info 2</div>
</body></html>"""

    def html_notes(self):
        return """<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Odin Notes</title></head><body>
<h1>Relevé de notes</h1>
<table>
  <thead><tr><th>Matière</th><th>Coeff</th><th>Note</th><th>Moy</th><th>Maxi</th><th>Mini</th></tr></thead>
  <tbody>
    <tr><td>UE 1.1 Développer</td><td>1</td><td>13,5</td><td></td><td></td><td></td></tr>
    <tr><td>R1.01 : Initiation Dev</td><td>1</td><td>14</td><td>11,5</td><td>18</td><td>5</td></tr>
    <tr><td>TP noté (sur 20.0)</td><td>1</td><td>14</td><td>11,5</td><td>18</td><td>5</td></tr>
    <tr><td>UE 1.2 Architecture</td><td>1</td><td>9,2</td><td></td><td></td><td></td></tr>
    <tr><td>R1.02 : Architecture</td><td>2</td><td>9,2</td><td>10,1</td><td>16</td><td>3</td></tr>
    <tr><td>Examen DS (sur 20.0)</td><td>2</td><td>9,2</td><td>10,1</td><td>16</td><td>3</td></tr>
  </tbody>
</table>
</body></html>"""

    def html_absences(self):
        return """<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Odin Absences</title></head><body>
<h1>Absences</h1>
<p>Nombre d'absences déclarées : 3</p>
<p>Nombre d'absences justifiées : 2</p>
<p>Nombre d'absences non justifiées : 1</p>
<p>Nombre d'absences avec motifs présentés : 2</p>
<p>Nombre d'absences journées non justifiées : 1</p>
<div id="id_liste_justifications">
  • Du 10/11/2026 à 08h30 au 10/11/2026 à 10h30 (Déposée le 10/11/2026 à 18h00) <img alt="Justifiée" src="ok.png"> Motif : Certificat médical
</div>
</body></html>"""

    def html_maintenance(self):
        return """<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Maintenance</title></head><body>
<h1>Site en maintenance</h1>
<p>Les équipes sont mobilisées pour rétablir le service. Merci de ne pas ouvrir de ticket au support.</p>
</body></html>"""

    def html_cas(self):
        return """<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>CAS UCA</title></head><body>
<h1>Connexion UCA</h1>
<form method="post" action="/cas/login"><button type="submit">Se connecter</button></form>
</body></html>"""


def start_server(state: FakeOdinState):
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _send(self, code, body, ctype="text/html; charset=utf-8", location=None):
            raw = body.encode("utf-8") if isinstance(body, str) else body
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(raw)))
            if location:
                self.send_header("Location", location)
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            u = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(u.query)
            if u.path.startswith("/cas/login"):
                if state.logged_in:
                    self._send(302, "", location="https://odin.iut.uca.fr/etudiants/?p=edt")
                else:
                    self._send(200, state.html_cas())
                return
            if state.mode == "expired" or not state.logged_in:
                self._send(302, "", location="https://ent.uca.fr/cas/login?service=https%3A%2F%2Fodin.iut.uca.fr%2Fportail%2F")
                return
            if state.mode == "maintenance":
                self._send(200, state.html_maintenance())
                return
            p = qs.get("p", ["edt"])[0]
            if p == "edt":
                self._send(200, state.html_edt())
            elif p == "notes":
                self._send(200, state.html_notes())
            elif p == "absences":
                self._send(200, state.html_absences())
            else:
                self._send(200, state.html_edt())

    class ThreadedTCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
        daemon_threads = True

    srv = ThreadedTCPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def bridge_routes(ctx, port):
    import base64
    import urllib.request

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None

    opener = urllib.request.build_opener(NoRedirect())
    cdp = ctx.browser.new_browser_cdp_session()

    def on_req(ev):
        req_id = ev["requestId"]
        raw_url = ev["request"]["url"]
        url = urllib.parse.urlsplit(raw_url)
        if url.path == "/favicon.ico":
            cdp.send("Fetch.fulfillRequest", {"requestId": req_id, "responseCode": 204, "responseHeaders": []})
            return
        target = f"http://127.0.0.1:{port}{url.path}" + (f"?{url.query}" if url.query else "")
        try:
            resp = opener.open(target, timeout=5)
            code = resp.status
            body = resp.read()
            hdrs = [{"name": k, "value": v} for k, v in resp.headers.items() if k.lower() in ("content-type", "location")]
        except urllib.error.HTTPError as e:
            code = e.code
            body = e.read()
            hdrs = [{"name": k, "value": v} for k, v in e.headers.items() if k.lower() in ("content-type", "location")]
        cdp.send("Fetch.fulfillRequest", {
            "requestId": req_id,
            "responseCode": code,
            "responseHeaders": hdrs,
            "body": base64.b64encode(body).decode("ascii"),
        })

    cdp.on("Fetch.requestPaused", on_req)
    cdp.send("Fetch.enable", {"patterns": [{"urlPattern": "https://odin.iut.uca.fr/*"}, {"urlPattern": "https://ent.uca.fr/*"}]})
    return cdp


def main():
    state = FakeOdinState()
    srv = start_server(state)
    port = srv.server_address[1]
    errors = []

    try:
        with sync_playwright() as p:
            ctx, sw, base = launch(p, viewport={"width": 1280, "height": 800})
            bridge_routes(ctx, port)
            sw.evaluate("() => chrome.storage.local.set({ uca_settings: { moodleNotes: false }, uca_usage: { v: 'odin', at: Date.now() }, uca_tour_seen: 'done' })")

            # 1) Synchro complète réussie via le serveur Odin local (mode="resync")
            res1 = sw.evaluate("""() => handleSync('resync').then(() => 'ok', e => e.message)""")
            check("faux Odin : synchro complète réussie", res1 == "ok", str(res1))

            stored = sw.evaluate("""() => chrome.storage.local.get(['uca_events', 'uca_releve_notes', 'uca_absences', 'uca_session_expired', 'uca_last_sync'])""")
            evs = stored.get("uca_events") or []
            check("faux Odin : 3 cours lus et enregistrés", len(evs) == 3, str(evs))
            check("faux Odin : salles/enseignants extraits", any("Amphi A" in (e.get("room") or "") and "Alice Martin" in (e.get("teacher") or "") for e in evs), str(evs))
            ues = (stored.get("uca_releve_notes") or {}).get("ue") or []
            check("faux Odin : 2 UE lues depuis le relevé HTML", len(ues) == 2 and ues[0].get("note") == 13.5, str(ues))
            ab = stored.get("uca_absences") or {}
            check("faux Odin : compteurs + déclaration d'absence lus", ab.get("declarees") == 3 and ab.get("nonJustifiees") == 1 and len(ab.get("declarations") or []) == 1, str(ab))
            check("faux Odin : session marquée active", stored.get("uca_session_expired") is False)

            # Affichage réel dans agenda.html
            pg = ctx.new_page()
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
            pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html")
            pg.wait_for_timeout(800)

            notes_btn_txt = pg.locator("#notesWrap").inner_text()
            abs_btn_txt = pg.locator("#absencesWrap").inner_text()
            check("faux Odin -> agenda : pastille UE sur Notes (✓ 1 ✗ 1)", "1" in notes_btn_txt, notes_btn_txt)
            check("faux Odin -> agenda : compteur d'absences sur bouton Absences", "(1)" in abs_btn_txt, abs_btn_txt)

            pg.locator("#notesBtn").click()
            pg.wait_for_timeout(300)
            notes_txt = pg.locator("#notesPanel").inner_text()
            check("faux Odin -> agenda : notes R1.01 et R1.02 affichées", "R1.01" in notes_txt and "14" in notes_txt and "R1.02" in notes_txt)

            pg.locator("#absencesBtn").click()
            pg.wait_for_timeout(300)
            abs_txt = pg.locator("#absencesPanel").inner_text()
            check("faux Odin -> agenda : déclaration « Certificat médical » affichée", "Certificat médical" in abs_txt, abs_txt[:200])
            pg.close()

            # 2) Odin en maintenance : erreur remontée + anciennes données conservées
            state.mode = "maintenance"
            res2 = sw.evaluate("""() => handleSync('resync').then(() => 'ok', e => ({ msg: e.message, maint: !!e.maintenance }))""")
            check("faux Odin maintenance : erreur explicite retournée", isinstance(res2, dict) and res2.get("maint") is True, str(res2))
            after_maint = sw.evaluate("""() => chrome.storage.local.get(['uca_events', 'uca_scrape_issues'])""")
            check("faux Odin maintenance : cours précédents conservés", len(after_maint.get("uca_events") or []) == 3)
            check("faux Odin maintenance : problème mémorisé", (after_maint.get("uca_scrape_issues") or {}).get("edt", {}).get("issue") == "maintenance", str(after_maint.get("uca_scrape_issues")))

            # 3) Session CAS expirée en synchro de fond : session_expired = true sans écraser les cours
            state.mode = "expired"
            state.logged_in = False
            sw.evaluate("""() => handleSync('background')""")
            after_exp = sw.evaluate("""() => chrome.storage.local.get(['uca_events', 'uca_session_expired'])""")
            check("faux Odin CAS expiré : uca_session_expired passé à true", after_exp.get("uca_session_expired") is True, str(after_exp.get("uca_session_expired")))
            check("faux Odin CAS expiré : cours conservés", len(after_exp.get("uca_events") or []) == 3)

            ctx.close()
    finally:
        srv.shutdown()

    check("faux Odin : aucune erreur JavaScript dans agenda", not errors, "; ".join(errors))
    ok_n = sum(1 for r in results if r)
    print(f"\n{ok_n}/{len(results)} vérifications OK")
    sys.exit(0 if ok_n == len(results) else 1)


if __name__ == "__main__":
    main()
