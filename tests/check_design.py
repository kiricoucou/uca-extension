"""Vérifie que chaque design du registre fournit tous les éléments (id) utilisés par le core.

Usage : python -I -X utf8 tests/check_design.py
"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import ROOT, designs  # noqa: E402

# id optionnels : le core vérifie leur présence avant de s'en servir.
OPTIONAL = {"notesAvg", "moreBtn", "morePanel", "moreWrap", "updateOverlay", "updateBar", "updCurrent", "updLatest",
            "updApplyBtn", "designBtn", "settingsBtn", "noteArea", "lbImg", "ucaSheetBackdrop", "phoneBtn", "phoneOverlay", "phoneClose", "phoneQrApp", "phoneFile", "phoneStart", "phoneQrData", "phoneCounter",
            "subjectColor", "nextCourse", "phoneShare", "phoneLink", "phoneLinkFallback", "phoneShareInfo", "appImportBtn",
            "gdmBody", "gdmTitle", "gradeDetailOverlay", "weekSubLabel",
            "tasksBtn", "tasksPanel", "tasksWrap",
            "bellBtn", "bellPanel", "bellWrap", "appSendBtn", "codeChip", "updNowBtn",
            "moodleAgo", "moodleDoneToggle", "moodleSide", "moodleTrashBtn", "chartOverlay", "chartZoomBtn", "compBack",
            "importLinkOverlay", "tasksBackBtn", "sessionSwitcherBtn", "sessionSwitcherPanel", "sessionSwitcherWrap", "sessionSwitcherLabel",
            "openRoomBigBtn", "roomBigOverlay", "uxNotebook", "verrouOverlay", "classMissing"}  # créés par le core (setupTasksUI, setupBellUI, bloc Notes Moodle, cahier, verrou)
VIEW_IDS = {"dayView", "threeDayView", "fiveDayView", "sixDayView", "weekView", "monthView"}


def ids_used(js_file):
    return set(re.findall(r'\$\("([A-Za-z][\w-]*)"\)', (ROOT / js_file).read_text(encoding="utf-8")))


def main():
    agenda_ids = set()
    for mod in ("core/agenda.js", "core/agenda-absences.js", "core/agenda-notes.js", "core/agenda-panels.js", "core/agenda-mobile.js"):
        if (ROOT / mod).exists():
            agenda_ids |= ids_used(mod)
    pages = {"agenda.html": agenda_ids - OPTIONAL - VIEW_IDS,
             "popup.html": ids_used("core/popup.js") - OPTIONAL}
    failures = 0
    for d in designs():
        folder = ROOT / d["folder"]
        for page, required in pages.items():
            html = (folder / page).read_text(encoding="utf-8")
            present = set(re.findall(r'\bid="([\w-]+)"', html))
            missing = sorted(required - present)
            scripts = re.findall(r'<script src="([^"]+)"', html)
            # theme.js (mode clair ou sombre) s'exécute dans <head>, avant l'affichage : il doit y être, et ne compte pas dans l'ordre.
            themed = "../../core/theme.js" in scripts and html.index("core/theme.js") < html.index("</head>")
            scripts = [x for x in scripts if x != "../../core/theme.js"]
            order_ok = scripts[-2:] == ["design.js", f"../../core/{page.replace('.html', '.js')}"] and "../../core/shared.js" in scripts
            if page == "popup.html":
                order_ok = order_ok and "../../core/settings.js" in scripts
            if page == "agenda.html":
                order_ok = order_ok and scripts[0] == "../../core/lang.js" and scripts[1] == "../../core/env.js" and all(x in scripts for x in ("../../core/settings.js", "../../core/tasks.js", "../../core/shareimage.js", "../../core/transfer.js", "../../vendor/qrcode.js"))
                if not (VIEW_IDS & present):
                    missing.append("(au moins une vue)")
            for shot in d.get("screenshots", []):
                if not (ROOT / shot["src"]).exists():
                    missing.append("capture " + shot["src"])
            order_ok = order_ok and themed
            status = "OK " if not missing and order_ok else "ERR"
            failures += status == "ERR"
            print(f"{status} {d['id']:<14} {page:<12} " + (f"manque : {', '.join(missing)}" if missing else "")
                  + ("" if order_ok else " scripts mal ordonnés"))
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
