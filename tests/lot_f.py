"""Tests dédiés au Lot F (Téléphone) :
- 4 onglets (Agenda, Notes, Devoirs, Cahier) dans l'écran Agenda sur mobile (tous les 6 designs), masqués sur ordinateur.
- app/shell.html garde ses 5 onglets (Accueil, Études, Agenda, Lieux, Compte).
- Tirer vers le bas pour synchroniser (touch CDP réel).
- Affichage de la salle en grand + maintien de l'écran allumé (Wake Lock API + pont AndroidUCA.setKeepScreenOn).

Usage : python -I -X utf8 tests/lot_f.py
"""
import datetime as dt
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import ROOT, designs, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""), flush=True)


def touch(cdp, kind, x, y):
    cdp.send("Input.dispatchTouchEvent", {
        "type": kind,
        "touchPoints": [{"x": x, "y": y, "id": 0}] if kind != "touchEnd" else [],
    })


def pull_down(cdp, x=195, y0=200, dy=130):
    touch(cdp, "touchStart", x, y0)
    for k in range(1, 9):
        touch(cdp, "touchMove", x, y0 + dy * k / 8)
    touch(cdp, "touchEnd", x, y0 + dy)


def sample_data():
    d = dt.date.today()
    iso = d.strftime("%Y-%m-%d")
    return {
        "uca_usage": {"v": "both", "at": 1},
        "uca_events": [{
            "date": iso,
            "year": d.year,
            "month": d.month - 1,
            "day": d.day,
            "startH": 9,
            "startM": 0,
            "endH": 11,
            "endM": 0,
            "title": "Mathématiques : TD1",
            "teacher": "M. Dupont",
            "room": "Amphi B204",
            "raw": "Mathématiques TD1",
        }],
        "uca_releve_notes": {"semesters": [{"title": "S1", "ues": []}]},
        "uca_tasks": [{"id": "t1", "title": "DM d'algèbre", "due": iso, "done": False}],
        "uca_notebook": {"Mathématiques : TD1": "<p>Chapitre 1</p>"},
    }


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        errors = []
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", sample_data())

            # 1. All 6 designs on phone viewport
            for dd in designs():
                folder = dd["folder"]
                page = ctx.new_page()
                page.set_viewport_size({"width": 390, "height": 844})
                page.on("pageerror", lambda e: errors.append(f"{folder}: {e}"))
                page.goto(f"{base}/{folder}/agenda.html")
                page.wait_for_selector("#ucaMobileTabs .uca-mtab", timeout=8000)

                tab_labels = page.evaluate("() => [...document.querySelectorAll('#ucaMobileTabs .uca-mtab')].map(b => b.innerText.trim().split(/\\s+/).pop())")
                check(f"{folder} : 4 onglets (Agenda, Notes, Devoirs, Cahier)", tab_labels == ["Agenda", "Notes", "Devoirs", "Cahier"], str(tab_labels))

                # Switch to Notes
                page.click("#ucaMobileTabs [data-mtab='notes']")
                page.wait_for_timeout(350)
                check(f"{folder} : onglet Notes ouvre le panneau Notes", page.locator("#notesPanel.open").count() == 1)

                # Switch to Devoirs
                page.click("#ucaMobileTabs [data-mtab='tasks']")
                page.wait_for_timeout(350)
                check(f"{folder} : onglet Devoirs ouvre le panneau Devoirs", page.locator("#tasksPanel.open").count() == 1 and page.locator("#notesPanel.open").count() == 0)

                # Switch to Cahier
                page.click("#ucaMobileTabs [data-mtab='cahier']")
                page.wait_for_timeout(450)
                check(f"{folder} : onglet Cahier ouvre Mon cahier de cours", page.locator("#uxNotebook").count() == 1 and page.locator("#tasksPanel.open").count() == 0)

                # Switch back to Agenda
                page.click("#ucaMobileTabs [data-mtab='agenda']")
                page.wait_for_timeout(350)
                check(f"{folder} : retour sur Agenda ferme les panneaux", page.locator("#uxNotebook").count() == 0 and page.locator("#notesPanel.open").count() == 0 and page.locator("#tasksPanel.open").count() == 0)

                overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                check(f"{folder} : aucun débordement horizontal sur téléphone", overflow <= 1, str(overflow))
                page.close()

            # 2. Desktop hides #ucaMobileTabs
            dpage = ctx.new_page()
            dpage.set_viewport_size({"width": 1280, "height": 800})
            dpage.on("pageerror", lambda e: errors.append(f"desktop: {e}"))
            dpage.goto(f"{base}/designs/studio/agenda.html")
            dpage.wait_for_timeout(600)
            vis = dpage.evaluate("() => getComputedStyle(document.getElementById('ucaMobileTabs')).display")
            check("ordinateur (1280px) : barre des 4 onglets masquée", vis == "none", vis)
            dpage.close()

            # 3. app/shell.html keeps 5 tabs
            spage = ctx.new_page()
            spage.set_viewport_size({"width": 390, "height": 844})
            spage.goto(f"{base}/app/shell.html")
            spage.wait_for_selector("#bottomNav button[data-tab]", timeout=8000)
            shell_tabs = spage.evaluate("() => [...document.querySelectorAll('#bottomNav button[data-tab]')].map(b => b.dataset.tab)")
            check("app/shell.html : garde ses 5 onglets (home, etudes, agenda, lieux, compte)",
                  shell_tabs == ["home", "etudes", "agenda", "lieux", "compte"], str(shell_tabs))
            spage.close()

            # 4. Pull-down to sync + Room big screen + Wake Lock + AndroidUCA.setKeepScreenOn
            mpage = ctx.new_page()
            mpage.set_viewport_size({"width": 390, "height": 844})
            mpage.on("pageerror", lambda e: errors.append(f"mobile-feat: {e}"))
            mpage.goto(f"{base}/designs/studio/agenda.html")
            mpage.wait_for_selector(".m-room-btn", timeout=8000)

            # Intercept sendMessage, wakeLock, and AndroidUCA on the loaded extension page
            mpage.evaluate("""() => {
              window.__syncSent = 0;
              window.__wakeCalls = 0; window.__wakeReleased = 0;
              Object.defineProperty(navigator, 'wakeLock', {
                configurable: true,
                value: {
                  request: async () => {
                    window.__wakeCalls++;
                    return {
                      released: false,
                      addEventListener: () => {},
                      release: async () => { window.__wakeReleased++; }
                    };
                  }
                }
              });
              window.__keepCalls = [];
              window.AndroidUCA = Object.assign(window.AndroidUCA || {}, {
                setKeepScreenOn: (k) => window.__keepCalls.push(!!k)
              });
              const orig = chrome.runtime.sendMessage.bind(chrome.runtime);
              chrome.runtime.sendMessage = (msg, cb) => {
                if (msg && msg.type === 'UCA_SYNC_REQUEST') { window.__syncSent++; return; }
                return orig(msg, cb);
              };
            }""")
            cdp = ctx.new_cdp_session(mpage)
            pull_down(cdp, x=195, y0=190, dy=130)
            mpage.wait_for_timeout(500)
            sync_cnt = mpage.evaluate("() => window.__syncSent")
            check("téléphone : tirer vers le bas lance la synchronisation", sync_cnt >= 1, str(sync_cnt))

            # Click room button -> room big display + screen kept awake
            mpage.click(".m-room-btn")
            mpage.wait_for_selector("#roomBigOverlay", timeout=5000)
            room_txt = mpage.inner_text("#roomBigValue")
            wake_txt = mpage.inner_text("#roomWakeStatus")
            wake_calls = mpage.evaluate("() => [window.__wakeCalls, window.__keepCalls]")
            check("salle en grand : affiche la salle et garde l'écran allumé (WakeLock + AndroidUCA)",
                  "Amphi B204" in room_txt and "allumé" in wake_txt.lower()
                  and wake_calls[0] >= 1 and True in wake_calls[1],
                  f"room={room_txt!r} calls={wake_calls}")

            # Close -> releases wake lock & clears Android keepScreenOn
            mpage.click("#roomBigClose")
            mpage.wait_for_timeout(300)
            wake_after = mpage.evaluate("() => [window.__wakeReleased, window.__keepCalls, !!document.getElementById('roomBigOverlay')]")
            check("salle en grand : fermeture relâche le verrou d'écran allumé",
                  wake_after[0] >= 1 and wake_after[1][-1] is False and wake_after[2] is False,
                  str(wake_after))

            mpage.close()
            check("Lot F : aucune erreur JavaScript", not errors, "; ".join(errors)[:200])
        finally:
            ctx.close()


if __name__ == "__main__":
    main()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)
