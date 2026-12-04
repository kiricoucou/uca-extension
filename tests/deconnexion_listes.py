"""Boutons « Déconnexion » sous les listes de comptes (Paramètres et menu des comptes de l'agenda, 6 designs).

Aucune requête vers les vrais serveurs. Usage : python -I -X utf8 tests/deconnexion_listes.py [dossier_de_captures]
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"), flush=True)


def three_choices(pg):
    d = pg.locator(".uca-lo-card")
    d.wait_for(timeout=8000)
    return all(d.get_by_role("button", name=n).is_visible() for n in ("Me déconnecter et garder mes données", "Me déconnecter et tout supprimer", "Annuler"))


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1500, "height": 900})
        errors = []
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
            pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(f"{base}/settings.html"); pg.wait_for_timeout(2000)
            check("Paramètres : « Déconnecter mon compte UCA » dans la section Compte", "Déconnecter mon compte UCA" in pg.inner_text("#compteSection"))
            for ident, where in (("sessionsLogoutBtn", "sous la liste des sessions"), ("profileLogoutBtn", "sous la liste des comptes"), ("logoutBtn", "section Compte")):
                btn = pg.locator("#" + ident)
                check(f"Paramètres : bouton {where}", btn.count() == 1 and btn.is_visible())
                if btn.count():
                    btn.click()
                    check(f"Paramètres : {where} : garder les données / tout supprimer / annuler", three_choices(pg))
                    if SHOTS and ident == "logoutBtn":
                        SHOTS.mkdir(parents=True, exist_ok=True); pg.screenshot(path=str(SHOTS / "deconnexion.png"))
                    pg.locator(".uca-lo-card").get_by_role("button", name="Annuler").click(); pg.wait_for_timeout(300)
            check("Annuler : les données sont toujours là", sw.evaluate("() => chrome.storage.local.get('uca_events').then((d) => !!d.uca_events)"))
            pg.close()
            for d in designs():
                did = d["id"]
                sw.evaluate("(id) => chrome.storage.local.set({ uca_design: id })", did)
                ag = ctx.new_page(); ag.on("pageerror", lambda e, did=did: errors.append(f"[{did}] {e}"))
                ag.goto(f"{base}/{d['folder']}/agenda.html"); ag.wait_for_timeout(1800)
                ag.click("#sessionSwitcherBtn"); ag.wait_for_timeout(500)
                check(f"{did} : menu des comptes : bouton « Déconnexion » visible", ag.locator("#sessionLogoutBtn").is_visible())
                with ctx.expect_page() as opened:
                    ag.click("#sessionLogoutBtn")
                st = opened.value; st.on("pageerror", lambda e, did=did: errors.append(f"[{did}] {e}"))
                check(f"{did} : il ouvre la fenêtre « garder / supprimer » dans les Paramètres", "settings.html" in st.url and three_choices(st), st.url)
                st.close(); ag.close()
            ph = ctx.new_page(); ph.set_viewport_size({"width": 390, "height": 844}); ph.on("pageerror", lambda e: errors.append(f"[mobile] {e}"))
            ph.goto(f"{base}/settings.html#deconnexion"); ph.wait_for_timeout(1500)
            check("téléphone : la fenêtre tient dans l'écran, sans défilement horizontal", three_choices(ph) and ph.evaluate("() => { const r = document.querySelector('.uca-lo-card').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; }"))
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:300])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
