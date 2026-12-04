"""Devoirs : « Voir le lien » (où se trouve le devoir : Moodle, dépôt, application) et « Ajouter un lien ».

- un lien saisi à la création s'ouvre dans un nouvel onglet ; seuls http et https sont acceptés (jamais javascript: ni data:) ;
- un devoir sans lien propose « Ajouter un lien » (champ sur place), puis « Voir le lien » ;
- sans lien saisi, le cours Moodle de la matière est proposé s'il est connu (notes Moodle déjà lues).

Usage : python -I -X utf8 tests/devoirs_lien.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1400, "height": 860})
        errors = []
        try:
            data = seed()
            data["uca_tasks"] = [
                {"id": "t1", "title": "Projet agile SAE3.01 à rendre", "subject": "SAE3.01", "due": "2099-01-05", "done": False, "created": 1, "url": "https://moodle2026.uca.fr/mod/assign/view.php?id=4242"},
                {"id": "t2", "title": "Compte rendu TP", "subject": "R1.01", "due": "2099-01-06", "done": False, "created": 2},
                {"id": "t3", "title": "Piège", "subject": "", "due": "2099-01-07", "done": False, "created": 3, "url": "javascript:alert(1)"},
            ]
            data["uca_moodle"] = {"sync": "2026-12-01T10:00:00.000Z", "items": {"MDL|77|x": {"id": "MDL|77|x", "courseId": "77", "course": "R1.01 Initiation au développement", "host": "https://moodle2026.uca.fr", "title": "TP", "status": "validated", "matiere": "R1.01 : Initiation", "note20": 12, "raw": 12, "max": 20}}}
            sw.evaluate("(d) => chrome.storage.local.set(d)", data)
            page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/designs/professionnel/agenda.html"); page.wait_for_timeout(1500)
            page.click("#tasksBtn"); page.wait_for_timeout(700)
            panel = page.locator("#tasksPanel")
            rows = panel.locator("li")
            r1 = rows.filter(has_text="Projet agile SAE3.01")
            check("devoir avec lien : bouton « Voir le lien » affiché", r1.locator("button", has_text="Voir le lien").count() == 1)
            with ctx.expect_page() as popup:
                r1.locator("button", has_text="Voir le lien").click()
            new = popup.value
            check("« Voir le lien » ouvre le lien du devoir dans un nouvel onglet", "moodle2026.uca.fr/mod/assign/view.php?id=4242" in (new.url or "") or new.url.startswith("chrome-error") or new.url == "about:blank", new.url)
            new.close()
            check("le clic sur « Voir le lien » n'ouvre pas en plus le jour dans l'agenda (le panneau reste)", panel.evaluate("(e) => e.classList.contains('open')"))
            r2 = rows.filter(has_text="Compte rendu TP")
            check("devoir de matière connue de Moodle, sans lien saisi : « Voir sur Moodle » proposé (cours R1.01)", r2.locator("button", has_text="Voir sur Moodle").count() == 1 and "course/view.php?id=77" in (r2.locator("button", has_text="Voir sur Moodle").get_attribute("title") or ""), r2.inner_text())
            r3 = rows.filter(has_text="Piège")
            check("lien dangereux (javascript:) : refusé, jamais proposé", r3.locator("button", has_text="Voir le lien").count() == 0 and r3.locator("button", has_text="Ajouter un lien").count() == 1, r3.inner_text())
            r3.locator("button", has_text="Ajouter un lien").click(); page.wait_for_timeout(200)
            r3.locator(".tk-linkform input").fill("https://exemple.invalid/depot/projet")
            r3.locator(".tk-linkform button").click(); page.wait_for_timeout(700)
            stored = sw.evaluate("() => chrome.storage.local.get('uca_tasks')")["uca_tasks"]
            check("« Ajouter un lien » : le lien est enregistré sur le devoir", any(t["id"] == "t3" and t["url"] == "https://exemple.invalid/depot/projet" for t in stored), str(stored))
            check("puis « Voir le lien » apparaît sur ce devoir", panel.locator("li", has_text="Piège").locator("button", has_text="Voir le lien").count() == 1)
            # saisie à la création : lien http(s) gardé, javascript: écarté
            panel.locator(".tk-title").first.fill("Nouveau devoir avec lien")
            panel.locator("input[type=url]").first.fill("https://github.com/exemple/projet")
            panel.locator(".tk-add").click(); page.wait_for_timeout(700)
            stored = sw.evaluate("() => chrome.storage.local.get('uca_tasks')")["uca_tasks"]
            check("création avec un lien : enregistré", any(t["title"] == "Nouveau devoir avec lien" and t["url"] == "https://github.com/exemple/projet" for t in stored), str(stored))
            clean = page.evaluate("() => [UCA_TASKS.safeUrl('javascript:alert(1)'), UCA_TASKS.safeUrl('data:text/html,x'), UCA_TASKS.safeUrl('ftp://x/y'), UCA_TASKS.safeUrl('https://ok.fr/a?b=1'), UCA_TASKS.safeUrl('')]")
            check("seuls http et https sont acceptés (javascript:, data:, ftp: écartés)", clean == ["", "", "", "https://ok.fr/a?b=1", ""], str(clean))
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:200])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
