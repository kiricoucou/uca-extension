"""Paramètres, ordinateur : menu ☰ en haut à gauche (sommaire cliquable + recherche), page décalée à droite, croix animée.

Usage : python -I -X utf8 tests/settings_nav.py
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
        ctx, sw, base = launch(p, viewport={"width": 1500, "height": 900})
        errors = []
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
            page = ctx.new_page(); page.bring_to_front(); page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/settings.html"); page.wait_for_timeout(1200)
            check("bouton ☰ visible en haut à gauche", page.evaluate("() => { const r = document.getElementById('snavBtn').getBoundingClientRect(); return r.width > 20 && r.left < 30 && r.top < 30; }"))
            check("menu fermé au départ", page.get_attribute("#snavBtn", "aria-expanded") == "false")
            x0 = page.evaluate("() => document.querySelector('main').getBoundingClientRect().left")
            page.click("#snavBtn"); page.wait_for_timeout(1000)
            check("menu ouvert : aria-expanded", page.get_attribute("#snavBtn", "aria-expanded") == "true")
            page.wait_for_function("() => getComputedStyle(document.body).paddingLeft === '290px'", timeout=15000); page.wait_for_timeout(300)
            x1 = page.evaluate("() => document.querySelector('main').getBoundingClientRect().left")
            check("page décalée vers la droite", x1 > x0 + 100, f"{x0} -> {x1}")
            check("aucun chevauchement menu / page", page.evaluate("() => document.querySelector('main').getBoundingClientRect().left >= document.getElementById('snav').getBoundingClientRect().right - 1"))
            n = page.evaluate("() => document.querySelectorAll('#snavList a').length")
            check("sommaire : plusieurs sections", n >= 6, n)
            check("croix animée : les 3 barres ont une transformation", page.evaluate("() => { const i = document.querySelectorAll('#snavBtn .bars i'); return getComputedStyle(i[0]).transform !== 'none' && getComputedStyle(i[2]).transform !== 'none' && getComputedStyle(i[1]).opacity === '0'; }"))
            page.fill("#snavSearch", "donn"); page.wait_for_timeout(300)
            labels = page.evaluate("() => Array.from(document.querySelectorAll('#snavList a')).map(a => a.textContent)")
            check("recherche filtre le sommaire", 1 <= len(labels) < n and all("donn" in l.lower() for l in labels), labels)
            page.click("#snavList a"); page.wait_for_timeout(3000)
            check("clic : la section est visible à l écran", page.evaluate("() => { const t = document.getElementById(document.querySelector('#snavList a').dataset.target); const r = t.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }"))
            page.fill("#snavSearch", "zzzzzz"); page.wait_for_timeout(300)
            check("recherche sans résultat : message", page.evaluate("() => !document.getElementById('snavEmpty').hidden"))
            page.click("#snavBtn"); page.wait_for_timeout(1000)
            page.wait_for_function("() => getComputedStyle(document.body).paddingLeft === '0px'", timeout=15000)
            check("fermeture : page revenue", abs(page.evaluate("() => document.querySelector('main').getBoundingClientRect().left") - x0) < 2)
            check("fermeture : menu inerte", page.get_attribute("#snav", "inert") is not None)
            page.click("#snavBtn"); page.keyboard.press("Escape"); page.wait_for_timeout(500)
            page.click("#snavBtn"); page.wait_for_timeout(400); page.focus("#snavSearch"); page.keyboard.press("Escape"); page.wait_for_timeout(500)
            check("Échap ferme le menu", page.get_attribute("#snavBtn", "aria-expanded") == "false")
            page.set_viewport_size({"width": 600, "height": 900}); page.wait_for_timeout(400)
            check("téléphone (≤ 820 px) : aucun bouton ☰", page.evaluate("() => getComputedStyle(document.getElementById('snavBtn')).display === 'none'"))
            check("aucune erreur JavaScript", not errors, " | ".join(errors[:3]))
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
