"""Cahier de cours, visite guidée, « Quoi de neuf », aperçu d'un design, avancement du cours, prochain trou, justificatifs,
points manquants d'une UE — dans les 6 designs. Données inventées.

Usage : python -I -X utf8 tests/etoiles.py
"""
import datetime as dt
import os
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


def course(title, start, end):
    return {"title": title, "date": start.strftime("%Y-%m-%d"), "year": start.year, "month": start.month - 1, "day": start.day,
            "startH": start.hour, "startM": start.minute, "endH": end.hour, "endM": end.minute, "teacher": "M. Test", "room": "B01", "raw": ""}


def data():
    # Horloge fixée à 10 h 00 : un cours de 9 h à 11 h (à 50 %), un trou de 11 h à 14 h.
    day = dt.datetime.now().replace(hour=10, minute=0, second=0, microsecond=0)
    at = lambda h: day.replace(hour=h)
    d = dict(seed())
    d["uca_events"] = [course("R1.01 Algorithmique", at(9), at(11)), course("R1.02 Réseaux", at(14), at(16))]
    d["uca_notes"] = {at(9).strftime("%Y-%m-%d") + "_09:00_R1.01 Algorithmique": "Relire les piles"}
    leaf = lambda n: {"label": "Mat " + str(n), "coeff": 1, "note": n, "evals": []}
    d["uca_releve_notes"] = {"ue": [{"label": "UE 1.1", "coeff": 1, "note": 9.6, "matieres": [leaf(9.6)]},
                                    {"label": "UE 1.2", "coeff": 1, "note": 12, "matieres": [leaf(12)]}]}
    d["uca_absences"] = {"declarees": 0, "justifiees": 0, "nonJustifiees": 1, "avecMotifs": 0, "journeesNonJustifiees": 0,
                         "declarations": [{"debut": (day - dt.timedelta(days=1)).strftime("%Y-%m-%dT08:00"), "fin": (day - dt.timedelta(days=1)).strftime("%Y-%m-%dT10:00"),
                                           "depose": day.strftime("%Y-%m-%dT09:00"), "motif": "", "statut": "inconnu", "statutLibelle": ""}]}
    d["uca_usage"] = {"v": "both", "at": 1}
    return d, day


def main():
    store, day = data()
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1400, "height": 900})
        sw.evaluate("(d) => chrome.storage.local.set(d)", store)
        for design in designs():
            did = design["id"]
            page = ctx.new_page(); errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.clock.install(time=day)
            page.goto(f"{base}/{design['folder']}/agenda.html"); page.wait_for_timeout(1500)
            page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            if page.locator("#weekView").count():
                page.evaluate("() => document.querySelector('#viewTabs [data-view=\"week\"]')?.click()"); page.wait_for_timeout(300)
            check(f"{did} : grille : pas de barre en plus de la ligne « maintenant »", page.locator(".view.active .course-progress").count() == 0)
            page.evaluate("() => document.querySelector('#viewTabs [data-view=\\\"list\\\"]')?.click()"); page.wait_for_timeout(300)
            prog = page.evaluate("() => { const b = document.querySelector('.view.active .course-progress'); return b ? b.getAttribute('aria-valuenow') : null; }")
            check(f"{did} : liste : cours en cours avec sa barre d'avancement à 50 %", prog == "50", str(prog))
            page.evaluate("() => document.querySelector('#viewTabs [data-view=\\\"week\\\"]')?.click()"); page.wait_for_timeout(200)
            info = page.locator("#syncInfo").inner_text()
            check(f"{did} : prochain trou affiché", "Prochain trou : 3 h à 11 h 00" in info, info)
            page.locator("#notesBtn").click(); page.wait_for_timeout(600)
            miss = page.locator("#npContent .ue-missing").all_inner_texts()
            check(f"{did} : « il te manque 0,4 point » sur la seule UE non validée", miss == ["Il te manque 0,4 point pour valider"], str(miss))
            badge = page.evaluate("() => document.querySelector('#notesBtn .ue-count, #notesAvg .ue-count')?.className || ''")
            check(f"{did} : badge « Notes » orange (1 UE sur 2)", "ue-s-eq" in badge, badge)
            page.keyboard.press("Escape"); page.wait_for_timeout(200)
            page.locator("#absencesBtn").click(); page.wait_for_timeout(500)
            page.locator("#justifDays").select_option("3"); page.wait_for_timeout(300)
            left = page.locator("#absencesPanel .aj-left").all_inner_texts()
            check(f"{did} : justificatif : « Encore 2 jours »", left == ["Encore 2 jours"], str(left))
            gaps = page.evaluate("""() => { const p = document.getElementById('absencesPanel'), x = p.getBoundingClientRect().left;
              return ['.ap-justif label', '.ah-head', '.ah-empty', '.aj-row'].map((s) => Math.round(p.querySelector(s).getBoundingClientRect().left - x)); }""")
            check(f"{did} : délai et historique des absences : marge à gauche (pas collés au bord)", min(gaps) >= 14, str(gaps))
            if os.environ.get("UCA_SHOTS"):
                page.locator("#absencesPanel").screenshot(path=str(Path(os.environ["UCA_SHOTS"]) / f"absences-{did}.png"))
            page.keyboard.press("Escape"); page.wait_for_timeout(200)
            page.evaluate("() => UCA_EXTRAS.openNotebook('R1.01 Algorithmique')"); page.wait_for_timeout(400)
            past = page.locator("#uxNotebook .ux-past").all_inner_texts()
            check(f"{did} : cahier : la note de la séance est reprise", len(past) == 1 and "Relire les piles" in past[0], str(past))
            page.locator("#uxPage").fill("Révision : complexité " + did)
            page.locator("#uxSearch").fill("complexite"); page.wait_for_timeout(200)
            found = page.locator("#uxNotebook .ux-list button").all_inner_texts()
            check(f"{did} : cahier : recherche sans accents", len(found) == 1 and "Algorithmique" in found[0], str(found))
            page.keyboard.press("Escape"); page.wait_for_timeout(400)
            saved = sw.evaluate("() => chrome.storage.local.get('uca_notebook').then((d) => (d.uca_notebook || {})['R1.01 Algorithmique'])")
            check(f"{did} : cahier : page enregistrée à la fermeture", saved == "Révision : complexité " + did, str(saved))
            page.evaluate("() => UCA_EXTRAS.startTour()")
            titles = []
            while page.locator("#uxTip").count() > 0 and len(titles) < 35:
                titles.append(page.locator("#uxTip h2").inner_text())
                box = page.locator("#uxTip").bounding_box()
                if box["x"] < 0 or box["y"] < 0 or box["x"] + box["width"] > 1400 or box["y"] + box["height"] > 900:
                    titles.append("HORS ÉCRAN")
                page.locator("#uxTip .ux-main").click(); page.wait_for_timeout(120)
            check(f"{did} : visite guidée complète, toujours à l'écran", len(titles) >= 15 and "HORS ÉCRAN" not in titles and page.locator("#uxTip").count() == 0, str(titles))
            check(f"{did} : aucune erreur JavaScript", not errors, "; ".join(errors[:2]))
            page.close()
        # bouton du cahier : rangé dans le menu Devoirs avec une marge, et plaçable sur la 2e ligne ou dans le menu ☰
        for design in designs():
            did = design["id"]
            url = f"{base}/{design['folder']}/agenda.html"
            sw.evaluate("() => chrome.storage.local.remove('uca_toolbar')")
            page = ctx.new_page(); page.goto(url); page.wait_for_timeout(1300)
            page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            check(f"{did} : bouton cahier absent de la barre tant qu'on ne le demande pas", page.locator("header [data-tb-id='notebook']").count() == 0)
            page.locator("#tasksBtn").click(); page.wait_for_timeout(400)
            gap = page.evaluate("() => { const p = document.getElementById('tasksPanel').getBoundingClientRect(), b = document.getElementById('tkNotebook').getBoundingClientRect(); return [Math.round(b.left - p.left), Math.round(b.top - p.top)]; }")
            check(f"{did} : panneau Devoirs : bouton cahier décollé des bords", gap[0] >= 12 and gap[1] >= 8, str(gap))
            sw.evaluate("() => chrome.storage.local.set({ uca_toolbar: { burger: false, rows_places: { notebook: 'bar' } } })")
            page.reload(); page.wait_for_timeout(1300)
            page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            btn = page.locator("header [data-tb-id='notebook']")
            ok = btn.count() == 1 and btn.is_visible()
            second = ok and btn.bounding_box()["y"] > page.locator("#todayBtn").bounding_box()["y"] + 20
            check(f"{did} : « Mon cahier de cours » sur la 2e ligne", ok and second, str(ok and btn.bounding_box()))
            if ok:
                btn.click(); page.wait_for_timeout(500)
            check(f"{did} : le bouton ouvre le cahier", page.locator("#uxNotebook").count() == 1)
            if os.environ.get("UCA_SHOTS"):
                page.keyboard.press("Escape"); page.screenshot(path=str(Path(os.environ["UCA_SHOTS"]) / f"barre-{did}.png"))
            sw.evaluate("() => chrome.storage.local.set({ uca_toolbar: { burger: true } })")
            page.reload(); page.wait_for_timeout(1300)
            page.evaluate("() => document.getElementById('ucaAnnoncesRoot')?.remove()")
            page.locator(".tb-burger").click(); page.wait_for_timeout(300)
            item = page.locator("#tbMenu li[data-menu-id='notebook'] button")
            if item.count():
                item.click(); page.wait_for_timeout(500)
            check(f"{did} : « Mon cahier de cours » dans le menu ☰, et il s'ouvre", page.locator("#uxNotebook").count() == 1)
            sw.evaluate("() => chrome.storage.local.remove('uca_toolbar')")
            page.close()
        # première ouverture / mise à jour
        page = ctx.new_page(); url = f"{base}/{designs()[0]['folder']}/agenda.html"
        sw.evaluate("() => chrome.storage.local.set({ uca_intro_test: true }).then(() => chrome.storage.local.remove(['uca_tour_done', 'uca_news_seen', 'uca_last_sync']))")
        page.goto(url); page.wait_for_timeout(2200)
        check("nouvel utilisateur : la visite guidée démarre seule", page.locator("#uxTip").count() == 1)
        page.keyboard.press("Escape")
        sw.evaluate("() => chrome.storage.local.set({ uca_last_sync: new Date().toISOString() }).then(() => chrome.storage.local.remove('uca_news_seen'))")
        page.reload(); page.wait_for_timeout(2200)
        check("après une mise à jour : « Quoi de neuf »", page.locator("#uxNews li").count() >= 3)
        page.locator("#uxNews .ux-main").click(); page.reload(); page.wait_for_timeout(2200)
        check("« Quoi de neuf » ne revient pas une fois lu", page.locator("#uxNews, #uxTip").count() == 0)
        # aperçu d'un design depuis les paramètres
        page.goto(base + "/settings.html"); page.wait_for_timeout(1500)
        page.get_by_role("button", name="Choisir mon thème").first.click(); page.wait_for_timeout(600)
        before = sw.evaluate("() => chrome.storage.local.get('uca_design').then((d) => d.uca_design)")
        page.locator(".dp-card[data-design='quai'] .dp-see").click(); page.wait_for_timeout(2000)
        frame = page.frame_locator("#dpPreview iframe")
        check("aperçu : le design choisi affiche mes cours", "Algorithmique" in frame.locator("body").inner_text())
        after = sw.evaluate("() => chrome.storage.local.get('uca_design').then((d) => d.uca_design)")
        check("aperçu : le design actuel n'est pas changé", before == after, f"{before} {after}")
        page.keyboard.press("Escape"); page.wait_for_timeout(300)
        check("aperçu : Échap revient à la galerie", page.locator("#dpPreview").count() == 0 and page.locator("#dpOverlay").count() == 1)
        ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
