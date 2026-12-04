"""Affichage du menu burger (6 designs) : lignes alignées, pleine largeur, compactes, texte jamais débordant.

Usage : python -I -X utf8 tests/burger_affichage.py [dossier_de_captures]
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
results = []
MEASURE = """() => { const rows = Array.from(document.querySelectorAll('#tbMenu li')).map((li) => {
  const b = li.querySelector('button'), i = b.querySelector('.tb-i'), n = b.querySelector('.tb-n'), d = b.querySelector('.tb-d');
  const r = b.getBoundingClientRect(), ul = li.parentElement.getBoundingClientRect(), kids = [i, n, d].filter(Boolean).map((e) => e.getBoundingClientRect());
  return { w: Math.round(r.width), h: Math.round(r.height), ix: Math.round(i.getBoundingClientRect().x), nx: Math.round(n.getBoundingClientRect().x),
    inside: kids.every((k) => k.top >= r.top - 1 && k.bottom <= r.bottom + 1 && k.left >= r.left - 1 && k.right <= r.right + 1),
    full: r.width >= ul.width - 100, descLines: d && d.offsetParent ? Math.round(d.getBoundingClientRect().height / parseFloat(getComputedStyle(d).lineHeight)) : 0 }; });
  return rows; }"""


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"), flush=True)


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1500, "height": 900})
        errors = []
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
            for d in designs():
                did = d["id"]; print("# design", did, flush=True)
                url = f"{base}/{d['folder']}/agenda.html"
                for scheme in ("light", "dark"):
                    for width, mode in ((1500, ""), (900, ""), (1500, "?barre=edition")):
                        sw.evaluate("(a) => chrome.storage.local.remove('uca_toolbar_draft').then(() => chrome.storage.local.set({ uca_design: a, uca_toolbar: { burger: true } }))", did)
                        pg = ctx.new_page(); pg.emulate_media(color_scheme=scheme); pg.set_viewport_size({"width": width, "height": 800})
                        pg.on("pageerror", lambda e, did=did: errors.append(f"[{did}] {e}"))
                        pg.goto(url + mode); pg.wait_for_timeout(1500); pg.click("#tbBurger"); pg.wait_for_timeout(250)
                        pg.locator("#tbMenu li button").first.hover()
                        rows = pg.evaluate(MEASURE)
                        tag = f"{did} {scheme} {width}{' édition' if mode else ''}"
                        check(f"{tag} : icônes et noms alignés sur une seule colonne", len({r['ix'] for r in rows}) == 1 and len({r['nx'] for r in rows}) == 1, f"icônes {sorted({r['ix'] for r in rows})} noms {sorted({r['nx'] for r in rows})}")
                        check(f"{tag} : le contenu reste dans sa ligne", all(r["inside"] for r in rows), str([r for r in rows if not r["inside"]][:2]))
                        check(f"{tag} : lignes de même largeur, sur tout le menu", all(r["full"] for r in rows) and len({r['w'] for r in rows}) == 1, str(sorted({r['w'] for r in rows})))
                        check(f"{tag} : lignes compactes (48 px au plus, description sur une ligne)", all(r["h"] <= 48 and r["descLines"] <= 1 for r in rows), str(sorted({(r['h'], r['descLines']) for r in rows})))
                        if SHOTS and width == 1500 and not mode and scheme == "dark":
                            SHOTS.mkdir(parents=True, exist_ok=True); pg.locator("#tbMenu").screenshot(path=str(SHOTS / f"menu-{did}.png"))
                        pg.close()
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:300])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
