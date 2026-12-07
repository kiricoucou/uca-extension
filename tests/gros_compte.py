"""Compte chargé (20 UE, 80 matières, 240 notes, un an de cours) : temps d'ouverture de l'agenda, des notes et du graphique,
et rien ne dépasse de l'écran. Les seuils sont larges : ils attrapent une régression franche, pas une machine lente.

Usage : python -I -X utf8 tests/gros_compte.py
"""
import datetime as dt
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


def big():
    d = dict(seed())
    ues = []
    for u in range(20):
        mats = [{"label": f"R{u}.{m} Matière au nom assez long pour tester la largeur", "coeff": 1 + m, "note": None,
                 "evals": [{"label": f"DS {e}", "coeff": 1, "note": (u * 3 + m + e) % 21, "moy": 10, "maxi": 18, "mini": 2} for e in range(3)]} for m in range(4)]
        ues.append({"label": f"UE {u + 1}", "coeff": 1, "note": None, "matieres": mats})
    d["uca_releve_notes"] = {"ue": ues}
    start = dt.date.today() - dt.timedelta(days=180)
    events = []
    for i in range(365):
        day = start + dt.timedelta(days=i)
        if day.weekday() > 4:
            continue
        for h in (8, 10, 14, 16):
            events.append({"title": f"R{h}.{day.weekday()} Cours", "date": day.isoformat(), "year": day.year, "month": day.month - 1, "day": day.day,
                           "startH": h, "startM": 0, "endH": h + 2, "endM": 0, "teacher": "M. Test", "room": "B01", "raw": ""})
    d["uca_events"] = events
    d["uca_usage"] = {"v": "both", "at": 1}
    return d, len(events)


def main():
    store, count = big()
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1366, "height": 768})
        sw.evaluate("(d) => chrome.storage.local.set(d)", store)
        for design in designs():
            did = design["id"]
            page = ctx.new_page(); errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            t = time.time()
            page.goto(f"{base}/{design['folder']}/agenda.html")
            page.wait_for_selector("#notesBtn .ue-count, #notesAvg .ue-count", state="attached", timeout=15000)
            opened = time.time() - t
            check(f"{did} : agenda prêt en moins de 4 s ({count} cours) : {opened:.2f} s", opened < 4, f"{opened:.2f} s")
            page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            t = time.time(); page.locator("#notesBtn").click(); page.wait_for_selector("#npContent tr.ue-row")
            notes = time.time() - t
            check(f"{did} : notes ouvertes en moins de 3 s : {notes:.2f} s", notes < 3, f"{notes:.2f} s")
            check(f"{did} : les 20 UE sont là", page.locator("#npContent tr.ue-row").count() == 20, str(page.locator("#npContent tr.ue-row").count()))
            over = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            check(f"{did} : pas de débordement horizontal de la page", over <= 1, str(over))
            check(f"{did} : aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
            page.close()
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
