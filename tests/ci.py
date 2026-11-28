"""Lance un test dans la vérification automatique de GitHub : même sortie, et chaque échec devient une annotation
visible sur la page du contrôle (les journaux complets demandent une connexion). Les tests n'utilisent que des données
inventées. Usage : python -I -X utf8 tests/ci.py python -I -X utf8 tests/moodle.py
"""
import collections
import os
import subprocess
import sys


def escape(text):
    return text.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def main(command):
    name = os.path.basename(command[-1])
    env = dict(os.environ, PYTHONUNBUFFERED="1")
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env,
                               text=True, encoding="utf-8", errors="replace")
    failures, tail = [], collections.deque(maxlen=15)
    for line in process.stdout:
        sys.stdout.write(line)
        tail.append(line.rstrip())
        if line.startswith("FAIL"):
            failures.append(line.rstrip())
    code = process.wait()
    if code and os.environ.get("GITHUB_ACTIONS"):
        # GitHub n'affiche que dix annotations par étape : les échecs sont regroupés dans une seule.
        report = "\n".join(failures[:40]) if failures else "\n".join(tail)
        print(f"::error title={name} : {len(failures)} échec(s)::{escape(report[:3500])}", flush=True)
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
