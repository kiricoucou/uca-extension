"""Captures comparatives et vérifications visuelles sur les 6 designs (bureau + téléphone).

Usage :
  python -I -X utf8 tests/compare_designs.py               # vérifie les 6 designs (aucun fichier écrit)
  python -I -X utf8 tests/compare_designs.py dossier_out   # enregistre aussi les captures comparatives PNG + index.html
"""
import datetime
import html
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fixtures import seed  # noqa: E402
from harness import designs, launch  # noqa: E402

OUT_ARG = Path(sys.argv[1]) if len(sys.argv) > 1 else None
results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def seed_rich():
    d = seed()
    today = datetime.date.today()
    monday = today - datetime.timedelta(days=today.weekday())

    def ev(day_off, sh, sm, eh, em, title, room):
        dt = monday + datetime.timedelta(days=day_off)
        return {
            "date": dt.isoformat(),
            "year": dt.year,
            "month": dt.month - 1,
            "day": dt.day,
            "startH": sh,
            "startM": sm,
            "endH": eh,
            "endM": em,
            "title": title,
            "teacher": "Mme Martin",
            "room": room,
            "raw": title,
            "color": "#1967d2",
        }

    d["uca_events"] = [
        ev(0, 8, 30, 10, 30, "R1.01 Algorithmique CM", "Amphi A"),
        ev(0, 14, 0, 16, 0, "R1.02 Développement Web TP", "Salle B12"),
        ev(1, 10, 0, 12, 0, "R1.03 Architecture TD", "Salle C04"),
        ev(2, 9, 0, 11, 0, "R1.01 Examen DS1", "Amphi B"),
        ev(3, 13, 30, 15, 30, "SAE1.01 Travail en équipe", "Salle D01"),
        ev(4, 10, 0, 12, 0, "R1.04 Bases de données CM", "Amphi C"),
    ]
    d["uca_absences"] = {
        "declarees": 2,
        "justifiees": 1,
        "nonJustifiees": 1,
        "avecMotifs": 2,
        "journeesNonJustifiees": 1,
        "declarations": [],
    }
    d["uca_tasks"] = [
        {"id": "t1", "title": "Rendre le TP Algorithmes", "date": (monday + datetime.timedelta(days=4)).isoformat(), "done": False}
    ]
    d["uca_settings"] = {"showCurrentProgress": True, "absenceAlert": 3}
    return d


def capture_or_verify(page, out_dir, name):
    buf = page.screenshot(full_page=False)
    check(f"capture {name} non vide", len(buf) > 4000, f"{len(buf)} octets")
    if out_dir:
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / f"{name}.png").write_bytes(buf)


def write_gallery(out_dir, names):
    cards = "\n".join(
        f'<figure style="margin:0;border:1px solid #ccc;border-radius:10px;padding:8px;background:#fff">'
        f'<figcaption style="font:700 13px/1.3 system-ui;margin-bottom:6px">{html.escape(n)}</figcaption>'
        f'<img src="{html.escape(n)}.png" style="width:100%;height:auto;display:block;border-radius:6px"></figure>'
        for n in names
    )
    (out_dir / "compare.html").write_text(
        "<!doctype html><meta charset='utf-8'><title>Comparaison des 6 designs</title>"
        "<body style='font-family:system-ui;background:#f5f6f8;margin:16px'>"
        "<h1>Comparaison des 6 designs (bureau + téléphone)</h1>"
        "<div style='display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:14px'>"
        + cards
        + "</div></body>",
        encoding="utf-8",
    )


def main():
    errors = []
    captured = []
    data = seed_rich()
    with tempfile.TemporaryDirectory(prefix="uca_cmp_") as tmp:
        out_dir = OUT_ARG if OUT_ARG is not None else Path(tmp)
        with sync_playwright() as p:
            ctx, sw, base = launch(p, viewport={"width": 1280, "height": 800})
            sw.evaluate("(d) => chrome.storage.local.set(d)", data)

            for d in designs():
                did = d["id"]
                sw.evaluate("(id) => chrome.storage.local.set({ uca_design: id })", did)

                # --- Bureau (1280x800) ---
                pg = ctx.new_page()
                pg.set_viewport_size({"width": 1280, "height": 800})
                pg.on("pageerror", lambda e, d_=did: errors.append(f"[{d_} bureau] {e}"))
                pg.on("console", lambda m, d_=did: m.type == "error" and errors.append(f"[{d_} bureau] {m.text}"))
                pg.goto(f"{base}/{d['folder']}/agenda.html")
                pg.wait_for_timeout(750)

                geom = pg.evaluate("""() => {
                    const hdr = document.querySelector('header');
                    const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
                    const cards = document.querySelectorAll('.event, .ev-card, .course-card').length;
                    return {
                        overflow,
                        hdrH: hdr ? Math.round(hdr.getBoundingClientRect().height) : 0,
                        cards,
                        notesBtn: !!document.getElementById('notesBtn'),
                        tasksBtn: !!document.getElementById('tasksBtn'),
                        absBtn: !!document.getElementById('absencesBtn'),
                    };
                }""")
                check(f"{did} bureau : sans débordement horizontal", not geom["overflow"])
                check(f"{did} bureau : boutons Notes/Devoirs/Absences présents", geom["notesBtn"] and geom["tasksBtn"] and geom["absBtn"], str(geom))
                check(f"{did} bureau : en-tête compact (<= 160 px)", 40 <= geom["hdrH"] <= 160, str(geom))
                capture_or_verify(pg, OUT_ARG, f"{did}-desktop")
                captured.append(f"{did}-desktop")

                # Ouvrir Notes sur bureau
                pg.locator("#notesBtn").click()
                pg.wait_for_timeout(350)
                notes_ok = pg.evaluate("""() => {
                    const n = document.getElementById('notesPanel');
                    if (!n || !n.classList.contains('open')) return false;
                    const r = n.getBoundingClientRect();
                    return r.width > 200 && r.height > 150 && n.innerText.length > 40;
                }""")
                check(f"{did} bureau : panneau Notes visible et rempli", notes_ok)
                capture_or_verify(pg, OUT_ARG, f"{did}-desktop-notes")
                captured.append(f"{did}-desktop-notes")
                pg.close()

                # --- Téléphone (390x844) ---
                mob = ctx.new_page()
                mob.set_viewport_size({"width": 390, "height": 844})
                mob.on("pageerror", lambda e, d_=did: errors.append(f"[{d_} mobile] {e}"))
                mob.on("console", lambda m, d_=did: m.type == "error" and errors.append(f"[{d_} mobile] {m.text}"))
                mob.goto(f"{base}/{d['folder']}/agenda.html")
                mob.wait_for_timeout(750)

                mgeom = mob.evaluate("""() => {
                    const tabs = document.querySelectorAll('#ucaMobileTabs .uca-mtab');
                    const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
                    return { tabCount: tabs.length, overflow };
                }""")
                check(f"{did} téléphone : 4 onglets + sans débordement", mgeom["tabCount"] == 4 and not mgeom["overflow"], str(mgeom))
                capture_or_verify(mob, OUT_ARG, f"{did}-mobile")
                captured.append(f"{did}-mobile")
                mob.close()

            ctx.close()

        if OUT_ARG is not None:
            write_gallery(OUT_ARG, captured)

    check("aucune erreur JavaScript sur les 6 designs", not errors, "; ".join(errors))
    ok_n = sum(1 for r in results if r)
    print(f"\n{ok_n}/{len(results)} vérifications OK")
    sys.exit(0 if ok_n == len(results) else 1)


if __name__ == "__main__":
    main()
