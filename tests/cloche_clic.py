"""Ordinateur : toucher une entrée de la cloche, ou une notification Windows, mène à l'élément cité (note, absences,
cours) désigné par une flèche. Les 6 designs, PC et téléphone.

Usage : python -I -X utf8 tests/cloche_clic.py
"""
import os
import sys
import time
import urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


def main():
    d = dict(seed())
    ev = next(e for e in d["uca_events"] if not e.get("cancelled"))
    key = f"{ev['date']}_{ev['startH']:02d}:{ev['startM']:02d}_{ev['title']}"
    now = int(time.time() * 1000)
    mat = "R1.01 : Init dev"
    log = [
        # Entrée récente (avec « focus ») et entrée d'avant la mise à jour (texte seul, évaluation ou matière).
        {"id": "grade|1|0", "at": now - 1000, "kind": "grade", "type": "grade", "title": "Nouvelle note", "text": f"DS1 — {mat} : 14", "focus": f"{mat}|DS1 (sur 20.0)"},
        {"id": "grade|1|1", "at": now - 2000, "kind": "grade", "type": "grade", "title": "Note ancienne", "text": f"TP — {mat} : 12"},
        {"id": "grade|1|2", "at": now - 3000, "kind": "grade", "type": "grade", "title": "Note de matière", "text": f"{mat} : 13"},
        {"id": "absence|1", "at": now - 4000, "kind": "absence", "type": "absence", "title": "Absence", "text": "seuil"},
        {"id": f"edt|1|0|{key}", "at": now - 5000, "kind": "edt", "type": "room", "title": "Salle changée", "text": "x", "day": ev["date"]},
    ]
    d["uca_activity"] = log
    d["uca_absences"] = d.get("uca_absences") or {"declarees": 3, "nonJustifiees": 1}
    state = """() => ({ notes: !!document.querySelector('#notesPanel.open'), abs: !!document.querySelector('#absencesPanel.open'),
        bell: !!document.querySelector('#bellPanel.open'),
        rows: [...document.querySelectorAll('#npContent tr.grade-focus td.lbl')].map(t => t.textContent.trim()),
        arrows: document.querySelectorAll('.grade-focus-arrow').length, pins: document.querySelectorAll('.notif-arrow:not([hidden])').length })"""
    with sync_playwright() as p:
        for vp, tag in (({"width": 1300, "height": 850}, "PC"), ({"width": 412, "height": 860}, "téléphone")):
            ctx, sw, base = launch(p, viewport=vp)
            time.sleep(4)   # l'extension écrit les annonces au démarrage : sinon elles écrasent les données déposées
            sw.evaluate("(d) => chrome.storage.local.set(d)", d)
            for design in designs():
                did = design["id"]
                pg = ctx.new_page(); errors = []
                pg.on("pageerror", lambda e: errors.append(str(e)))

                def tap(title):
                    pg.goto(f"{base}/{design['folder']}/agenda.html"); pg.wait_for_timeout(1200)
                    pg.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
                    if pg.locator("#bellBtn").is_visible():
                        pg.locator("#bellBtn").click()
                    else:   # téléphone : la cloche est dans le menu
                        pg.locator("#menuBtn:visible, #tbBurger:visible").first.click(); pg.wait_for_timeout(400)
                        pg.locator("button:visible", has_text="🔔 Activité").first.click()
                    pg.wait_for_timeout(400)
                    pg.locator("#bellPanel .act-item", has_text=title).locator(".act-ic").click()
                    pg.wait_for_timeout(1500)
                    return pg.evaluate(state)

                r = tap("Nouvelle note")
                check(f"{did} {tag} : note, Notes ouvertes avec la flèche", r["notes"] and r["arrows"] == 1 and "DS1" in r["rows"][0], str(r))
                if os.environ.get("UCA_SHOTS"):
                    pg.screenshot(path=str(Path(os.environ["UCA_SHOTS"]) / f"cloche-{did}-{tag}.png"))
                r = tap("Note ancienne")
                check(f"{did} {tag} : ancienne entrée, note retrouvée d'après son texte", r["notes"] and r["arrows"] == 1 and "TP" in r["rows"][0], str(r))
                r = tap("Note de matière")
                check(f"{did} {tag} : note de matière désignée", r["notes"] and r["arrows"] == 1 and "Init dev" in r["rows"][0], str(r))
                r = tap("Absence")
                check(f"{did} {tag} : absence, fenêtre Absences avec flèche", r["abs"] and r["pins"] >= 1, str(r))
                r = tap("Salle changée")
                check(f"{did} {tag} : cours, bandeau et flèche, cloche refermée", not r["bell"] and r["pins"] >= 1 and bool(pg.locator("#notifBar").count()), str(r))
                check(f"{did} {tag} : aucune erreur", not errors, "; ".join(errors[:2]))
                pg.close()
            ctx.close()

        # Notifications Windows : l'adresse ouverte au clic selon la notification.
        ctx, sw, base = launch(p)
        sw.evaluate("(d) => chrome.storage.local.set(d)", d)

        def query(nid):
            return urllib.parse.unquote(sw.evaluate("(id) => notificationQuery(id)", nid))

        check("Windows : rappel de cours vers le cours", query(f"uca_rem|{key}#lead=15") == f'?open=agenda&focus=["{key}"]', query(f"uca_rem|{key}#lead=15"))
        check("Windows : devoir vers les Devoirs", query("uca_tsk|t1") == '?open=tasks&focus=["t1"]', query("uca_tsk|t1"))
        check("Windows : absences", query("uca_absence|1") == '?open=absences&focus=["absences"]', query("uca_absence|1"))
        sw.evaluate("async (k) => { await rememberTarget('uca_grade|9', 'notes', [k]); }", f"{mat}|DS1 (sur 20.0)")
        q = sw.evaluate("() => notificationQuery('uca_grade|9')")
        check("Windows : nouvelle note, cible gardée", "open=notes" in q and "DS1" in urllib.parse.unquote(q), q)
        pg = ctx.new_page()
        pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html{q}"); pg.wait_for_timeout(2000)
        r = pg.evaluate(state)
        check("Windows : l'adresse ouvre la note avec la flèche", r["notes"] and r["arrows"] == 1, str(r))
        fresh = sw.evaluate("""() => UCA_GRADES.markSeen({ __v: 2 }, { ue: [{ label: 'UE', matieres: [{ label: 'M', note: 12, evals: [{ label: 'E (sur 20.0)', note: 12 }] }] }] }, 5).fresh.map(f => f.key)""")
        check("détection : une seule clé quand note de matière et évaluation sont identiques", fresh == ["M|E (sur 20.0)"], str(fresh))
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
