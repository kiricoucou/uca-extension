"""Bandeau sur les pages uca.fr : session d'ami = bandeau bleu permanent ; changement de session = les onglets déjà ouverts reçoivent
un bandeau orange « Recharger » (jamais de rechargement automatique) ; aucun bandeau ailleurs que sur uca.fr.
Usage : python -I -X utf8 tests/bandeau_session.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import granted_copy, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


PAGE = "<!doctype html><html><head><meta charset='utf-8'><title>t</title></head><body><textarea id='t'></textarea><p id='n'>0</p></body></html>"


def kind(page, wait=1200):
    page.wait_for_timeout(wait)
    return page.evaluate("() => { const b = document.getElementById('uca-session-banner'); return b ? b.dataset.kind : null; }")


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, ext=granted_copy(), viewport={"width": 1100, "height": 700})
        try:
            ctx.route("https://**/*", lambda r: r.fulfill(status=200, content_type="text/html; charset=utf-8", body=PAGE))
            sw.evaluate("() => chrome.storage.local.set({ uca_tour_done: true })")
            ui = ctx.new_page(); ui.goto(f"{base}/settings.html"); ui.wait_for_function("() => !!window.UCA_SESSIONS")
            ami = ui.evaluate("() => UCA_SESSIONS.createSession('Thomas').then((s) => s.id)")
            ui.evaluate("() => UCA_SESSIONS.switchSession('session_main')")
            mail = ctx.new_page(); mail.goto("https://mail.uca.fr/zimbra/mail")
            check("compte principal : aucun bandeau", kind(mail) is None)
            # --- on passe sur l'ami : l'onglet déjà ouvert est signalé, sans être rechargé ni perdre son texte
            mail.fill("#t", "message en cours")
            mail.evaluate("() => { window.__same = 1; }")
            ui.evaluate("(id) => UCA_SESSIONS.switchSession(id)", ami)
            check("changement de session : onglet ouvert → bandeau « stale »", kind(mail) == "stale")
            check("… sans rechargement automatique (texte et page intacts)", mail.evaluate("() => window.__same === 1 && document.getElementById('t').value") == "message en cours")
            txt = mail.evaluate("() => document.getElementById('uca-session-banner').shadowRoot.textContent")
            check("… le bandeau dit de recharger", "changé de session" in txt and "Recharger" in txt, txt)
            # --- recharger : la page est rechargée, et comme on est sur l'ami, le bandeau devient « friend »
            with mail.expect_navigation():
                mail.evaluate("() => document.getElementById('uca-session-banner').shadowRoot.querySelectorAll('button')[0].click()")
            check("« Recharger la page » recharge bien la page", mail.evaluate("() => window.__same === undefined"))
            check("après rechargement sur l'ami : bandeau permanent « friend »", kind(mail, 1500) == "friend")
            txt = mail.evaluate("() => document.getElementById('uca-session-banner').shadowRoot.textContent")
            check("… avec le nom de la session", "Thomas" in txt and "pas ton compte principal" in txt, txt)
            # --- nouvel onglet pendant la session de l'ami, autre domaine uca.fr
            moodle = ctx.new_page(); moodle.goto("https://moodle2026.uca.fr/my/")
            check("nouvel onglet uca.fr pendant la session de l'ami : bandeau « friend »", kind(moodle) == "friend")
            # --- jamais ailleurs
            other = ctx.new_page(); other.goto("https://exemple.fr/")
            check("site hors uca.fr : aucun bandeau", kind(other) is None)
            lookalike = ctx.new_page(); lookalike.goto("https://fauxuca.fr/")
            check("site au nom ressemblant (fauxuca.fr) : aucun bandeau", kind(lookalike) is None)
            # --- masquer
            moodle.evaluate("() => document.getElementById('uca-session-banner').shadowRoot.querySelectorAll('button')[0].click()")
            check("« Masquer » retire le bandeau", moodle.evaluate("() => !document.getElementById('uca-session-banner')"))
            # --- retour au principal : les onglets ouverts sont signalés, les nouveaux n'ont rien
            ui.evaluate("() => UCA_SESSIONS.switchSession('session_main')")
            check("retour au principal : onglet ouvert → bandeau « stale »", kind(mail) == "stale")
            fresh = ctx.new_page(); fresh.goto("https://mail.uca.fr/zimbra/mail")
            check("retour au principal : nouvel onglet sans bandeau", kind(fresh) is None)
            # --- un nom piégé n'est jamais interprété comme du HTML
            ui.evaluate("(id) => UCA_SESSIONS.renameSession(id, '<img src=x onerror=window.__pwn=1>')", ami)
            ui.evaluate("(id) => UCA_SESSIONS.switchSession(id)", ami)
            t2 = ctx.new_page(); t2.goto("https://mail.uca.fr/zimbra/mail")
            kind(t2)
            check("nom de session piégé : affiché comme texte, rien d'exécuté", t2.evaluate("() => !window.__pwn && !document.getElementById('uca-session-banner').shadowRoot.querySelector('img')"))
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
