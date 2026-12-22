"""Mode clair ou sombre (Paramètres et page « Choisis ton design ») : chaque design suit le mode choisi, même quand
l'appareil est dans l'autre mode, avec un texte lisible ; « Comme le design » ne change rien.

Usage : python -I -X utf8 tests/mode_sombre.py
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
SHOTS = os.environ.get("UCA_SHOTS")


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


# Clarté du fond de page, et textes visibles dont le contraste avec leur fond uni est sous 3 pour 1.
PROBE = """(selector) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = (c) => { const [r, v, b] = c.slice(0, 3).map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); }); return .2126 * r + .7152 * v + .0722 * b; };
  // Certains designs posent le fond sur <html> ou en dégradé : à défaut, la couleur --bg du design.
  const base = [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.documentElement).backgroundColor,
    getComputedStyle(document.documentElement).getPropertyValue('--bg') || '#fff'].map(rgba).find((c) => c[3] > 0) || [255, 255, 255, 1];
  const backOf = (n) => { const layers = []; for (; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.backgroundImage.includes('gradient') && n !== document.body) return null; const c = rgba(s.backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] === 1) break; }
    let out = base[3] ? base.slice(0, 3) : [255, 255, 255];
    layers.reverse().forEach((c) => { out = out.map((x, i) => x * (1 - c[3]) + c[i] * c[3]); }); return out; };
  const bad = [];
  document.querySelectorAll(selector).forEach((n) => {
    if (!n.getBoundingClientRect().width || ![...n.childNodes].some((t) => t.nodeType === 3 && t.textContent.trim().length > 1)) return;
    const back = backOf(n); if (!back) return;
    const fg = rgba(getComputedStyle(n).color); const text = back.map((x, i) => x * (1 - fg[3]) + fg[i] * fg[3]);
    const a = lum(text), b = lum(back), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    if (ratio < 3) bad.push((n.className || n.tagName) + ' « ' + n.textContent.trim().slice(0, 25) + ' » ' + ratio.toFixed(2));
  });
  return { theme: document.documentElement.dataset.theme || '', light: lum(base[3] ? base : [255, 255, 255, 1]), bad: [...new Set(bad)].slice(0, 8) };
}"""

# Designs sombres quand l'appareil est clair et que rien n'est choisi.
NATIVE_DARK = {"anime"}


def main():
    d = dict(seed())
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1300, "height": 850})
        time.sleep(4)   # l'extension écrit les annonces au démarrage : sinon elles écrasent les données déposées
        sw.evaluate("(d) => chrome.storage.local.set(d)", d)
        # Plus de design installé d'office : sans choix, choose.html?tab=1 ouvre l'assistant (sans les boutons clair / sombre).
        sw.evaluate("() => chrome.storage.local.set({ uca_design: 'studio' })")

        def mode(value):
            sw.evaluate("async (v) => { const d = await chrome.storage.local.get('uca_settings'); await chrome.storage.local.set({ uca_settings: Object.assign({}, d.uca_settings, { themeMode: v }) }); }", value)

        def probe(url, scheme, selector, shot=None, before=None):
            pg = ctx.new_page(); errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.emulate_media(color_scheme=scheme)
            pg.goto(f"{base}/{url}"); pg.wait_for_timeout(1300)
            pg.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            if before:
                before(pg)
            r = pg.evaluate(PROBE, selector)
            r["errors"] = errors
            if SHOTS and shot:
                pg.screenshot(path=str(Path(SHOTS) / f"{shot}.png"))
            pg.close()
            return r

        agenda_text = "header button, header .period-label, .event-card .ev-title, .grid-daycol-head, .dnum"
        notes_text = "#notesPanel td, #notesPanel th, #notesPanel .notes-legend"

        def open_notes(pg):
            pg.evaluate("() => document.getElementById('notesBtn').click()"); pg.wait_for_timeout(900)

        for design in designs():
            did, folder = design["id"], design["folder"]
            for value, scheme in (("dark", "light"), ("light", "dark")):
                mode(value)
                r = probe(f"{folder}/agenda.html", scheme, agenda_text, f"mode-{did}-{value}")
                tone = r["light"] < .18 if value == "dark" else r["light"] > .5
                check(f"{did} {value} (appareil {scheme}) : fond au bon mode", tone and r["theme"] == value, str(r))
                check(f"{did} {value} : agenda lisible, sans erreur", not r["bad"] and not r["errors"], str(r["bad"] or r["errors"]))
                r = probe(f"{folder}/agenda.html", scheme, notes_text, f"mode-{did}-{value}-notes", open_notes)
                check(f"{did} {value} : Notes lisibles", not r["bad"], str(r["bad"]))
                for page in ("popup.html", "aide.html"):
                    r = probe(f"{folder}/{page}", scheme, "button, h1, h2, p, li", f"mode-{did}-{value}-{page[:-5]}")
                    tone = r["light"] < .18 if value == "dark" else r["light"] > .5
                    check(f"{did} {value} : {page} au bon mode et lisible", tone and not r["bad"], str(r))
            mode("")
            r = probe(f"{folder}/agenda.html", "light", agenda_text)
            tone = r["light"] < .18 if did in NATIVE_DARK else r["light"] > .18 or did == "quai"
            check(f"{did} « Comme le design » : rien n'est forcé", r["theme"] == "" and tone, str(r))

        for value, scheme in (("dark", "light"), ("light", "dark")):
            mode(value)
            for page, selector in (("choose.html?tab=1", "h1, .lead, .modes button"), ("settings.html", "h1, h2, label, .row b, select")):
                name = page.split(".")[0]
                r = probe(page, scheme, selector, f"mode-{name}-{value}")
                tone = r["light"] < .18 if value == "dark" else r["light"] > .5
                check(f"{name} {value} : au bon mode et lisible", tone and not r["bad"] and not r["errors"], str(r))

        # Les boutons de la page de choix : un clic change la page tout de suite et enregistre le réglage.
        mode("")
        pg = ctx.new_page(); pg.emulate_media(color_scheme="light")
        pg.goto(f"{base}/choose.html?tab=1"); pg.wait_for_timeout(1200)
        pg.locator("#modes button", has_text="Sombre").click(); pg.wait_for_timeout(500)
        saved = sw.evaluate("chrome.storage.local.get('uca_settings').then(d => d.uca_settings.themeMode)")
        check("page de choix : « Sombre » appliqué et enregistré", saved == "dark" and pg.evaluate("document.documentElement.dataset.theme") == "dark", saved)
        pg.goto(f"{base}/settings.html"); pg.wait_for_timeout(1500)
        check("Paramètres : le mode choisi est affiché", pg.locator("#f-themeMode").input_value() == "dark")
        pg.locator("#f-themeMode").select_option("light"); pg.wait_for_timeout(700)
        check("Paramètres : « Clair » appliqué sans recharger", pg.evaluate("document.documentElement.dataset.theme") == "light")
        pg.locator("#f-themeMode").select_option("system"); pg.wait_for_timeout(700)
        pg.emulate_media(color_scheme="dark"); pg.wait_for_timeout(500)
        check("« Comme l'appareil » suit le passage au sombre", pg.evaluate("document.documentElement.dataset.theme") == "dark")
        pg.close()
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
