"""Cookies partitionnés (attribut Partitioned) : copiés, effacés et remis comme les autres au changement de session, et effacés
à la déconnexion. Sans partitionKey, Chrome ne les renvoie pas : ils passeraient d'une session à l'autre.
Usage : python -I -X utf8 tests/cookies_partitionnes.py
"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from harness import granted_copy, launch  # noqa: E402

results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


PUT = """async (who) => {
  const key = { topLevelSite: 'https://uca.fr' };
  await chrome.cookies.set({ url: 'https://ent.uca.fr/', name: 'TGC', value: who, path: '/', secure: true });
  await chrome.cookies.set({ url: 'https://ent.uca.fr/', name: 'PART', value: who, path: '/', secure: true, partitionKey: key });
  await chrome.cookies.set({ url: 'https://moodle2026.uca.fr/', name: 'MPART', value: who, path: '/', secure: true, partitionKey: key });
}"""
LIST = """async () => (await chrome.cookies.getAll({ domain: 'uca.fr', partitionKey: {} })).map((c) => c.name + '=' + c.value + (c.partitionKey ? '[P]' : '')).sort()"""


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, ext=granted_copy())
        try:
            sw.evaluate(PUT, "moi")
            now = sw.evaluate(LIST)
            check("départ : cookies simples et partitionnés présents", now == ["MPART=moi[P]", "PART=moi[P]", "TGC=moi"], now)
            r = sw.evaluate("() => switchCookies('session_ami')")
            check("changement vers l'ami accepté", r.get("ok"), r)
            now = sw.evaluate(LIST)
            check("ami : aucun cookie du compte principal, partitionnés compris", now == [], now)
            sw.evaluate(PUT, "ami")
            r = sw.evaluate("() => switchCookies('session_main')")
            check("retour au compte principal accepté", r.get("ok"), r)
            now = sw.evaluate(LIST)
            check("principal : ses cookies, partitionnés compris, sont revenus, rien de l'ami", now == ["MPART=moi[P]", "PART=moi[P]", "TGC=moi"], now)
            sw.evaluate("() => switchCookies('session_ami')")
            now = sw.evaluate(LIST)
            check("ami : ses cookies, partitionnés compris, sont revenus, rien du principal", now == ["MPART=ami[P]", "PART=ami[P]", "TGC=ami"], now)
            for i in range(5):
                sw.evaluate("() => switchCookies('session_main')"); sw.evaluate("() => switchCookies('session_ami')")
            now = sw.evaluate(LIST)
            check("après 5 allers-retours : aucune perte ni mélange", now == ["MPART=ami[P]", "PART=ami[P]", "TGC=ami"], now)
            sw.evaluate("() => doLogout()")
            now = sw.evaluate(LIST)
            check("déconnexion : plus aucun cookie, partitionnés compris", now == [], now)
        finally:
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    main()
