"""Recherche globale (core/agenda-search.js) : résultats, clavier, ouverture du résultat, verrou par code, 6 designs, téléphone.

Usage : python -I -X utf8 tests/recherche.py [dossier_captures]
"""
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


def main():
    d = dict(seed())
    d["uca_tasks"] = [{"id": "t1", "title": "Rendre le compte rendu <b>zeta</b>", "subject": "R1.02", "due": "", "time": "", "done": False}]
    d["uca_notebook"] = {"R1.01 Développement CM": "<p>Les pointeurs <i>zeta</i> en C</p><script>window.__x=1</script>"}
    rows = "() => [...document.querySelectorAll('#gsList .gs-item')].map((n) => n.innerText.replace(/\\n/g, ' | '))"
    heads = "() => [...document.querySelectorAll('#gsList .gs-h')].map((n) => n.textContent)"
    with sync_playwright() as p:
        errors = []
        for vp, tag in (({"width": 1300, "height": 850}, "ordinateur"), ({"width": 412, "height": 860}, "téléphone")):
            ctx, sw, base = launch(p, viewport=vp); time.sleep(3)
            sw.evaluate("(d) => chrome.storage.local.set(d)", d)
            for x in designs() if tag == "ordinateur" else designs()[:2]:
                pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(f"{base}/{x['folder']}/agenda.html"); pg.wait_for_timeout(900)
                if tag == "ordinateur":
                    pg.keyboard.press("Control+k")
                else:
                    pg.locator("#menuBtn").click(); pg.wait_for_timeout(250); pg.locator("#mobileMenu .mi", has_text="Rechercher partout").click()
                pg.wait_for_selector("#gsInput"); pg.keyboard.type("developpement a101"); pg.wait_for_timeout(120)
                r = pg.evaluate(rows)
                check(f"{x['id']} ({tag}) : cours trouvé sans accent ni majuscule", r and all("R1.01 Développement CM" in t and "A101" in t for t in r), r)
                box = pg.locator("#ucaSearch .ux-box").bounding_box()
                check(f"{x['id']} ({tag}) : la fenêtre tient dans l'écran", box["x"] >= 0 and box["x"] + box["width"] <= vp["width"] + 1 and box["y"] + box["height"] <= vp["height"] + 1, box)
                check(f"{x['id']} ({tag}) : le texte tient dans chaque résultat", pg.evaluate("() => [...document.querySelectorAll('.gs-item')].every((n) => n.scrollHeight <= n.clientHeight + 1)"))
                if OUT and x["id"] in ("studio", "anime"):
                    OUT.mkdir(parents=True, exist_ok=True); pg.screenshot(path=str(OUT / f"recherche-{x['id']}-{len(tag)}.png"))
                pg.keyboard.press("Escape"); pg.wait_for_timeout(100)
                check(f"{x['id']} ({tag}) : Échap ferme", pg.locator("#ucaSearch").count() == 0)
                pg.close()
            if tag == "ordinateur":
                pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); pg.wait_for_timeout(900)
                pg.keyboard.press("/"); pg.wait_for_selector("#gsInput")
                check("« / » ouvre la recherche sans s'écrire dedans", pg.input_value("#gsInput") == "")
                pg.fill("#gsInput", "zeta"); pg.wait_for_timeout(100)
                check("devoir et cahier trouvés", pg.evaluate(heads) == ["Devoirs", "Cahier de cours"], pg.evaluate(heads))
                check("texte affiché tel quel, jamais exécuté", pg.locator("#gsList b, #gsList script").count() == 0 and pg.evaluate("window.__x") is None and "<b>zeta</b>" in pg.evaluate(rows)[0], pg.evaluate(rows))
                pg.fill("#gsInput", "ds1 note"); pg.wait_for_timeout(100)
                check("note trouvée", any("DS1" in t and "14" in t for t in pg.evaluate(rows)), pg.evaluate(rows))
                pg.keyboard.press("Enter"); pg.wait_for_timeout(700)
                check("Entrée ouvre la note, désignée dans le tableau", pg.locator("#notesPanel.open").count() == 1 and pg.locator("#npContent tr.grade-focus").count() >= 1)
                pg.reload(); pg.wait_for_timeout(900)
                pg.keyboard.press("Control+k"); pg.wait_for_selector("#gsInput"); pg.fill("#gsInput", "web"); pg.wait_for_timeout(100)
                first = pg.evaluate(rows)[0]; pg.keyboard.press("ArrowDown")
                check("flèche bas : deuxième résultat choisi", pg.locator("#gsList .gs-item[aria-selected=true]").get_attribute("id") == "gs-1")
                pg.keyboard.press("ArrowUp"); pg.keyboard.press("Enter"); pg.wait_for_timeout(900)
                check("cours choisi : désigné dans l'agenda", pg.locator(".cal-target").count() >= 1, first)
                pg.keyboard.press("Control+k"); pg.wait_for_selector("#gsInput"); pg.fill("#gsInput", "xyzxyz"); pg.wait_for_timeout(100)
                check("aucun résultat : message clair", "Rien pour" in pg.locator("#ucaSearch [role=status]").inner_text())
                # Verrou par code : rien de protégé ne doit sortir.
                pg.close()
                sw.evaluate("async () => { const h = await UCA_VERROU.hashCode('432198'); await chrome.storage.local.set({ uca_verrou: { enabled: true, hash: h.hash, salt: h.salt, locks: { notes: true, tasks: true } } }); }")
                pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html"); pg.wait_for_timeout(900)
                pg.keyboard.press("Control+k"); pg.wait_for_selector("#gsInput")
                leaks = []
                for q in ("zeta", "ds1", "note", "devoir", "14", "r1"):
                    pg.fill("#gsInput", q); pg.wait_for_timeout(80); leaks += [h for h in pg.evaluate(heads) if not h.startswith("Cours")]
                check("verrou actif : notes, devoirs et cahier jamais cherchés", not leaks, leaks)
                check("verrou actif : la personne est prévenue", "verrouillées" in pg.locator("#ucaSearch [role=status]").inner_text())
                pg.close()
            ctx.close()
        check("aucune erreur JavaScript", not errors, errors[:2])
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
