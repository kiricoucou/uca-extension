"""Application Android : la sauvegarde de secours ne doit jamais écraser une session vide (ami) avec celle du compte principal,
et doit toujours revenir quand le stockage de la page est vraiment perdu.

Usage : python -I -X utf8 tests/sauvegarde_sessions.py
"""
import functools
import http.server
import socketserver
import sys
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
results = []

# Pont natif minimal : la sauvegarde vit dans window.name, qui survit aux rechargements comme le fichier de l'application.
BRIDGE = """window.AndroidUCA = {
  saveBackup: (j) => { window.name = j; }, loadBackup: () => window.name || "", pendingImport: () => "", finishImport: () => {},
  setActiveSession: () => {}, onWidgetData: () => {}, onEventsUpdated: () => {}, requestSync: () => {}, unreadCount: () => 0, notifyChanges: () => {},
};"""


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {str(detail)[:250]}"))


def main():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    handler.log_message = lambda *a: None
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        b = p.chromium.launch()
        try:
            page = b.new_page(); errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.add_init_script(BRIDGE)
            page.goto(f"http://127.0.0.1:{srv.server_address[1]}/settings.html")
            page.wait_for_function("() => !!window.UCA_SESSIONS")
            get = lambda: page.evaluate("() => chrome.storage.local.get(['uca_events','uca_sessions','uca_active_session_id','uca_releve_notes'])")

            def reload():
                page.wait_for_timeout(1200)   # laisse la sauvegarde s'écrire
                page.reload(); page.wait_for_function("() => !!window.UCA_SESSIONS"); page.wait_for_timeout(300)

            page.evaluate("() => chrome.storage.local.set({ uca_events: [{ title: 'MOI' }], uca_releve_notes: { ue: [{ label: 'MOI' }] } })")
            reload()
            check("compte principal : données gardées après rechargement", get().get("uca_events") == [{"title": "MOI"}], get())
            friend = page.evaluate("async () => (await UCA_SESSIONS.createSession('Thomas')).id")
            for i in range(1, 6):
                reload()
                d = get()
                check(f"session d'ami vide, rechargement {i} : toujours affichée", d.get("uca_active_session_id") == friend and len(d.get("uca_sessions") or []) == 2, d)
                check(f"session d'ami vide, rechargement {i} : mes données ne reviennent pas", not d.get("uca_events") and not d.get("uca_releve_notes"), d)
            page.evaluate("() => chrome.storage.local.set({ uca_events: [{ title: 'AMI' }] })")
            for i in range(1, 4):
                page.evaluate("() => UCA_SESSIONS.switchSession('session_main')"); reload()
                check(f"aller-retour {i} : mes données", get().get("uca_events") == [{"title": "MOI"}], get())
                page.evaluate("(id) => UCA_SESSIONS.switchSession(id)", friend); reload()
                check(f"aller-retour {i} : les siennes", get().get("uca_events") == [{"title": "AMI"}], get())
            page.evaluate("() => localStorage.clear()"); page.reload(); page.wait_for_function("() => !!window.UCA_SESSIONS")
            d = get()
            check("stockage vraiment perdu : la sauvegarde revient, avec les deux sessions", len(d.get("uca_sessions") or []) == 2 and d.get("uca_events") == [{"title": "AMI"}], d)
            check("aucune erreur JavaScript", not errors, errors[:2])
        finally:
            b.close()
            srv.shutdown()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
