"""Vue classe (filtre actif) : la colonne des heures (z-index 30) ne passe jamais devant la fenêtre Notes."""
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "tests")
from fixtures import seed
from harness import designs, launch
GEN = """() => { const out = []; for (let i = 0; i < 20; i++) { const d = new Date(); d.setDate(d.getDate() + (i % 5)); const p = (x) => String(x).padStart(2, '0');
  out.push({ date: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()), year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), startH: 8 + (i % 3) * 2, startM: 0, endH: 10 + (i % 3) * 2, endM: 0, title: 'Classe' + i + ' : TP' + (i % 4 + 1), teacher: 'X', room: 'Z', raw: '', group: '1ATP' + (i % 4 + 1), color: '#888' }); } return out; }"""
FAIL = []
def check(n, ok, info=""):
    print(("OK   " if ok else "FAIL ") + n + ("" if ok else "  " + info)); (None if ok else FAIL.append(n))
with sync_playwright() as p:
    ctx, sw, base = launch(p, viewport={"width": 1100, "height": 868})
    for d in designs():
        pg = ctx.new_page(); pg.set_viewport_size({"width": 1100, "height": 868})
        pg.goto(f"{base}/{d['folder']}/agenda.html"); pg.wait_for_timeout(500)
        ev = pg.evaluate(GEN)
        data = dict(seed(), uca_tour_done=True, uca_design=d["id"], uca_settings={"themeMode": "dark"}, uca_class_events=ev, uca_my_groups=["1ATP2"], uca_filters={"q": "", "types": [], "hidden": [], "classe": True, "cTypes": [], "cGroups": []})
        sw.evaluate("(x) => chrome.storage.local.set(x)", data)
        pg.reload(); pg.wait_for_timeout(1800)
        pg.evaluate("() => { document.querySelectorAll('#uxTip,#uxNews').forEach(n=>n.remove()); const b=[...document.querySelectorAll('button')].find(x=>/5\\s?j/i.test(x.textContent)); if(b) b.click(); }"); pg.wait_for_timeout(500)
        pg.evaluate("() => localStorage.setItem('uca_notes_geom_v1', JSON.stringify({x: 12, y: 140, w: 700, h: 600}))"); pg.reload(); pg.wait_for_timeout(1800)
        pg.evaluate("() => document.getElementById('notesBtn').click()"); pg.wait_for_timeout(900)
        r = pg.evaluate("""() => { const p = document.getElementById('notesPanel'); const b = p.getBoundingClientRect();
          const g = document.querySelector('.grid-timegutter'); const o = {cv: !!document.querySelector('.cv-scroll'), gz: g && getComputedStyle(g).zIndex, hz: getComputedStyle(document.querySelector('header')).zIndex, hp: getComputedStyle(document.querySelector('header')).position};
          if (g) { const gr = g.getBoundingClientRect(); const x = Math.max(gr.left, b.left) + 6, y = Math.max(b.top, gr.top) + 120; const e = document.elementFromPoint(x, y); o.top = e ? (e.id || e.className || e.tagName).toString().slice(0, 40) : null; o.inPanel = !!(e && p.contains(e)); }
          return o; }""")
        check(f"{d['id']} : vue classe, panneau Notes au-dessus de la colonne des heures", r.get("cv") and r.get("inPanel"), str(r))
        pg.close()
    ctx.close()

print(f"{len(FAIL)} échec(s)")
sys.exit(1 if FAIL else 0)
