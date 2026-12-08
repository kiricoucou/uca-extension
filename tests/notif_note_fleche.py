"""Notification « Nouvelle note » (APK) : le lien ouvre l'agenda, panneau Notes, avec une flèche sur chaque note
annoncée, même quand la session est expirée (relevé gardé sur l'appareil). 6 designs, PC et téléphone.

Usage : python -I -X utf8 tests/notif_note_fleche.py
"""
import json
import os
import sys
import urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


ONE = ["R1.01 : Init dev|DS1 (sur 20.0)"]
TWO = ["R1.01 : Init dev|DS1 (sur 20.0)", "R1.01 : Init dev|TP (sur 20.0)"]


def q(keys):
    return "?open=notes&focus=" + urllib.parse.quote(json.dumps(keys, ensure_ascii=False))


def main():
    d = dict(seed())
    d["uca_session_expired"] = True
    with sync_playwright() as p:
        for vp, tag in (({"width": 1300, "height": 850}, "PC"), ({"width": 412, "height": 860}, "téléphone")):
            ctx, sw, base = launch(p, viewport=vp)
            sw.evaluate("(d) => chrome.storage.local.set(d)", d)
            for design in designs():
                did = design["id"]
                pg = ctx.new_page(); errors = []
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(f"{base}/{design['folder']}/agenda.html" + q(ONE)); pg.wait_for_timeout(2000)
                pg.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
                r = pg.evaluate("""() => ({ open: document.getElementById('notesPanel').classList.contains('open'),
                    rows: [...document.querySelectorAll('#npContent tr.grade-focus')].map(t => t.querySelector('td.lbl').textContent),
                    arrows: document.querySelectorAll('#npContent .grade-focus-arrow').length })""")
                check(f"{did} {tag} : session expirée, Notes ouvert avec 1 flèche sur la note annoncée",
                      r["open"] and r["arrows"] == 1 and len(r["rows"]) == 1 and "DS1" in r["rows"][0], str(r))
                if os.environ.get("UCA_SHOTS"):
                    pg.screenshot(path=str(Path(os.environ["UCA_SHOTS"]) / f"fleche-{did}-{tag}.png"))
                pg.goto(f"{base}/{design['folder']}/agenda.html" + q(TWO)); pg.wait_for_timeout(2000)
                r2 = pg.evaluate("() => document.querySelectorAll('#npContent .grade-focus-arrow').length")
                check(f"{did} {tag} : plusieurs notes = plusieurs flèches", r2 == 2, str(r2))
                vis = pg.evaluate("""() => { const t = document.querySelector('#npContent tr.grade-focus'); if (!t) return false;
                    const b = t.getBoundingClientRect(); return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight; }""")
                check(f"{did} {tag} : première note annoncée visible à l'écran", vis)
                # Une synchro qui redessine le relevé garde les flèches tant que le panneau est ouvert.
                pg.evaluate("() => window.UCA_FOCUS_GRADES && document.getElementById('npContent') && (document.getElementById('npContent').innerHTML = '')")
                sw.evaluate("() => chrome.storage.local.get('uca_releve_notes').then(d => chrome.storage.local.set({ uca_releve_notes: Object.assign({}, d.uca_releve_notes, { at: Date.now() }) }))")
                pg.wait_for_timeout(700)
                kept = pg.evaluate("() => document.querySelectorAll('#npContent .grade-focus-arrow').length")
                check(f"{did} {tag} : flèches gardées après un nouveau relevé", kept == 2, str(kept))
                # Clé inconnue ou piégée : aucune flèche, aucun HTML injecté
                pg.goto(f"{base}/{design['folder']}/agenda.html" + q(["X|<img src=x onerror=window.__pwn=1>", "pas-de-barre"])); pg.wait_for_timeout(1300)
                bad = pg.evaluate("() => ({ a: document.querySelectorAll('.grade-focus-arrow').length, pwn: window.__pwn || 0 })")
                check(f"{did} {tag} : clé inconnue ou piégée = aucune flèche, rien exécuté", bad["a"] == 0 and bad["pwn"] == 0, str(bad))
                pg.goto(f"{base}/{design['folder']}/agenda.html?open=notes&focus=%7Bmalformé"); pg.wait_for_timeout(1000)
                check(f"{did} {tag} : paramètre mal formé sans erreur", not errors, "; ".join(errors[:2]))
                pg.close()
            # Verrou par code sur les Notes : le lien d'une notification demande le code, rien n'est affiché avant.
            sw.evaluate("""async () => { const salt = 'a'.repeat(32); const km = await crypto.subtle.importKey('raw', new TextEncoder().encode('432198'), 'PBKDF2', false, ['deriveBits']);
              const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: Uint8Array.from(salt.match(/../g), h => parseInt(h, 16)), iterations: 100000, hash: 'SHA-256' }, km, 256);
              const hash = [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
              await chrome.storage.local.set({ uca_verrou: { enabled: true, hash, salt, locks: { notes: true } } }); }""")
            pg = ctx.new_page()
            pg.goto(f"{base}/{designs()[0]['folder']}/agenda.html" + q(ONE)); pg.wait_for_timeout(2000)
            locked = pg.evaluate("() => ({ modal: !!document.getElementById('verrouOverlay'), open: document.getElementById('notesPanel').classList.contains('open'), arrows: document.querySelectorAll('.grade-focus-arrow').length })")
            check(f"{tag} : Notes verrouillées, le lien d'une notification demande le code sans rien afficher", locked["modal"] and not locked["open"] and locked["arrows"] == 0, str(locked))
            pg.fill("#verrouCodeInput", "432198"); pg.click("#verrouOkBtn"); pg.wait_for_timeout(1500)
            after = pg.evaluate("() => ({ open: document.getElementById('notesPanel').classList.contains('open'), arrows: document.querySelectorAll('.grade-focus-arrow').length })")
            check(f"{tag} : après le code, Notes ouvertes avec la flèche", after["open"] and after["arrows"] == 1, str(after))
            pg.close()
            sw.evaluate("() => chrome.storage.local.remove(['uca_verrou', 'uca_verrou_fails'])")
            ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
