"""Session d'ami : aucune donnée du compte principal ne doit passer dans la nouvelle session, et inversement.

Usage : python -I -X utf8 tests/sessions_isolation.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import granted_copy, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


KEYS = ["uca_ade_url", "uca_class_events", "uca_notebook", "uca_events", "uca_filters"]


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, ext=granted_copy())
        errors = []
        try:
            data = seed()
            data.update({"uca_ade_url": "https://exemple.invalid/principal", "uca_class_events": [{"title": "Cours principal"}],
                         "uca_notebook": {"R1.01": "mon cours"}, "uca_filters": {"x": 1}})
            sw.evaluate("(d) => chrome.storage.local.set(d)", data)
            page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e)))
            page.add_init_script("window.__told = []; window.AndroidUCA = { setActiveSession: (id) => window.__told.push(id) };")
            page.goto(f"{base}/settings.html"); page.wait_for_function("() => !!window.UCA_SESSIONS")
            friend = page.evaluate("async () => (await UCA_SESSIONS.createSession('Thomas')).id")
            got = page.evaluate("(k) => chrome.storage.local.get(k)", KEYS)
            check("session d'ami vierge : rien du compte principal", not got.get("uca_ade_url") and not got.get("uca_class_events") and not got.get("uca_notebook") and not got.get("uca_filters") and not got.get("uca_events"), str(got)[:300])
            told = page.evaluate("() => window.__told")
            check("l'application est prévenue du compte affiché", told and told[-1] == friend, str(told))
            page.evaluate("async () => { await chrome.storage.local.set({uca_ade_url: 'https://exemple.invalid/ami'}); await UCA_SESSIONS.switchSession('session_main'); }")
            got = page.evaluate("(k) => chrome.storage.local.get(k)", KEYS)
            check("retour au compte principal : ses données, pas celles de l'ami", got.get("uca_ade_url") == "https://exemple.invalid/principal" and got.get("uca_notebook") == {"R1.01": "mon cours"}, str(got)[:300])
            page.evaluate("(id) => UCA_SESSIONS.switchSession(id)", friend)
            got = page.evaluate("(k) => chrome.storage.local.get(k)", KEYS)
            check("retour chez l'ami : son lien, pas le mien", got.get("uca_ade_url") == "https://exemple.invalid/ami" and not got.get("uca_notebook"), str(got)[:300])
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:200])
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
