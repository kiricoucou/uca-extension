"""Banc d'essai Firefox : lance un vrai Firefox (profil neuf) et y installe une COPIE DE TEST du paquet de dist/firefox (jamais publiée),
par le protocole WebDriver BiDi (aucun pilote à télécharger). La copie contient un relais (test-hook.js) : l'extension se connecte à
ce test par WebSocket local et exécute les appels demandés (fonctions de background.js ou API browser.*). Les faux serveurs uca.fr
répondent par l'interception réseau BiDi : aucune requête ne sort vers les vrais serveurs.
Usage : with firefox(handler=...) as ff: ff.fn("switchCookies", "session_x") ; ff.api("cookies.getAll", {...})
"""
import asyncio
import contextlib
import json
import shutil
import socket
import subprocess
import tempfile
import threading
from pathlib import Path

import websockets

FIREFOX = r"C:\Program Files\Mozilla Firefox\firefox.exe"
ROOT = Path(__file__).resolve().parent.parent

HOOK = """(function () {
  const ws = new WebSocket("ws://127.0.0.1:%PORT%");
  const walk = (root, path) => { const parts = path.split("."); const name = parts.pop(); return [parts.reduce((o, k) => o[k], root), name]; };
  ws.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    try {
      const [owner, name] = walk(m.api ? browser : globalThis, m.fn);
      const res = await owner[name](...(m.args || []));
      ws.send(JSON.stringify({ id: m.id, ok: true, res: res === undefined ? null : res }));
    } catch (err) { ws.send(JSON.stringify({ id: m.id, ok: false, error: String((err && err.message) || err) })); }
  };
  ws.onopen = () => ws.send(JSON.stringify({ hello: true }));
})();
"""


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


def test_package(hook_port, containers=True):
    """Copie de dist/firefox + relais de test ; l'originale n'est pas touchée."""
    src = ROOT / "dist" / "firefox"
    dst = Path(tempfile.mkdtemp()) / "ext"
    shutil.copytree(src, dst)
    (dst / "test-hook.js").write_text(HOOK.replace("%PORT%", str(hook_port)), encoding="utf-8")
    m = json.loads((dst / "manifest.json").read_text(encoding="utf-8"))
    m["background"]["scripts"].append("test-hook.js")
    if not containers:   # comme Firefox pour Android : pas d'API de conteneurs, l'extension retombe sur l'échange de cookies
        m["permissions"] = [x for x in m.get("permissions", []) if x != "contextualIdentities"]
    for h in ("https://*.uca.fr/*",):
        if h not in m.get("host_permissions", []):
            m.setdefault("host_permissions", []).append(h)
    (dst / "manifest.json").write_text(json.dumps(m, ensure_ascii=False, indent=2), encoding="utf-8")
    return dst


class Firefox:
    def __init__(self, profile=None, handler=None, prefs=None, containers=True):
        self.containers = containers
        self.profile = profile or tempfile.mkdtemp()
        self.extra_prefs = prefs or {}
        self.handler = handler            # (method, url, cookies: dict) -> (status, [(clé, valeur)], corps) ou None
        self.port, self.hook_port = free_port(), free_port()
        self.proc = None
        self.log = []
        self._n = 0
        self._h = 0
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self.loop.run_forever, daemon=True)
        self.thread.start()
        self.hook = None
        self.hook_pending = {}

    def start(self):
        prefs = {"remote.active-protocols": 1, "xpinstall.signatures.required": False, "privacy.userContext.enabled": True,
                 "datareporting.policy.dataSubmissionEnabled": False, "browser.shell.checkDefaultBrowser": False, "app.update.enabled": False,
                 "extensions.webextensions.remote": True}
        prefs.update(self.extra_prefs)
        with open(Path(self.profile) / "user.js", "w", encoding="utf-8") as f:
            for k, v in prefs.items():
                f.write(f'user_pref("{k}", {json.dumps(v)});\n')
        self.package = test_package(self.hook_port, self.containers)
        self.run(self._serve_hook())
        self.proc = subprocess.Popen([FIREFOX, "-headless", "-profile", self.profile, f"--remote-debugging-port={self.port}", "-no-remote"],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.run(self._connect(), 120)

    def stop(self):
        try:
            self.run(self.ws.close(), 5)
        except Exception:
            pass
        if self.proc:
            self.proc.terminate()
            try:
                self.proc.wait(10)
            except Exception:
                self.proc.kill()
        self.loop.call_soon_threadsafe(self.loop.stop)
        shutil.rmtree(self.package.parent, ignore_errors=True)

    def run(self, coro, timeout=60):
        return asyncio.run_coroutine_threadsafe(coro, self.loop).result(timeout)

    # -- relais de l'extension
    async def _serve_hook(self):
        self.hook_ready = asyncio.Event()

        async def on_client(ws):
            self.hook = ws
            async for raw in ws:
                m = json.loads(raw)
                if m.get("hello"):
                    self.hook_ready.set()
                elif m.get("id") in self.hook_pending:
                    self.hook_pending.pop(m["id"]).set_result(m)
        self.hook_server = await websockets.serve(on_client, "127.0.0.1", self.hook_port, max_size=None)

    async def _hook_call(self, api, fn, args, timeout):
        await asyncio.wait_for(self.hook_ready.wait(), 60)
        self._h += 1
        i = self._h
        fut = self.loop.create_future()
        self.hook_pending[i] = fut
        await self.hook.send(json.dumps({"id": i, "api": api, "fn": fn, "args": list(args)}))
        m = await asyncio.wait_for(fut, timeout)
        if not m["ok"]:
            raise RuntimeError(f"{fn} : {m['error']}")
        return m["res"]

    def fn(self, name, *args, timeout=60):
        """Fonction globale de background.js."""
        return self.run(self._hook_call(False, name, args, timeout), timeout + 5)

    def api(self, name, *args, timeout=60):
        """API de l'extension, ex. api('cookies.getAll', {...}) = browser.cookies.getAll({...})."""
        return self.run(self._hook_call(True, name, args, timeout), timeout + 5)

    def call(self, method, params, timeout=60):
        """Commande WebDriver BiDi (pages web ordinaires : lecture du DOM d'un onglet)."""
        return self.run(self._call(method, params, timeout), timeout + 5)

    # -- BiDi : faux serveurs
    async def _connect(self):
        for _ in range(120):
            try:
                socket.create_connection(("127.0.0.1", self.port), timeout=1).close(); break
            except OSError:
                await asyncio.sleep(0.5)
        await asyncio.sleep(2)
        self.ws = await websockets.connect(f"ws://127.0.0.1:{self.port}/session", max_size=None)
        self.pending = {}
        asyncio.ensure_future(self._reader())
        await self._call("session.new", {"capabilities": {}})
        await self._call("session.subscribe", {"events": ["network.beforeRequestSent"]})
        await self._call("network.addIntercept", {"phases": ["beforeRequestSent"]})
        await self._call("webExtension.install", {"extensionData": {"type": "path", "path": str(self.package)}})
        await asyncio.wait_for(self.hook_ready.wait(), 60)

    async def _reader(self):
        async for raw in self.ws:
            m = json.loads(raw)
            if m.get("type") == "event":
                if m["method"] == "network.beforeRequestSent" and m["params"].get("isBlocked"):
                    asyncio.ensure_future(self._answer(m["params"]))
            elif m.get("id") in self.pending:
                self.pending.pop(m["id"]).set_result(m)

    async def _answer(self, p):
        try:
            await self._answer_inner(p)
        except Exception:
            pass   # requête déjà traitée ou fermée

    async def _answer_inner(self, p):
        req = p["request"]
        url = req["url"]
        if url.startswith(("moz-extension:", "about:", "data:", "http://127.0.0.1", "http://localhost")):
            return await self._call("network.continueRequest", {"request": req["request"]})
        cookies = {c["name"]: c["value"]["value"] for c in req.get("cookies", [])}
        self.log.append((req["method"], url, cookies))
        out = self.handler(req["method"], url, cookies) if self.handler else None
        if out is None:   # jamais de requête réelle vers un site
            out = (200, [("Content-Type", "text/html; charset=utf-8")], "<!doctype html><title>x</title>")
        status, headers, body = out
        hdrs = [{"name": k, "value": {"type": "string", "value": v}} for k, v in headers]
        await self._call("network.provideResponse", {"request": req["request"], "statusCode": status, "reasonPhrase": "OK",
                                                     "headers": hdrs, "body": {"type": "string", "value": body}})

    async def _call(self, method, params, timeout=60):
        self._n += 1
        i = self._n
        fut = self.loop.create_future()
        self.pending[i] = fut
        await self.ws.send(json.dumps({"id": i, "method": method, "params": params}))
        m = await asyncio.wait_for(fut, timeout)
        if m.get("type") == "error":
            raise RuntimeError(f"{method}: {m.get('error')} {m.get('message')}")
        return m["result"]


@contextlib.contextmanager
def firefox(**kw):
    ff = Firefox(**kw)
    ff.start()
    try:
        yield ff
    finally:
        ff.stop()
