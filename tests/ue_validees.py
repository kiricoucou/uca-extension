"""Notes : la moyenne générale n'est plus affichée ; à sa place, le nombre d'UE validées (✓ vert) et non validées (✗ rouge)
— à droite du bouton « Notes », dans le menu et en tête du panneau. Une UE est validée à 10/20 ou plus ; une UE sans note
n'est comptée nulle part. Les 5 designs, app web, données factices.

Usage : python -I -X utf8 tests/ue_validees.py [dossier de captures]
"""
import re
import socket
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import NO_REAL_SERVERS, ROOT  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def ue(label, note):
    return {"label": label, "coeff": 1, "note": note, "matieres": [{"label": "R1.01 : Test", "coeff": 1, "note": note, "moy": 10,
            "evals": [{"label": "DS1 (sur 20.0)", "coeff": 1, "note": note, "moy": 10, "maxi": 18, "mini": 3}] if note is not None else []}]}


# 2 validées (12 ; 10 pile), 3 non validées (9,99 ; 4 ; 0), 1 sans note (ignorée).
RELEVE = {"ue": [ue("UE 1.1", 12), ue("UE 1.2", 10), ue("UE 1.3", 9.99), ue("UE 1.4", 4), ue("UE 1.5", 0), ue("UE 1.6", None)]}


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close(); return port


def main():
    port = free_port()
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(ROOT)],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}/"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(args=[NO_REAL_SERVERS])
            for design in ("anime", "professionnel", "lumen", "carnet", "studio", "quai"):
                ctx = browser.new_context(viewport={"width": 1280, "height": 800})
                page = ctx.new_page(); errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(base + "app/index.html"); page.wait_for_timeout(300)
                store = dict(seed()); store["uca_design"] = design; store["uca_releve_notes"] = RELEVE; store["uca_usage"] = {"v": "both", "at": 1}
                page.evaluate("(s) => localStorage.setItem('uca_store', JSON.stringify(s))", store)
                page.goto(base + f"designs/{design}/agenda.html"); page.wait_for_timeout(1500)
                page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
                btn = page.locator("#notesBtn").inner_text() + " " + page.locator("#notesAvg").inner_text() if page.locator("#notesAvg").count() else page.locator("#notesBtn").inner_text()
                check(f"{design} : à droite de « Notes » : 2 validées, 3 non validées", "✓ 2" in btn and "✗ 3" in btn, repr(btn))
                check(f"{design} : plus aucune moyenne chiffrée à côté de « Notes »", not re.search(r"\d+,\d+", btn), repr(btn))
                ok_el = page.locator("#notesBtn .ue-ok, #notesAvg .ue-ok").first
                ko_el = page.locator("#notesBtn .ue-ko, #notesAvg .ue-ko").first
                col = lambda el: el.evaluate("e => getComputedStyle(e).color")
                rgb = lambda c: [float(x) * (1 if c.startswith("color(") else 1 / 255) for x in re.findall(r"[\d.]+(?:e-?\d+)?", c)[-3:]]
                g, r = rgb(col(ok_el)), rgb(col(ko_el))
                check(f"{design} : ✓ en vert et ✗ en rouge", g[1] > g[0] and g[1] > g[2] and r[0] > r[1] and r[0] > r[2], f"{g} {r}")
                page.locator("#notesBtn").click(); page.wait_for_timeout(600)
                bar = page.locator("#npContent .notes-avg")
                txt = bar.inner_text()
                check(f"{design} : panneau Notes : « UE validées » avec ✓ 2 ✗ 3, sans moyenne générale", "ue validées" in txt.lower() and "✓ 2" in txt and "✗ 3" in txt and "Moyenne générale" not in txt, repr(txt))
                check(f"{design} : le nom accessible dit les chiffres", "2 UE validées, 3 non validées" in (bar.get_attribute("aria-label") or ""), bar.get_attribute("aria-label"))
                check(f"{design} : un clic ouvre toujours le graphique", (bar.click(), page.wait_for_timeout(500), page.locator("#chartScope").input_value() == "overview")[2])
                if SHOTS and design in ("professionnel", "carnet", "anime", "lumen", "studio"):
                    SHOTS.mkdir(parents=True, exist_ok=True)
                    page.locator("#npContent").evaluate("e => e.scrollTo(0, 0)")
                    page.screenshot(path=str(SHOTS / f"ue-{design}.png"))
                page.keyboard.press("Escape")
                check(f"{design} : aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
                ctx.close()
            # Aucune note : rien n'est affiché.
            ctx = browser.new_context(viewport={"width": 1280, "height": 800}); page = ctx.new_page()
            page.goto(base + "app/index.html"); page.wait_for_timeout(300)
            store = dict(seed()); store["uca_design"] = "professionnel"; store["uca_releve_notes"] = {"ue": [ue("UE 1.1", None)]}; store["uca_usage"] = {"v": "both", "at": 1}
            page.evaluate("(s) => localStorage.setItem('uca_store', JSON.stringify(s))", store)
            page.goto(base + "designs/professionnel/agenda.html"); page.wait_for_timeout(1300)
            check("sans aucune note d'UE : aucun compteur affiché", "✓" not in page.locator("#notesBtn").inner_text() and (not page.locator("#notesAvg").count() or page.locator("#notesAvg").is_hidden()))
            ctx.close(); browser.close()
    finally:
        server.terminate()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
