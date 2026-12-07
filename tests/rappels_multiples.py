"""Rappels avant un cours : plusieurs délais cochables (Paramètres), une alarme par délai et par cours, au moins un délai reste coché.

Usage : python -I -X utf8 tests/rappels_multiples.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1500, "height": 900})
        errors = []
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
            sw.evaluate("() => chrome.storage.local.set({ uca_settings: { remindersEnabled: true, reminderMinutes: 30 } })")
            page = ctx.new_page(); page.bring_to_front(); page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/settings.html"); page.wait_for_timeout(1500)
            on = lambda: page.evaluate("() => Array.from(document.querySelectorAll('#f-reminderList .multi-chip.on')).map(b => Number(b.dataset.value))")
            check("ancien réglage unique (30 min) repris comme choix coché", on() == [30], on())
            page.click("#f-reminderList .multi-chip[data-value='1440']"); page.wait_for_timeout(300)
            page.click("#f-reminderList .multi-chip[data-value='15']"); page.wait_for_timeout(500)
            check("plusieurs délais cochés", sorted(on()) == [15, 30, 1440], on())
            st = sw.evaluate("() => chrome.storage.local.get('uca_settings')")["uca_settings"]
            check("liste enregistrée (du plus long au plus court)", st.get("reminderList") == [1440, 30, 15], st)
            check("plus court délai gardé dans reminderMinutes (anciens lecteurs)", st.get("reminderMinutes") == 15, st)
            for v in (1440, 30):
                page.click(f"#f-reminderList .multi-chip[data-value='{v}']"); page.wait_for_timeout(250)
            check("on peut décocher jusqu'à un seul délai", on() == [15], on())
            page.click("#f-reminderList .multi-chip[data-value='15']"); page.wait_for_timeout(300)
            check("le dernier délai ne peut pas être décoché", on() == [15], on())
            page.click("#f-reminderList .multi-chip[data-value='60']"); page.wait_for_timeout(250)
            page.click("#f-reminderList .multi-chip[data-value='1440']"); page.wait_for_timeout(600)
            # alarmes : un cours dans 3 jours -> une alarme par délai (1 j, 1 h, 15 min)
            alarms = sw.evaluate("""async () => {
              const d = new Date(Date.now() + 3 * 86400000); d.setHours(10, 0, 0, 0);
              const ev = { date: d.toISOString().slice(0, 10), year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), startH: 10, startM: 0, endH: 12, endM: 0, title: 'Cours test rappels' };
              await chrome.storage.local.set({ uca_events: [ev] });
              await scheduleReminders();
              return (await chrome.alarms.getAll()).filter((a) => a.name.startsWith('uca_rem|') && a.name.includes('Cours test rappels')).map((a) => a.name);
            }""")
            check("une alarme par délai choisi (3)", len(alarms) == 3, alarms)
            check("noms d'alarme distincts avec le délai", len(set(alarms)) == 3 and all("#lead=" in a for a in alarms), alarms)
            check("aucune erreur JavaScript", not errors, " | ".join(errors[:3]))
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
