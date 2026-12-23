/* Contrôle d'intégrité de l'extension : détecte une extension dont les fichiers ne sont pas ceux publiés par le projet
   (par exemple le numéro de version de manifest.json modifié à la main pour échapper à la mise à jour obligatoire).

   Trois barrières, de la plus simple à la plus solide :
   1. BUILD, la version écrite DANS le code (ici), doit être égale à celle de manifest.json. Changer seulement le manifeste
      ne trompe plus rien : la version réelle est celle du code, et la différence est signalée.
   2. Le projet publie extension/integrity.json (empreinte SHA-256 de chaque fichier de chaque paquet) avec sa signature :
      la clé privée du projet seule peut la produire, personne ne peut donc fabriquer une fausse liste.
   3. Si la version du code est la dernière publiée, les fichiers du dossier doivent avoir exactement ces empreintes ;
      sinon l'extension est « modifiée » et reste verrouillée (core/updategate.js) jusqu'à la réinstallation officielle.
   Les mêmes contrôles tournent dans le service worker (background.js) ET dans chaque page (updategate.js) : en retirer un
   ne suffit pas. Une extension modifiée à la main peut toujours retirer ces contrôles de SON dossier : ce que cela garantit,
   c'est qu'aucune modification n'est invisible pour le projet (version.json, signatures) ni pour l'utilisateur de bonne foi.
   Panne de réseau, paquet de magasin ou copie de développement (uca_dev) : aucun blocage. */
(function (root) {
"use strict";

const BUILD = "1.50.3";
const LIST_URL = "https://raw.githubusercontent.com/kiricoucou/uca-extension/main/extension/integrity.json";
const PUBLIC_KEY = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAonKu45jPQjfHM+Cd9QAjIvEnRkG3SJP1W88Ok0OLyWR7K7DlwVxBPxz1WhEeKrNWyVVf5blUe4+4iiU9gLVDo55T+k8oVp3x14sblS09oN7QE/dTKeGS3GfKF0oTYZAcAwlj6BQadjfyAhf98rimDdt8EdyCGzEO5+yyxVsCwIkBlzvbCPAZvzQWioIzY4hhuYGaYGNpqTnGWnb2BjGOWCsgEGJLFqWknSvkdHEmh+jZQBzGYGmXhetAeJHe4yAw5SaTsi92P9FwFJ46C1+ICnVI/7QnpBYp6pDJ93biCpOoiyICRTcnhTDKtV2gc3REw1paQAauM03nyHGo8b33UQIDAQAB";
const RESULT = "uca_integrity", CACHE = "uca_integrity_list";
const FULL_EVERY_MS = 6 * 3600 * 1000;

function cmp(a, b) {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0), pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x - y; }
  return 0;
}
const b64bytes = (s) => { const bin = atob(String(s || "").trim()), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; };
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (buf) => hex(await crypto.subtle.digest("SHA-256", buf));
const get = (k) => new Promise((ok) => chrome.storage.local.get(k, ok));
const set = (o) => new Promise((ok) => chrome.storage.local.set(o, ok));

/* La version qui compte pour décider d'une mise à jour : la plus ancienne des deux (manifeste, code). */
function effectiveVersion() { const m = chrome.runtime.getManifest().version; return cmp(m, BUILD) < 0 ? m : BUILD; }
function manifestMismatch() { return chrome.runtime.getManifest().version !== BUILD; }

/* Vrai seulement si sigB64 est une signature valable de buf par la clé du projet (message « UCA-EXT-PKG-V1:<sha256> »). */
async function verify(buf, sigB64) {
  try {
    const key = await crypto.subtle.importKey("spki", b64bytes(PUBLIC_KEY), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const msg = new TextEncoder().encode("UCA-EXT-PKG-V1:" + (await sha256(buf)));
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64bytes(sigB64), msg);
  } catch (e) { return false; }
}
async function parseSigned(text, sig) {
  if (!text || !sig || !(await verify(new TextEncoder().encode(text), sig))) return null;
  try { const l = JSON.parse(text); return l && l.version && l.packages ? l : null; } catch (e) { return null; }
}
/* Anti-retour : la date d'émission « issued » fait partie de la liste signée. Une liste de la version du code sans cette date,
   ou plus ancienne que celle déjà gardée, est refusée ; les versions antérieures le sont toujours. */
function acceptable(list, kept) {
  if (!list) return false;
  const v = cmp(list.version, BUILD);
  if (v < 0 || (v === 0 && !Number.isInteger(list.issued))) return false;
  if (!kept) return true;
  const k = cmp(list.version, kept.version);
  return k > 0 || (k === 0 && (list.issued || 0) >= (kept.issued || 0));
}
/* Liste signée la plus récente : publiée (réseau, service worker seulement : les pages n'ont pas le droit d'hôte) sinon gardée. */
async function loadList(allowNetwork) {
  const c = (await get(CACHE))[CACHE];
  const stored = c ? await parseSigned(c.text, c.sig) : null;
  const kept = acceptable(stored, null) ? stored : null;
  if (allowNetwork) {
    try {
      const q = "?t=" + Date.now();
      const [a, b] = await Promise.all([fetch(LIST_URL + q, { cache: "no-store" }), fetch(LIST_URL + ".sig" + q, { cache: "no-store" })]);
      if (a.ok && b.ok) {
        const text = await a.text(), sig = (await b.text()).trim(), list = await parseSigned(text, sig);
        if (acceptable(list, kept)) { await set({ [CACHE]: { text, sig, at: Date.now() } }); return list; }
      }
    } catch (e) { /* hors ligne : on garde la liste connue */ }
  }
  return kept;
}
async function localHash(path) {
  try { const r = await fetch(chrome.runtime.getURL(path), { cache: "no-store" }); return r.ok ? await sha256(await r.arrayBuffer()) : null; } catch (e) { return null; }
}

/* Copie de développement du projet : un fichier « copie-dev.txt » SIGNÉ par la clé du projet (jamais publié ni mis dans un paquet).
   Sans la clé privée, impossible d'en fabriquer un : le verrou reste entier pour les autres installations. */
async function signedDevCopy() {
  try {
    // Seule une copie bêta/dev (version_name) peut porter le marqueur : ailleurs, aucune lecture d'un fichier absent (erreur dans la console).
    const vn = (chrome.runtime.getManifest && chrome.runtime.getManifest().version_name) || "";
    if (!/b[eê]ta|dev/i.test(vn)) return false;
    const [a, b] = await Promise.all([fetch(chrome.runtime.getURL("copie-dev.txt"), { cache: "no-store" }), fetch(chrome.runtime.getURL("copie-dev.txt.sig"), { cache: "no-store" })]);
    if (!a.ok || !b.ok) return false;
    const bytes = await a.arrayBuffer();
    return new TextDecoder().decode(bytes).startsWith("UCA-COPIE-DEV") && (await verify(bytes, await b.text()));
  } catch (e) { return false; }
}

/* Contrôle complet (réseau + tous les fichiers) ou rapide (liste gardée + fichiers sentinelles) -> résultat rangé dans uca_integrity. */
async function run(opts) {
  opts = opts || {};
  const d = await get([RESULT, "uca_dev", "uca_store_build"]);
  const prev = d[RESULT] || null;
  if (!d.uca_dev && await signedDevCopy()) { d.uca_dev = true; await set({ uca_dev: true }); }
  const res = { at: Date.now(), fullAt: prev && prev.fullAt || 0, build: BUILD, manifest: chrome.runtime.getManifest().version, version: prev && prev.version || null, checked: false, tampered: false, reasons: [], files: [] };
  if (d.uca_store_build || d.uca_dev) { res.skipped = true; await set({ [RESULT]: res }); return res; }
  if (manifestMismatch()) res.reasons.push("Le numéro de version de manifest.json (" + res.manifest + ") ne correspond pas à celui du code (" + BUILD + ").");
  const full = !!opts.full || !res.fullAt || Date.now() - res.fullAt > FULL_EVERY_MS;
  const list = await loadList(!!opts.network);
  if (list) {
    res.version = list.version;
    if (cmp(BUILD, list.version) === 0) {
      const name = chrome.runtime.getManifest().browser_specific_settings ? "firefox" : "chrome";
      const files = list.packages[name] || {};
      const paths = full || !Array.isArray(list.guard) ? Object.keys(files) : list.guard.filter((p) => files[p]);
      res.checked = true;
      for (const p of paths) {
        const h = await localHash(p);
        if (h !== files[p]) res.files.push(p);
      }
      if (full) res.fullAt = Date.now();
      if (res.files.length) res.reasons.push(res.files.length + " fichier(s) ne correspondent pas à la version " + BUILD + " publiée : " + res.files.slice(0, 4).join(", ") + (res.files.length > 4 ? "…" : "") + ".");
    }
  } else if (prev && prev.tampered && !prev.reasons.every((r) => /manifest\.json/.test(r))) {
    // Liste introuvable (hors ligne) : un constat déjà fait n'est pas effacé par une simple panne de réseau.
    res.files = prev.files || []; res.reasons = res.reasons.concat((prev.reasons || []).filter((r) => !/manifest\.json/.test(r))); res.checked = !!prev.checked;
  }
  res.tampered = res.reasons.length > 0;
  await set({ [RESULT]: res });
  return res;
}

/* Copie bêta locale (manifest.json avec version_name « BETA », jamais publié) : petit « BETA » sur le logo de l'en-tête.
   Sans version_name, rien ne s'ajoute : le code est inerte dans la version officielle. */
if (typeof document !== "undefined" && typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id
    && /b[eê]ta/i.test((chrome.runtime.getManifest && chrome.runtime.getManifest().version_name) || "")) {
  const addLogoBeta = () => {
    if (document.getElementById("ucaBetaLogo") || !document.head) return;
    const s = document.createElement("style");
    s.id = "ucaBetaLogo";
    s.textContent = ".brand{position:relative}.brand::before{content:'BETA';position:absolute;left:-3px;bottom:-4px;z-index:2;padding:1px 4px;border-radius:4px;background:#ea580c;color:#fff;font:800 8px/1.2 system-ui,sans-serif;letter-spacing:.3px;pointer-events:none;box-shadow:0 1px 3px rgba(0,0,0,.4)}";
    document.head.appendChild(s);
  };
  if (document.head) addLogoBeta(); else document.addEventListener("DOMContentLoaded", addLogoBeta);
}

/* Repère visible sur les pages de la copie de développement, pour ne pas la confondre avec la version officielle. */
if (typeof document !== "undefined" && typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id) {
  signedDevCopy().then((ok) => {
    if (!ok) return;
    const add = () => {
      if (document.getElementById("ucaBeta")) return;
      const b = document.createElement("div");
      b.id = "ucaBeta"; b.textContent = "BÊTA (dev)";
      b.setAttribute("role", "region"); b.setAttribute("aria-label", "Version bêta");
      b.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:2147483647;pointer-events:none;padding:3px 9px;border-radius:999px;background:#b45309;color:#fff;font:700 11px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)";
      document.body.appendChild(b);
    };
    if (document.body) add(); else document.addEventListener("DOMContentLoaded", add);
  });
}

root.UCA_INTEGRITY = { BUILD, LIST_URL, cmp, effectiveVersion, manifestMismatch, verify, loadList, run, RESULT };
})(typeof self !== "undefined" ? self : window);
