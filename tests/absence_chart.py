"""Graphique de l'évolution des absences : un point par synchronisation, aperçu au-dessus du bouton, détail de chaque point."""
import datetime, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import launch
from fixtures import seed

results = []
def check(name, ok, detail=""):
    results.append(ok); print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))

def ms(day, h, m): return int(datetime.datetime(2026, 12, day, h, m, 5).timestamp() * 1000)
C = lambda d, j, nj, mo, jn: {"declarees": d, "justifiees": j, "nonJustifiees": nj, "avecMotifs": mo, "journeesNonJustifiees": jn}
# 5 synchronisations dont 2 sans changement
POINTS = [
    {"at": ms(1, 8, 0), "counts": C(2, 1, 1, 0, 0), "decl": 2},
    {"at": ms(2, 8, 0), "counts": C(2, 1, 1, 0, 0), "decl": 2},
    {"at": ms(3, 12, 30), "counts": C(3, 1, 2, 0, 1), "decl": 3},
    {"at": ms(4, 9, 15), "counts": C(3, 2, 1, 1, 1), "decl": 3},
    {"at": ms(5, 9, 15), "counts": C(3, 2, 1, 1, 1), "decl": 3},
]
ENTRIES = [
    {"id": "abs|1", "from": POINTS[1]["at"], "to": POINTS[2]["at"], "delta": {"declarees": 1, "nonJustifiees": 1, "journeesNonJustifiees": 1}, "before": C(2, 1, 1, 0, 0), "after": C(3, 1, 2, 0, 1), "added": [{"debut": ms(3, 8, 0), "fin": ms(3, 10, 0), "motif": "Maladie", "statut": "attente"}], "removed": [], "changed": [], "notes": ["1 absence non justifiée en plus."]},
    {"id": "abs|2", "from": POINTS[2]["at"], "to": POINTS[3]["at"], "delta": {"justifiees": 1, "nonJustifiees": -1, "avecMotifs": 1}, "before": C(3, 1, 2, 0, 1), "after": C(3, 2, 1, 1, 1), "added": [], "removed": [], "changed": [], "notes": ["Une absence non justifiée est devenue justifiée."]},
]
TRACK = {"v": 1, "start": {"at": POINTS[0]["at"], "counts": POINTS[0]["counts"], "decl": 2}, "last": {"at": POINTS[-1]["at"], "counts": POINTS[-1]["counts"], "decl": []}, "entries": ENTRIES, "points": POINTS}
ABS = {"declarees": 3, "justifiees": 2, "nonJustifiees": 1, "avecMotifs": 1, "journeesNonJustifiees": 1, "declarations": []}

with sync_playwright() as p:
    ctx, sw, base = launch(p, viewport={"width": 1300, "height": 900})
    data = seed(); data["uca_design"] = "quai"; data["uca_absences"] = ABS; data["uca_absence_track"] = TRACK
    sw.evaluate("(d) => chrome.storage.local.set(d)", data)
    page = ctx.new_page(); errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(base + "/designs/quai/agenda.html"); page.wait_for_timeout(1800)
    page.locator("#absencesBtn").click(); page.wait_for_timeout(500)
    check("aperçu du graphique affiché dans le panneau des absences", page.locator("#absencesPanel .abc-spark-svg").is_visible())
    spark_y = page.locator("#absencesPanel .abc-spark").bounding_box()["y"]; btn_y = page.locator("#absChartBtn").bounding_box()["y"]
    check("l'aperçu est juste au-dessus du bouton « Voir le graphique »", spark_y < btn_y and btn_y - spark_y < 140, f"{spark_y} / {btn_y}")
    check("l'aperçu résume les synchros (nombre et dates)", "5 synchros" in page.locator("#absencesPanel .abc-spark-cap").inner_text(), page.locator("#absencesPanel .abc-spark-cap").inner_text())
    page.locator("#absChartBtn").click(); page.wait_for_timeout(500)
    check("le bouton ouvre le grand graphique", page.locator("#absChartOverlay .abc-svg").is_visible())
    pts = page.locator("#absChartOverlay .abc-pt")
    check("un point par synchronisation (5 points)", pts.count() == 5, str(pts.count()))
    d = page.locator("#absChartOverlay .abc-detail").inner_text()
    check("dernier point choisi par défaut : date, heure et compteurs détaillés", "5 décembre 2026 à 9h15" in d and "Non justifiées" in d and "Justifiées" in d and "Déclarées" in d, d[:200])
    pts.nth(2).click(); page.wait_for_timeout(300)
    d = page.locator("#absChartOverlay .abc-detail").inner_text()
    check("point du 03/12 : date, heure, compteurs et variation", "3 décembre 2026 à 12h30" in d and "+1" in d, d[:300])
    check("point du 03/12 : la déclaration apparue (motif) est détaillée", "Déclaration apparue" in d and "Maladie" in d, d)
    check("point du 03/12 : la phrase d'explication du suivi est reprise", "1 absence non justifiée en plus" in d, d)
    pts.nth(1).click(); page.wait_for_timeout(300)
    check("synchro sans changement : indiquée comme telle", "Aucun changement depuis la synchronisation précédente" in page.locator("#absChartOverlay .abc-detail").inner_text())
    pts.nth(0).click(); page.wait_for_timeout(300)
    check("premier point : relevé initial", "relevé initial" in page.locator("#absChartOverlay .abc-detail").inner_text())
    page.keyboard.press("ArrowRight"); page.wait_for_timeout(300)
    check("flèche droite : passe à la synchro suivante (02/12)", "2 décembre 2026" in page.locator("#absChartOverlay .abc-detail").inner_text())
    on0 = page.locator("#absChartOverlay .abc-tog[aria-pressed='true']").count()
    page.locator("#absChartOverlay .abc-tog[data-key='avecMotifs']").click(); page.wait_for_timeout(300)
    check("une série masquée peut être affichée (motif présenté)", page.locator("#absChartOverlay .abc-tog[aria-pressed='true']").count() == on0 + 1)
    page.locator("#absChartOverlay .abc-all[data-all='Aucun']").click(); page.wait_for_timeout(200)
    check("« Aucun » masque toutes les séries, avec un message", page.locator("#absChartOverlay .abc-tog[aria-pressed='true']").count() == 0 and "Aucune série affichée" in page.locator("#absChartOverlay .abc-svgwrap").inner_text())
    page.locator("#absChartOverlay .abc-all[data-all='Tout']").click(); page.wait_for_timeout(200)
    check("« Tout » affiche toutes les séries", page.locator("#absChartOverlay .abc-tog[aria-pressed='false']").count() == 0 and page.locator("#absChartOverlay .abc-pt").count() == 5)
    h = page.locator("#absChartOverlay .abc-hist .abc-h")
    check("historique : une phrase datée par synchronisation", h.count() == 5 and "décembre 2026 à" in h.first.inner_text(), str(h.all_inner_texts())[:300])
    vp = page.viewport_size
    page.set_viewport_size({"width": 360, "height": 760}); page.wait_for_timeout(500)
    over = page.evaluate("() => { const w = document.querySelector('#absChartOverlay .abc-svgwrap'); return w.scrollWidth - w.clientWidth; }")
    check("téléphone étroit : aucun défilement horizontal du graphique", over <= 1, str(over))
    if len(sys.argv) > 1: page.screenshot(path=sys.argv[1])
    page.set_viewport_size(vp); page.wait_for_timeout(300)
    page.keyboard.press("Escape"); page.wait_for_timeout(300)
    check("Échap ferme le graphique", page.locator("#absChartOverlay").count() == 0)
    # suivi ancien (sans points) : reconstitué
    old = dict(TRACK); old.pop("points")
    sw.evaluate("(t) => chrome.storage.local.set({ uca_absence_track: t })", old); page.wait_for_timeout(600)
    page.locator("#absChartBtn").click(); page.wait_for_timeout(400)
    n_old = page.locator("#absChartOverlay .abc-pt").count()
    check("ancien suivi sans points : graphique reconstitué (départ + changements + dernier)", n_old == 4, str(n_old))
    page.keyboard.press("Escape")
    # chaque synchro ajoute un point, même sans changement
    r = page.evaluate("""(a) => { let t = null; const abs = { declarees: 1, justifiees: 0, nonJustifiees: 1, avecMotifs: 0, journeesNonJustifiees: 0 };
      t = UCA_ABSTRACK.update(t, abs, 1000); t = UCA_ABSTRACK.update(t, abs, 2000); t = UCA_ABSTRACK.update(t, Object.assign({}, abs, { nonJustifiees: 2 }), 3000);
      return { points: t.points.length, entries: t.entries.length }; }""", None)
    check("update : un point par synchro, une ligne d'historique seulement s'il y a un changement", r == {"points": 3, "entries": 1}, str(r))
    check("aucune erreur JavaScript", not errs, "; ".join(errs)[:200])
    ctx.close()
print(f"\n{sum(results)}/{len(results)} vérifications OK")
sys.exit(0 if all(results) else 1)
