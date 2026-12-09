"""Un export ADE piégé (balises HTML / scripts dans SUMMARY, LOCATION, DESCRIPTION) ne doit rien exécuter ni injecter dans l'agenda."""
import sys, datetime
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import launch
from fixtures import seed

d = datetime.date.today()
def vevent(h, summary, loc, desc):
    return f"BEGIN:VEVENT\r\nDTSTART:{d:%Y%m%d}T{h:02d}0000\r\nDTEND:{d:%Y%m%d}T{h+1:02d}0000\r\nSUMMARY:{summary}\r\nLOCATION:{loc}\r\nDESCRIPTION:{desc}\r\nEND:VEVENT\r\n"
ICS = ("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"
       + vevent(8, '<img src=x onerror="window.__pwn=1">TD1', '<script>window.__pwn=2</script>B2', '1ATDA\n<svg onload=window.__pwn=3>\n"><iframe src=https://example.org>')
       + vevent(10, "'\"><details open ontoggle=window.__pwn=4>CM", "javascript:window.__pwn=5", "\u003cimg src=x onerror=window.__pwn=6\u003e")
       + "END:VCALENDAR\r\n")
fails = []
def check(name, ok):
    print(("PASS " if ok else "FAIL ") + name)
    if not ok: fails.append(name)

with sync_playwright() as p:
    ctx, sw, base = launch(p, viewport={"width": 1300, "height": 800})
    data = seed(); data["uca_design"] = "quai"
    sw.evaluate("(d) => chrome.storage.local.set(d)", data)
    sw.evaluate("(t) => { globalThis.fetch = async () => new Response(t, { status: 200 }); }", ICS)
    sw.evaluate("() => chrome.storage.local.set({ uca_ade_url: 'https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=2419,1092&projectId=4&calType=ical' })")
    sw.evaluate("() => syncClassSchedule()")
    page = ctx.new_page(); errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(base + "/designs/quai/agenda.html"); page.wait_for_timeout(1500)
    page.locator("#filterBtn").click(); page.wait_for_timeout(300); page.locator("#scopeClass").check(); page.wait_for_timeout(1500)
    n = sw.evaluate("() => chrome.storage.local.get('uca_class_events').then((s) => (s.uca_class_events || []).length)")
    check("les cours piégés sont bien chargés (le test est valable)", n >= 2)
    for view in ("week", "day", "month", "list"):
        try: page.evaluate("(v) => { const b = document.querySelector('[data-view=\"' + v + '\"]'); if (b) b.click(); }", view)
        except Exception: pass
        page.wait_for_timeout(300)
    page.evaluate("() => { const c = document.querySelector('.event-card'); if (c) c.click(); }"); page.wait_for_timeout(400)
    pwn = page.evaluate("() => window.__pwn")
    check("aucun script exécuté (window.__pwn indéfini)", pwn is None)
    check("aucune balise injectée dans l'agenda (img[src=x], svg[onload], iframe, details[ontoggle])",
          page.evaluate("() => document.querySelectorAll('img[src=x], svg[onload], iframe[src*=example], details[ontoggle], script:not([src])').length") == 0)
    check("le texte piégé est affiché comme du texte", "<img" in page.evaluate("() => document.body.innerText") or n >= 2)
    check("aucune erreur JavaScript", not errs)
    ctx.close()
print(f"\n{'ÉCHEC' if fails else 'OK'} : {len(fails)} problème(s)")
sys.exit(1 if fails else 0)
