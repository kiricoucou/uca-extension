"""Menu burger : CHAQUE bouton peut y être rangé et fonctionne depuis le menu (6 designs) ; création en édition en direct.

Usage : python -I -X utf8 tests/burger_complet.py [dossier_de_captures]
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
results = []
IDS = ["today", "absences", "links", "notes", "tasks", "moodle", "mail", "filters", "export", "help", "settings", "design", "account", "bell", "sync"]
PANELS = {"Absences": "#absencesPanel", "Liens": "#linksPanel", "Notes": "#notesPanel", "Devoirs": "#tasksPanel", "Filtres": "#filterPanel", "Exporter": "#exportPanel",
          "Changer de compte": "#sessionSwitcherPanel", "Notifications": "#bellPanel"}
ONSCREEN = """(sel) => { const p = document.querySelector(sel); if (!p) return 'absent'; const r = p.getBoundingClientRect(), cs = getComputedStyle(p);
  if (cs.display === 'none' || cs.visibility === 'hidden' || r.width < 60 || r.height < 30) return 'invisible ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + cs.display + ' ' + cs.visibility;
  if (r.left < -2 || r.right > innerWidth + 2 || r.top < -2 || r.top > innerHeight - 40) return 'hors écran ' + [r.left, r.top, r.right].map(Math.round).join(',');
  const e = document.elementFromPoint(Math.min(r.left + r.width / 2, innerWidth - 2), Math.min(r.top + 20, innerHeight - 2));
  return p.contains(e) ? 'ok' : 'recouvert par ' + (e && (e.id || e.className)); }"""


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"), flush=True)


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1500, "height": 900})
        errors = []
        get = lambda k: sw.evaluate("(k) => chrome.storage.local.get(k).then((d) => d[k] || null)", k)
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
            for d in designs():
                did = d["id"]; print("# design", did, flush=True)
                everything = {"burger": True, "burger_places": {i: "menu" for i in IDS}}
                sw.evaluate("(a) => chrome.storage.local.remove('uca_toolbar_draft').then(() => chrome.storage.local.set({ uca_design: a[0], uca_toolbar: a[1] }))", [did, everything])
                url = f"{base}/{d['folder']}/agenda.html"
                pg = ctx.new_page(); pg.on("pageerror", lambda e, did=did: errors.append(f"[{did}] {e}"))
                pg.goto(url); pg.wait_for_timeout(1800)
                still = pg.evaluate("() => Array.from(document.querySelectorAll('header [data-tb-id]')).filter((e) => !e.classList.contains('tb-off') && e.offsetWidth > 0).map((e) => e.dataset.tbId)")
                check(f"{did} : tous les boutons quittent la barre", not still, str(still))
                pg.click("#tbBurger")
                names = pg.locator("#tbMenu li .tb-n").all_inner_texts()
                wanted = ["Aujourd'hui", "Moodle", "Mail", "Aide rapide", "Paramètres", "Changer de design", "Synchroniser", *PANELS]
                missing = [w for w in wanted if w not in names]
                check(f"{did} : le menu contient chacun des {len(wanted)} boutons", not missing, str(missing))
                pg.keyboard.press("Escape")

                def pick(label):
                    pg.goto(url); pg.wait_for_timeout(1300)
                    pg.click("#tbBurger"); pg.locator("#tbMenu li button", has=pg.locator(".tb-n", has_text=label)).first.click(); pg.wait_for_timeout(700)

                for label, panel in PANELS.items():
                    pick(label)
                    state = pg.evaluate(ONSCREEN, panel)
                    check(f"{did} : menu « {label} » ouvre son panneau à l'écran", state == "ok", state)
                for label, expected in (("Moodle", "moodle.uca.fr"), ("Mail", "mail.uca.fr"), ("Aide rapide", "aide")):
                    pg.goto(url); pg.wait_for_timeout(1300); pg.click("#tbBurger")
                    try:
                        with ctx.expect_page(timeout=5000) as new:
                            pg.locator("#tbMenu li button", has=pg.locator(".tb-n", has_text=label)).first.click()
                        got = new.value
                        got.wait_for_timeout(300)
                        target = got.url
                        got.close()
                    except Exception as e:  # noqa: BLE001
                        target = "aucun onglet : " + str(e).splitlines()[0]
                    check(f"{did} : menu « {label} » ouvre un nouvel onglet", expected in target or target.startswith("chrome-error"), target)
                for label, expected in (("Paramètres", "settings.html"), ("Changer de design", "choose.html")):
                    pg.goto(url); pg.wait_for_timeout(1300); pg.click("#tbBurger")
                    before = len(ctx.pages)
                    pg.locator("#tbMenu li button", has=pg.locator(".tb-n", has_text=label)).first.click(); pg.wait_for_timeout(1200)
                    urls = [x.url for x in ctx.pages]
                    check(f"{did} : menu « {label} » ouvre la page", any(expected in u for u in urls), str(urls))
                    for extra in ctx.pages[before:]:
                        extra.close()
                pg.goto(url); pg.wait_for_timeout(1300)
                period = pg.inner_text("#periodLabel"); pg.click("#nextBtn"); pg.wait_for_timeout(300)
                pg.click("#tbBurger"); pg.locator("#tbMenu li button", has=pg.locator(".tb-n", has_text="Aujourd'hui")).click(); pg.wait_for_timeout(500)
                check(f"{did} : menu « Aujourd'hui » revient à la date du jour", pg.inner_text("#periodLabel") == period, f"{period} / {pg.inner_text('#periodLabel')}")
                pg.close()

                # --- création du menu burger entièrement en édition en direct, à partir de la barre normale
                sw.evaluate("() => chrome.storage.local.remove(['uca_toolbar', 'uca_toolbar_draft'])")
                pg = ctx.new_page(); pg.on("pageerror", lambda e, did=did: errors.append(f"[{did}] {e}"))
                pg.goto(url + "?barre=edition"); pg.wait_for_selector("#tbLive"); pg.wait_for_timeout(1500)
                if pg.locator("#tbLiveStyleChoice").count() == 0:
                    check(f"{did} : édition : on peut passer en menu burger depuis le panneau", False, "pas de choix du style")
                    pg.close(); continue
                pg.select_option("#tbLiveStyleChoice", "burger"); pg.wait_for_timeout(700)
                check(f"{did} : édition : le style « menu burger » se choisit depuis le panneau, le ☰ apparaît", pg.locator("#tbBurger").is_visible())

                def drag(src, dst):
                    a, b = pg.locator(src).bounding_box(), pg.locator(dst).bounding_box()
                    pg.mouse.move(a["x"] + a["width"] / 2, a["y"] + a["height"] / 2); pg.mouse.down()
                    pg.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2, steps=12); pg.mouse.up(); pg.wait_for_timeout(600)

                drag("#notesWrap", "#tbBurger")
                check(f"{did} : édition : glisser « Notes » sur le ☰ le range dans le menu", not pg.locator("#notesBtn").is_visible())
                pg.select_option("#tbLiveMenu", "settings"); pg.wait_for_timeout(500)
                check(f"{did} : édition : « Paramètres » rangé par la liste du panneau", not pg.locator("#settingsBtn").is_visible())
                # tout ranger, un par un
                for _ in range(40):
                    left = pg.evaluate("() => Array.from(document.querySelectorAll('#tbLiveMenu option')).map((o) => o.value).filter(Boolean)")
                    if not left:
                        break
                    pg.select_option("#tbLiveMenu", left[0]); pg.wait_for_timeout(250)
                pg.click("#tbBurger"); names = pg.locator("#tbMenu li .tb-n").all_inner_texts()
                check(f"{did} : édition : tous les boutons peuvent être rangés dans le menu", len([w for w in wanted if w in names]) == len(wanted), str([w for w in wanted if w not in names]))
                shape = pg.evaluate("() => { const u = document.querySelector('#tbMenu ul'), m = document.getElementById('tbMenu').getBoundingClientRect(); const e = document.elementFromPoint(m.left + m.width / 2, Math.min(m.bottom - 20, innerHeight - 20)); return [Math.max(...Array.from(u.querySelectorAll('li button')).map((b) => Math.round(b.getBoundingClientRect().right - u.getBoundingClientRect().right))), !!e.closest('#tbMenu')]; }")
                check(f"{did} : menu sans défilement horizontal et devant le panneau d'édition", shape[0] <= 0 and shape[1], str(shape))
                if SHOTS:
                    SHOTS.mkdir(parents=True, exist_ok=True); pg.screenshot(path=str(SHOTS / f"burger-{did}.png"))
                pg.keyboard.press("Escape")
                pg.select_option("#tbLiveAdd", "notes"); pg.wait_for_timeout(500)
                check(f"{did} : édition : ressortir « Notes » du menu vers la barre", pg.locator("#notesBtn").is_visible())
                check(f"{did} : édition : rien d'enregistré avant le clic", get("uca_toolbar") is None)
                pg.click("#tbLiveSave"); pg.wait_for_timeout(600)
                saved = get("uca_toolbar") or {}
                pg.goto(url); pg.wait_for_timeout(1500)
                check(f"{did} : enregistré et conservé après rechargement", saved.get("burger") is True and saved.get("burger_places", {}).get("settings") == "menu" and saved["burger_places"].get("notes") == "bar" and pg.locator("#notesBtn").is_visible() and not pg.locator("#filterBtn").is_visible(), str(saved)[:250])
                pg.close()
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:300])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
