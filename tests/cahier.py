"""Cahier de cours (traitement de texte) : édition directe, polices, couleurs, surligné, listes, cases, emojis,
images vérifiées puis redessinées, liste blanche au collage/lecture, Ctrl+Z/Y/S, plein écran, export PDF/.md,
conversion paresseuse du Markdown existant, bouton 📝 sur le cours en cours.

Usage : python -I -X utf8 tests/cahier.py
"""
import datetime as dt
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
    now = dt.datetime.now()
    s_dt = max(now.replace(hour=0, minute=0, second=0, microsecond=0), now - dt.timedelta(minutes=15))
    e_dt = min(now.replace(hour=23, minute=58, second=0, microsecond=0), now + dt.timedelta(minutes=45))
    if e_dt <= s_dt:
        s_dt = now.replace(hour=0, minute=0)
        e_dt = now.replace(hour=23, minute=58)
    ev = dict(d["uca_events"][0], date=now.strftime("%Y-%m-%d"), year=now.year, month=now.month - 1, day=now.day,
              startH=s_dt.hour, startM=s_dt.minute, endH=e_dt.hour, endM=e_dt.minute)
    titles = ["Archi-Rés1 : TP2", "Archi-Rés1 Exam : TP2", "Anglais1 : TP2"]
    d["uca_events"] = [dict(ev, title=t) for t in titles]
    d["uca_usage"] = {"v": "both", "at": 1}
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1300, "height": 850})
        sw.evaluate("(d) => chrome.storage.local.set(d)", d)
        for n, design in enumerate(designs()):
            did = design["id"]
            sw.evaluate("(md) => chrome.storage.local.set({ uca_notebook: { 'Archi-Rés1 : TP2': md } }).then(() => chrome.storage.local.remove('uca_notebook_colors'))", MD)
            page = ctx.new_page(); errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/{design['folder']}/agenda.html"); page.wait_for_timeout(1200)
            page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            # Bouton 📝 sur le cours en cours
            now_btn = page.locator(".ev-now-note").first
            check(f"{did} : bouton 📝 présent sur le cours en cours", now_btn.count() == 1)
            if now_btn.count() and n == 0:
                now_btn.click(); page.wait_for_timeout(200)
                check("bouton 📝 ouvre la note de séance + bouton Cahier", page.locator("#noteArea").is_visible() and page.locator("#openNotebookBtn").is_visible())
                page.keyboard.press("Escape"); page.wait_for_timeout(200)
            page.evaluate("() => UCA_EXTRAS.openNotebook('Archi-Rés1 : TP2')"); page.wait_for_timeout(400)
            colors = page.evaluate("() => [...document.querySelectorAll('#uxNotebook .ux-list button')].map((b) => [b.textContent, b.style.getPropertyValue('--cn-line')])")
            c = {t.lstrip("📝 "): v for t, v in colors}
            check(f"{did} : une couleur par matière (TP et examen de la même matière identiques)",
                  c["Archi-Rés1 : TP2"] == c["Archi-Rés1 Exam : TP2"] and c["Archi-Rés1 : TP2"] != c["Anglais1 : TP2"], str(c))
            check(f"{did} : 12 couleurs au choix", page.locator("#uxNotebook .cn-swatch").count() == 12)
            # Le Markdown existant est affiché directement dans l'éditeur sans écraser tant qu'on n'édite pas
            r = page.evaluate("""() => { const v = document.getElementById('uxPage'), n = (s) => v.querySelectorAll(s).length;
              return { h: n('h3'), b: n('strong'), mark: n('mark'), check: n('input[type=checkbox]'), cell: n('td'), pre: n('pre'), quote: n('blockquote'),
                links: [...v.querySelectorAll('a')].map((a) => a.getAttribute('href')), img: n('img'), script: n('script'), pwn: window.__pwn || 0, emoji: v.textContent.includes('🚀') }; }""")
            check(f"{did} : Markdown affiché directement en édition riche",
                  r["h"] == 1 and r["b"] == 1 and r["mark"] == 1 and r["check"] == 2 and r["cell"] == 2 and r["pre"] == 1 and r["quote"] == 1 and r["emoji"], str(r))
            check(f"{did} : aucun HTML ni lien « javascript: » exécuté, image distante jamais chargée",
                  r["pwn"] == 0 and r["img"] == 0 and r["script"] == 0 and r["links"] == ["https://moodle.uca.fr/", "https://exemple.invalid/x.png"], str(r))
            # Première modification : conversion enregistrée
            page.locator("#uxPage input[type=checkbox]").first.check(); page.wait_for_timeout(600)
            saved = sw.evaluate("() => chrome.storage.local.get('uca_notebook').then((d) => d.uca_notebook['Archi-Rés1 : TP2'])")
            check(f"{did} : première modification convertit et enregistre la case cochée", saved.startswith("<!--uca-rt-->") and "checked" in saved, saved[:200])
            if os.environ.get("UCA_SHOTS"):
                page.screenshot(path=str(Path(os.environ["UCA_SHOTS"]) / f"cahier-{did}.png"))
            check(f"{did} : aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
            if n:
                page.close()
                continue
            # --- une fois : polices, taille, gras/italique/souligné, collage filtré, Ctrl+Z/Y/S, plein écran, emojis, images, import/export .md, PDF
            check("polices système et taille proposées", page.locator("#cnFont option").count() >= 5 and page.locator("#cnSize option").count() >= 5)
            page.locator("#uxPage").fill("")
            page.locator("#uxPage").type("Mot1"); page.wait_for_timeout(350)
            page.locator("#uxPage").type(" Mot2"); page.wait_for_timeout(350)
            page.keyboard.press("Control+z"); page.wait_for_timeout(150)
            after_undo = page.locator("#uxPage").inner_text()
            page.keyboard.press("Control+y"); page.wait_for_timeout(150)
            after_redo = page.locator("#uxPage").inner_text()
            check("Ctrl+Z / Ctrl+Y annule et rétablit", "Mot2" not in after_undo and "Mot2" in after_redo, f"{after_undo!r} -> {after_redo!r}")
            page.keyboard.press("Control+s"); page.wait_for_timeout(200)
            check("Ctrl+S affiche « Enregistré ✓ »", "Enregistré ✓" in page.locator(".cn-msg").inner_text())
            page.locator("#cnFullscreenBtn").click(); page.wait_for_timeout(150)
            check("plein écran activable", page.locator("#uxNotebook .ux-box.cn-fullscreen").count() == 1)
            page.locator("#cnFullscreenBtn").click(); page.wait_for_timeout(150)
            # Collage HTML filtré par liste blanche
            page.evaluate("""() => {
              const ed = document.getElementById('uxPage'); ed.focus();
              const dt = new DataTransfer();
              dt.setData('text/html', '<b style="position:fixed;color:rgb(185, 28, 28)">Sûr</b><script>window.__pwn=9</script><span style="top:0" onclick="alert(1)">Texte</span>');
              ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
            }""")
            page.wait_for_timeout(200)
            pasted_safe = page.evaluate("() => ({ html: document.getElementById('uxPage').innerHTML, pwn: window.__pwn || 0 })")
            check("collage HTML filtré : scripts et styles dangereux supprimés",
                  pasted_safe["pwn"] == 0 and "<script" not in pasted_safe["html"] and "position" not in pasted_safe["html"] and "onclick" not in pasted_safe["html"] and "Sûr" in pasted_safe["html"], str(pasted_safe))
            # Emoji
            page.locator("#uxPage").fill("")
            page.get_by_role("button", name="Emoji").click()
            page.locator(".cn-pick button", has_text="🔥").click()
            check("emoji : inséré dans la page", "🔥" in page.locator("#uxPage").inner_text())
            # Images
            for name, content, why in (("faux.png", b"MZ" + b"x" * 200, "pas une image"), ("dessin.svg", b"<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>", "pas une image"),
                                       ("piege.png", png() + archive(), "caché après"), ("code.png", png() + b"<script>alert(1)</script>", "code est caché")):
                page.locator("#cnImage").set_input_files({"name": name, "mimeType": "image/png", "buffer": content}); page.wait_for_timeout(400)
                text = page.locator(".cn-msg").inner_text()
                check(f"image refusée : {name} ({why})", "refusée" in text and why in text and page.locator("#uxPage img").count() == 0, text)
            page.locator("#cnImage").set_input_files({"name": "tableau.png", "mimeType": "image/png", "buffer": png()}); page.wait_for_timeout(600)
            check("image saine : ajoutée et redessinée en WebP neuf",
                  page.locator("#uxPage img").count() == 1 and page.evaluate("() => document.querySelector('#uxPage img')?.src.slice(0, 23) || ''") == "data:image/webp;base64,")
            page.get_by_role("button", name="Retirer l'image").click(); page.wait_for_timeout(500)
            left = page.evaluate("() => new Promise((res) => { const o = indexedDB.open('uca_cahier'); o.onsuccess = () => { const q = o.result.transaction('images').objectStore('images').count(); q.onsuccess = () => { o.result.close(); res(q.result); }; }; })")
            check("image retirée : disparue de la page et de l'appareil", left == 0 and page.locator("#uxPage img").count() == 0, str(left))
            # Import .md & export .md / PDF
            page.locator("#cnMd").set_input_files({"name": "cours.md", "mimeType": "text/markdown", "buffer": "## Importé\n- point é".encode()}); page.wait_for_timeout(400)
            check("import .md : ajouté et converti en édition directe", page.locator("#uxPage h4", has_text="Importé").count() == 1)
            page.locator("#cnMd").set_input_files({"name": "binaire.md", "mimeType": "text/markdown", "buffer": b"a\x00b"}); page.wait_for_timeout(300)
            check("import .md : un fichier binaire est refusé", "refusé" in page.locator(".cn-msg").inner_text())
            md_out = page.evaluate("() => UCA_NOTEBOOK.htmlToMarkdown(document.getElementById('uxPage'))")
            check("export .md : conversion HTML -> Markdown propre", "## Importé" in md_out and "- point é" in md_out, md_out)
            check("bouton export PDF présent", page.get_by_role("button", name="Exporter en PDF (Enregistrer au format PDF)").count() == 1)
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
