"""Nouvelle note : pastille rouge sur le menu et sur « Notes », toucher la pastille mène à la note avec la flèche animée ;
le détail d'une note dit quand elle a été ajoutée et la dernière synchronisation. 6 designs, ordinateur et téléphone.

Usage : python -I -X utf8 tests/notes_nouvelles.py
"""
import os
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


DS1, TP = "R1.01 : Init dev|DS1 (sur 20.0)", "R1.01 : Init dev|TP (sur 20.0)"
BADGES = """() => Object.fromEntries([['notes', '#notesBtn'], ['menu', '#menuBtn'], ['onglet', '#ucaMobileTabs [data-mtab="notes"]']].map(([k, s]) => {
  const h = document.querySelector(s), b = h && h.querySelector(':scope > .uca-new-badge'), r = h && h.getBoundingClientRect();
  return [k, { visible: !!(r && r.width), n: b ? b.textContent : '' }]; }))"""


def data():
    d = dict(seed())
    now = int(time.time() * 1000)
    d["uca_notes_seen"] = {"__v": 2, DS1: {"note": 14, "at": now - 3600000}, TP: {"note": 16, "at": 0}}
    d["uca_releve_notes_sync"] = "2026-12-08T08:40:00"
    d["uca_usage"] = {"v": "both", "at": 1}
    return d


def main():
    with sync_playwright() as p:
        for vp, tag in (({"width": 1300, "height": 850}, "PC"), ({"width": 412, "height": 860}, "téléphone")):
            ctx, sw, base = launch(p, viewport=vp)
            time.sleep(3)
            for design in designs():
                did = design["id"]
                sw.evaluate("() => chrome.storage.local.remove('uca_notes_viewed')")
                sw.evaluate("(d) => chrome.storage.local.set(d)", data())
                pg = ctx.new_page(); errors = []
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(f"{base}/{design['folder']}/agenda.html"); pg.wait_for_timeout(1900)
                pg.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
                b = pg.evaluate(BADGES)
                shown = {k: v["n"] for k, v in b.items() if v["visible"]}
                want = {"menu", "onglet"} if tag == "téléphone" else {"notes"}
                check(f"{did} {tag} : pastille « 1 » sur {' et '.join(sorted(want))}", want <= set(shown) and all(shown[k] == "1" for k in want), str(b))
                if os.environ.get("UCA_SHOTS"):
                    pg.screenshot(path=str(Path(os.environ["UCA_SHOTS"]) / f"pastille-{did}-{tag}.png"))
                if tag == "téléphone":
                    pg.locator("#menuBtn").click(); pg.wait_for_timeout(500)   # centre du bouton : le menu, pas les Notes
                    m = pg.evaluate("() => ({ menu: !!document.querySelector('#mobileMenu.open'), notes: document.getElementById('notesPanel').classList.contains('open') })")
                    check(f"{did} {tag} : avec la pastille, toucher ☰ ouvre toujours le menu", m["menu"] and not m["notes"], str(m))
                    pg.locator("#menuBtn").click(); pg.wait_for_timeout(400)
                target = '#ucaMobileTabs [data-mtab="notes"] > .uca-new-badge' if tag == "téléphone" else "#notesBtn > .uca-new-badge"
                if tag == "téléphone" and did == designs()[0]["id"]:
                    target = "#menuBtn > .uca-new-badge"   # la pastille du menu burger mène aussi droit à la note
                pg.locator(target).click(); pg.wait_for_timeout(1500)
                r = pg.evaluate("""() => { const a = document.querySelector('#npContent .grade-focus-arrow'), row = document.querySelector('#npContent tr.grade-focus'), box = row && row.getBoundingClientRect();
                    return { open: document.getElementById('notesPanel').classList.contains('open'), arrows: document.querySelectorAll('#npContent .grade-focus-arrow').length,
                      row: row ? row.querySelector('td.lbl').textContent : '', anim: a ? getComputedStyle(a).animationName : '', running: a ? a.getAnimations().length : 0,
                      seen: !!(box && box.top >= 0 && box.bottom <= innerHeight), menu: !!document.querySelector('#mobileMenu.open') }; }""")
                check(f"{did} {tag} : toucher la pastille ouvre les Notes sur la nouvelle note, avec la flèche", r["open"] and r["arrows"] == 1 and "DS1" in r["row"] and r["seen"] and not r["menu"], str(r))
                check(f"{did} {tag} : flèche animée (entrée, rebond, halo)", all(k in r["anim"] for k in ("ucaFocusIn", "ucaFocusArrow", "ucaFocusHalo")) and r["running"] >= 1, str(r))
                a = pg.evaluate("() => getComputedStyle(document.querySelector('.grade-focus-arrow')).transform")
                pg.wait_for_timeout(370)
                a2 = pg.evaluate("() => getComputedStyle(document.querySelector('.grade-focus-arrow')).transform")
                check(f"{did} {tag} : la flèche bouge réellement", a != a2, f"{a} / {a2}")
                gone = pg.evaluate("() => document.querySelectorAll('.uca-new-badge').length")
                check(f"{did} {tag} : la pastille disparaît une fois la note vue", gone == 0, str(gone))
                pg.locator("#npContent tr.grade-focus").click(); pg.wait_for_timeout(600)
                t = pg.locator("#gdmBody .gdm-dates").inner_text()
                check(f"{did} {tag} : détail : date d'ajout et dernière synchronisation", "Ajoutée à la synchronisation du" in t and __import__("re").search(r"à \d{1,2}h\d{2}", t) and "Dernière synchronisation : mardi 8 décembre 2026 à 8h40" in t, t)
                if os.environ.get("UCA_SHOTS"):
                    pg.screenshot(path=str(Path(os.environ["UCA_SHOTS"]) / f"detail-{did}-{tag}.png"))
                pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
                pg.locator("#npContent tr.eval-row", has_text="TP (sur 20.0)").click(); pg.wait_for_timeout(500)
                t = pg.locator("#gdmBody .gdm-dates").inner_text()
                check(f"{did} {tag} : note déjà là au premier relevé : date inconnue, dite clairement", "date d'ajout inconnue" in t, t)
                pg.keyboard.press("Escape")
                pg.reload(); pg.wait_for_timeout(1900)
                check(f"{did} {tag} : après rechargement, plus de pastille", pg.evaluate("() => document.querySelectorAll('.uca-new-badge').length") == 0)
                check(f"{did} {tag} : aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
                pg.close()
            ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
