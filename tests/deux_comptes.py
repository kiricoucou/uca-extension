"""Deux comptes UCA de bout en bout, sur un faux Odin : synchronisations réelles de l'extension, allers-retours entre les
sessions, messagerie et Moodle ouverts dans un onglet. Rien d'un compte ne doit jamais apparaître chez l'autre.

Usage : python -I -X utf8 tests/deux_comptes.py      (UCA_SHOTS=<dossier> : captures d'écran)
"""
import base64
import datetime
import os
import sys
import urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import designs, granted_copy, launch  # noqa: E402

CYCLES = 12
SHOTS = os.environ.get("UCA_SHOTS")
results = []
MONTHS = "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split()
DAYS = "lundi mardi mercredi jeudi vendredi samedi dimanche".split()
ACCOUNTS = {
    "moi": {"mail": "moi.principal@etu.uca.fr", "name": "PRINCIPAL Moi", "course": "R1.01 Reseaux MOI", "grade": "14", "abs": 3},
    "ami": {"mail": "ami.thomas@etu.uca.fr", "name": "THOMAS Ami", "course": "R3.07 Algo AMI", "grade": "8", "abs": 7},
}


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {str(detail)[:300]}"), flush=True)


def page(title, body):
    return f"<!doctype html><html lang='fr'><head><meta charset='utf-8'><title>{title}</title></head><body>{body}</body></html>"


def odin(account, p):
    a = ACCOUNTS[account]
    day = datetime.date.today() + datetime.timedelta(days=1)
    if p == "edt":
        return page("EDT", f"<h1>Emploi du temps</h1><div>{DAYS[day.weekday()]} {day.day} {MONTHS[day.month - 1]} {day.year}</div>"
                           f"<div>08:30 - 10:30<br>{a['course']} CM<br>Enseignants : Alice Martin<br>Salle : Amphi A</div>")
    if p == "notes":
        row = lambda label: f"<tr><td>{label}</td><td>1</td><td>{a['grade']}</td><td>11</td><td>18</td><td>5</td></tr>"
        return page("Notes", "<table><thead><tr><th>Matière</th><th>Coeff</th><th>Note</th><th>Moy</th><th>Maxi</th><th>Mini</th></tr></thead><tbody>"
                             + row(f"UE 1.1 {a['name']}") + row(a["course"].replace(" ", " : ", 1)) + row("DS (sur 20.0)") + "</tbody></table>")
    if p == "absences":
        return page("Absences", f"<h1>Absences</h1><p>Nombre d'absences déclarées : {a['abs']}</p><p>Nombre d'absences justifiées : 0</p>"
                                f"<p>Nombre d'absences non justifiées : {a['abs']}</p>")
    return page("Accueil", f"<h1>Odin</h1><div>{a['name']}</div><div>Adresse mail : {a['mail']}</div>")


def fake_servers(ctx):
    """Chaque réponse dépend du cookie présent dans le navigateur, comme sur les vrais serveurs."""
    cdp = ctx.browser.new_browser_cdp_session()
    cookie_name = {"mail.uca.fr": "ZM_AUTH_TOKEN", "moodle2026.uca.fr": "MoodleSession"}

    def on_req(ev):
        url = urllib.parse.urlsplit(ev["request"]["url"])
        host, name = url.hostname, cookie_name.get(url.hostname, "TGC")
        domain = host if host in cookie_name else "ent.uca.fr"
        who = next((c["value"] for c in cdp.send("Storage.getCookies")["cookies"] if c["name"] == name and c["domain"].lstrip(".") == domain), None)
        code, headers, body = 200, [{"name": "Content-Type", "value": "text/html; charset=utf-8"}], ""
        if url.path == "/favicon.ico":
            code = 204
        elif host == "mail.uca.fr":
            body = page("Messagerie", f"<h1>Messagerie UCA</h1><p id='who'>{ACCOUNTS[who]['mail'] if who else 'Non connecté'}</p>")
        elif host.startswith("moodle"):
            body = page("Moodle", f"<h1>Moodle</h1><p id='who'>{ACCOUNTS[who]['name'] if who else 'Non connecté'}</p>")
        elif host == "ent.uca.fr":
            if who and url.path.startswith("/cas/login"):
                code, headers = 302, [{"name": "Location", "value": "https://odin.iut.uca.fr/etudiants/?p=edt"}]
            else:
                body = page("CAS", "<h1>Connexion UCA</h1><form></form>")
        elif who:
            body = odin(who, urllib.parse.parse_qs(url.query).get("p", [""])[0])
        else:
            code, headers = 302, [{"name": "Location", "value": "https://ent.uca.fr/cas/login?service=odin"}]
        cdp.send("Fetch.fulfillRequest", {"requestId": ev["requestId"], "responseCode": code, "responseHeaders": headers,
                                          "body": base64.b64encode(body.encode()).decode()})

    cdp.on("Fetch.requestPaused", on_req)
    cdp.send("Fetch.enable", {"patterns": [{"urlPattern": f"https://{h}/*"} for h in ("odin.iut.uca.fr", "ent.uca.fr", "mail.uca.fr", "moodle2026.uca.fr")]})


LOGIN = """async (who) => {
  const put = (url, name) => chrome.cookies.set({ url, name, value: who, path: '/', secure: true });
  await put('https://ent.uca.fr/', 'TGC'); await put('https://mail.uca.fr/', 'ZM_AUTH_TOKEN'); await put('https://moodle2026.uca.fr/', 'MoodleSession');
}"""
KEYS = "['uca_events','uca_releve_notes','uca_absences','uca_session_owners','uca_cookie_session','uca_active_session_id','uca_notes_history','uca_activity','uca_session_expired']"


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, ext=granted_copy(), viewport={"width": 1280, "height": 800})
        errors = []
        try:
            fake_servers(ctx)
            sw.evaluate("() => chrome.storage.local.set({ uca_settings: { moodleNotes: false }, uca_tour_done: true })")
            sw.evaluate("() => { globalThis.secondaryAdeLink = async () => null; }")
            ui = ctx.new_page(); ui.on("pageerror", lambda e: errors.append(str(e)))
            ui.goto(f"{base}/settings.html"); ui.wait_for_function("() => !!window.UCA_SESSIONS")
            data = lambda: sw.evaluate(f"() => chrome.storage.local.get({KEYS})")
            sync = lambda mode="resync": sw.evaluate("(m) => handleSync(m).then(() => 'ok', (e) => e.message)", mode)
            switch = lambda sid: ui.evaluate("(id) => UCA_SESSIONS.switchSession(id)", sid)

            def belongs(who, label):
                a, other = ACCOUNTS[who], ACCOUNTS["ami" if who == "moi" else "moi"]
                d = data()
                blob = str([d.get("uca_events"), d.get("uca_releve_notes"), d.get("uca_absences")])
                check(f"{label} : emploi du temps du bon compte", [a["course"] in str(e.get("title")) for e in d.get("uca_events") or []] == [True], d.get("uca_events"))
                check(f"{label} : notes du bon compte", a["name"] in str(d.get("uca_releve_notes")), d.get("uca_releve_notes"))
                check(f"{label} : absences du bon compte", (d.get("uca_absences") or {}).get("declarees") == a["abs"], d.get("uca_absences"))
                check(f"{label} : rien de l'autre compte", other["course"] not in blob and other["name"] not in blob, blob)

            def tabs(who, label):
                for url, expected in (("https://mail.uca.fr/zimbra/mail", ACCOUNTS[who]["mail"]), ("https://moodle2026.uca.fr/my/", ACCOUNTS[who]["name"])):
                    tab = ctx.new_page(); tab.goto(url)
                    shown = tab.locator("#who").inner_text()
                    check(f"{label} : {'messagerie' if 'mail' in url else 'Moodle'} ouverte avec le bon compte", shown == expected, shown)
                    if SHOTS and label.endswith(" 1"):
                        tab.screenshot(path=str(Path(SHOTS) / f"{'mail' if 'mail' in url else 'moodle'}-{who}.png"))
                    tab.close()

            def shot(name):
                if not SHOTS:
                    return
                tab = ctx.new_page(); tab.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); tab.wait_for_timeout(1500)
                tab.screenshot(path=str(Path(SHOTS) / f"{name}.png")); tab.close()

            # 1) compte principal
            sw.evaluate(LOGIN, "moi")
            check("principal : première synchronisation", sync() == "ok")
            belongs("moi", "principal")
            tabs("moi", "principal 1")
            shot("agenda-principal")

            # 2) session de l'ami : Chrome ne doit plus avoir ma connexion
            friend = ui.evaluate("async () => (await UCA_SESSIONS.createSession('Thomas')).id")
            left = sw.evaluate("() => chrome.cookies.getAll({ domain: 'uca.fr' }).then((l) => l.map((c) => c.value))")
            check("session d'ami neuve : aucun de mes cookies dans Chrome", "moi" not in left, left)
            d = data()
            check("session d'ami neuve : aucune de mes données", not d.get("uca_events") and not d.get("uca_releve_notes") and not d.get("uca_absences"), d)
            tab = ctx.new_page(); tab.goto("https://mail.uca.fr/zimbra/mail")
            check("session d'ami neuve : la messagerie ne montre pas la mienne", tab.locator("#who").inner_text() == "Non connecté"); tab.close()
            sw.evaluate(LOGIN, "ami")
            check("ami : première synchronisation", sync() == "ok")
            belongs("ami", "ami")
            tabs("ami", "ami 1")
            shot("agenda-ami")

            # 3) allers-retours répétés, avec synchronisation à chaque fois
            for i in range(2, CYCLES + 2):
                for who, sid in (("moi", "session_main"), ("ami", friend)):
                    label = f"{'principal' if who == 'moi' else 'ami'} {i}"
                    switch(sid)
                    belongs(who, f"{label} (avant synchro)") if i % 4 == 2 else None
                    check(f"{label} : synchronisation sans reconnexion", sync() == "ok")
                    belongs(who, label)
                    if i % 3 == 2:
                        tabs(who, label)
            owners = data().get("uca_session_owners") or {}
            check("chaque session a retenu son propre compte", sorted(owners.values()) == sorted(a["mail"] for a in ACCOUNTS.values()), owners)

            # 4) mauvaise connexion : l'ami se connecte alors que « Mon compte principal » est affiché
            switch("session_main")
            before = data()
            sw.evaluate(LOGIN, "ami")
            sync()
            after = data()
            for key in ("uca_events", "uca_releve_notes", "uca_absences", "uca_session_owners"):
                check(f"mauvais compte connecté : {key} inchangé", before.get(key) == after.get(key), after.get(key))
            sw.evaluate(LOGIN, "moi")
            check("bon compte reconnecté : la synchro repart", sync() == "ok")
            belongs("moi", "après refus")

            # 5) déconnexion : plus aucune connexion, les données restent
            res = ui.evaluate("() => chrome.runtime.sendMessage({ type: 'UCA_LOGOUT_REQUEST', mode: 'light' })")
            check("déconnexion acceptée", res and res.get("ok"), res)
            left = sw.evaluate("() => chrome.cookies.getAll({ domain: 'uca.fr' }).then((l) => l.map((c) => c.name))")
            check("déconnexion : plus aucun cookie uca.fr", not left, left)
            sw.evaluate("() => handleSync('background')")
            belongs("moi", "après déconnexion")
            tab = ctx.new_page(); tab.goto("https://mail.uca.fr/zimbra/mail")
            check("déconnexion : la messagerie demande de se connecter", tab.locator("#who").inner_text() == "Non connecté"); tab.close()
            switch(friend)
            left = sw.evaluate("() => chrome.cookies.getAll({ domain: 'uca.fr' }).then((l) => l.map((c) => c.value))")
            check("après déconnexion : la connexion de l'ami n'est pas ressortie", not left, left)

            # 6) suppression de la session de l'ami
            ui.evaluate("(id) => UCA_SESSIONS.deleteSession(id)", friend)
            d = data()
            check("session supprimée : retour au compte principal", d.get("uca_active_session_id") == "session_main", d.get("uca_active_session_id"))
            belongs("moi", "après suppression")
            check("aucune erreur JavaScript", not errors, errors[:2])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
