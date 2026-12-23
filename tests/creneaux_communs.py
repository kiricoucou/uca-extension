"""Créneaux libres communs entre deux sessions (core/common-free.js) : calcul et affichage dans les 6 designs.

Usage : python -I -X utf8 tests/creneaux_communs.py [dossier_captures]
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


def ev(d, sh, eh, **k):
    return {"date": d.isoformat(), "year": d.year, "month": d.month - 1, "day": d.day, "startH": sh, "startM": 0, "endH": eh, "endM": 0,
            "title": "Cours", "teacher": "", "room": "", "raw": "Cours", "color": "#888", **k}


def main():
    lundi = datetime.date(2026, 12, 7); D = lambda n: lundi + datetime.timedelta(days=n)
    ms = lambda d, h=0, m=0: int(datetime.datetime(d.year, d.month, d.day, h, m).timestamp() * 1000)
    now = ms(lundi, 7)
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1300, "height": 850}); time.sleep(3)
        pg = ctx.new_page(); errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); pg.wait_for_timeout(700)
        find = lambda a, b, o=None, n=now: pg.evaluate("([a, b, o, n]) => UCA_COMMON_FREE.find(a, b, o, n)", [a, b, o or {}, n])
        hh = lambda x: [(datetime.datetime.fromtimestamp(a / 1000).strftime("%H:%M"), datetime.datetime.fromtimestamp(b / 1000).strftime("%H:%M")) for a, b in x["slots"]]
        moi, ami = [ev(D(0), 8, 10), ev(D(0), 14, 16), ev(D(4), 8, 9)], [ev(D(0), 9, 12), ev(D(4), 17, 19)]
        r = find(moi, ami)
        check("créneaux exacts, cours qui se chevauchent compris", hh(r[0]) == [("12:00", "14:00"), ("16:00", "19:00")], hh(r[0]))
        check("jour sans cours mais couvert : libre toute la journée", r[1]["known"] and hh(r[1]) == [("08:00", "19:00")], r[1])
        check("cinq jours ouvrés, jamais un week-end", len(r) == 5 and all(datetime.date.fromtimestamp(x["day"] / 1000).weekday() < 5 for x in find(moi, ami, {"days": 10})))
        r = find(moi, [ev(D(0), 9, 12)])
        check("ami sans données ce jour-là : inconnu, jamais « libre »", not r[1]["known"] and r[1]["slots"] == [], r[1])
        check("durée minimale respectée", hh(find(moi, ami, {"minutes": 180})[0]) == [("16:00", "19:00")])
        check("cours annulé : place libre", hh(find([ev(D(0), 8, 19, cancelled=True), ev(D(4), 8, 9)], ami)[0]) == [("08:00", "09:00"), ("12:00", "19:00")])
        check("le temps déjà passé n'est pas proposé", hh(find(moi, ami, {}, ms(lundi, 17, 12))[0]) == [("17:15", "19:00")], hh(find(moi, ami, {}, ms(lundi, 17, 12))[0]))
        check("données abîmées : ignorées", isinstance(find([None, {"year": "x"}], ami), list))
        pg.close()
        d = dict(seed()); today = datetime.date.today()
        d["uca_events"] = d["uca_events"] + [ev(today + datetime.timedelta(days=20), 8, 10)]
        d["uca_sessions"] = [{"id": "session_main", "name": "Moi"}, {"id": "session_t", "name": "Thomas <b>x</b>"}, {"id": "session_v", "name": "Vide"}]
        d["uca_active_session_id"] = "session_main"
        d["uca_session_data_session_t"] = {"uca_events": [ev(today - datetime.timedelta(days=5), 8, 10), ev(today + datetime.timedelta(days=20), 8, 10)], "uca_last_sync": datetime.datetime.now().isoformat()}
        for x in designs():
            sw.evaluate("(d) => chrome.storage.local.set(d)", d)
            pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(f"{base}/{x['folder']}/agenda.html"); pg.wait_for_timeout(1000)
            pg.evaluate("() => document.getElementById('sessionSwitcherBtn').click()"); pg.wait_for_selector("#ssCommonFree", timeout=5000)
            pg.locator("#ssCommonFree").click(); pg.wait_for_selector("#ucaCommonFree"); pg.wait_for_timeout(150)
            if OUT and x["id"] == "studio": OUT.mkdir(parents=True, exist_ok=True); pg.screenshot(path=str(OUT / "communs-studio.png"))
            t = pg.locator("#ucaCommonFree").inner_text()
            fits = pg.locator("#ucaCommonFree .ux-box").evaluate("(b) => b.scrollWidth <= b.clientWidth + 1")
            ok = pg.locator("#ucaCommonFree .cf-day").count() == 5 and " à " in t and "synchronisé aujourd'hui" in t and pg.locator("#ucaCommonFree b").count() == 0 and fits
            pg.select_option("#cfWho", "session_v"); pg.wait_for_timeout(80)
            check(f"{x['id']} : cinq jours affichés, session vide expliquée", ok and "Aucun emploi du temps enregistré" in pg.locator("#ucaCommonFree").inner_text() and not pg.locator("#cfCopy").is_visible(), t)
            pg.close()
        check("aucune erreur JavaScript", not errors, errors[:2])
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
