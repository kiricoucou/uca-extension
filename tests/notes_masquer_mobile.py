"""« Masquer » une note, sur téléphone (390 px, comme l'APK) et sur ordinateur : les boutons n'élargissent jamais le tableau des notes
(téléphone : ligne à part), masquer et afficher fonctionnent, le choix est gardé après rechargement.
Usage : python -I -X utf8 tests/notes_masquer_mobile.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


WIDTH = "() => { const t = document.querySelector('.notes-table'); return t ? Math.round(t.getBoundingClientRect().width) : null; }"
OPEN_PHONE = "() => { const m = document.querySelector('.uca-mtab[data-mtab=notes]'); (m || document.getElementById('notesBtn')).click(); }"


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 390, "height": 844})
        sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
        for d in designs():
            sw.evaluate("(id) => chrome.storage.local.set({uca_design: id})", d["id"])
            pg = ctx.new_page(); pg.set_viewport_size({"width": 390, "height": 844})
            pg.goto(f"{base}/{d['folder']}/agenda.html"); pg.wait_for_timeout(1200)
            pg.evaluate(OPEN_PHONE); pg.wait_for_timeout(1200)
            n = pg.locator(".gm-toggle").count()
            check(f"{d['id']} téléphone : un bouton « Masquer » par évaluation notée", n >= 1, n)
            check(f"{d['id']} téléphone : les boutons sont dans une ligne à part (jamais à côté du nom)", pg.locator("td.lbl .gm-actions").count() == 0 and pg.locator("tr.gm-row .gm-toggle").count() == n)
            with_btn = pg.evaluate(WIDTH)
            pg.evaluate("() => document.querySelectorAll('tr.gm-row').forEach((r) => r.remove())")
            without = pg.evaluate(WIDTH)
            check(f"{d['id']} téléphone : les boutons n'élargissent pas le tableau", with_btn is not None and without is not None and with_btn <= without + 1, f"{with_btn} / {without}")
            pg.close()
        # --- masquer / afficher / mémoire (design par défaut)
        sw.evaluate("(id) => chrome.storage.local.set({uca_design: id})", designs()[0]["id"])
        pg = ctx.new_page(); pg.set_viewport_size({"width": 390, "height": 844})
        pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); pg.wait_for_timeout(1200)
        pg.evaluate(OPEN_PHONE); pg.wait_for_timeout(1200)
        first = pg.locator("tr.gm-row .gm-toggle").first
        check("avant : le bouton dit « Masquer »", first.inner_text().strip() == "Masquer", first.inner_text())
        before = pg.locator(".gm-masked").count()
        first.click(); pg.wait_for_timeout(900)
        check("masquer : une note est marquée masquée", pg.locator(".gm-masked").count() == before + 1, pg.locator(".gm-masked").count())
        check("masquer : le bouton propose « Afficher »", pg.locator("tr.gm-row .gm-toggle", has_text="Afficher").count() == 1)
        pg.reload(); pg.wait_for_timeout(1200); pg.evaluate(OPEN_PHONE); pg.wait_for_timeout(1200)
        check("après rechargement : la note reste masquée", pg.locator(".gm-masked").count() == before + 1, pg.locator(".gm-masked").count())
        pg.locator("tr.gm-row .gm-toggle", has_text="Afficher").first.click(); pg.wait_for_timeout(900)
        check("afficher : la note est de nouveau comptée", pg.locator(".gm-masked").count() == before)
        pg.close()
        # --- ordinateur : boutons à côté du nom (inchangé)
        pg = ctx.new_page(); pg.set_viewport_size({"width": 1280, "height": 800})
        pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); pg.wait_for_timeout(1200)
        pg.locator("#notesBtn").evaluate("b => b.click()"); pg.wait_for_timeout(900)
        check("ordinateur : boutons à côté du nom, pas de ligne à part", pg.locator("td.lbl .gm-toggle").count() >= 1 and pg.locator("tr.gm-row").count() == 0)
        pg.close()
        ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
