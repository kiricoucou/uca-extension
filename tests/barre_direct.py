"""Barre : aperçu et édition en direct depuis les Paramètres. Rien n'est enregistré avant « Enregistrer ».

Usage : python -I -X utf8 tests/barre_direct.py [dossier_pour_les_captures]
"""
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp(prefix="uca-captures-"))
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"), flush=True)


def main():
    SHOTS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1500, "height": 900})
        errors = []
        get = lambda k: sw.evaluate("(k) => chrome.storage.local.get(k).then((d) => d[k] || null)", k)
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
            for d in designs():
                did = d["id"]; print("# design", did, flush=True)
                sw.evaluate("(id) => chrome.storage.local.remove(['uca_toolbar', 'uca_toolbar_draft']).then(() => chrome.storage.local.set({ uca_design: id }))", did)
                page = ctx.new_page(); page.on("pageerror", lambda e, did=did: errors.append(f"[{did}] {e}"))
                x = lambda sel: page.locator(sel).bounding_box()["x"]
                top = lambda sel: page.locator(sel).bounding_box()["y"]
                # --- Paramètres : brouillon puis aperçu
                page.goto(f"{base}/settings.html#barre"); page.wait_for_selector("#tbPreview")
                check(f"{did} : Paramètres : boutons « Aperçu » et « Édition en direct », pas de barre « Enregistrer » sans changement", page.locator("#tbLiveEdit").is_visible() and not page.locator("#tbSave").is_visible())
                page.locator("#toolbarEditor select[aria-label='Emplacement de Exporter']").select_option("off"); page.wait_for_timeout(400)
                check(f"{did} : un changement n'est pas enregistré, « Enregistrer » apparaît en bas à droite", get("uca_toolbar") is None and page.locator("#tbSave").is_visible() and page.evaluate("() => { const r = document.getElementById('tbSaveBar').getBoundingClientRect(); return innerWidth - r.right < 40 && innerHeight - r.bottom < 40; }"))
                colors = page.evaluate("() => ['tbLiveEdit', 'tbSave'].map((i) => { const c = getComputedStyle(document.getElementById(i)); return [c.backgroundColor, c.color]; })")
                check(f"{did} : Paramètres : boutons principaux colorés et lisibles", all(bg != "rgba(0, 0, 0, 0)" and bg != fg for bg, fg in colors), str(colors))
                page.click("#tbPreview"); page.wait_for_url("**/agenda.html?barre=apercu"); page.wait_for_selector("#tbLive")
                page.wait_for_timeout(1200)
                check(f"{did} : aperçu : vrai agenda, changement visible (Exporter masqué)", not page.locator("#exportBtn").is_visible() and page.locator("#filterBtn").is_visible())
                check(f"{did} : aperçu : toujours rien d'enregistré", get("uca_toolbar") is None)
                page.click("#tbLiveCancel"); page.wait_for_timeout(600)
                check(f"{did} : « Annuler » remet la barre, rien d'enregistré", page.locator("#exportBtn").is_visible() and get("uca_toolbar") is None and get("uca_toolbar_draft") is None)
                # --- édition en direct
                page.goto(f"{base}/settings.html#barre"); page.wait_for_selector("#tbLiveEdit"); page.click("#tbLiveEdit")
                page.wait_for_url("**/agenda.html?barre=edition"); page.wait_for_selector("#tbLive"); page.wait_for_timeout(1500)
                unmanaged = page.evaluate("() => Array.from(document.querySelectorAll('header > a, header > button:not(.icon-btn), header > .absences-wrap')).filter((e) => e.offsetWidth > 0 && !e.dataset.tbId && e.id !== 'menuBtn').map((e) => e.id || e.title || e.textContent.trim())")
                check(f"{did} : tous les boutons de la barre sont modifiables (Moodle, Mail, Aide compris)", not unmanaged and all(page.locator(f"header [data-tb-id='{i}']").count() == 1 for i in ("moodle", "mail", "help")), str(unmanaged))
                row_break = lambda: page.evaluate("() => { const b = document.querySelector('header .hdr-break'); return b ? b.getBoundingClientRect().top : 0; }")
                before = x("#filterWrap") > x("#notesWrap")
                src, dst = page.locator("#filterWrap").bounding_box(), page.locator("#notesWrap").bounding_box()
                page.mouse.move(src["x"] + src["width"] / 2, src["y"] + src["height"] / 2); page.mouse.down()
                page.mouse.move(dst["x"] + 4, dst["y"] + dst["height"] / 2, steps=12); page.mouse.up(); page.wait_for_timeout(700)
                check(f"{did} : glisser à la souris déplace « Filtres » avant « Notes »", before and x("#filterWrap") < x("#notesWrap"), f"{before} {x('#filterWrap')} {x('#notesWrap')}")
                check(f"{did} : les deux lignes restent (Notes sous Absences)", top("#notesWrap") > top("#absencesWrap") + 10 and row_break() > top("#absencesWrap"), f"{top('#absencesWrap')} {row_break()} {top('#notesWrap')}")
                check(f"{did} : glisser n'ouvre pas le panneau et n'enregistre pas", not page.locator("#filterPanel.open").count() and get("uca_toolbar") is None)
                page.locator("#notesBtn").dblclick(); page.wait_for_timeout(400)
                check(f"{did} : double-clic : fenêtre de modification (sans ouvrir les Notes)", page.locator("#tbPop").is_visible() and not page.locator("#notesPanel.open").count())
                page.fill("#tbPopName", "Mes notes"); page.fill("#tbPopIcon", "🧮"); page.click("#tbPopOk"); page.wait_for_timeout(600)
                check(f"{did} : nom et logo changés dans la barre", "Mes notes" in page.inner_text("#notesBtn") and "🧮" in page.inner_text("#notesBtn"), page.inner_text("#notesBtn"))
                page.locator("#notesBtn").dblclick(); page.fill("#tbPopName", "Notes"); page.fill("#tbPopIcon", ""); page.click("#tbPopOk"); page.wait_for_timeout(600)
                notes_lbl = page.evaluate("() => { const b = document.getElementById('notesBtn').cloneNode(true); b.querySelectorAll('.uca-new-badge').forEach(e => e.remove()); return b.innerText.trim(); }")
                check(f"{did} : retour au nom d'origine sans recharger", notes_lbl == "Notes", notes_lbl)
                page.locator("#notesBtn").dblclick(); page.fill("#tbPopName", "Mes notes"); page.click("#tbPopOk"); page.wait_for_timeout(500)
                page.locator("#exportBtn").dblclick(); page.select_option("#tbPopPlace", "off"); page.click("#tbPopOk"); page.wait_for_timeout(600)
                check(f"{did} : masquer par double-clic", not page.locator("#exportBtn").is_visible())
                page.select_option("#tbLiveAdd", "export"); page.wait_for_timeout(600)
                check(f"{did} : le remettre depuis le panneau", page.locator("#exportBtn").is_visible())
                if did == "anime":
                    page.screenshot(path=str(SHOTS / "barre-edition.png"))
                check(f"{did} : « Enregistrer » en bas à droite", page.evaluate("() => { const r = document.getElementById('tbLive').getBoundingClientRect(); return innerWidth - r.right < 40 && innerHeight - r.bottom < 40; }") and page.locator("#tbLiveSave").is_enabled())
                page.click("#tbLiveSave"); page.wait_for_timeout(700)
                saved = get("uca_toolbar")
                order = (saved or {}).get("order", [])
                check(f"{did} : « Enregistrer » enregistre l'ordre et le nom, le brouillon disparaît", bool(saved) and order.index("filters") < order.index("notes") and saved["items"]["notes"]["label"] == "Mes notes" and get("uca_toolbar_draft") is None and "barre=" not in page.url, str(saved)[:300])
                page.goto(f"{base}/{d['folder']}/agenda.html"); page.wait_for_timeout(1500)
                check(f"{did} : après rechargement, les changements sont là et le mode est fini", x("#filterWrap") < x("#notesWrap") and "Mes notes" in page.inner_text("#notesBtn") and page.locator("#tbLive").count() == 0)
                page.locator("#notesBtn").click(); page.wait_for_timeout(500)
                check(f"{did} : hors édition, un clic ouvre de nouveau les Notes", page.locator("#notesPanel.open").count() == 1)
                page.close()
            # --- style menu burger en édition en direct
            sw.evaluate("() => chrome.storage.local.set({ uca_design: 'anime', uca_toolbar: { burger: true, burger_places: { filters: 'bar', export: 'bar' } } }).then(() => chrome.storage.local.remove('uca_toolbar_draft'))")
            page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(f"[burger] {e}"))
            page.goto(f"{base}/designs/anime/agenda.html?barre=edition"); page.wait_for_selector("#tbLive"); page.wait_for_timeout(1500)
            src, dst = page.locator("#exportWrap").bounding_box(), page.locator("#notesWrap").bounding_box()
            page.mouse.move(src["x"] + src["width"] / 2, src["y"] + src["height"] / 2); page.mouse.down()
            page.mouse.move(dst["x"] + 4, dst["y"] + dst["height"] / 2, steps=12); page.mouse.up(); page.wait_for_timeout(700)
            check("burger : glisser « Exporter » avant « Notes »", page.locator("#exportWrap").bounding_box()["x"] < page.locator("#notesWrap").bounding_box()["x"])
            page.locator("#filterBtn").dblclick(); page.select_option("#tbPopPlace", "menu"); page.click("#tbPopOk"); page.wait_for_timeout(600)
            check("burger : double-clic puis « Dans le menu » retire de la barre", not page.locator("#filterBtn").is_visible())
            page.click("#tbLiveSave"); page.wait_for_timeout(600)
            check("burger : enregistré", get("uca_toolbar")["burger"] is True and get("uca_toolbar")["burger_places"].get("filters") == "menu")
            page.close()
            # --- téléphone
            sw.evaluate("() => chrome.storage.local.remove(['uca_toolbar', 'uca_toolbar_draft']).then(() => chrome.storage.local.set({ uca_design: 'anime' }))")
            page = ctx.new_page(); page.set_viewport_size({"width": 390, "height": 844}); page.on("pageerror", lambda e: errors.append(f"[mobile] {e}"))
            page.goto(f"{base}/settings.html#barre"); page.wait_for_selector("#tbPreview")
            page.locator("#toolbarEditor select[aria-label='Emplacement de Exporter']").select_option("off"); page.wait_for_timeout(400)
            check("téléphone : Paramètres sans défilement horizontal, « Enregistrer » visible", page.evaluate("() => document.documentElement.scrollWidth <= innerWidth") and page.locator("#tbSave").is_visible())
            page.click("#tbLiveEdit"); page.wait_for_selector("#tbLive"); page.wait_for_timeout(1000)
            check("téléphone : message clair, « Enregistrer » dans l'écran", "petit écran" in page.inner_text("#tbLive") and page.evaluate("() => { const r = document.getElementById('tbLiveSave').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }"))
            page.screenshot(path=str(SHOTS / "barre-telephone.png"))
            page.close()
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:300])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\ncaptures : {SHOTS}\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
