"""Planning de révision (core/revision.js) : séances dans les trous réels, étalées avant l'examen, ajoutées aux devoirs. 6 designs.

Usage : python -I -X utf8 tests/revision.py [dossier_captures]
"""
import datetime
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else None
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {str(detail)[:300]}"))


def ev(d, sh, eh, title, **k):
    return {"date": d.isoformat(), "year": d.year, "month": d.month - 1, "day": d.day, "startH": sh, "startM": 0, "endH": eh, "endM": 0,
            "title": title, "teacher": "", "room": "", "raw": title, "color": "#888", **k}


CALC = """([events, exams, opts, now]) => UCA_REVISION.plan(events, exams.map((e) => ({ title: e.title, subject: '', start: new Date(e.year, e.month, e.day, e.startH).getTime() })), opts, now)"""


def main():
    day0 = datetime.date(2026, 12, 7)   # un lundi : calcul indépendant du jour du test
    now = int(datetime.datetime(2026, 12, 7, 7, 0).timestamp() * 1000)
    D = lambda n: day0 + datetime.timedelta(days=n)
    cours = [ev(D(n), 9, 17, f"Cours {n}") for n in range(0, 12) if D(n).weekday() < 5]
    exam, exam2 = ev(D(11), 9, 11, "R1.01 DS"), ev(D(11), 14, 16, "R1.02 DS")
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1300, "height": 850}); time.sleep(3)
        pg = ctx.new_page(); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); pg.wait_for_timeout(700)
        run = lambda e, x, o=None, n=now: pg.evaluate(CALC, [e, x, o or {}, n])

        r = run(cours + [exam, exam2], [exam, exam2]); s = r["sessions"]
        T = lambda ms: datetime.datetime.fromtimestamp(ms / 1000)
        clash = [x for x in s for c in cours + [exam, exam2] if x["start"] < datetime.datetime(c["year"], c["month"] + 1, c["day"], c["endH"]).timestamp() * 1000 and x["end"] > datetime.datetime(c["year"], c["month"] + 1, c["day"], c["startH"]).timestamp() * 1000]
        check("deux examens : 4 séances chacun, rien ne manque", len(s) == 8 and r["short"] == [], (len(s), r["short"]))
        check("aucune séance pendant un cours", not clash, clash)
        check("aucune séance l'une sur l'autre", all(a["end"] <= b["start"] for a, b in zip(s, s[1:])))
        check("entre 9 h et 20 h, toujours avant le jour de l'examen", all(T(x["start"]).hour >= 9 and T(x["end"]) <= T(x["end"]).replace(hour=20, minute=0) and T(x["start"]).date() < D(11) for x in s))
        per = {}
        for x in s: per[T(x["start"]).date()] = per.get(T(x["start"]).date(), 0) + 1
        check("deux séances par jour au plus, étalées sur au moins 4 jours", max(per.values()) <= 2 and len(per) >= 4, per)
        check("une séance la veille de l'examen", D(10) in per, per)
        check("sans week-end : aucun samedi ni dimanche", all(T(x["start"]).weekday() < 5 for x in run(cours, [exam], {"weekend": False})["sessions"]))
        full = [ev(D(n), 8, 21, "Plein") for n in range(0, 11)]
        r = run(full, [exam]); check("aucun trou : rien d'inventé, le manque est annoncé", r["sessions"] == [] and r["short"][0]["missing"] == 4, r)
        r = run([ev(D(n), 8, 21, "Annulé", cancelled=True) for n in range(0, 11)], [exam]); check("cours annulés : place libre", len(r["sessions"]) == 4)
        late = int(datetime.datetime(2026, 12, 17, 18, 40).timestamp() * 1000)
        r = run([], [exam], {}, late); check("veille au soir : jamais dans le passé", all(x["start"] >= late for x in r["sessions"]) and r["short"], r)
        r = run([], [exam], {"hours": "abc", "minutes": -5, "from": 22, "to": 3, "perDay": 999}); check("réglages absurdes bornés", all(x["end"] > x["start"] for x in r["sessions"]), r)
        t = pg.evaluate("([s, n]) => UCA_REVISION.toTasks([{ id: 'a', title: 'Moi', done: false }, { id: 'rev-old-0', title: 'Vieux', done: false }, { id: 'rev-old-1', title: 'Fait', done: true }], s, n).map((t) => t.title)", [s[:1], now])
        check("refaire le planning : anciennes séances remplacées, le reste gardé", t[:2] == ["Moi", "Fait"] and "Vieux" not in t and len(t) == 3, t)
        pg.close()

        d = dict(seed()); today = datetime.date.today()
        d["uca_events"] = [e for e in d["uca_events"]] + [ev(today + datetime.timedelta(days=9), 9, 11, "R1.02 Web Examen")]
        d["uca_tasks"] = [{"id": "keep", "title": "Mon devoir", "subject": "", "due": "", "done": False, "created": 1}]
        for x in designs():
            sw.evaluate("(d) => chrome.storage.local.set(d)", d)
            pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(f"{base}/{x['folder']}/agenda.html"); pg.wait_for_timeout(900)
            pg.evaluate("() => document.getElementById('tasksBtn').click()"); pg.wait_for_timeout(300)
            pg.locator("#tkRevisionBtn").click(); pg.wait_for_selector("#ucaRevision"); pg.wait_for_timeout(150)
            if OUT and x["id"] in ("studio", "anime"): OUT.mkdir(parents=True, exist_ok=True); pg.screenshot(path=str(OUT / f"revision-{x['id']}.png"))
            n = pg.locator("#ucaRevision .rv-row").count()
            box = pg.locator("#ucaRevision .ux-box").evaluate("(b) => b.scrollWidth <= b.clientWidth + 1")
            check(f"{x['id']} : cases à cocher carrées", pg.evaluate("() => [...document.querySelectorAll('#ucaRevision input[type=checkbox]')].every((c) => c.offsetWidth <= 24 && c.offsetHeight <= 24)"))
            pg.locator("#ucaRevision .rv-exams input").first.uncheck()
            check(f"{x['id']} : aucun examen coché, pas de bouton d'ajout", not pg.locator("#rvAdd").is_visible())
            pg.locator("#ucaRevision .rv-exams input").first.check()
            pg.locator("#rvAdd").click(); pg.wait_for_timeout(400)
            tasks = sw.evaluate("() => chrome.storage.local.get('uca_tasks').then((d) => d.uca_tasks)")
            check(f"{x['id']} : séances ajoutées aux devoirs, le mien est gardé", n >= 1 and len([t for t in tasks if t["id"].startswith("rev-")]) == n and any(t["id"] == "keep" for t in tasks) and box, (n, len(tasks), box))
            pg.close()
        check("aucune erreur JavaScript", not errors, errors[:2])
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
