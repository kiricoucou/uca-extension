"""« Notes attendues » : examens passés sans note reçue (calcul et affichage dans la fenêtre Notes des 6 designs).

Usage : python -I -X utf8 tests/notes_attendues.py [capture.png]
"""
import datetime
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

results = []
NOW = datetime.datetime.now()


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


def exam(days_ago, title, **k):
    d = NOW - datetime.timedelta(days=days_ago)
    return {"date": d.date().isoformat(), "year": d.year, "month": d.month - 1, "day": d.day, "startH": 8, "startM": 0, "endH": 10, "endM": 0,
            "title": title, "teacher": "", "room": "", "raw": title, "color": "#888", **k}


def main():
    ms = lambda days: int((NOW - datetime.timedelta(days=days)).timestamp() * 1000)
    rel = {"ue": [{"label": "UE 1.1", "coeff": 1, "note": None, "matieres": [
        {"label": "R1.01 : Init dev", "coeff": 1, "note": None, "evals": [{"label": "DS1", "coeff": 1, "note": 14}]},
        {"label": "R1.02 : Web", "coeff": 1, "note": None, "evals": []},
        {"label": "R1.03 : Maths", "coeff": 1, "note": 11, "evals": []},
        {"label": "R1.04 : Système", "coeff": 1, "note": None, "evals": [{"label": "DS", "coeff": 1, "note": 9}]}]}]}
    calc = "([e, r, s, n]) => UCA_GRADES.awaitedGrades(e, r, s, n).map((x) => x.ev.title + '|' + x.days)"
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1300, "height": 850})
        time.sleep(3)
        pg = ctx.new_page(); errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); pg.wait_for_timeout(800)
        run = lambda ev, seen: pg.evaluate(calc, [ev, rel, seen, ms(0)])
        got = run([exam(20, "R1.01 Init dev DS"), exam(6, "R1.01 Init dev DS")], {"R1.01 : Init dev|DS1": {"note": 14, "at": ms(15)}})
        check("une note reçue après le premier DS : seul le second est attendu", len(got) == 1 and got[0].split("|")[1] in ("5", "6"), got)
        check("matière sans aucune note : examen attendu", len(run([exam(3, "R1.02 Web Examen")], {})) == 1)
        check("note de matière déjà fixée : rien", run([exam(3, "R1.03 Maths DS")], {}) == [])
        check("note sans date connue : dans le doute, rien", run([exam(3, "R1.04 Système DS")], {"R1.04 : Système|DS": {"note": 9, "at": 0}}) == [])
        check("examen à venir, annulé, trop ancien ou inconnu : rien",
              run([exam(-3, "R1.02 Web DS"), exam(3, "R1.02 Web DS", cancelled=True), exam(200, "R1.02 Web DS"), exam(3, "R9.99 Inconnu DS")], {}) == [])
        pg.close()
        d = dict(seed()); d["uca_releve_notes"] = rel; d["uca_notes_seen"] = {"__v": 2}
        d["uca_events"] = d["uca_events"] + [exam(8, "R1.02 Web Examen")]
        sw.evaluate("(d) => chrome.storage.local.set(d)", d)
        for x in designs():
            pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(f"{base}/{x['folder']}/agenda.html"); pg.wait_for_timeout(900)
            pg.evaluate("() => document.getElementById('notesBtn').click()"); pg.wait_for_timeout(500)
            box = pg.locator("#notesPanel .np-awaited")
            check(f"{x['id']} : « Notes attendues (1) » dans la fenêtre Notes", box.count() == 1 and "Notes attendues (1)" in box.inner_text(), box.count())
            if box.count():
                box.locator("summary").click(); pg.wait_for_timeout(150)
                check(f"{x['id']} : l'examen est cité avec son ancienneté", "R1.02 Web Examen" in box.inner_text() and "il y a" in box.inner_text(), box.inner_text())
            if len(sys.argv) > 1 and x is designs()[0] or len(sys.argv) > 1 and x["id"] == "studio":
                pg.screenshot(path=sys.argv[1])
            pg.close()
        check("aucune erreur JavaScript", not errors, errors[:2])
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
