"""Notes sur deux semestres : lecture de chaque semestre d'Odin (liste + « Valider »), filtre Semestre / Annuel,
moyennes d'UE sur l'année pondérées par les coefficients d'UE.

Usage : python -I -X utf8 tests/semestres.py      (UCA_SHOTS=<dossier> : captures)
"""
import base64
import json
import os
import sys
import urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import designs, launch  # noqa: E402

results = []
# (UE, coefficient d'UE, note de l'unique matière)
SEMS = {"1": [("UE RT 1.1 - Administrer", 12, 14), ("UE RT 1.2 - Connecter", 10, 10)],
        "2": [("UE RT 2.1 - Administrer", 8, 8), ("UE RT 2.2 - Connecter", 10, 16)]}


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {str(detail)[:300]}"))


def table(sem):
    rows = ""
    for i, (ue, coeff, note) in enumerate(SEMS[sem], 1):
        rows += f"<tr><td>{ue}</td><td>{coeff}</td><td>-</td><td></td><td></td><td></td></tr>"
        rows += f"<tr><td>R{sem}.0{i} : Matiere {sem}{i}</td><td>1</td><td>{note}</td><td>11</td><td>18</td><td>5</td></tr>"
        rows += f"<tr><td>DS (sur 20.0)</td><td>1</td><td>{note}</td><td>11</td><td>18</td><td>5</td></tr>"
    return f"<table><thead><tr><th>Semestre {sem}</th><th>Coeff</th><th>Note</th><th>Moy</th><th>Maxi</th><th>Mini</th></tr></thead><tbody>{rows}</tbody></table>"


def notes_page(offered, delay):
    options = "".join(f"<option value='{580 + int(s)}'>Semestre {s}</option>" for s in offered)
    tables = json.dumps({str(580 + int(s)): table(s) for s in offered})
    return (f"<!doctype html><meta charset='utf-8'><h1>Notes</h1><p>Choisissez le semestre à afficher :</p><select id='id_selecteur_semestre'>{options}</select>"
            f"<input type='submit' id='bfmw_update_submit' value='Valider'><div id='zone'>{table(offered[0])}</div><script>const T={tables};"
            "document.getElementById('bfmw_update_submit').onclick=()=>{const v=document.getElementById('id_selecteur_semestre').value;"
            f"setTimeout(()=>{{if({str(delay >= 0).lower()})document.getElementById('zone').innerHTML=T[v]}},{max(delay, 0)})}}</script>")


def main():
    state = {"offered": ["1", "2"], "delay": 600}
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1200, "height": 850})
        errors = []
        try:
            cdp = ctx.browser.new_browser_cdp_session()

            def on_req(ev):
                url = urllib.parse.urlsplit(ev["request"]["url"])
                body = notes_page(state["offered"], state["delay"]) if "p=notes" in url.query else "<h1>Odin</h1>"
                cdp.send("Fetch.fulfillRequest", {"requestId": ev["requestId"], "responseCode": 200,
                                                  "responseHeaders": [{"name": "Content-Type", "value": "text/html; charset=utf-8"}], "body": base64.b64encode(body.encode()).decode()})

            cdp.on("Fetch.requestPaused", on_req)
            cdp.send("Fetch.enable", {"patterns": [{"urlPattern": "https://odin.iut.uca.fr/*"}]})
            scrape = lambda: sw.evaluate("() => scrapeNotes()")

            r = scrape()
            ues = (r.get("data") or {}).get("ue") or []
            check("les deux semestres sont lus", [u["label"] for u in ues] == [u[0] for s in "12" for u in SEMS[s]], r)
            check("chaque UE connaît son semestre", [u.get("sem") for u in ues] == [1, 1, 2, 2], ues)
            check("les coefficients d'UE sont gardés", [u["coeff"] for u in ues] == [12, 10, 8, 10], ues)
            state["offered"] = ["1"]
            r1 = scrape()
            check("un seul semestre proposé : lu comme avant", [u["label"] for u in r1["data"]["ue"]] == [u[0] for u in SEMS["1"]], r1)
            state.update(offered=["1", "2"], delay=-1)
            r2 = scrape()
            check("semestre 2 qui ne s'affiche pas : rien n'est enregistré (ancien relevé gardé)", not r2.get("data"), r2)

            releve = r["data"]
            s = sw.evaluate("(rel) => UCA_GRADES.yearSummary(rel)", releve)
            near = lambda a, b: a is not None and abs(a - b) < 0.005
            check("moyenne du semestre 1 pondérée par les coefficients d'UE (12,18)", near(s["semAvg"][0], 268 / 22), s)
            check("moyenne du semestre 2 (12,44)", near(s["semAvg"][1], 224 / 18), s)
            check("UE 1 sur l'année (coef 12 et 8) : 11,60", near(s["comps"][0]["avg"], 11.6), s["comps"])
            check("UE 2 sur l'année (coef 10 et 10) : 13,00", near(s["comps"][1]["avg"], 13), s["comps"])
            check("moyenne générale de l'année : 12,30", near(s["avg"], 12.3), s)
            comp = sw.evaluate("(rel) => UCA_GRADES.competences(rel).years[0]", releve)
            check("« Mes compétences » : mêmes moyennes pondérées", near(comp["comps"][0]["avg"], 11.6) and near(comp["avg"], 12.3), comp)

            sw.evaluate("(rel) => chrome.storage.local.set({ uca_releve_notes: rel, uca_tour_done: true, uca_events: [] })", releve)
            for d in designs():
                did = d["id"]
                pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(f"{base}/{d['folder']}/agenda.html"); pg.wait_for_timeout(1300)
                pg.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
                pg.locator("#notesBtn").click(); pg.wait_for_timeout(500)
                btns = pg.locator(".sem-bar .sem-btn")
                check(f"{did} : boutons Semestre 1, Semestre 2, Annuel", btns.all_inner_texts() == ["Semestre 1", "Semestre 2", "Annuel"], btns.all_inner_texts())
                rows = lambda: pg.locator("table.notes-table tr.ue-row").evaluate_all("els => els.map(e => e.dataset.ue)")
                check(f"{did} : par défaut, toute l'année avec une séparation par semestre", len(rows()) == 4 and pg.locator("tr.sem-row").count() == 2, rows())
                year = pg.locator(".year-table").inner_text().replace("\t", " ")
                check(f"{did} : tableau annuel (11,6 ; 13 ; 12,3)", all(v in year for v in ("11,6", "13", "12,3")), year)
                if os.environ.get("UCA_SHOTS"):
                    pg.locator(".year-block").screenshot(path=str(Path(os.environ["UCA_SHOTS"]) / f"annee-{did}.png"))
                    pg.locator(".sem-bar").screenshot(path=str(Path(os.environ["UCA_SHOTS"]) / f"filtre-{did}.png"))
                for sem in ("1", "2"):
                    pg.locator(f".sem-btn[data-sem='{sem}']").click(); pg.wait_for_timeout(250)
                    check(f"{did} : semestre {sem} : seulement ses UE", rows() == [u[0] for u in SEMS[sem]] and pg.locator(".year-table").count() == 0, rows())
                pg.locator(".sem-btn[data-sem='an']").click(); pg.wait_for_timeout(250)
                check(f"{did} : retour à l'année", len(rows()) == 4, rows())
                check(f"{did} : le panneau Notes reste ouvert", pg.locator("#notesPanel").evaluate("e => e.classList.contains('open')"))
                pg.close()
            sw.evaluate("(rel) => chrome.storage.local.set({ uca_releve_notes: { ue: rel.ue.slice(0, 2) } })", releve)
            pg = ctx.new_page(); pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); pg.wait_for_timeout(1300)
            pg.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            pg.locator("#notesBtn").click(); pg.wait_for_timeout(400); pg.locator(".sem-btn[data-sem='2']").click(); pg.wait_for_timeout(250)
            check("semestre 2 sans notes : message clair", "Semestre 2 : pas encore de notes" in pg.locator("#notesPanel").inner_text())
            check("aucune erreur JavaScript", not errors, errors[:2])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
