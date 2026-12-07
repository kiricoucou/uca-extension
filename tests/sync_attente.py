"""Bouton Synchroniser : grisé, inclicable et avec un compte à rebours (« Patiente 3 s ») pendant l'attente, dans les 6 designs.

Usage : python -I -X utf8 tests/sync_attente.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


STATE = "() => { const b = document.getElementById('syncBtn'); return { dis: b.disabled, txt: b.textContent.trim(), op: b.style.opacity }; }"


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1500, "height": 900})
        errors = []
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
            for d in designs():
                did = d["id"]; print("# design", did, flush=True)
                page = ctx.new_page(); page.bring_to_front(); page.on("pageerror", lambda e: errors.append(f"[{did}] {e}"))
                page.goto(f"{base}/{d['folder']}/agenda.html"); page.wait_for_timeout(1500)
                avant = page.evaluate(STATE)
                page.evaluate("() => UCA_CORE.syncCooldown([document.getElementById('syncBtn')], 3000)")
                s = page.evaluate(STATE)
                check(f"{did} : grisé et inclicable", s["dis"] and s["op"] == "0.55", s)
                check(f"{did} : compte à rebours affiché", "Patiente" in s["txt"] and "3 s" in s["txt"], s)
                page.evaluate("() => UCA_CORE.syncCooldown([document.getElementById('syncBtn')], 3000)")  # relance pendant l'attente
                page.wait_for_timeout(1300)
                s2 = page.evaluate(STATE)
                check(f"{did} : le compte à rebours descend", "Patiente" in s2["txt"] and ("2 s" in s2["txt"] or "3 s" in s2["txt"]), s2)
                page.wait_for_function("() => !document.getElementById('syncBtn').disabled", timeout=15000)
                apres = page.evaluate(STATE)
                check(f"{did} : réactivé, texte d'origine rendu", (not apres["dis"]) and apres["txt"] == avant["txt"] and apres["op"] == avant["op"], f"{avant} / {apres}")
                page.close()
            check("aucune erreur JavaScript", not errors, " | ".join(errors[:3]))
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
