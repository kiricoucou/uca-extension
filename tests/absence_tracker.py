"""Suivi des absences : comparaison à chaque synchro, historique daté (jour/mois/année + heure), totaux par semaine / mois / année scolaire,
couleurs (hausse orange, baisse vert), absences une par une, enregistrement dans le service worker, affichage dans les 6 designs.

Usage : python -I -X utf8 tests/absence_tracker.py
"""
import json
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


LOGIC = """() => {
  const T = UCA_ABSTRACK, H = 3600000, t0 = new Date(2026, 11, 5, 9, 0).getTime();
  const abs = (o) => Object.assign({ declarees: 10, justifiees: 6, nonJustifiees: 3, avecMotifs: 2, journeesNonJustifiees: 2 }, o);
  const dec = (h, statut) => ({ debut: t0 + h * H, fin: t0 + (h + 2) * H, motif: 'Médecin', statut: statut || 'attente', statutLibelle: '' });
  const out = {};
  let tr = T.update(null, abs({ declarations: [dec(1)] }), t0);
  out.first = { entries: tr.entries.length, startAt: tr.start.at, lastAt: tr.last.at };
  tr = T.update(tr, abs({ declarations: [dec(1)] }), t0 + H);
  out.same = { entries: tr.entries.length, lastAt: tr.last.at };
  tr = T.update(tr, abs({ declarees: 14, nonJustifiees: 5, avecMotifs: 3, declarations: [dec(1), dec(5), dec(9)] }), t0 + 2 * H);
  const e1 = tr.entries[0];
  out.up = { n: tr.entries.length, delta: e1.delta, from: e1.from, to: e1.to, range: T.fmtRange(e1.from, e1.to), notes: e1.notes, added: e1.added.length, removed: e1.removed.length };
  tr = T.update(tr, abs({ declarees: 14, justifiees: 7, nonJustifiees: 4, avecMotifs: 3, declarations: [dec(1, 'justifiee'), dec(5), dec(9)] }), t0 + 3 * H);
  const e2 = tr.entries[1];
  out.fix = { delta: e2.delta, notes: e2.notes, changed: e2.changed.length };
  tr = T.update(tr, abs({ declarees: 12, justifiees: 7, nonJustifiees: 3, avecMotifs: 3, declarations: [dec(1, 'justifiee'), dec(5)] }), t0 + 4 * H);
  const e3 = tr.entries[2];
  out.down = { delta: e3.delta, removed: e3.removed.length, signed: [T.signed(2), T.signed(-3), T.signed(0)] };
  // plusieurs mois : on ajoute à la main des lignes datées pour tester le regroupement
  const mk = (d, delta) => ({ id: 'x' + d, from: d - H, to: d, delta, before: {}, after: {}, added: [], removed: [], changed: [], notes: [] });
  const ents = [mk(new Date(2026, 8, 3, 10).getTime(), { nonJustifiees: 1 }), mk(new Date(2026, 8, 20, 10).getTime(), { nonJustifiees: 2, avecMotifs: 1 }), mk(new Date(2026, 9, 2, 10).getTime(), { nonJustifiees: -1 }), mk(new Date(2026, 4, 10, 10).getTime(), { declarees: 3 })];
  out.month = T.group(ents, 'month').map((g) => [g.label, g.count, g.delta]);
  out.week = T.group(ents, 'week').length;
  out.year = T.group(ents, 'year').map((g) => [g.label, g.count, g.delta]);
  out.nullSafe = T.update(null, { declarees: null }, t0);
  out.clockBack = T.update(tr, abs({ declarees: 12 }), t0 - 5 * H).last.at >= tr.last.at;
  return out;
}"""

TRACK_UI = """() => {
  const H = 3600000, t0 = new Date(2026, 11, 5, 9, 0).getTime();
  const e = (i, delta, notes) => ({ id: 'abs|' + i, from: t0 + i * H, to: t0 + (i + 1) * H, delta, before: { nonJustifiees: 3 }, after: { nonJustifiees: 3 + (delta.nonJustifiees || 0) }, added: [], removed: [], changed: [], notes: notes || [] });
  return { v: 1, start: { at: t0, counts: { declarees: 10, nonJustifiees: 3 }, decl: 0 }, last: { at: t0 + 30 * H, counts: {}, decl: null },
    entries: [e(0, { nonJustifiees: 2, avecMotifs: 1, declarees: 4 }, ['2 absences non justifiées en plus.']), e(5, { nonJustifiees: -1, justifiees: 1 }, ['Une absence non justifiée est devenue justifiée.'])] };
}"""


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1500, "height": 900})
        errors = []
        try:
            sw.evaluate("(d) => chrome.storage.local.set(d)", seed())
            ds = list(designs())
            page = ctx.new_page(); page.bring_to_front(); page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/{ds[0]['folder']}/agenda.html"); page.wait_for_timeout(1500)
            r = page.evaluate(LOGIC)
            check("1er relevé : point de départ, aucune ligne", r["first"]["entries"] == 0 and r["first"]["startAt"] == r["first"]["lastAt"], r["first"])
            check("aucune différence : pas de ligne, mais heure de vérification mise à jour", r["same"]["entries"] == 0 and r["same"]["lastAt"] > r["first"]["lastAt"], r["same"])
            check("hausse : variations de chaque compteur", r["up"]["delta"] == {"declarees": 4, "nonJustifiees": 2, "avecMotifs": 1}, r["up"]["delta"])
            check("intervalle à l'heure près (synchro toutes les heures)", r["up"]["range"] == "Entre le samedi 5 décembre 2026 à 10h00 et le samedi 5 décembre 2026 à 11h00", r["up"]["range"])
            check("absences apparues / disparues une par une", r["up"]["added"] == 2 and r["up"]["removed"] == 0, r["up"])
            check("phrase explicative : non justifiée devenue justifiée", any("devenue justifiée" in n for n in r["fix"]["notes"]) and r["fix"]["changed"] == 1, r["fix"])
            check("baisse : variation négative et déclaration disparue", r["down"]["delta"] == {"declarees": -2, "nonJustifiees": -1} and r["down"]["removed"] == 1, r["down"])
            check("signes affichés (+2, −3, 0)", r["down"]["signed"] == ["+2", "−3", "0"], r["down"]["signed"])
            m = {x[0]: x for x in r["month"]}
            check("totaux par mois (septembre : +3 non justifiées, +1 motif)", m.get("Septembre 2026", [0, 0, {}])[2] == {"nonJustifiees": 3, "avecMotifs": 1} and m["Septembre 2026"][1] == 2, r["month"])
            check("totaux par mois (octobre : −1)", m.get("Octobre 2026", [0, 0, {}])[2] == {"nonJustifiees": -1}, r["month"])
            y = {x[0]: x for x in r["year"]}
            check("année scolaire septembre → août", "Année 2026-2027" in y and y["Année 2026-2027"][1] == 3 and "Année 2025-2026" in y, r["year"])
            check("totaux par semaine : 4 semaines distinctes", r["week"] == 4, r["week"])
            check("relevé sans compteur : ignoré", r["nullSafe"] is None, r["nullSafe"])
            check("horloge reculée : jamais d'intervalle à l'envers", r["clockBack"])
            page.close()

            # service worker : trackAbsences enregistre l'historique
            res = sw.evaluate("""async () => {
              const t0 = new Date(2026, 11, 5, 9, 0).getTime();
              await chrome.storage.local.remove('uca_absence_track');
              await chrome.storage.local.set({ uca_absences: { declarees: 4, justifiees: 2, nonJustifiees: 1, avecMotifs: 1, journeesNonJustifiees: 1 }, uca_absences_sync: new Date(t0).toISOString() });
              await trackAbsences({ declarees: 6, justifiees: 2, nonJustifiees: 3, avecMotifs: 1, journeesNonJustifiees: 2 }, t0 + 3600000);
              const a = (await chrome.storage.local.get('uca_absence_track')).uca_absence_track;
              await trackAbsences({ declarees: 6, justifiees: 2, nonJustifiees: 3, avecMotifs: 1, journeesNonJustifiees: 2 }, t0 + 7200000);
              const b = (await chrome.storage.local.get('uca_absence_track')).uca_absence_track;
              return { n1: a.entries.length, delta: a.entries[0] && a.entries[0].delta, from: a.entries[0] && a.entries[0].from - t0, n2: b.entries.length, lastAt: b.last.at - t0 };
            }""")
            check("service worker : anciennes absences = point de départ, 1 ligne à la synchro suivante", res["n1"] == 1 and res["delta"] == {"declarees": 2, "nonJustifiees": 2, "journeesNonJustifiees": 1} and res["from"] == 0, res)
            check("service worker : relevé identique = aucune ligne de plus", res["n2"] == 1 and res["lastAt"] == 7200000, res)

            # affichage dans les 6 designs (ordinateur)
            sw.evaluate("() => chrome.storage.local.remove('uca_absence_track')")
            track = None
            pg = ctx.new_page(); pg.bring_to_front()
            pg.goto(f"{base}/{ds[0]['folder']}/agenda.html"); pg.wait_for_timeout(800)
            track = pg.evaluate(TRACK_UI); pg.close()
            sw.evaluate("(t) => chrome.storage.local.set({ uca_absence_track: t })", track)
            for d in ds:
                did = d["id"]; print("# design", did, flush=True)
                pg = ctx.new_page(); pg.bring_to_front(); pg.on("pageerror", lambda e: errors.append(f"[{did}] {e}"))
                pg.goto(f"{base}/{d['folder']}/agenda.html"); pg.wait_for_timeout(1500)
                pg.click("#absencesBtn"); pg.wait_for_timeout(500)
                n = pg.evaluate("() => document.querySelectorAll('#absencesPanel .ah-item').length")
                check(f"{did} : 2 lignes d'historique", n == 2, n)
                col = pg.evaluate("""() => { const q = (c) => { const e = document.querySelector('#absencesPanel .ah-chip.' + c); return e && getComputedStyle(e).color; }; return { up: q('up'), down: q('down'), same: !!document.querySelector('#absencesPanel .ah-chip.same') }; }""")
                check(f"{did} : hausse orange, baisse verte", col["up"] == "rgb(217, 119, 6)" and col["down"] == "rgb(34, 164, 85)" and col["same"], col)
                txt = pg.inner_text("#absencesPanel .ap-hist")
                check(f"{did} : intervalle daté et phrase explicative", "Entre le samedi 5 décembre 2026 à 9h00 et le samedi 5 décembre 2026 à 10h00" in txt and "devenue justifiée" in txt, txt[:200])
                pg.click("#absencesPanel .ah-tab[data-mode='month']"); pg.wait_for_timeout(300)
                txt2 = pg.inner_text("#absencesPanel .ap-hist")
                check(f"{did} : onglet Mois : total du mois", "Décembre 2026" in txt2 and "2 changements" in txt2 and "Non justifiées +1" in txt2, txt2[:260])
                fits = pg.evaluate("() => { const p = document.getElementById('absencesPanel'); return p.scrollWidth <= p.clientWidth + 1; }")
                check(f"{did} : pas de défilement horizontal", fits)
                pg.close()
            # téléphone
            pg = ctx.new_page(); pg.bring_to_front(); pg.set_viewport_size({"width": 400, "height": 800})
            pg.goto(f"{base}/{ds[0]['folder']}/agenda.html"); pg.wait_for_timeout(1500)
            pg.click("#menuBtn"); pg.wait_for_timeout(400)
            pg.locator("#mobileMenu .mi", has_text="Absences").first.click(); pg.wait_for_timeout(700)
            check("téléphone : historique affiché sans débordement", pg.evaluate("() => { const h = document.querySelector('#absencesPanel .ap-hist'); if (!h) return false; const r = h.getBoundingClientRect(); return r.width > 100 && r.right <= innerWidth + 1; }"))
            pg.close()
            check("aucune erreur JavaScript", not errors, " | ".join(errors[:3]))
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
