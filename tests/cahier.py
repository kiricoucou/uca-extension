"""Cahier de cours : couleurs par matière, Markdown sans HTML, emojis, images vérifiées puis redessinées, import .md.

Usage : python -I -X utf8 tests/cahier.py
"""
import io
import os
import struct
import sys
import zipfile
import zlib
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


def png(w=40, h=30):
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    raw = b"".join(b"\x00" + b"\x1d\x4e\xd8" * w for _ in range(h))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def archive():
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("virus.exe", "MZ faux programme")
    return b.getvalue()


MD = """# Chapitre 1
Du **gras**, de l'*italique*, du ==surligné== et {vert:du vert} 🚀

- [ ] revoir les piles
- [x] TP rendu

| Algo | Coût |
|---|---|
| tri | n log n |

```
for i in range(3): pass
```
> à retenir

[Moodle](https://moodle.uca.fr/) [piège](javascript:alert(1))
<img src=x onerror="window.__pwn=1"><script>window.__pwn=2</script>
![distante](https://exemple.invalid/x.png)
"""


def main():
    d = dict(seed())
    ev = d["uca_events"][0]
    titles = ["Archi-Rés1 : TP2", "Archi-Rés1 Exam : TP2", "Anglais1 : TP2"]
    d["uca_events"] = [dict(ev, title=t) for t in titles]
    d["uca_usage"] = {"v": "both", "at": 1}
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1300, "height": 850})
        sw.evaluate("(d) => chrome.storage.local.set(d)", d)
        for n, design in enumerate(designs()):
            did = design["id"]
            sw.evaluate("() => chrome.storage.local.remove(['uca_notebook', 'uca_notebook_colors'])")
            page = ctx.new_page(); errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/{design['folder']}/agenda.html"); page.wait_for_timeout(1200)
            page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            page.evaluate("() => UCA_EXTRAS.openNotebook('Archi-Rés1 : TP2')"); page.wait_for_timeout(400)
            colors = page.evaluate("() => [...document.querySelectorAll('#uxNotebook .ux-list button')].map((b) => [b.textContent, b.style.getPropertyValue('--cn-line')])")
            c = {t: v for t, v in colors}
            check(f"{did} : une couleur par matière (TP et examen de la même matière identiques)",
                  c["Archi-Rés1 : TP2"] == c["Archi-Rés1 Exam : TP2"] and c["Archi-Rés1 : TP2"] != c["Anglais1 : TP2"], str(c))
            check(f"{did} : 12 couleurs au choix", page.locator("#uxNotebook .cn-swatch").count() == 12)
            page.locator("#uxPage").fill(MD)
            page.get_by_role("button", name="Lire la page mise en forme").click(); page.wait_for_timeout(300)
            r = page.evaluate("""() => { const v = document.getElementById('uxView'), n = (s) => v.querySelectorAll(s).length;
              return { h: n('h3'), b: n('strong'), mark: n('mark'), check: n('input[type=checkbox]'), cell: n('td'), pre: n('pre'), quote: n('blockquote'),
                links: [...v.querySelectorAll('a')].map((a) => a.getAttribute('href')), img: n('img'), script: n('script'), pwn: window.__pwn || 0, emoji: v.textContent.includes('🚀') }; }""")
            check(f"{did} : Markdown mis en forme (titre, gras, surligné, cases, tableau, code, citation, emoji)",
                  r["h"] == 1 and r["b"] == 1 and r["mark"] == 1 and r["check"] == 2 and r["cell"] == 2 and r["pre"] == 1 and r["quote"] == 1 and r["emoji"], str(r))
            check(f"{did} : aucun HTML ni lien « javascript: » exécuté, image distante jamais chargée",
                  r["pwn"] == 0 and r["img"] == 0 and r["script"] == 0 and r["links"] == ["https://moodle.uca.fr/", "https://exemple.invalid/x.png"], str(r))
            page.locator("#uxView input[type=checkbox]").first.check(); page.wait_for_timeout(600)
            saved = sw.evaluate("() => chrome.storage.local.get('uca_notebook').then((d) => d.uca_notebook['Archi-Rés1 : TP2'])")
            check(f"{did} : cocher une case est enregistré dans la page", "- [x] revoir les piles" in saved, saved[:200])
            if os.environ.get("UCA_SHOTS"):
                page.screenshot(path=str(Path(os.environ["UCA_SHOTS"]) / f"cahier-{did}.png"))
            check(f"{did} : aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
            if n:
                page.close()
                continue
            # --- une fois : emojis, images, import .md, couleur choisie
            page.get_by_role("button", name="Écrire la page").click()
            page.locator("#uxPage").fill("")
            page.get_by_role("button", name="Emoji").click()
            page.locator(".cn-pick button", has_text="🔥").click()
            check("emoji : inséré dans la page", page.locator("#uxPage").input_value() == "🔥")
            for name, content, why in (("faux.png", b"MZ" + b"x" * 200, "pas une image"), ("dessin.svg", b"<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>", "pas une image"),
                                       ("piege.png", png() + archive(), "caché après"), ("code.png", png() + b"<script>alert(1)</script>", "code est caché")):
                page.locator("#cnImage").set_input_files({"name": name, "mimeType": "image/png", "buffer": content}); page.wait_for_timeout(400)
                text = page.locator(".cn-msg").inner_text()
                check(f"image refusée : {name} ({why})", "refusée" in text and why in text and "img:" not in page.locator("#uxPage").input_value(), text)
            page.locator("#cnImage").set_input_files({"name": "tableau.png", "mimeType": "image/png", "buffer": png()}); page.wait_for_timeout(600)
            value = page.locator("#uxPage").input_value()
            check("image saine : ajoutée à la page et annoncée vérifiée", "![tableau.png](img:" in value and "vérifiée" in page.locator(".cn-msg").inner_text(), value)
            page.get_by_role("button", name="Lire la page mise en forme").click(); page.wait_for_timeout(600)
            src = page.evaluate("() => document.querySelector('#uxView img')?.src.slice(0, 23) || ''")
            check("image gardée redessinée (WebP neuf), pas le fichier d'origine", src == "data:image/webp;base64,", src)
            page.get_by_role("button", name="Retirer l'image").click(); page.wait_for_timeout(500)
            left = page.evaluate("() => new Promise((res) => { const o = indexedDB.open('uca_cahier'); o.onsuccess = () => { const q = o.result.transaction('images').objectStore('images').count(); q.onsuccess = () => { o.result.close(); res(q.result); }; }; })")
            check("image retirée : disparue de la page et de l'appareil", left == 0 and "img:" not in page.locator("#uxPage").input_value(), str(left))
            page.locator("#cnMd").set_input_files({"name": "cours.md", "mimeType": "text/markdown", "buffer": "## Importé\n- point é".encode()}); page.wait_for_timeout(500)
            check("import .md : ajouté et affiché mis en forme", page.locator("#uxView h4", has_text="Importé").count() == 1)
            page.locator("#cnMd").set_input_files({"name": "binaire.md", "mimeType": "text/markdown", "buffer": b"a\x00b"}); page.wait_for_timeout(300)
            check("import .md : un fichier binaire est refusé", "refusé" in page.locator(".cn-msg").inner_text())
            page.get_by_role("button", name="Couleur Rose").click(); page.wait_for_timeout(300)
            c = page.evaluate("() => [...document.querySelectorAll('#uxNotebook .ux-list button')].filter((b) => b.textContent.includes('Archi')).map((b) => b.style.getPropertyValue('--cn-line'))")
            check("couleur choisie : appliquée à toute la matière et gardée", c == ["#db2777", "#db2777"] and sw.evaluate("() => chrome.storage.local.get('uca_notebook_colors').then((d) => d.uca_notebook_colors['Archi-Rés1'])") == 8, str(c))
            page.close()
        # téléphone : rien ne dépasse
        page = ctx.new_page(); page.set_viewport_size({"width": 390, "height": 760})
        page.goto(f"{base}/designs/carnet/agenda.html"); page.wait_for_timeout(1200)
        page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
        page.evaluate("() => UCA_EXTRAS.openNotebook('Anglais1 : TP2')"); page.wait_for_timeout(400)
        over = page.evaluate("() => { const b = document.querySelector('#uxNotebook .ux-box'); return b.scrollWidth - b.clientWidth; }")
        check("téléphone : aucun débordement en largeur", over <= 1, str(over))
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
