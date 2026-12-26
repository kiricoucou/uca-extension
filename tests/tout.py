"""Lance toutes les séries de tests, une par une, et résume. Aucune série en parallèle (elles partagent des ressources).

Usage : python -I -X utf8 tests/tout.py                 toutes les séries
        python -I -X utf8 tests/tout.py moodle grades   seulement celles-là
        python -I -X utf8 tests/tout.py --liste         montre ce qui serait lancé
Le journal complet de chaque série est écrit dans le dossier temporaire « uca-tests ».
"""
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

TESTS = Path(__file__).resolve().parent
ROOT = TESTS.parent
LOGS = Path(tempfile.gettempdir()) / "uca-tests"
# Pas des séries de vérification : outils partagés, générateurs, ou séries qui demandent un matériel / une construction à part.
HORS = {"tout", "ci", "harness", "fixtures", "precommit", "native_windows", "native_sessions", "native_installers", "native_langues", "moodle_selenium"}


def series():
    py = [f for f in sorted(TESTS.glob("*.py")) if f.stem not in HORS and not f.stem.startswith(("gen_", "build_", "sync_app"))
          and "check(" in f.read_text(encoding="utf-8")]
    return py + sorted(TESTS.glob("*.js"))


def main(args):
    wanted = [a for a in args if not a.startswith("-")]
    todo = [f for f in series() if not wanted or f.stem in wanted]
    if "--liste" in args:
        print("\n".join(f.name for f in todo))
        print(f"{len(todo)} série(s)")
        return 0
    LOGS.mkdir(exist_ok=True)
    bad = []
    for i, f in enumerate(todo, 1):
        cmd = ["node", str(f)] if f.suffix == ".js" else [sys.executable, "-I", "-X", "utf8", str(f)]
        start = time.time()
        try:
            run = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=900)
            out, code = run.stdout + run.stderr, run.returncode
        except subprocess.TimeoutExpired:
            out, code = "Délai de 15 minutes dépassé", 1
        (LOGS / (f.stem + ".log")).write_text(out, encoding="utf-8")
        fails = len(re.findall(r"^FAIL", out, re.M))
        ok = code == 0 and not fails
        if not ok:
            bad.append((f.name, fails))
        print(f"[{i}/{len(todo)}] {'OK    ' if ok else 'ÉCHEC '} {f.name} ({time.time() - start:.0f} s)" + (f" — {fails} échec(s)" if fails else ""), flush=True)
    print(f"\n{len(todo) - len(bad)}/{len(todo)} séries réussies. Journaux : {LOGS}")
    for name, fails in bad:
        print(f"  à voir : {name}" + (f" ({fails})" if fails else " (arrêt)"))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
