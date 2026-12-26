"""Lancement de Chromium avec l'extension chargée (Playwright)."""
import json
import os
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


# Jamais de contact avec les vrais serveurs depuis un test (les sondes de statut de settings.html les visent).
NO_REAL_SERVERS = "--host-resolver-rules=" + ",".join(f"MAP {h} ~NOTFOUND" for h in ("ent.uca.fr", "odin.iut.uca.fr", "moodle.uca.fr", "mail.uca.fr"))


def designs():
    return json.loads((ROOT / "designs" / "designs.json").read_text(encoding="utf-8"))


def granted_copy():
    """Copie de l'extension où « *.uca.fr » est déjà accordé (en vrai : demande à l'utilisateur, impossible à cliquer en test)."""
    import json
    import shutil
    out = Path(tempfile.mkdtemp()) / "ext"
    shutil.copytree(ROOT, out, ignore=shutil.ignore_patterns(".git", "app", "application-native", "dist", "tests", "extension", "telecharger", "*.apk", "*.zip"))
    shutil.copytree(ROOT / "app", out / "app", ignore=shutil.ignore_patterns("webview-app", "*.apk"))
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    manifest["host_permissions"] += manifest.pop("optional_host_permissions", [])
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return out


BROWSERS = {"brave": r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"}


def launch(p, ext=None, profile=None, **kw):
    """ext : dossier de l'extension à charger (par défaut le dépôt ; tests/store.py y met le paquet des magasins).
    profile : dossier du profil du navigateur (par défaut un dossier neuf) ; le réutiliser simule une fermeture puis une réouverture."""
    ext = ext or ROOT
    # UCA_BROWSER=brave : le vrai navigateur installé au lieu du Chromium de Playwright. (Chrome officiel 137+ refuse de charger une extension
    # non empaquetée en ligne de commande : il n'est pas testable ainsi ; son moteur est celui du Chromium de test.)
    exe = BROWSERS.get(os.environ.get("UCA_BROWSER", ""))
    if exe:
        kw.setdefault("executable_path", exe)
    kw.setdefault("locale", "fr-FR")   # la langue de l'application suit celle de l'appareil (core/lang.js) : les tests lisent le français
    ctx = p.chromium.launch_persistent_context(
        profile or tempfile.mkdtemp(), headless=False,
        args=["--headless=new", "--lang=fr-FR", NO_REAL_SERVERS, f"--disable-extensions-except={ext}", f"--load-extension={ext}",
              "--disable-features=DisableLoadExtensionCommandLineSwitch"], **kw)
    # Copie bêta locale (version_name) sans marqueur « copie-dev.txt » : les pages le cherchent et Chromium écrit une erreur
    # dans la console, comptée à tort par les tests. On répond « absent » sans lecture, seulement dans les tests.
    if not (Path(ext) / "copie-dev.txt").exists():
        ctx.add_init_script("""(() => { const real = window.fetch; window.fetch = (u, o) => String(u).includes("/copie-dev.txt")
            ? Promise.resolve(new Response("", { status: 404 })) : real(u, o); })();""")
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    # uca_dev : copie de développement, le contrôle d'intégrité (core/integrity.js) ne la verrouille pas (les fichiers du dépôt diffèrent de la version publiée).
    # Le pont (content-bridge.js) est inerte hors site officiel sans ce drapeau (sécurité) : les tests tournent sur 127.0.0.1.
    sw.evaluate("() => chrome.storage.local.set({ uca_dev_bridge: true, uca_dev: true, uca_usage: { v: 'both', at: 1 } })")   # la question « Odin / Moodle ? » de la première connexion ne gêne pas les tests (voir tests/usage_question.py)
    return ctx, sw, "chrome-extension://" + sw.url.split("/")[2]
