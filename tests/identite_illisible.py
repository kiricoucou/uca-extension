"""Compte Odin illisible : accepté seulement tant qu'aucun compte n'est retenu comme propriétaire (même règle que l'app et le bureau).
Usage : python -I -X utf8 tests/identite_illisible.py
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


def main():
    with sync_playwright() as p:
        ctx, sw, base = launch(p, ext=granted_copy())
        try:
            def refusal(state, ident=None):
                return sw.evaluate("async ([s, id]) => { await chrome.storage.local.clear(); await chrome.storage.local.set(s); return accountRefusal(id); }", [state, ident])
            moi = {"session_main|p1": "moi@etu.uca.fr"}
            r = refusal({}); check("aucun compte retenu : identité illisible acceptée", r is None, r)
            r = refusal({"uca_session_owners": moi}); check("compte déjà retenu, sans ami : identité illisible refusée", r and "Impossible de vérifier" in r, r)
            r = refusal({"uca_session_owners": moi}, "moi@etu.uca.fr"); check("bon compte lu : accepté", r is None, r)
            r = refusal({"uca_sessions": [{"id": "session_main"}, {"id": "session_ami"}]}); check("avec un ami : identité illisible refusée", r and "Impossible" in r, r)
        finally:
            ctx.close()
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
