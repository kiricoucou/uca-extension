"""Lot C : période d'examens (flèches en éventail en vue Mois), coefficient d'examen sans ambiguïté,
Copier la semaine en texte, image 5/6 jours, Classement, comparaison S1/S2, rappel sauvegarde 30 jours.

Usage : python -I -X utf8 tests/lot_c.py
"""
import datetime as dt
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


def main():
    now = dt.datetime.now()
    # Mettre 2 examens le même jour futur (demain) + 1 examen un autre jour de la semaine
    d1 = now + dt.timedelta(days=1)
    d2 = now + dt.timedelta(days=2)
    mk_ev = lambda title, d, h: {
        "title": title, "date": d.strftime("%Y-%m-%d"), "year": d.year, "month": d.month - 1, "day": d.day,
        "startH": h, "startM": 0, "endH": h + 2, "endM": 0, "teacher": "M. Test", "room": "A10", "raw": "",
    }
    d = dict(seed())
    d["uca_events"] = [
        mk_ev("R1.01 Initiation : Examen", d1, 8),
        mk_ev("R1.02 Réseaux : Examen", d1, 14),
        mk_ev("R1.03 Ambigu : Examen", d2, 10),
    ]
    d["uca_releve_notes"] = {
        "ue": [
            {
                "label": "UE RT 1.1 - Réseaux", "coeff": 1, "note": 11.5,
                "matieres": [
                    {"label": "R1.01 : Initiation", "coeff": 3, "note": 14, "evals": [{"label": "Examen (sur 20)", "coeff": 4, "note": 14}]},
                    {"label": "R1.02 : Réseaux", "coeff": 2, "note": 9, "evals": [{"label": "DS1 (sur 20)", "coeff": 1, "note": 8}, {"label": "DS2 (sur 20)", "coeff": 3, "note": 10}]},
                ],
            },
            {
                "label": "UE RT 2.1 - Semestre 2", "coeff": 1, "note": 13.5,
                "matieres": [
                    {"label": "R2.01 : Suite", "coeff": 2, "note": 13.5, "evals": [{"label": "Examen (sur 20)", "coeff": 2, "note": 13.5}]},
                ],
            },
        ]
    }
    d["uca_last_backup"] = int((now - dt.timedelta(days=35)).timestamp() * 1000)
    d["uca_usage"] = {"v": "both", "at": 1}

    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1300, "height": 850})
        sw.evaluate("(d) => chrome.storage.local.set(d)", d)

        for n, design in enumerate(designs()):
            did = design["id"]
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/{design['folder']}/agenda.html"); page.wait_for_timeout(1200)
            page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")

            # 1. Rappel sauvegarde 30 jours
            check(f"{did} : rappel sauvegarde 30 jours affiché", page.locator("#backupReminder").count() == 1 and page.locator("#backupNowBtn").count() == 1)

            # 2. Coefficient sur examens + Période d'examens
            page.locator("#tasksBtn").click(); page.wait_for_timeout(350)
            tk_txt = page.locator("#tasksPanel").inner_text()
            check(f"{did} : coeff affiché pour R1.01 sans ambiguïté (coeff 4)", "coeff 4" in tk_txt, tk_txt)
            # R1.02 a DS1 (1) et DS2 (3) sans que le titre dise lequel -> pas de coeff affiché sur la ligne R1.02
            r102_line = [l for l in tk_txt.splitlines() if "R1.02" in l]
            check(f"{did} : pas de coeff si ambigu (R1.02)", bool(r102_line) and "coeff" not in r102_line[0], str(r102_line))

            page.locator("#tkExamPeriodBtn").click(); page.wait_for_timeout(350)
            # Vue Mois : flèche 1 verticale (0deg), flèche 2 en éventail (!= 0deg)
            page.locator("#viewTabs [data-view='month']").click(); page.wait_for_timeout(350)
            angles = page.evaluate("""() => [...document.querySelectorAll('.exam-arrow')].map(a => a.style.transform)""")
            check(f"{did} : vue Mois : 3 flèches d'examens dont première verticale et suivante en éventail",
                  len(angles) == 3 and "rotate(0deg)" in angles and any("rotate(-24deg)" in a or "rotate(24deg)" in a for a in angles), str(angles))
            # Vue Semaine : flèches présentes
            page.locator("#viewTabs [data-view='week']").click(); page.wait_for_timeout(300)
            check(f"{did} : vue Semaine : flèches d'examens affichées", page.locator(".exam-arrow").count() >= 1)
            page.locator("#tasksBtn").click(); page.wait_for_timeout(200)
            if page.locator("#tkExamPeriodBtn").count():
                page.locator("#tkExamPeriodBtn").click(); page.wait_for_timeout(150)

            # 3. Notes : Classement (croissant) + Comparaison S1 / S2
            page.locator("#notesBtn").click(); page.wait_for_timeout(400)
            check(f"{did} : comparaison Semestre 1 / Semestre 2 affichée", page.locator(".np-sem-cmp").count() == 1)
            page.locator("#rankingBtn").click(); page.wait_for_timeout(250)
            ranks = page.locator(".np-rank-row b").all_inner_texts()
            check(f"{did} : Classement trié de la plus faible (9) à la meilleure (14)",
                  len(ranks) == 3 and ranks[0].startswith("9") and ranks[-1].startswith("14"), str(ranks))
            page.locator("#rankingBack").click(); page.wait_for_timeout(200)

            # 4. Exporter : Copier la semaine en texte
            page.locator("#exportBtn").click(); page.wait_for_timeout(300)
            check(f"{did} : bouton Copier la semaine en texte présent", page.locator("#xpCopyWeekText").count() == 1)

            check(f"{did} : aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
            page.close()

        # Vérification image 5 vs 6 jours & comparaison S1/S2 masquée sans 2e semestre
        page = ctx.new_page()
        page.goto(f"{base}/designs/carnet/agenda.html"); page.wait_for_timeout(1000)
        # Simuler relevé avec 1 seul semestre + backup récent
        sw.evaluate("""() => chrome.storage.local.set({
          uca_last_backup: Date.now(),
          uca_releve_notes: { ue: [{ label: 'UE RT 1.1 - Réseaux', coeff: 1, note: 12, matieres: [{ label: 'R1.01', coeff: 1, note: 12, evals: [] }] }] }
        })""")
        page.reload(); page.wait_for_timeout(1000)
        check("backup récent : rappel 30 jours masqué", page.locator("#backupReminder").count() == 0)
        page.locator("#notesBtn").click(); page.wait_for_timeout(350)
        check("comparaison S1/S2 masquée avec un seul semestre", page.locator(".np-sem-cmp").count() == 0)

        # Vérifier drawWeek 5 vs 6 jours via canvas pixel / aspect ou appel interne
        img5_vs_6 = page.evaluate("""async () => {
          const mon = new Date(2026, 11, 7);
          const days = Array.from({ length: 7 }, (_, i) => new Date(2026, 11, 7 + i));
          const evMon = [{ title: 'Cours', date: '2026-12-07', startH: 8, startM: 0, endH: 10, endM: 0, color: '#1d4ed8' }];
          const evSat = [...evMon, { title: 'Sam', date: '2026-12-12', startH: 9, startM: 0, endH: 11, endM: 0, color: '#1d4ed8' }];
          const evSun = [...evMon, { title: 'Dim', date: '2026-12-13', startH: 9, startM: 0, endH: 11, endM: 0, color: '#1d4ed8' }];
          const r5 = await UCA_SHARE_IMAGE.render('week', { days, events: evMon });
          const r6 = await UCA_SHARE_IMAGE.render('week', { days, events: evSat });
          const r5Sun = await UCA_SHARE_IMAGE.render('week', { days, events: evSun });
          return [r5.blob.size > 0, r6.blob.size > 0, r5Sun.blob.size > 0];
        }""")
        check("image semaine rendue pour 5 ou 6 jours", all(img5_vs_6), str(img5_vs_6))
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
