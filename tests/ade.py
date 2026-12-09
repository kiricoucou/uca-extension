"""Emploi du temps de la classe (ADE, edt.uca.fr) : lecture de l'export iCalendar, groupes de l'utilisateur, jours passés
reconstitués, filtre « emploi du temps personnel » (décoché = toute la classe). Données factices, aucun accès réseau.

Usage : python -I -X utf8 tests/ade.py
"""
import datetime
import socket
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import NO_REAL_SERVERS, ROOT, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def utc(d, h, m):
    """Heure locale d'aujourd'hui + d jours -> format iCalendar UTC."""
    t = (datetime.datetime.now().replace(hour=h, minute=m, second=0, microsecond=0) + datetime.timedelta(days=d)).astimezone(datetime.timezone.utc)
    return t.strftime("%Y%m%dT%H%M%SZ")


def vevent(d, h1, h2, title, room, desc):
    return (f"BEGIN:VEVENT\r\nDTSTAMP:20260101T000000Z\r\nDTSTART:{utc(d, h1, 0)}\r\nDTEND:{utc(d, h2, 0)}\r\nSUMMARY:{title}\r\n"
            f"LOCATION:{room}\r\nDESCRIPTION:{desc}\r\nUID:x{d}{h1}{title[:4]}\r\nEND:VEVENT\r\n")


def ics(events):
    return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//ADE//\r\n" + "".join(events) + "END:VCALENDAR\r\n"


# Classe : deux groupes de TP, un groupe de TD, un cours d'année entière ; passé (-3, -2 jours) et futur (+1, +2).
CLASS_ICS = ics([
    vevent(-3, 8, 10, "Prog1 : TP2", "B8", "\\n\\n1ATP2\\nSAFA KHODOR\\n\\n(Updated :21/07/2026 14\\:51)"),
    vevent(-3, 8, 10, "Prog1 : TP3", "B6", "\\n\\n1ATP3\\nSAFA KHODOR\\n\\n(Updated :21/07/2026 14\\:51)"),
    vevent(-3, 10, 12, "Math1 : TDA", "A5bis", "\\n\\n1ATDA\\nCOURSIMAULT DAVID"),
    vevent(-2, 14, 16, "Archi_res1 - CM", "A5\\, A5bis", "\\n\\n1A\\nFREITAS ANTONIO"),
    vevent(-2, 8, 10, "Com1 : TP1", "B7", "\\n\\n1ATP1\\nGIRAUD NADINE"),
    vevent(1, 8, 10, "Prog1 : TP2", "B8", "\\n\\n1ATP2\\nSAFA KHODOR"),
    vevent(1, 8, 10, "Prog1 : TP3", "B6", "\\n\\n1ATP3\\nSAFA KHODOR"),
    vevent(2, 10, 12, "Math1 : TDA", "A5bis", "\\n\\n1ATDA\\nCOURSIMAULT DAVID"),
])


def odin(d, h1, h2, title):
    t = datetime.date.today() + datetime.timedelta(days=d)
    return {"date": t.isoformat(), "year": t.year, "month": t.month - 1, "day": t.day, "startH": h1, "startM": 0, "endH": h2, "endM": 0,
            "title": title, "teacher": "", "room": "", "raw": "", "color": "#888"}


# Emploi du temps personnel (Odin) : le groupe TP2 + TDA, seulement à partir d'aujourd'hui ; hier n'a jamais été synchronisé.
ODIN_EVENTS = [odin(1, 8, 10, "Prog1 : TP2"), odin(2, 10, 12, "Math1 : TDA"), odin(1, 14, 16, "Prog1 : TP2"), odin(2, 8, 10, "Math1 : TDA")]


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close(); return port


def main():
    # ---------- fonctions pures (page vierge)
    with sync_playwright() as p:
        browser = p.chromium.launch(args=[NO_REAL_SERVERS])
        page = browser.new_page()
        page.set_content("<html></html>")
        page.add_script_tag(path=str(ROOT / "core" / "ade.js"))
        A = "window.UCA_ADE"
        good = "https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=2419,1092,16432&projectId=4&calType=ical&nbWeeks=8&displayConfigId=128"
        n = page.evaluate(f"(u) => {A}.normalizeAdeUrl(u)", good)
        check("adresse ADE : normalisée (ressources, projet, configuration)", n == "https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=2419,1092,16432&projectId=4&calType=ical&displayConfigId=128", str(n))
        for bad in ("https://evil.example/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=1&projectId=4",
                    "http://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=1&projectId=4",
                    "https://edt.uca.fr/autre.jsp?resources=1&projectId=4",
                    "https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=1;DROP&projectId=4",
                    "javascript:alert(1)", ""):
            check(f"adresse ADE refusée : {bad[:45] or 'vide'}", page.evaluate(f"(u) => {A}.normalizeAdeUrl(u)", bad) is None)
        check("plage : l'adresse porte firstDate et lastDate", page.evaluate(f"(u) => {A}.adeRangeUrl(u, '2026-09-01', '2027-01-31')", n).endswith("&firstDate=2026-09-01&lastDate=2027-01-31"))
        check("année universitaire : 1er septembre", page.evaluate(f"() => [{A}.academicYearStart(new Date(2026, 10, 3)), {A}.academicYearStart(new Date(2027, 2, 3))]") == ["2026-09-01", "2026-09-01"])
        evs = page.evaluate(f"(t) => {A}.parseAdeIcs(t)", CLASS_ICS)
        check("export : 8 cours lus", len(evs) == 8, str(len(evs)))
        tp2 = next(e for e in evs if e["title"] == "Prog1 : TP2" and e["date"] > datetime.date.today().isoformat())
        check("export : groupe, enseignant, salle, heures locales", tp2["group"] == "1ATP2" and tp2["teacher"] == "SAFA KHODOR" and tp2["room"] == "B8" and tp2["startH"] == 8 and tp2["endH"] == 10, str(tp2))
        cm = next(e for e in evs if "Archi" in e["title"])
        check("export : cours de toute l'année (groupe 1A), salles séparées", cm["group"] == "1A" and cm["room"] == "A5, A5bis", str(cm))
        groups = page.evaluate(f"([o, c]) => {A}.deriveMyGroups(o, c)", [ODIN_EVENTS, evs])
        check("groupes retrouvés via Odin (intitulés écrits comme sur Odin)", groups == ["1ATDA", "1ATP2"], str(groups))
        mine = page.evaluate(f"([c, g]) => {A}.personalFromClass(c, g)", [evs, groups])
        check("emploi du temps personnel tiré de la classe : sans les autres groupes", all(e["group"] in ("1ATP2", "1ATDA", "1A") for e in mine) and len(mine) == 5, str(len(mine)))
        filled = page.evaluate(f"([o, m]) => {A}.fillPast(o, m)", [ODIN_EVENTS, mine])
        past = [e for e in filled if e["date"] < datetime.date.today().isoformat()]
        check("passé reconstitué : 3 cours des jours passés ajoutés (TP2, TDA, CM)", sorted(e["title"] for e in past) == ["Archi_res1 - CM", "Math1 : TDA", "Prog1 : TP2"], str([e["title"] for e in past]))
        kept = [e for e in filled if e["date"] >= datetime.date.today().isoformat()]
        check("passé reconstitué : les cours d'Odin d'aujourd'hui et du futur ne bougent pas", len(kept) == len(ODIN_EVENTS))
        browser.close()

    # ---------- le script injecté dans la page ADE doit tourner seul (il ne voit rien de background.js)
    source = (ROOT / "background.js").read_text(encoding="utf-8")
    start = source.index("async function adePageDiscover()")
    injected = source[start:source.index(chr(10) + "}", start) + 2]
    fake = """<body style="margin:0"><div id="bar" style="position:fixed;top:5px;right:5px;display:none">
      <table class="x-btn x-btn-icon" style="display:inline-table"><tr><td><button>P</button></td></tr></table>
      <table class="x-btn x-btn-icon" style="display:inline-table"><tr><td><button id="exp">E</button></td></tr></table></div><div id="logdetail"></div>
      <script>setTimeout(() => bar.style.display = 'block', 600);
      exp.onclick = () => setTimeout(() => { const g = document.createElement('button'); g.textContent = 'Générer URL'; g.onclick = () => setTimeout(() => {
        logdetail.innerHTML = '<a href="https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=1&projectId=4&calType=ical">x</a>'; }, 400); document.body.appendChild(g); }, 400);</script></body>"""
    with sync_playwright() as p:
        browser = p.chromium.launch(args=[NO_REAL_SERVERS])
        page = browser.new_page(viewport={"width": 1000, "height": 700})
        page.set_content(fake)
        try:
            found = page.evaluate("(" + injected + ")()")
        except Exception as e:
            found = {"error": str(e)[:200]}
        check("page ADE factice : l'adresse d'export est trouvée par le script injecté", "anonymous_cal" in str(found.get("href", "")), str(found))
        # aucune ressource affichée (mauvais projet) : ADE refuse ; avec le bon projet, l'export aboutit
        page.set_content(fake.replace("exp.onclick = () =>", "exp.onclick = () => !window.chosen ? document.body.insertAdjacentHTML('beforeend', '<div id=\"warn\">Veuillez sélectionner une ressource<button onclick=\"this.parentNode.remove()\">Ok</button></div>') :"))
        none = page.evaluate("(" + injected + ")()")
        check("aucune classe choisie : le script le signale", none.get("error") == "ressource", str(none))
        page.evaluate("() => { window.chosen = true; }")
        page.evaluate("() => { const w = document.getElementById('warn'); if (w) w.remove(); }")
        found = page.evaluate("(" + injected + ")()")
        check("bon projet : l'adresse d'export est trouvée", "anonymous_cal" in str(found.get("href", "")), str(found))

        # erreur interne d'ADE (« The call failed on the server ») : la boîte est fermée et l'export recommence
        ouvre_erreur = ("(() => { const d = document.createElement('div'); d.className = 'eb'; d.textContent = 'The call failed on the server; see server log for details'; "
                        "const b = document.createElement('button'); b.className = 'eb'; b.textContent = 'OK'; b.onclick = () => document.querySelectorAll('.eb').forEach((e) => e.remove()); document.body.append(d, b); })()")
        err_fake = fake.replace("exp.onclick = () => setTimeout(", "exp.onclick = () => (window.n = (window.n || 0) + 1) === 1 ? " + ouvre_erreur + " : setTimeout(", 1)
        page.set_content(err_fake)
        retry = page.evaluate("(" + injected + ")()")
        check("erreur serveur d'ADE : reprise automatique, l'adresse est trouvée au 2e essai", "anonymous_cal" in str(retry.get("href", "")) and page.evaluate("() => window.n") >= 2, str(retry))
        # bouclier : un vrai clic de l'utilisateur est bloqué, les clics de l'extension passent
        a = source.index("function adeShieldPage()")
        shield = source[a:source.index(chr(10) + "}", a) + 2]
        page.set_content(fake + '<button id="probe" style="position:fixed;left:10px;top:300px;width:60px;height:30px" onclick="window.__hits=(window.__hits||0)+1">p</button>')
        page.evaluate("(" + shield + ")()")
        check("bouclier : la carte « ne touche à rien » est affichée", page.locator("#ucaAdeShield").is_visible())
        page.mouse.click(30, 315); page.keyboard.press("Enter")
        check("bouclier : un vrai clic de l'utilisateur est bloqué", (page.evaluate("() => window.__hits") or 0) == 0)
        page.evaluate("() => document.getElementById('probe').click()")
        check("bouclier : le clic de l'extension passe", page.evaluate("() => window.__hits") == 1)
        check("bouclier : barre de progression 0-100 % présente (progressbar ARIA, 20 % au départ)", page.evaluate("() => { const t = document.getElementById('ucaAdeShieldTrack'); return t && t.getAttribute('role') === 'progressbar' && t.getAttribute('aria-valuenow') === '20'; }"))
        a2 = source.index("function adeShieldProgress(")
        progf = source[a2:source.index(chr(10) + "}", a2) + 2]
        page.evaluate("(" + progf + ")(60, 'Étape test')")
        page.evaluate("(" + progf + ")(30, 'Ne doit pas reculer')")
        check("bouclier : la barre avance, n'affiche jamais moins qu'avant et nomme l'étape", page.evaluate("() => [document.getElementById('ucaAdeShieldTrack').getAttribute('aria-valuenow'), document.getElementById('ucaAdeShieldPct').textContent]") == ["60", "60 %"])
        found = page.evaluate("(" + injected + ")()")
        check("bouclier posé : l'adresse d'export est quand même trouvée", "anonymous_cal" in str(found.get("href", "")), str(found))

        # flux RSS : « Ok » dans le dialogue « Flux RSS » fait ouvrir l'adresse du flux (window.open) ; on la capte et on en tire le lien iCalendar
        rss_fake = """<body style="margin:0"><div style="position:fixed;top:5px;right:5px">
          <table class="x-btn x-btn-icon" style="display:inline-table"><tr><td><button id="pr">P</button></td></tr></table>
          <table class="x-btn x-btn-icon" style="display:inline-table"><tr><td><button id="ex">E</button></td></tr></table>
          <table class="x-btn x-btn-icon" style="display:inline-table"><tr><td><button id="rss">R</button></td></tr></table>
          <table class="x-btn x-btn-icon" style="display:inline-table"><tr><td><button id="cfg">W</button></td></tr></table></div>
          <script>window.__opened = []; const realOpen = window.open; window.open = (u) => { window.__opened.push(String(u)); return null; };
          pr.onclick = () => { window.__print = 1; }; ex.onclick = () => { window.__export = 1; };
          rss.onclick = () => setTimeout(() => { const d = document.createElement('div'); d.id = 'dlg'; d.textContent = 'Flux RSS Ce module permet de s abonner au flux rss';
            const ok = document.createElement('button'); ok.textContent = 'Ok'; ok.onclick = () => { window.__oks = (window.__oks || 0) + 1; window.open('/direct/gwtdirectplanning/rss?projectId=4&resources=2419,1092,16432&cliendId=0&nbDays=15&since=0'); d.remove(); };
            const no = document.createElement('button'); no.textContent = 'Annuler'; no.onclick = () => d.remove(); d.append(ok, no); document.body.appendChild(d); }, 300);</script></body>"""
        page.set_content(rss_fake)
        flux = page.evaluate("(" + injected + ")()")
        check("flux RSS : lien iCalendar construit depuis l'adresse du flux (ressources de la classe)", flux.get("href") == "https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=2419,1092,16432&projectId=4&calType=ical", str(flux))
        check("flux RSS : essayé en premier (ni Imprimer ni Exporter cliqués)", page.evaluate("() => [window.__print, window.__export]") == [None, None])
        check("flux RSS : aucun onglet ouvert pour de bon (window.open restauré)", page.evaluate("() => window.open === realOpen || String(window.open).includes('__opened')"))
        browser.close()

    # ---------- extension : synchro de la classe (réseau simulé)
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1280, "height": 800})
        sw.evaluate("(a) => chrome.storage.local.set({ uca_ade_url: a[0], uca_events: a[1] })", [
            "https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=2419,1092,16432&projectId=4&calType=ical&displayConfigId=128", ODIN_EVENTS])
        sw.evaluate("""(t) => { globalThis.__asked = []; globalThis.fetch = async (u, o) => { globalThis.__asked.push([String(u), o && o.credentials]); return new Response(t, { status: 200 }); }; }""", CLASS_ICS)
        res = sw.evaluate("() => syncClassSchedule()")
        asked = [a for a in sw.evaluate("() => globalThis.__asked") if "anonymous_cal" in a[0]]
        check("synchro classe : une seule requête, sans cookie, avec dates de début et de fin", len(asked) == 1 and asked[0][1] == "omit" and "firstDate=" in asked[0][0] and "lastDate=" in asked[0][0], str(asked))
        st = sw.evaluate("() => chrome.storage.local.get(['uca_class_events', 'uca_my_groups', 'uca_events', 'uca_class_sync'])")
        check("synchro classe : 8 cours de la classe enregistrés à part", len(st["uca_class_events"]) == 8 and res["count"] == 8)
        check("synchro classe : groupes de l'utilisateur retenus", st["uca_my_groups"] == ["1ATDA", "1ATP2"], str(st["uca_my_groups"]))
        check("synchro classe : jours passés ajoutés à l'emploi du temps personnel", len([e for e in st["uca_events"] if e["date"] < datetime.date.today().isoformat()]) == 3, str(len(st["uca_events"])))
        sw.evaluate("() => { globalThis.fetch = async () => new Response('<html>erreur</html>', { status: 200 }); }")
        err = sw.evaluate("() => syncClassSchedule().then(() => null, (e) => String(e.message))")
        check("réponse inattendue : erreur claire, données conservées", bool(err) and len(sw.evaluate("() => chrome.storage.local.get('uca_class_events').then((d) => d.uca_class_events)")) == 8, str(err))
        none = sw.evaluate("() => chrome.storage.local.remove('uca_ade_url').then(() => syncClassSchedule())")
        check("sans adresse enregistrée : rien n'est tenté (pas de fenêtre de connexion en synchro silencieuse)", none is None)
        ctx.close()

    # ---------- pages : filtre « emploi du temps personnel » dans les 4 designs
    port = free_port()
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(ROOT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(args=[NO_REAL_SERVERS])
            data = seed()
            for design in ("anime", "professionnel", "lumen", "carnet"):
                ctx = browser.new_context(viewport={"width": 1400, "height": 900})
                page = ctx.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(f"http://127.0.0.1:{port}/app/index.html"); page.wait_for_timeout(300)
                store = dict(data); store["uca_design"] = design
                classev = page.evaluate("""(args) => { const [n] = args; const out = []; for (let i = 0; i < n; i++) { const d = new Date(); d.setDate(d.getDate() + (i % 5)); const p = (x) => String(x).padStart(2, '0');
                    out.push({ date: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()), year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), startH: 8 + (i % 3) * 2, startM: 0, endH: 10 + (i % 3) * 2, endM: 0, title: 'Classe' + i + ' : TP' + (i % 4 + 1), teacher: 'X', room: 'Z', raw: '', group: '1ATP' + (i % 4 + 1), color: '#888' }); } return out; }""", [20])
                store["uca_class_events"] = classev; store["uca_my_groups"] = ["1ATP2"]
                page.evaluate("(s) => localStorage.setItem('uca_store', JSON.stringify(s))", store)
                page.goto(f"http://127.0.0.1:{port}/designs/{design}/agenda.html"); page.wait_for_timeout(1200)
                page.locator("#filterBtn").click(); page.wait_for_timeout(400)
                cb = page.locator("#scopePersonal")
                check(f"{design} : « Emploi du temps personnel » coché par défaut", cb.count() == 1 and cb.is_checked())
                perso = page.locator(".event-card").count()
                cb.uncheck(); page.wait_for_timeout(600)
                check(f"{design} : décoché → emploi du temps de la classe (autres groupes visibles)", "Classe" in page.locator(".view.active").first.inner_text() or page.locator(".event-card").count() != perso, f"{perso} -> {page.locator('.event-card').count()}")
                check(f"{design} : vue classe → pas de liste de matières, mais des choix par type et par groupe", page.locator("#filterPanel .fp-list").count() == 0 and page.locator("#filterPanel .fp-chip[data-value='1ATP2']").count() == 1 and page.locator("#filterPanel .fp-chip[data-value='TP']").count() == 1)
                check(f"{design} : par défaut rien n'est coché (tout est affiché)", page.locator("#filterPanel .fp-chip.on").count() == 0)
                tous = page.locator(".event-card").count()
                page.locator("#filterPanel .fp-chip[data-value='1ATP2']").click(); page.wait_for_timeout(500)
                un = page.locator(".event-card").count()
                check(f"{design} : choisir le groupe 1ATP2 n'affiche que ses cours", 0 < un < tous, f"{tous} -> {un}")
                page.locator("#filterPanel .fp-chip[data-value='1ATP3']").click(); page.wait_for_timeout(500)
                check(f"{design} : choix multiple : 1ATP2 + 1ATP3 affiche plus de cours", page.locator(".event-card").count() > un, f"{un} -> {page.locator('.event-card').count()}")
                page.locator("#classFilterReset").click(); page.wait_for_timeout(500)
                check(f"{design} : « Tout afficher » rétablit tous les cours", page.locator(".event-card").count() == tous and page.locator("#filterPanel .fp-chip.on").count() == 0)
                page.locator("#scopePersonal").check(); page.wait_for_timeout(500)
                check(f"{design} : recoché → retour à l'emploi du temps personnel", page.locator(".event-card").count() == perso and page.locator("#filterPanel .fp-chip").count() > 0, f"{perso} / {page.locator('.event-card').count()}")
                store["uca_class_events"] = []
                page.evaluate("(s) => localStorage.setItem('uca_store', JSON.stringify(s))", store)
                page.reload(); page.wait_for_timeout(1200)
                page.locator("#filterBtn").click(); page.wait_for_timeout(300)
                page.locator("#scopeClass").check(); page.wait_for_timeout(500)
                red = page.locator("#filterPanel .fp-class-missing")
                check(f"{design} : classe non chargée → message rouge dans le panneau", red.count() == 1 and red.is_visible() and "non chargé" in red.inner_text())
                page.keyboard.press("Escape"); page.evaluate("() => document.body.click()"); page.wait_for_timeout(300)
                page.reload(); page.wait_for_timeout(1200)
                check(f"{design} : classe non chargée → petite barre d'information", page.locator("#classMissing").is_visible())
                geo = page.evaluate("() => { const r = document.getElementById('classMissing').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight }; }")
                check(f"{design} : la barre ne cache pas le centre de l'agenda (elle reste en bas)", geo["top"] > geo["h"] * 0.6, str(geo))
                check(f"{design} : le planning personnel reste affiché", page.locator(".event-card, .m-card, .agenda-item, .ev-title").count() > 0)
                page.locator("#filterBtn").click(); page.wait_for_timeout(300)
                page.locator("#scopePersonal").check(); page.wait_for_timeout(500)
                check(f"{design} : retour au personnel → message retiré", page.locator("#classMissing").count() == 0)
                check(f"{design} : aucune erreur JavaScript", not errors, "; ".join(errors)[:200])
                ctx.close()
            browser.close()
    finally:
        server.terminate()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
