"""Pilotes : une mise à jour qui échoue en route remet l'ancienne version, et manifest.json passe en dernier.

Les essais partent des sources (tests/maj-extension.*.src) et d'un paquet publié signé (dossier extension/) servi en local :
aucun accès au réseau, aucun navigateur, aucun dossier réel touché.

Usage : python -I -X utf8 tests/pilote_retour.py
"""
import functools
import http.server
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PKG = ROOT / "extension" / "uca-extension-chrome.zip"
BLOCKED = "core/updategate.js"     # un dossier à la place de ce fichier : la copie ne peut pas réussir
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {detail}"))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def old_folder(path, blocked=False):
    path.mkdir()
    with zipfile.ZipFile(PKG) as z:
        m = json.loads(z.read("manifest.json"))
    m["version"] = "1.0.0"
    (path / "manifest.json").write_text(json.dumps(m), encoding="utf-8")
    (path / "background.js").write_text("// ancien", encoding="utf-8")
    (path / "perso.txt").write_text("à garder", encoding="utf-8")
    if blocked:
        (path / BLOCKED).mkdir(parents=True)
    return path


def state(path):
    return (json.loads((path / "manifest.json").read_text(encoding="utf-8"))["version"],
            (path / "background.js").read_text(encoding="utf-8", errors="replace")[:9],
            (path / "settings.html").exists(), (path / "perso.txt").exists())


def same_as_package(path):
    with zipfile.ZipFile(PKG) as z:
        bad = [n for n in z.namelist() if not n.endswith("/") and not n.startswith("maj-extension")
               and (not (path / n).is_file() or (path / n).read_bytes() != z.read(n))]
    return bad


def scenario(label, run, tmp):
    ok = old_folder(tmp / "ok")
    r = run(ok)
    check(f"{label} : mise à jour normale, tous les fichiers identiques au paquet signé", r.returncode == 0 and not same_as_package(ok) and not (ok / "manifest.json.nouveau").exists(),
          f"rc={r.returncode} {same_as_package(ok)[:3]} {r.stdout[-600:]}")
    broken = old_folder(tmp / "panne", blocked=True)
    r = run(broken)
    check(f"{label} : panne en route : code d'erreur et message « ancienne version remise »", r.returncode != 0 and "ancienne version" in r.stdout, f"rc={r.returncode} {r.stdout[-600:]}")
    check(f"{label} : panne en route : numéro, code d'origine et fichier perso intacts, fichiers ajoutés retirés",
          state(broken) == ("1.0.0", "// ancien", False, True), str(state(broken)))
    # fichier modifié de même taille et de même date : la réinstallation forcée doit l'écraser
    target = ok / "background.js"
    stat = target.stat()
    target.write_bytes(b"X" * stat.st_size)
    os.utime(target, (stat.st_atime, stat.st_mtime))
    r = run(ok, True)
    check(f"{label} : réinstallation forcée : un fichier trafiqué (même taille, même date) est bien remplacé", r.returncode == 0 and not same_as_package(ok), f"rc={r.returncode} {same_as_package(ok)[:3]} {r.stdout[-900:]}")


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "extension")))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}/"
    tmp = Path(tempfile.mkdtemp(prefix="uca-retour-"))
    try:
        if os.name == "nt":
            src = (ROOT / "tests" / "maj-extension.bat.src").read_text(encoding="utf-8")
            src = src.replace("https://kiricoucou.github.io/uca-extension/extension/uca-extension", base + "uca-extension")
            work = tmp / "win"; work.mkdir()
            bat = work / "essai.bat"
            bat.write_bytes(("\r\n".join(src.splitlines()) + "\r\n").encode("utf-8"))
            env = dict(os.environ, MYUCA_NOPAUSE="1", MYUCA_NOINSTALL="1", MYUCA_NOLAUNCH="1", LOCALAPPDATA=str(work / "appdata"),
                       APPDATA=str(work / "roaming"), MYUCA_PILOT_URL=base + "maj-extension.bat")
            scenario("Windows", lambda d, force=False: subprocess.run(["cmd", "/c", str(bat), *(["/force"] if force else []), str(d)], env=env, capture_output=True,
                     stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", timeout=300), work)
        bash = shutil.which("bash") if os.name != "nt" else r"C:\Program Files\Git\bin\bash.exe"
        if bash and Path(bash).exists():
            work = tmp / "sh"; work.mkdir()
            sh = work / "essai.sh"
            sh.write_bytes((ROOT / "tests" / "maj-extension.sh.src").read_bytes().replace(b"\r", b""))
            home = work / "home"; home.mkdir()
            env = dict(os.environ, UCA_NOINSTALL="1", UCA_YES="1", HOME=home.as_posix(), UCA_URL_CHROME=PKG.as_uri(),
                       UCA_PILOT_URL=(ROOT / "extension" / "maj-extension.sh").as_uri())
            scenario("Linux / macOS", lambda d, force=False: subprocess.run([bash, sh.as_posix(), *(["--force"] if force else []), d.as_posix()], env=env, capture_output=True,
                     stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", timeout=300), work)

        # mise à jour faite par l'extension (core/selfupdate.js) : dossier simulé en mémoire, écriture qui échoue au 2e fichier
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("manifest.json", json.dumps({"name": "UCA", "version": "2.0.0"}))
            z.writestr("a.js", "neuf")
            z.writestr("core/b.js", "neuf")
            z.writestr("c.js", "neuf")
        (tmp / "p.zip").write_bytes(buf.getvalue())
        js = r"""
const fs = require("fs");
const S = require(process.argv[1]).UCA_SELFUPDATE;   // en Node, « this » est le module
const enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b);
function dir(node, failOn) {
  return {
    async getDirectoryHandle(n, o) { if (!(n in node)) { if (!o || !o.create) throw new Error("absent"); node[n] = {}; } return dir(node[n], failOn); },
    async getFileHandle(n, o) {
      if (!(n in node) && !(o && o.create)) throw new Error("absent");
      return { async getFile() { const v = node[n]; return { async arrayBuffer() { return v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength); }, async text() { return dec(v); } }; },
        async createWritable() { if (n === failOn && !node.__failed) { node.__failed = true; throw new Error("disque plein"); } return { async write(d) { node[n] = new Uint8Array(d); }, async close() {} }; } };
    },
    async removeEntry(n) { delete node[n]; },
  };
}
(async () => {
  const raw = fs.readFileSync(process.argv[2]), zip = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const make = () => ({ "manifest.json": enc(JSON.stringify({ name: "UCA", version: "1.0.0" })), "a.js": enc("ancien") });
  const view = (n) => ({ version: JSON.parse(dec(n["manifest.json"])).version, a: dec(n["a.js"]), b: !!(n.core && n.core["b.js"]), c: "c.js" in n });
  const bad = make(); let msg = "";
  try { await S.applyZip(dir(bad, "c.js"), zip); } catch (e) { msg = e.message; }
  const good = make(); await S.applyZip(dir(good), zip);
  console.log(JSON.stringify({ msg, bad: view(bad), good: view(good) }));
})();
"""
        r = subprocess.run(["node", "-e", js, str(ROOT / "core" / "selfupdate.js"), str(tmp / "p.zip")], capture_output=True, text=True, encoding="utf-8", timeout=60)
        out = json.loads(r.stdout or "{}") if r.returncode == 0 else {}
        check("extension : écriture en échec : ancienne version remise, fichiers ajoutés retirés",
              out.get("bad") == {"version": "1.0.0", "a": "ancien", "b": False, "c": False} and "remise en place" in out.get("msg", ""), r.stdout + r.stderr)
        check("extension : écriture normale inchangée", out.get("good") == {"version": "2.0.0", "a": "neuf", "b": True, "c": True}, r.stdout + r.stderr)
    finally:
        server.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{sum(results)}/{len(results)} vérifications OK")
    sys.exit(0 if all(results) else 1)


main()
