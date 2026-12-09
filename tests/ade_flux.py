"""Parcours complet « Récupérer l'emploi du temps de la classe » dans l'extension, avec une FAUSSE page ADE servie à la fenêtre que
l'extension ouvre : CAS -> myplanning.jsp?projectId=N -> bouclier -> flux RSS (avec une erreur « The call failed on the server » au
premier essai) -> lien iCalendar -> téléchargement -> cours affichés. Aucun vrai serveur n'est contacté."""
import datetime, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import launch
from fixtures import seed
from ade import CLASS_ICS, vevent, ics

CLASS_ICS2 = ics([
    vevent(-3, 8, 10, "Prog1 : TP2", "B8", r"\n\n1ATP2\nSAFA KHODOR\n\n(Updated :21/07/2026 14\:51)"),
    vevent(-3, 8, 10, "Prog1 : TP3", "B6", r"\n\n1ATP3\nSAFA KHODOR\n\n(Updated :21/07/2026 14\:51)"),
    vevent(-3, 10, 12, "Math1 : TDA", "A5bis", r"\n\n1ATDA\nCOURSIMAULT DAVID"),
    vevent(-2, 14, 16, "Archi_res1 - CM", r"A5\, A5bis", r"\n\n1A\nFREITAS ANTONIO"),
    vevent(-2, 8, 10, "Com1 : TP1", "B7", r"\n\n1ATP1\nNOUVEAU PROF"),          # enseignant changé
    vevent(1, 14, 16, "Prog1 : TP2", "B8", r"\n\n1ATP2\nSAFA KHODOR"),          # déplacé (8-10 -> 14-16)
    # « Prog1 : TP3 » du jour +1 : supprimé
    vevent(2, 10, 12, "Math1 : TDA", "B2", r"\n\n1ATDA\nCOURSIMAULT DAVID"),    # salle changée
    vevent(0, 10, 12, "Anglais1 : TP4", "C1", r"\n\n1ATP4\nMARTIN ANNE"),        # nouveau
])
results = []
def check(name, ok, detail=""):
    results.append(ok); print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))

PLANNING = """<!doctype html><html><head><title>ADE - Default (test) - 6.12</title></head><body style="margin:0;font:14px sans-serif">
<div id="bar" style="position:fixed;top:5px;right:5px;display:none">
  <table class="x-btn x-btn-icon" style="display:inline-table"><tr><td><button id="pr">P</button></td></tr></table>
  <table class="x-btn x-btn-icon" style="display:inline-table"><tr><td><button id="ex">E</button></td></tr></table>
  <table class="x-btn x-btn-icon" style="display:inline-table"><tr><td><button id="rss">R</button></td></tr></table>
  <table class="x-btn x-btn-icon" style="display:inline-table"><tr><td><button id="cfg">W</button></td></tr></table></div>
<p id="page">PLANNING %PROJET%</p>
<script>
setTimeout(() => document.getElementById('bar').style.display = 'block', 700);
window.__tries = 0; window.__opened = [];
document.getElementById('rss').onclick = () => {
  window.__tries++;
  if (window.__tries === 1) {   // première tentative : erreur interne d'ADE
    const d = document.createElement('div'); d.className = 'eb'; d.textContent = 'The call failed on the server; see server log for details';
    const b = document.createElement('button'); b.className = 'eb'; b.textContent = 'OK'; b.onclick = () => document.querySelectorAll('.eb').forEach((e) => e.remove());
    document.body.append(d, b); return;
  }
  setTimeout(() => { const d = document.createElement('div'); d.textContent = 'Flux RSS : abonnement au planning';
    const ok = document.createElement('button'); ok.textContent = 'Ok'; ok.onclick = () => { window.open('/direct/gwtdirectplanning/rss?projectId=4&resources=2419,1092,16432&cliendId=0&nbDays=15&since=0'); d.remove(); };
    const no = document.createElement('button'); no.textContent = 'Annuler'; no.onclick = () => d.remove(); d.append(ok, no); document.body.appendChild(d); }, 300);
};
document.getElementById('pr').onclick = () => { window.__print = 1; };
document.getElementById('ex').onclick = () => { window.__export = 1; };
</script></body></html>"""

seen = []
def route_cas(route):
    seen.append("CAS")
    route.fulfill(status=302, headers={"Location": "https://edt.uca.fr/direct/myplanning.jsp?ticket=ST-test"})
def route_ade(route):
    url = route.request.url
    seen.append(url.split("edt.uca.fr")[1][:60])
    projet = "4" if "projectId=4" in url else "?"
    route.fulfill(status=200, content_type="text/html; charset=utf-8", body=PLANNING.replace("%PROJET%", projet))

with sync_playwright() as p:
    ctx, sw, base = launch(p, viewport={"width": 1200, "height": 800})
    ctx.add_init_script("""(() => { if (!location.host.includes('edt.uca.fr')) return; new MutationObserver(() => { const t = document.getElementById('ucaAdeShieldTrack'); if (t) console.log('BAR:' + t.getAttribute('aria-valuenow')); }).observe(document, { subtree: true, attributes: true, attributeFilter: ['aria-valuenow'], childList: true }); })();""")
    bars = []
    ctx.on("page", lambda pg: pg.on("console", lambda m: bars.append(int(m.text[4:])) if m.text.startswith("BAR:") and m.text[4:].isdigit() else None))
    ctx.route("https://ent.uca.fr/**", route_cas)
    ctx.route("https://edt.uca.fr/direct/**", route_ade)
    data = seed(); data["uca_design"] = "quai"
    sw.evaluate("(d) => chrome.storage.local.set(d)", data)
    sw.evaluate("(t) => { globalThis.__ics = t; const real = globalThis.fetch; globalThis.fetch = async (u, o) => String(u).includes('anonymous_cal') ? new Response(globalThis.__ics, { status: 200 }) : real(u, o); }", CLASS_ICS)
    page = ctx.new_page(); errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(base + "/designs/quai/agenda.html"); page.wait_for_timeout(1500)
    page.locator("#filterBtn").click(); page.wait_for_timeout(300)
    page.locator("#scopeClass").check(); page.wait_for_timeout(500)
    n0 = len(ctx.pages)
    page.evaluate("() => { window.__prog = []; window.__res = []; chrome.runtime.onMessage.addListener((m) => { if (m && m.type === 'UCA_CLASS_PROGRESS') window.__prog.push([m.pct, m.label]); if (m && m.type === 'UCA_CLASS_RESULT') window.__res.push([m.ok, m.error || '', m.count, m.changes]); }); }")
    page.locator("#classConnect").click()
    # la fenêtre ADE s'ouvre : le bouclier doit apparaître
    shield = False; popup = None; panel_pcts = []; shield_pcts = []; labels = set()
    for _ in range(160):
        for pg in ctx.pages:
            if "edt.uca.fr" in pg.url:
                popup = pg
                try:
                    if pg.locator("#ucaAdeShield").count():
                        shield = True
                        v = pg.evaluate("() => Number((document.getElementById('ucaAdeShieldTrack') || {getAttribute: () => 0}).getAttribute('aria-valuenow'))")
                        if v: shield_pcts.append(v)
                except Exception: pass
        try:
            t = page.locator("#classProgress .fp-progress-num")
            if t.count():
                panel_pcts.append(int(t.first.inner_text().replace("%", "").strip()))
                labels.add(page.locator("#classProgress .fp-progress-label").first.inner_text())
        except Exception: pass
        st = sw.evaluate("() => chrome.storage.local.get(['uca_ade_url', 'uca_class_events'])")
        if st.get("uca_class_events"): break
        time.sleep(0.25)
    check("la fenêtre ADE s'ouvre sur myplanning.jsp?projectId=4 (après le CAS)", any("myplanning.jsp?projectId=4" in s for s in seen), str(seen))
    check("le bouclier « ne touche à rien » est posé sur la page ADE", shield)
    st = sw.evaluate("() => chrome.storage.local.get(['uca_ade_url', 'uca_class_events', 'uca_class_sync'])")
    if not st.get("uca_ade_url"): print("DEBUG panneau :", page.locator("#filterPanel").inner_text().replace(chr(10), " / ")[:300], "| pages :", [pg.url[:80] for pg in ctx.pages], "| vus :", seen[:6])
    check("lien ICS tiré de l'adresse du flux RSS enregistré", st.get("uca_ade_url") == "https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=2419,1092,16432&projectId=4&calType=ical", str(st.get("uca_ade_url")))
    check("l'erreur « The call failed on the server » du 1er essai est surmontée", bool(st.get("uca_ade_url")))
    check("les cours de la classe sont téléchargés et enregistrés", len(st.get("uca_class_events") or []) == 8, str(len(st.get("uca_class_events") or [])))
    time.sleep(1.5)
    check("la fenêtre ADE se referme toute seule", not any("edt.uca.fr" in pg.url for pg in ctx.pages))
    page.wait_for_timeout(800)
    page.locator("#filterBtn").click(); page.wait_for_timeout(300)
    if not page.locator("#classSync").is_visible(): page.locator("#filterBtn").click(); page.wait_for_timeout(300)
    # ---- deux boutons l'un sous l'autre : « Synchroniser » puis « Forcer la resynchronisation via ADE »
    ys = [page.locator("#classSync").bounding_box(), page.locator("#classForce").bounding_box()] if page.locator("#classSync").count() and page.locator("#classForce").count() else None
    check("deux boutons l'un sous l'autre : « Synchroniser » puis « Forcer la resynchronisation via ADE »", bool(ys) and ys[0]["y"] < ys[1]["y"] and abs(ys[0]["x"] - ys[1]["x"]) < 4 and page.locator("#classSync").inner_text() == "Synchroniser" and page.locator("#classForce").inner_text() == "Forcer la resynchronisation via ADE")
    check("première synchronisation : message sans changements à comparer", "Première synchronisation" in page.locator("#classChanges").inner_text(), page.locator("#classChanges").inner_text())
    # ---- « Synchroniser » : lien ICS gardé, AUCUNE fenêtre ADE, tous les changements listés
    cas_avant = seen.count("CAS"); ade_avant = len(seen)
    sw.evaluate("(t) => { globalThis.__ics = t; }", CLASS_ICS2)
    page.locator("#classSync").click()
    for _ in range(40):
        if page.locator("#classChanges .fp-ch-sec").count(): break
        page.wait_for_timeout(250)
    ch = page.locator("#classChanges").inner_text()
    check("« Synchroniser » : aucune connexion ni page ADE ouverte (requête directe au lien gardé)", seen.count("CAS") == cas_avant and len(seen) == ade_avant, str(seen[ade_avant:]))
    check("changements : 5 détectés, rien d'omis", "5 changements détectés" in ch, ch[:200])
    check("changements : 1 nouveau, 1 déplacé, 1 supprimé, 2 modifiés", all(x in ch for x in ("Cours nouveaux (1)", "Cours déplacés (1)", "Cours supprimés (1)", "Cours modifiés (salle, enseignant, horaire…) (2)")), ch)
    check("nouveau cours listé (intitulé, groupe, salle)", "Anglais1 : TP4 · 1ATP4" in ch and "salle C1" in ch, ch)
    check("cours déplacé : ancien → nouvel horaire", "Horaire : 08:00–10:00 → 14:00–16:00" in ch, ch)
    check("salle changée : ancienne → nouvelle", "Salle : A5bis → B2" in ch, ch)
    check("enseignant changé : ancien → nouveau", "Enseignant : GIRAUD NADINE → NOUVEAU PROF" in ch, ch)
    check("cours supprimé listé", "Prog1 : TP3 · 1ATP3" in ch, ch)
    # ---- rien n'a changé
    page.locator("#classSync").click(); page.wait_for_timeout(2500)
    check("synchro sans changement : « Rien n'a changé »", "Rien n'a changé" in page.locator("#classChanges").inner_text(), page.locator("#classChanges").inner_text()[:160])
    # ---- « Forcer la resynchronisation via ADE » : repasse par ADE (CAS) et remplace le lien
    sw.evaluate("() => chrome.storage.local.set({ uca_ade_url: 'https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=1&projectId=4&calType=ical' })")
    cas_avant = seen.count("CAS")
    page.locator("#classForce").click()
    for _ in range(280):
        if seen.count("CAS") > cas_avant and (sw.evaluate("() => chrome.storage.local.get('uca_ade_url')").get("uca_ade_url") or "").endswith("resources=2419,1092,16432&projectId=4&calType=ical"): break
        page.wait_for_timeout(250)
    check("« Forcer » : repasse par la connexion ADE et remplace le lien gardé par un nouveau", seen.count("CAS") > cas_avant and (sw.evaluate("() => chrome.storage.local.get('uca_ade_url')").get("uca_ade_url") or "").endswith("resources=2419,1092,16432&projectId=4&calType=ical"), str(seen[-3:]) + " | " + str(sw.evaluate("() => chrome.storage.local.get('uca_ade_url')")) + " | résultats : " + str(page.evaluate("() => window.__res")) + " | pages : " + str([pg.url[:60] for pg in ctx.pages]))
    page.wait_for_timeout(1500)
    check("l'agenda propose les groupes de la classe (filtres)", page.locator("#filterPanel .fp-chip[data-value='1ATP2']").count() == 1)
    prog = page.evaluate("() => window.__prog")
    first_run = []
    for p_ in prog:
        first_run.append(p_)
        if p_[0] == 100: break
    prog_all = prog; prog = first_run   # première récupération seulement (les suivantes repartent de 10 %)
    pcts = [p[0] for p in prog]
    bars = bars[:bars.index(75) + 1] if 75 in bars else bars   # première fenêtre ADE seulement (la 2e, « Forcer », repart de 20 %)
    check("barre du bouclier (fenêtre ADE) : de 20 % à 75 % au moins, sans jamais reculer", bool(bars) and bars[0] >= 20 and max(bars) >= 75 and bars == sorted(bars), str(bars[-15:]))
    check("progression envoyée à l'agenda : de 3 % à 100 %, sans reculer", bool(pcts) and pcts[0] <= 8 and pcts[-1] == 100 and pcts == sorted(pcts), str(pcts))
    check("chaque étape est nommée (ouverture, connexion, planning, lien, téléchargement, lecture)", len({p[1] for p in prog}) >= 6, str(sorted({p[1] for p in prog})))
    check("barre du panneau Filtres affichée pendant la récupération", bool(panel_pcts) and panel_pcts == sorted(panel_pcts), str(panel_pcts[-8:]))
    check("aucune erreur JavaScript", not errs, "; ".join(errs)[:200])
    ctx.close()
print(f"\n{sum(results)}/{len(results)} vérifications OK")
sys.exit(0 if all(results) else 1)
