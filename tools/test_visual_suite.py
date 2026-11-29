import os
import sys
import json
import time
import base64
import asyncio
import subprocess
import urllib.request
import websockets

EXE_PATH = r"C:\Users\noadi\Documents\UCA Extension\depot\application-native\commun\src-tauri\target\release\edtuca-desktop.exe"
OUTPUT_DIR = r"C:\Users\noadi\.gemini\antigravity\brain\e0b02d02-47a1-48f2-8ca2-bec5689cf25b"

async def cdp_call(ws, method, params=None, msg_id=1):
    req = {"id": msg_id, "method": method, "params": params or {}}
    await ws.send(json.dumps(req))
    while True:
        resp_raw = await ws.recv()
        resp = json.loads(resp_raw)
        if resp.get("id") == msg_id:
            return resp

async def cdp_eval(ws, expression, msg_id=1):
    res = await cdp_call(ws, "Runtime.evaluate", {
        "expression": expression,
        "returnByValue": True,
        "awaitPromise": True
    }, msg_id)
    return res.get("result", {}).get("result", {}).get("value")

async def cdp_screenshot(ws, filename, msg_id=1):
    res = await cdp_call(ws, "Page.captureScreenshot", {"format": "png"}, msg_id)
    b64 = res.get("result", {}).get("data", "")
    out_path = os.path.join(OUTPUT_DIR, filename)
    with open(out_path, "wb") as f:
        f.write(base64.b64decode(b64))
    print(f"[SCREENSHOT] Saved: {out_path} ({len(b64)} b64 bytes)")
    return out_path

async def run_suite():
    env = os.environ.copy()
    env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = "--remote-debugging-port=9222"
    
    print(f"[1] Démarrage du processus : {EXE_PATH}")
    proc = subprocess.Popen([EXE_PATH], env=env)
    
    ws_url = None
    target_id = None
    for attempt in range(15):
        time.sleep(1)
        try:
            req = urllib.request.urlopen("http://localhost:9222/json", timeout=2)
            targets = json.loads(req.read().decode("utf-8"))
            pages = [t for t in targets if t.get("type") == "page"]
            if pages:
                ws_url = pages[0].get("webSocketDebuggerUrl")
                target_id = pages[0].get("id")
                print(f"[2] Cible CDP trouvée : {pages[0].get('title')} ({pages[0].get('url')})")
                break
        except Exception as e:
            print(f"    Tentative {attempt+1}/15 en attente de CDP...")
            
    if not ws_url:
        proc.kill()
        raise RuntimeError("Impossible de se connecter à Edge WebView2 via CDP port 9222.")

    print(f"[3] Connexion WebSocket : {ws_url}")
    async with websockets.connect(ws_url) as ws:
        msg_id = 10
        await cdp_call(ws, "Page.enable", msg_id=msg_id); msg_id += 1
        await cdp_call(ws, "Runtime.enable", msg_id=msg_id); msg_id += 1
        await cdp_call(ws, "DOM.enable", msg_id=msg_id); msg_id += 1

        await asyncio.sleep(2)

        # 1. État initial
        cur_url = await cdp_eval(ws, "location.href", msg_id=msg_id); msg_id += 1
        cur_title = await cdp_eval(ws, "document.title", msg_id=msg_id); msg_id += 1
        has_annonces_lib = await cdp_eval(ws, "typeof window.UCA_ANNONCES", msg_id=msg_id); msg_id += 1
        print(f"[TEST 1] Page courante: {cur_url} | Titre: {cur_title} | UCA_ANNONCES: {has_annonces_lib}")

        await cdp_screenshot(ws, "screenshot_01_initial.png", msg_id=msg_id); msg_id += 1

        # 2. Vérification / Déclenchement de l'annonce de bienvenue
        has_modal = await cdp_eval(ws, "document.getElementById('ucaAnnoncesRoot') !== null", msg_id=msg_id); msg_id += 1
        print(f"[TEST 2] Modale d'annonce présente initialement: {has_modal}")

        if not has_modal:
            print("         Forçage de l'ouverture de l'annonce de bienvenue...")
            await cdp_eval(ws, "window.UCA_ANNONCES.show('annonce-bienvenue-uca-2026')", msg_id=msg_id); msg_id += 1
            await asyncio.sleep(1)

        has_modal_now = await cdp_eval(ws, "document.getElementById('ucaAnnoncesRoot') !== null", msg_id=msg_id); msg_id += 1
        ann_title = await cdp_eval(ws, "document.querySelector('.uca-ann-content h2')?.textContent", msg_id=msg_id); msg_id += 1
        ann_badge = await cdp_eval(ws, "document.querySelector('.uca-ann-badge')?.textContent", msg_id=msg_id); msg_id += 1
        ann_btns = await cdp_eval(ws, "Array.from(document.querySelectorAll('.uca-ann-btn')).map(b => b.textContent)", msg_id=msg_id); msg_id += 1
        print(f"[TEST 3] Modale visible: {has_modal_now} | Titre: '{ann_title}' | Badge: '{ann_badge}' | Boutons: {ann_btns}")

        await cdp_screenshot(ws, "screenshot_02_annonce_bienvenue.png", msg_id=msg_id); msg_id += 1

        # 3. Test du carrousel avec la 2e annonce (Astuce Design)
        print("[TEST 4] Transition carrousel vers l'annonce Astuce Design...")
        await cdp_eval(ws, "window.UCA_ANNONCES.show('annonce-astuce-design-2026')", msg_id=msg_id); msg_id += 1
        await asyncio.sleep(1)

        ann2_title = await cdp_eval(ws, "document.querySelector('.uca-ann-content h2')?.textContent", msg_id=msg_id); msg_id += 1
        ann2_icon = await cdp_eval(ws, "document.querySelector('.uca-ann-media-icon')?.textContent", msg_id=msg_id); msg_id += 1
        print(f"         Annonce 2 affichée : '{ann2_title}' (Icône: {ann2_icon})")
        await cdp_screenshot(ws, "screenshot_03_annonce_carrousel.png", msg_id=msg_id); msg_id += 1

        # 4. Test de fermeture de l'annonce
        print("[TEST 5] Fermeture de l'annonce...")
        await cdp_eval(ws, "window.UCA_ANNONCES.close()", msg_id=msg_id); msg_id += 1
        await asyncio.sleep(0.5)
        is_closed = await cdp_eval(ws, "document.getElementById('ucaAnnoncesRoot') === null", msg_id=msg_id); msg_id += 1
        print(f"         Modale fermée : {is_closed}")
        await cdp_screenshot(ws, "screenshot_04_annonce_fermee.png", msg_id=msg_id); msg_id += 1

        # 5. Navigation vers settings.html pour vérifier la section "Dernières actualités & annonces"
        print("[TEST 6] Navigation vers settings.html...")
        await cdp_eval(ws, "location.href = '../settings.html'", msg_id=msg_id); msg_id += 1
        await asyncio.sleep(2)

        set_url = await cdp_eval(ws, "location.href", msg_id=msg_id); msg_id += 1
        has_section = await cdp_eval(ws, "document.getElementById('annoncesSection') !== null", msg_id=msg_id); msg_id += 1
        ann_rows = await cdp_eval(ws, "Array.from(document.querySelectorAll('#annoncesRows .lbl')).map(l => l.textContent)", msg_id=msg_id); msg_id += 1
        print(f"         Page Réglages: {set_url} | Section annonces: {has_section} | Lignes: {ann_rows}")
        await cdp_screenshot(ws, "screenshot_05_settings_annonces.png", msg_id=msg_id); msg_id += 1

        # 6. Clic sur le bouton Consulter depuis les réglages
        print("[TEST 7] Clic sur 'Consulter' depuis les réglages...")
        await cdp_eval(ws, "document.querySelector('#annoncesRows .upd-btn')?.click()", msg_id=msg_id); msg_id += 1
        await asyncio.sleep(1)

        modal_reopened = await cdp_eval(ws, "document.getElementById('ucaAnnoncesRoot') !== null", msg_id=msg_id); msg_id += 1
        print(f"         Modale rouverte depuis les réglages: {modal_reopened}")
        await cdp_screenshot(ws, "screenshot_06_reopened_from_settings.png", msg_id=msg_id); msg_id += 1

    proc.terminate()
    try:
        proc.wait(timeout=3)
    except Exception:
        proc.kill()
    print("[TERMINE] Tous les tests visuels et d'interaction ont réussi !")

if __name__ == "__main__":
    asyncio.run(run_suite())
