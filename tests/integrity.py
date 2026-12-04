"""Extension modifiée et pilote fermé :
- le numéro de version de manifest.json changé à la main ne trompe plus rien (la version réelle est celle du code) ;
- un fichier différent de la liste signée publiée (extension/integrity.json) verrouille l'extension ;
- la liste est signée : modifiée ou mal signée, elle est refusée ;
- un pilote de mise à jour fermé avant la fin déclenche la question « veux-tu vraiment mettre à jour ? » (oui : relancé, non : bloquée).

Usage : python -I -X utf8 tests/integrity.py   (extension/integrity.json doit être à jour : tests/gen_extension_page.py)
"""
import json
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import atexit  # noqa: E402
from harness import ROOT, launch  # noqa: E402

results = []
LIST = (ROOT / "extension" / "integrity.json").read_text(encoding="utf-8")
SIG = (ROOT / "extension" / "integrity.json.sig").read_text(encoding="ascii").strip()
HB = ROOT / "pilote-en-cours.json"


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail and not ok else ""))


def gate(page):
    return page.evaluate("() => { const g = document.getElementById('ucaUpdateGate'); if (!g) return null; return { title: document.getElementById('ucaGateTitle').textContent, why: document.getElementById('ucaGateWhy').textContent, apply: document.getElementById('ucaGateApply').textContent, versions: document.getElementById('ucaGateVersions').textContent }; }")


def main():
    # copie de développement : le marqueur signé exempterait le contrôle que ce test vérifie ; on le met de côté le temps du test
    marqueur = ROOT / "copie-dev.txt"
    cote = ROOT / "copie-dev.txt.test"
    if marqueur.exists():
        marqueur.replace(cote)
        atexit.register(lambda: cote.exists() and cote.replace(marqueur))
    version = json.loads(LIST)["version"]
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]
    check("integrity.json : même version que manifest.json (relancer tests/gen_extension_page.py sinon)", version == manifest, f"{version} / {manifest}")
    src = (ROOT / "core" / "integrity.js").read_text(encoding="utf-8")
    import re
    check("core/integrity.js : BUILD égale à la version de manifest.json", re.search(r'const BUILD = "([\d.]+)"', src).group(1) == manifest)
    HB.unlink(missing_ok=True)
    with sync_playwright() as p:
        ctx, sw, base = launch(p, viewport={"width": 1100, "height": 800})
        try:
            time.sleep(1.5)
            sw.evaluate("() => chrome.storage.local.remove('uca_dev')")   # ici le contrôle doit vraiment s'appliquer
            sw.evaluate("""([list, sig]) => {
              globalThis.__realFetch = globalThis.__realFetch || globalThis.fetch;
              globalThis.__serve = true;
              globalThis.fetch = (u, o) => {
                u = String(u);
                if (globalThis.__serve && u.includes('extension/integrity.json.sig')) return Promise.resolve(new Response(sig, { status: 200 }));
                if (globalThis.__serve && u.includes('extension/integrity.json')) return Promise.resolve(new Response(list, { status: 200 }));
                if (u.includes('raw.githubusercontent.com')) return Promise.resolve(new Response(JSON.stringify({ version: globalThis.__remote || chrome.runtime.getManifest().version }), { status: 200 }));
                if (globalThis.__tamper && u.includes(globalThis.__tamper)) return Promise.resolve(new Response('// modifié à la main', { status: 200 }));
                return globalThis.__realFetch(u, o);
              };
              chrome.tabs.create = async () => ({});
            }""", [LIST, SIG])

            # --- signature de la liste
            ok = sw.evaluate("async ([list, sig]) => UCA_INTEGRITY.verify(new TextEncoder().encode(list), sig)", [LIST, SIG])
            bad = sw.evaluate("async ([list, sig]) => UCA_INTEGRITY.verify(new TextEncoder().encode(list.replace('\"version\"', '\"versiom\"')), sig)", [LIST, SIG])
            check("liste signée : acceptée telle quelle, refusée dès qu'un caractère change", ok is True and bad is False, f"{ok} {bad}")

            # --- extension intacte
            res = sw.evaluate("async () => UCA_INTEGRITY.run({ network: true, full: true })")
            check("extension intacte : contrôle complet sans écart (tous les fichiers ont l'empreinte publiée)", res["checked"] and not res["tampered"] and not res["files"], str(res)[:300])

            # --- manifest.json : numéro de version changé à la main
            res = sw.evaluate("""async () => {
              const real = chrome.runtime.getManifest;
              chrome.runtime.getManifest = () => Object.assign({}, real.call(chrome.runtime), { version: '99.0.0' });
              const r = await UCA_INTEGRITY.run({ network: true });
              const eff = UCA_INTEGRITY.effectiveVersion();
              chrome.runtime.getManifest = real;
              return { r, eff, build: UCA_INTEGRITY.BUILD };
            }""")
            check("version du manifeste changée à la main : détectée, et la version retenue reste celle du code", res["r"]["tampered"] and "manifest.json" in " ".join(res["r"]["reasons"]) and res["eff"] == res["build"], str(res)[:300])
            res = sw.evaluate("""async () => {
              const real = chrome.runtime.getManifest;
              chrome.runtime.getManifest = () => Object.assign({}, real.call(chrome.runtime), { version: '0.0.1' });
              const eff = UCA_INTEGRITY.effectiveVersion();
              chrome.runtime.getManifest = real;
              return eff;
            }""")
            check("version du manifeste ABAISSÉE : la plus ancienne des deux compte", res == "0.0.1", res)

            # --- fichier modifié (même version annoncée)
            sw.evaluate("() => { globalThis.__tamper = 'core/updategate.js'; }")
            res = sw.evaluate("async () => UCA_INTEGRITY.run({ network: true })")
            check("fichier modifié (core/updategate.js) : repéré par le contrôle rapide", res["tampered"] and "core/updategate.js" in res["files"], str(res)[:300])
            locked = sw.evaluate("async () => { await refreshUpdateLock(); return updateLocked; }")
            check("service worker : plus aucune synchro tant que l'extension est modifiée", locked is True, str(locked))
            sw.evaluate("() => { globalThis.__tamper = null; }")
            res = sw.evaluate("async () => UCA_INTEGRITY.run({ network: true, full: true })")
            check("fichier remis comme avant : plus d'écart", not res["tampered"], str(res)[:300])
            sw.evaluate("async () => { await refreshUpdateLock(); }")

            # --- hors ligne : un constat n'est pas effacé, une première vérification impossible ne bloque pas
            sw.evaluate("() => { globalThis.__serve = false; globalThis.__tamper = 'core/updategate.js'; }")
            r1 = sw.evaluate("async () => UCA_INTEGRITY.run({ network: false })")
            check("liste gardée : le contrôle fonctionne sans réseau", r1["tampered"] and "core/updategate.js" in r1["files"], str(r1)[:300])
            sw.evaluate("() => { globalThis.__tamper = null; globalThis.__serve = true; }")
            sw.evaluate("async () => UCA_INTEGRITY.run({ network: true, full: true })")

            # --- verrouillage dans les pages
            page = ctx.new_page(); errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{base}/settings.html"); page.wait_for_timeout(1500)
            check("extension saine : pas de fenêtre de verrouillage", gate(page) is None, str(gate(page)))
            sw.evaluate("() => chrome.storage.local.set({ uca_integrity: { at: Date.now(), tampered: true, build: '1.0.0', files: ['core/agenda.js'], reasons: ['1 fichier(s) ne correspondent pas à la version publiée : core/agenda.js.'] } })")
            page.wait_for_timeout(1000)
            g = gate(page)
            check("extension modifiée : fenêtre « Extension modifiée », cause affichée, bouton de réinstallation", g and "modifiée" in g["title"] and "core/agenda.js" in g["why"] and "Réinstaller" in g["apply"], str(g))
            page.screenshot(path=str(ROOT.parent / ".temp" / "gate-modifiee.png"))
            page.keyboard.press("Escape"); page.evaluate("() => document.getElementById('ucaUpdateGate').remove()"); page.wait_for_timeout(500)
            check("modifiée : supprimer la fenêtre du DOM ne sert à rien, elle revient", gate(page) is not None)
            page.close()
            sw.evaluate("async () => UCA_INTEGRITY.run({ network: true, full: true })")
            page = ctx.new_page(); page.goto(f"{base}/settings.html"); page.wait_for_timeout(1200)
            check("réparée (nouveau contrôle sans écart) : la fenêtre disparaît", gate(page) is None)
            page.close()

            # --- même chose avec un manifest.json « truqué » vu depuis la page
            page = ctx.new_page()
            page.add_init_script("(() => { const real = chrome.runtime.getManifest.bind(chrome.runtime); chrome.runtime.getManifest = () => Object.assign({}, real(), { version: '99.0.0' }); })()")
            page.goto(f"{base}/settings.html"); page.wait_for_timeout(1500)
            g = gate(page)
            check("page : manifeste truqué (99.0.0) : verrouillée, version du code affichée", g and "modifiée" in g["title"] and "99.0.0" in g["versions"] and manifest in g["versions"], str(g))
            page.close()

            # --- pilote fermé : la question
            sw.evaluate("async () => { globalThis.__remote = '99.0.0'; await checkForUpdate(); }")
            time.sleep(1)
            page = ctx.new_page()
            page.add_init_script("window.__links = []; HTMLAnchorElement.prototype.click = function () { window.__links.push(this.href); };")
            sw.evaluate("() => chrome.storage.local.set({ uca_pilot_ok: true })")
            page.goto(f"{base}/settings.html"); page.wait_for_timeout(1200)
            g = gate(page)
            check("périmée : fenêtre « Mise à jour obligatoire »", g and g["title"] == "Mise à jour obligatoire", str(g))
            page.click("#ucaGateApply"); page.wait_for_timeout(2500)
            links = page.evaluate("() => window.__links")
            check("clic : le pilote est lancé par son lien (uca-maj:)", any(l.startswith("uca-maj:") for l in links), str(links))
            run = sw.evaluate("() => chrome.storage.local.get('uca_pilot_run')")
            check("le lancement est mémorisé (pour reprendre la surveillance si la page est rouverte)", bool(run.get("uca_pilot_run")), str(run))
            check("pas de question tant que le pilote est récent", page.locator("#ucaPilotAsk").count() == 0)

            # le pilote bat, puis sa fenêtre est fermée : « interrompu »
            HB.write_text(json.dumps({"state": "interrompu", "t": int(time.time() * 1000), "pilot": "2.6", "pid": 1}), encoding="utf-8")
            page.wait_for_timeout(4500)
            ask = page.locator("#ucaPilotAsk")
            check("pilote fermé avant la fin : la question « Veux-tu vraiment mettre à jour ? » s'affiche", ask.count() == 1 and "vraiment" in ask.inner_text() and "fermé" in ask.inner_text(), ask.inner_text() if ask.count() else "absente")
            page.screenshot(path=str(ROOT.parent / ".temp" / "gate-pilote-ferme.png"))
            page.click("#ucaPilotAskNo"); page.wait_for_timeout(500)
            check("Non : plus de question, l'extension reste verrouillée, rien n'est relancé", page.locator("#ucaPilotAsk").count() == 0 and gate(page) is not None and len(page.evaluate("() => window.__links")) == len(links), str(page.evaluate("() => window.__links")))
            said = page.inner_text("#ucaGateStatus")
            check("Non : le message dit qu'elle reste verrouillée", "verrouillée" in said, said)

            # un battement trop vieux (fenêtre fermée sans veilleur) donne la même question ; Oui relance
            page.evaluate("() => { window.__links.length = 0; }")
            page.click("#ucaGateApply"); page.wait_for_timeout(2500)
            HB.write_text(json.dumps({"state": "running", "t": int(time.time() * 1000) - 60000, "pilot": "2.6", "pid": 1}), encoding="utf-8")
            page.wait_for_timeout(4500)
            check("battement vieux de 60 s : même question", page.locator("#ucaPilotAsk").count() == 1)
            page.evaluate("() => { window.__links.length = 0; }")
            HB.write_text(json.dumps({"state": "running", "t": int(time.time() * 1000), "pilot": "2.6", "pid": 1}), encoding="utf-8")
            page.click("#ucaPilotAskYes"); page.wait_for_timeout(1200)
            check("Oui : le pilote est relancé tout de suite", any(l.startswith("uca-maj:") for l in page.evaluate("() => window.__links")), str(page.evaluate("() => window.__links")))
            check("Oui : la question disparaît", page.locator("#ucaPilotAsk").count() == 0)

            # pilote terminé : rechargement de l'extension (même numéro de version : réinstallation)
            HB.write_text(json.dumps({"state": "termine", "t": int(time.time() * 1000), "pilot": "2.6", "pid": 1}), encoding="utf-8")
            page.evaluate("() => { window.__reloads = 0; chrome.runtime.reload = () => { window.__reloads++; }; }")
            page.wait_for_timeout(5000)
            check("pilote terminé : l'extension se recharge toute seule", page.evaluate("() => window.__reloads") >= 1, str(page.evaluate("() => window.__reloads")))
            check("aucune erreur JavaScript", not errors, "; ".join(errors)[:200])
        finally:
            HB.unlink(missing_ok=True)
            ctx.close()
    ok = sum(results)
    print(f"\n{ok}/{len(results)} vérifications OK")
    sys.exit(0 if ok == len(results) else 1)


main()
