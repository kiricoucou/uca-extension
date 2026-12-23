/* Chargé en premier par chaque page. Dans l'extension : ne fait rien.
   Hors extension (app téléphone servie depuis GitHub Pages) : fournit un équivalent minimal
   des API chrome.* utilisées par le core (stockage local, messages, onglets), ajoute les
   balises d'installation (manifeste, icônes, écrans de démarrage iOS) et le service worker. */
(function () {
"use strict";
if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id) return;

const ROOT = new URL("..", document.currentScript.src).href;
/* Agenda en ligne (site public) : réservé à l'iPhone et à l'iPad, qui n'ont pas d'autre application. Sur ordinateur et sur
   Android, le lien renvoie à la page d'installation. La démo reste visible dans le cadre de la page d'accueil. Les applications
   Android et de bureau (pont AndroidUCA) et l'extension ne sont pas concernées. */
if (location.hostname === "kiricoucou.github.io" && !window.AndroidUCA) {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const agendaPage = /\/(app\/[^/]*|designs\/[^/]+\/agenda\.html|choose\.html|settings\.html|raccourcis\.html)$/.test(location.pathname);
  const framedDemo = /[?&]demo=1(?:&|$)/.test(location.search) && window.top !== window;
  if (agendaPage && !ios && !framedDemo) {
    document.documentElement.style.visibility = "hidden";
    location.replace(ROOT + "appli.html");
    return;
  }
}
/* Démo du site (?demo=1, dans un cadre de la page d'accueil) : données factices (core/demo.js) dans un stockage de
   session à part, jamais celui de l'app ; aucune navigation hors de la démo ; la synchro est simulée. */
const DEMO = /[?&]demo=1(?:&|$)/.test(location.search);
const STORE = DEMO ? "uca_store_demo" : "uca_store";
const mem = DEMO ? sessionStorage : localStorage;
window.UCA_APP = { root: ROOT, demo: DEMO };

/* ---------- chrome.storage.local sur localStorage (données de quelques centaines de Ko) ---------- */
const listeners = [];
/* Design « bulletin » remplacé par « lumen » : on migre le choix mémorisé (design courant et designs auto clair/sombre). */
function migrateDesign(all) {
  if (all.uca_design === "bulletin") all.uca_design = "lumen";
  const st = all.uca_settings;
  if (st && typeof st === "object") ["designLight", "designDark"].forEach((k) => { if (st[k] === "bulletin") st[k] = "lumen"; });
  return all;
}
/* ---------- Chiffrement au repos (App Android) ----------
   Le stockage de la page est chiffré en AES-256-GCM par une clé non exportable du Keystore Android (SecureStore.kt) : le
   texte écrit dans localStorage commence par "uca1:". Hors de l'app (navigateur, démo), rien ne change. Les anciennes
   données en clair sont relues puis chiffrées à la première écriture. Si la clé a disparu, le contenu chiffré est mis de
   côté tel quel (jamais effacé) et la copie de l'app, chiffrée par la même clé, ne le remplace pas : la synchro refait les données. */
const SECURE_PREFIX = "uca1:";
function secureBridge() { const a = window.AndroidUCA; return !DEMO && a && typeof a.secureEncrypt === "function" && typeof a.secureDecrypt === "function" ? a : null; }
let plainCache = { raw: null, plain: null };
/* Texte clair du stockage, ou null si illisible (contenu chiffré avec une clé disparue). */
function plainOf(raw) {
  if (raw == null) return null;
  if (raw.indexOf(SECURE_PREFIX) !== 0) return raw;
  if (plainCache.raw === raw) return plainCache.plain;
  const b = secureBridge(); let plain = null;
  try { plain = b ? (b.secureDecrypt(raw) || null) : null; } catch (e) { plain = null; }
  plainCache = { raw, plain };
  return plain;
}
function sealForStorage(plain) {
  const b = secureBridge(); if (!b) return plain;
  try { const enc = b.secureEncrypt(plain); if (enc && enc.indexOf(SECURE_PREFIX) === 0) { plainCache = { raw: enc, plain }; return enc; } } catch (e) { /* repli ci-dessous */ }
  // Échec du chiffrement alors que le stockage est déjà chiffré : on n'écrit rien en clair (null). Le clair n'est toléré que
  // sur un appareil où rien n'a jamais pu être chiffré, sinon l'application ne garderait aucune donnée.
  const cur = mem.getItem(STORE);
  return cur && cur.indexOf(SECURE_PREFIX) === 0 ? null : plain;
}
let storeCache = null; let storeCacheRaw = null;
function readAll() {
  try {
    const raw = mem.getItem(STORE);
    if (storeCache && storeCacheRaw === raw) return storeCache;
    const parsed = migrateDesign(JSON.parse(plainOf(raw) || "{}"));
    storeCacheRaw = raw;
    storeCache = parsed;
    return parsed;
  } catch (e) { return {}; }
}
function writeAll(all) {
  // Contenu chiffré mais illisible : on ne l'écrase pas sans l'avoir mis de côté (la copie d'origine reste récupérable).
  const cur = mem.getItem(STORE);
  if (cur && cur.indexOf(SECURE_PREFIX) === 0 && plainOf(cur) == null) { try { mem.setItem(CORRUPT, cur); } catch (e) { /* stockage plein */ } }
  const sealed = sealForStorage(JSON.stringify(all));
  if (sealed != null) mem.setItem(STORE, sealed);   // sinon : gardé en mémoire, réécrit à la prochaine écriture
  storeCacheRaw = sealed != null ? sealed : mem.getItem(STORE);
  storeCache = all;
  scheduleBackup();
}
/* ---------- Garde des données ----------
   App Android : chaque écriture est recopiée dans un fichier de l'application (UserBackup.kt). Si le stockage de la page
   est vide ou illisible au démarrage, la copie est remise en place avant que quoi que ce soit ne le lise ou l'écrase. */
const CORRUPT = STORE + "_illisible";
const DATA_KEYS = ["uca_events", "uca_releve_notes", "uca_notes_history", "uca_notes", "uca_grade_notes", "uca_tasks", "uca_moodle", "uca_settings"];
function parseStore(raw) { try { const o = JSON.parse(raw); return o && typeof o === "object" && !Array.isArray(o) ? o : null; } catch (e) { return null; } }
function hasUserData(o) {
  if (!o) return false;
  // Plusieurs sessions : une session affichée vide (ami tout juste ajouté) n'est PAS un stockage perdu. Sans ce test, la
  // sauvegarde du compte principal revenait par-dessus et la session de l'ami disparaissait.
  if (Array.isArray(o.uca_sessions) && o.uca_sessions.length > 1) return true;
  if (Array.isArray(o.uca_events) && o.uca_events.length > 0) return true;
  if (o.uca_releve_notes && Array.isArray(o.uca_releve_notes.ue) && o.uca_releve_notes.ue.length > 0) return true;
  if (Array.isArray(o.uca_sessions) && o.uca_sessions.length > 1) return true;
  return ["uca_notes_history", "uca_notes", "uca_grade_notes", "uca_tasks", "uca_moodle", "uca_cahier"].some((k) => {
    const v = o[k];
    if (!v) return false;
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === "object") return Object.keys(v).length > 0;
    return true;
  });
}
function nativeBackup() { return !DEMO && window.AndroidUCA && typeof window.AndroidUCA.saveBackup === "function" ? window.AndroidUCA : null; }
function restoreIfNeeded() {
  if (DEMO) return;
  const raw = mem.getItem(STORE), plain = plainOf(raw);
  // Contenu illisible : mis de côté tel quel, pour qu'une écriture suivante ne le fasse pas disparaître.
  if (raw && !parseStore(plain)) { try { mem.setItem(CORRUPT, raw); } catch (e) { /* stockage plein */ } }
  const bridge = nativeBackup();
  if (!bridge || hasUserData(parseStore(plain))) return;
  try {
    const saved = parseStore(bridge.loadBackup() || "");
    if (!saved || !hasUserData(parseStore(saved.store))) return;
    const sealed = sealForStorage(saved.store);
    if (sealed == null) return;
    mem.setItem(STORE, sealed);
    Object.keys(saved.extra || {}).forEach((k) => { if (k.indexOf("uca_") === 0 && localStorage.getItem(k) === null) localStorage.setItem(k, String(saved.extra[k])); });
    window.UCA_APP.restored = true;
  } catch (e) { /* copie absente ou illisible : démarrage normal */ }
}
let backupTimer = 0;
function backupNow() {
  clearTimeout(backupTimer); backupTimer = 0;
  const bridge = nativeBackup();
  if (!bridge) return;
  try {
    const raw = plainOf(mem.getItem(STORE));
    if (!hasUserData(parseStore(raw))) return;
    const extra = {};
    Object.keys(localStorage).forEach((k) => { if (k.indexOf("uca_") === 0 && k.indexOf("uca_store") !== 0) extra[k] = localStorage.getItem(k); });
    bridge.saveBackup(JSON.stringify({ v: 1, at: Date.now(), store: raw, extra }));
  } catch (e) { /* la prochaine écriture réessaiera */ }
}
function scheduleBackup() { if (nativeBackup() && !backupTimer) backupTimer = setTimeout(backupNow, 800); }
restoreIfNeeded();
{ const cur = mem.getItem(STORE); if (cur && cur.indexOf(SECURE_PREFIX) !== 0 && secureBridge() && parseStore(cur)) mem.setItem(STORE, sealForStorage(cur)); }
/* Ancien chiffrement (1.4.47 et 1.4.48, lent) : le stockage est réécrit au nouveau format dès l'ouverture. */
{ const cur = mem.getItem(STORE); if (cur && cur.indexOf(SECURE_PREFIX) === 0 && cur.indexOf(SECURE_PREFIX + "2:") !== 0 && secureBridge()) { const plain = plainOf(cur); const sealed = plain != null ? sealForStorage(plain) : null; if (sealed != null) mem.setItem(STORE, sealed); } }
scheduleBackup();
window.addEventListener("pagehide", backupNow);
document.addEventListener("visibilitychange", () => { if (document.hidden) backupNow(); });
// Navigateur (PWA) : demande à ne pas effacer ces données quand l'espace manque ou après une longue absence.
if (!DEMO && !window.AndroidUCA && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* App Android et PWA : personne d'autre ne tient l'historique (dans l'extension, c'est background.js). */
function releveForAverage(all, releve) {
  const merged = window.UCA_MOODLE ? window.UCA_MOODLE.mergeReleve(releve, all.uca_moodle) : releve;
  return window.UCA_GRADES.applyScales(merged, all.uca_scales);
}
function recordAverage() {
  if (DEMO || !window.UCA_GRADES) return;
  const all = readAll();
  if (!all.uca_releve_notes) return;
  const history = window.UCA_GRADES.nextHistory(all.uca_notes_history, releveForAverage(all, all.uca_releve_notes), Date.now());
  if (history) local.set({ uca_notes_history: history });
}

function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function notify(changes) { if (Object.keys(changes).length) setTimeout(() => listeners.forEach((fn) => fn(changes, "local")), 0); }
/* App Android : résumé des données pour les widgets de l'écran d'accueil (core/widgets.js, WidgetModel.kt côté natif).
   Envoyé après chaque changement utile (cours, notes, devoirs, absences, dernière synchro, session), 1 seconde après le dernier. */
const WIDGET_KEYS = ["uca_events", "uca_releve_notes", "uca_scales", "uca_tasks", "uca_absences", "uca_notes_history", "uca_last_sync", "uca_session_expired"];
let widgetTimer = 0;
function loadScriptOnce(src) { return new Promise((res) => { const s = document.createElement("script"); s.src = ROOT + src; s.onload = () => res(true); s.onerror = () => res(false); document.head.appendChild(s); }); }
async function ensureWidgetCode() {
  if (!window.UCA_GRADES) await loadScriptOnce("core/grades.js");
  if (!window.UCA_WIDGETS) await loadScriptOnce("core/widgets.js");
  return !!(window.UCA_WIDGETS && window.UCA_GRADES);
}
function pushWidgets(keys) {
  if (!(window.AndroidUCA && typeof window.AndroidUCA.onWidgetData === "function")) return;
  if (keys && !keys.some((k) => WIDGET_KEYS.includes(k))) return;
  clearTimeout(widgetTimer);
  widgetTimer = setTimeout(async () => {
    try { if (await ensureWidgetCode()) window.AndroidUCA.onWidgetData(JSON.stringify(window.UCA_WIDGETS.snapshot(readAll()))); } catch (e) { /* un widget en retard n'est pas grave */ }
  }, 1000);
}
function done(result, cb) { const p = Promise.resolve(result); if (cb) p.then(cb); return p; }
const local = {
  get(keys, cb) {
    const all = readAll(), out = {};
    if (keys == null) Object.assign(out, all);
    else if (typeof keys === "string") { if (keys in all) out[keys] = all[keys]; }
    else if (Array.isArray(keys)) keys.forEach((k) => { if (k in all) out[k] = all[k]; });
    else Object.keys(keys).forEach((k) => { out[k] = k in all ? all[k] : keys[k]; });
    return done(clone(out), cb);
  },
  set(obj, cb) {
    const all = readAll(), changes = {};
    Object.keys(obj).forEach((k) => { changes[k] = { oldValue: all[k], newValue: clone(obj[k]) }; all[k] = clone(obj[k]); });
    writeAll(all); notify(changes); pushWidgets(Object.keys(changes));
    // Note Moodle validée ou barème changé : la moyenne a pu bouger.
    if ("uca_moodle" in obj || "uca_scales" in obj) setTimeout(recordAverage, 0);
    return done(undefined, cb);
  },
  clear(cb) { mem.removeItem(STORE); return done(undefined, cb); },
  remove(keys, cb) {
    const all = readAll(), changes = {};
    (Array.isArray(keys) ? keys : [keys]).forEach((k) => { if (k in all) { changes[k] = { oldValue: all[k] }; delete all[k]; } });
    writeAll(all); notify(changes); pushWidgets(Object.keys(changes));
    return done(undefined, cb);
  },
};
// Premier envoi au démarrage : les widgets se remplissent même sans nouvelle synchro.
setTimeout(() => pushWidgets(null), 2500);
window.addEventListener("storage", (e) => {
  if (e.key !== STORE) return;
  const before = JSON.parse(e.oldValue || "{}"), after = JSON.parse(e.newValue || "{}"), changes = {};
  new Set([...Object.keys(before), ...Object.keys(after)]).forEach((k) => {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) changes[k] = { oldValue: before[k], newValue: after[k] };
  });
  notify(changes);
});

/* ---------- Mise à jour de l'app (même bandeau que l'extension, core/shared.js UCA_CORE) ----------
   Vaut pour toutes les façons d'ouvrir l'app (installée sur ordinateur/téléphone, raccourci,
   onglet). sw.js sert tout en réseau d'abord : en ligne, la page est déjà la dernière version.
   « current » = manifest.json tel que cette page l'a obtenu (réseau, ou cache si hors ligne /
   réseau trop lent) ; « latest » = manifest.json du site publié, en "no-store" (jamais servi par
   le cache). Différents = la page tourne sur une copie en cache : « Mettre à jour » vide le cache
   et recharge. Même site pour les deux : pas de faux positif pendant le déploiement de GitHub Pages. */
function compareVersions(a, b) {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x - y; }
  return 0;
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
/* La simulation (core/simulation.js) n'est chargée que si on s'en sert. */
function loadSimulation() {
  if (window.UCA_SIM) return Promise.resolve();
  return new Promise((ok, ko) => { const s = document.createElement("script"); s.src = ROOT + "core/simulation.js"; s.onload = ok; s.onerror = () => ko(new Error("simulation introuvable")); document.head.appendChild(s); });
}
// Version de la page en cours, lue une fois au chargement (même chemin que la page elle-même).
const loadedManifest = fetch(ROOT + "manifest.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
async function fetchLatestManifest() {
  const res = await fetch(ROOT + "manifest.json?latest=" + Date.now(), { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}
let lastCheckAt = 0;
async function checkAppUpdate() {
  lastCheckAt = Date.now();
  // Un échec isolé (réseau lent, DNS, service worker encore en train de s'installer...) ne doit
  // pas faire croire que la vérification "ne marche pas" : un deuxième essai avant d'abandonner.
  let lat = null, lastError = null;
  for (let i = 0; i < 2 && !lat; i++) {
    if (i) await sleep(1200);
    try { lat = await fetchLatestManifest(); } catch (e) { lastError = e; }
  }
  if (!lat) { await local.set({ uca_update_check_failed: String(lastError) }); return; }
  try {
    const cur = (await loadedManifest) || lat;
    const current = cur && cur.version, latest = lat && lat.version;
    const VER = /^\d{1,4}(\.\d{1,5}){1,3}$/;
    if (!current || !latest || !VER.test(String(latest))) { await local.set({ uca_update_check_failed: "manifest.json invalide" }); return; }
    const applied = (function () { try { return localStorage.getItem("uca_updater_applied") || ""; } catch (_) { return ""; } })();
    const isNewer = compareVersions(current, latest) < 0 && (!applied || compareVersions(applied, latest) < 0);
    const effectiveCurrent = (applied && compareVersions(applied, current) > 0) ? applied : current;
    await local.set({
      uca_current_version: effectiveCurrent,
      uca_latest_version: latest,
      uca_update_available: isNewer,
      uca_update_check_failed: null
    });
  } catch (e) { await local.set({ uca_update_check_failed: String(e) }); }
}
// Nouvelle version détectée : il ne suffit PAS de recharger la page, le service worker sert le
// shell en cache-first (stale-while-revalidate, sw.js) — un simple reload réaffiche donc l'ancienne
// version tant que le cache n'est pas vidé. sw.js lui-même ne change presque jamais d'une version
// à l'autre (seul le code des designs/core change), donc reg.update()/skipWaiting ne suffit pas non
// plus : rien de neuf à installer de son point de vue. On vide directement le cache de l'app (tout
// sauf "uca-share", le fichier .ucasync reçu par partage Android, pas encore consommé) avant de
// recharger : chaque fichier repart d'une vraie requête réseau.
async function applyAppUpdate() {
  try {
    const data = await local.get(["uca_latest_version"]);
    const latest = data && data.uca_latest_version;
    if (latest) {
      try { localStorage.setItem("uca_updater_applied", latest); } catch (_) {}
      await local.set({
        uca_update_available: false,
        uca_current_version: latest,
        uca_latest_version: latest
      });
    } else {
      await local.set({ uca_update_available: false });
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== "uca-share").map((k) => caches.delete(k)));
    }
    const reg = await navigator.serviceWorker.getRegistration(ROOT);
    if (reg) { await reg.update(); if (reg.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" }); }
  } catch (e) { /* on recharge quand même ci-dessous */ }
  location.reload();
}
// App laissée ouverte (téléphone en veille, fenêtre en arrière-plan) : revérifie au retour.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && Date.now() - lastCheckAt > 30 * 60 * 1000) checkAppUpdate();
});

/* ---------- Pont avec l'extension Chrome, si elle est installée dans ce même navigateur ----------
   content-bridge.js (chargé par l'extension sur ce domaine, voir manifest.json content_scripts)
   relaie par window.postMessage : présence, état de session, résultats de synchro. Permet à l'app
   de déclencher une vraie synchro Odin (au lieu du transfert manuel par lien/QR/fichier) quand
   l'extension est là ; sinon, seul le transfert par lien/QR/fichier reste possible (pas de CORS
   ni d'accès aux cookies d'un autre domaine depuis une simple page web, voir README). */

/* ---------- Texte brut d'Odin (envoyé par l'app Android) -> cours ----------
   Même lecture que parseScheduleText de background.js (l'extension) : le natif n'envoie que le texte de la page. */
const MONTH_INDEX = { janvier: 0, "février": 1, fevrier: 1, mars: 2, avril: 3, mai: 4, juin: 5, juillet: 6, "août": 7, aout: 7, septembre: 8, octobre: 9, novembre: 10, "décembre": 11, decembre: 11 };
const EVENT_PALETTE = ["#1967d2", "#0b8043", "#8e24aa", "#c5221f", "#b06000", "#3f51b5", "#00796b", "#ad1457", "#5f6368", "#795548"];
function colorFor(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return EVENT_PALETTE[h % EVENT_PALETTE.length]; }
function parseScheduleText(raw) {
  const pad2 = (n) => String(n).padStart(2, "0");
  const text = String(raw).replace(/\?\?/g, "é").replace(/[ \t]+/g, " ").replace(/\u00a0/g, " ");
  const monthsAlt = Object.keys(MONTH_INDEX).sort((a, b) => b.length - a.length).join("|");
  const dateHeaderRe = new RegExp(`(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\\s+(\\d{1,2})\\s+(${monthsAlt})\\s+(\\d{4})`, "gi");
  const headers = []; let m;
  while ((m = dateHeaderRe.exec(text)) !== null) headers.push({ index: m.index, end: m.index + m[0].length, day: parseInt(m[2], 10), month: MONTH_INDEX[m[3].toLowerCase()], year: parseInt(m[4], 10) });
  const events = [];
  for (let hIdx = 0; hIdx < headers.length; hIdx++) {
    const h = headers[hIdx];
    const block = text.slice(h.end, hIdx + 1 < headers.length ? headers[hIdx + 1].index : text.length);
    const timeSlotRe = /(\d{1,2})[:h](\d{2})\s*-\s*(\d{1,2})[:h](\d{2})/g;
    const slots = []; let sm;
    while ((sm = timeSlotRe.exec(block)) !== null) slots.push({ index: sm.index, end: sm.index + sm[0].length, sh: sm[1], sm_: sm[2], eh: sm[3], em: sm[4] });
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const content = block.slice(s.end, i + 1 < slots.length ? slots[i + 1].index : block.length);
      const tm = content.match(/enseignants?\s*:\s*([\s\S]+?)(?=(salle\s*:)|$)/i);
      const rm = content.match(/salle\s*:\s*([\s\S]+?)(?=(\d{1,2}[:h]\d{2}\s*-)|$)/i);
      const teacher = tm ? tm[1].replace(/\s+/g, " ").trim() : "";
      const room = rm ? rm[1].replace(/\s+/g, " ").trim() : "";
      const enc = content.search(/enseignants?\s*:/i);
      const title = (enc >= 0 ? content.slice(0, enc) : content).replace(/[\n\r]+/g, " ").replace(/\s+/g, " ").trim();
      if (!title) continue;
      events.push({
        date: h.year + "-" + pad2(h.month + 1) + "-" + pad2(h.day), year: h.year, month: h.month, day: h.day,
        startH: parseInt(s.sh, 10), startM: parseInt(s.sm_, 10), endH: parseInt(s.eh, 10), endM: parseInt(s.em, 10),
        title, teacher, room, raw: content.replace(/\n{2,}/g, "\n").trim(),
        color: colorFor(title.replace(/\b(CM|TD|TDA|TP|TPA)\b/gi, "").trim() || title)
      });
    }
  }
  return events;
}
/* Copies fidèles de background.js (texte brut d'Odin -> notes / absences), pour le même usage que
   parseScheduleText ci-dessus : seule l'application native de bureau en a besoin pour l'instant
   (Android envoie déjà le résultat analysé). */
const ABSENCE_LINE_RE = /Nombre d['’]absences?\s*([a-zàéèâî]+(?:\s[a-zàéèâî]+)*)\s*:\s*([\d]+)/gi;
function parseAbsencesText(text) {
  const out = { declarees: null, justifiees: null, nonJustifiees: null, avecMotifs: null, journeesNonJustifiees: null };
  let m; ABSENCE_LINE_RE.lastIndex = 0;
  while ((m = ABSENCE_LINE_RE.exec(text)) !== null) {
    const label = m[1].toLowerCase(); const n = parseInt(m[2], 10);
    if (label.includes("déclar") || label.includes("declar")) out.declarees = n;
    else if (label.includes("non justifi") && label.includes("journ")) out.journeesNonJustifiees = n;
    else if (label.includes("avec motif")) out.avecMotifs = n;
    else if (label.includes("non justifi")) out.nonJustifiees = n;
    else if (label.includes("justifi")) out.justifiees = n;
  }
  return out;
}
function cleanNoteNum(v) {
  if (v === undefined) return null;
  const t = v.trim();
  if (t === "" || t === "-") return null;
  const n = parseFloat(t.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
function parseNotesText(text) {
  const ues = [];
  const matiereByLabel = new Map(); const ueByLabel = new Map();
  let currentUE = null, currentMatiere = null, occCounts = new Map();
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const cols = raw.trim().split(/\t| {2,}/);
    const label = (cols[0] || "").trim();
    if (!label || cols.length < 2) continue;
    const [coeff, note, moy, maxi, mini] = cols.slice(1).map((c) => cleanNoteNum(c));
    const row = { label: label.slice(0, 200), coeff, note, moy, maxi, mini };
    if (/^UE\s/.test(label)) {
      if (ueByLabel.has(label)) currentUE = ueByLabel.get(label);
      else { currentUE = { ...row, matieres: [] }; ues.push(currentUE); ueByLabel.set(label, currentUE); }
      currentMatiere = null;
    } else if (/^(R|SAE)\d+(\.\d+)*\s*:/.test(label)) {
      occCounts = new Map();
      if (matiereByLabel.has(label)) {
        currentMatiere = matiereByLabel.get(label);
        if (currentMatiere.note == null && row.note != null) Object.assign(currentMatiere, { coeff: row.coeff, note: row.note, moy: row.moy, maxi: row.maxi, mini: row.mini });
      } else {
        currentMatiere = { ...row, evals: [], _evalKeys: new Set() };
        matiereByLabel.set(label, currentMatiere);
        if (currentUE) currentUE.matieres.push(currentMatiere);
      }
    } else if (currentMatiere && /\(sur\s*[\d.,]+\)/i.test(label)) {
      const n = (occCounts.get(label) || 0) + 1; occCounts.set(label, n);
      const key = n > 1 ? `${row.label} #${n}` : row.label;
      if (!currentMatiere._evalKeys.has(key)) { currentMatiere._evalKeys.add(key); currentMatiere.evals.push({ ...row, key }); }
    }
  }
  ues.forEach((u) => u.matieres.forEach((m) => delete m._evalKeys));
  return { ue: ues.slice(0, 100) };
}

const msgListeners = [];
let hasExtensionBridge = false;

/* ---------- Notes Moodle dans l'app Android ----------
   L'application lit Moodle dans une WebView invisible (UcaMoodle.kt) ; ici, comme dans background.js : progression,
   comparaison avec les notes déjà connues, problème signalé. Rien n'entre dans les moyennes sans validation. */
function moodleNative() { return !!(window.AndroidUCA && typeof window.AndroidUCA.requestMoodle === "function"); }
let moodleJob = null;    // { promise, resolve, timer, manual }
function moodleIdle() { return local.set({ uca_moodle_progress: { active: false, at: Date.now() } }); }
function moodleProgressSet(p) { return local.set({ uca_moodle_progress: Object.assign({ active: true, phase: "connexion", done: 0, total: 0, label: "" }, p, { at: Date.now() }) }); }
function moodleSearch(manual) {
  if (moodleJob) return moodleJob.promise;
  const job = { manual, session: readAll().uca_active_session_id };
  job.promise = new Promise((resolve) => { job.resolve = resolve; });
  job.timer = setTimeout(() => applyMoodleResult({ issue: "error", detail: "application sans réponse" }), 12 * 60 * 1000);
  moodleJob = job;
  if (manual) moodleProgressSet({ label: "Connexion à Moodle…" });
  // Point de reprise d'une recherche interrompue : les cours déjà lus ne sont pas relus.
  const saved = readAll().uca_moodle_checkpoint;
  if (window.AndroidUCA.setMoodleCheckpoint) window.AndroidUCA.setMoodleCheckpoint(saved ? JSON.stringify(saved) : "");
  window.AndroidUCA.requestMoodle(!!manual);
  return job.promise;
}
/* Changement de session : l'application annule la recherche sans rien répondre (UcaMoodle.reset). On l'oublie ici aussi,
   sinon toute nouvelle recherche attendrait 12 minutes puis écrirait une erreur dans la session affichée. */
function moodleDrop() {
  const job = moodleJob; moodleJob = null;
  if (job) { clearTimeout(job.timer); job.resolve({ ok: false, read: 0, pending: 0, issue: null, detail: null }); }
  moodleIdle();
}
window.addEventListener("uca_session_switched", () => { if (moodleNative()) moodleDrop(); });
// Changement fait depuis un autre écran (Réglages) : seul le stockage le signale.
listeners.push((changes) => { if (changes.uca_active_session_id && moodleJob && moodleJob.session !== readAll().uca_active_session_id) moodleDrop(); });
async function applyMoodleResult(r) {
  const job = moodleJob; moodleJob = null;
  if (job) clearTimeout(job.timer);
  const answer = { ok: true, read: 0, pending: 0, issue: null, detail: null };
  try {
    // Une recherche est déjà en cours côté application : on ne touche à rien.
    if (r.issue === "busy") { answer.ok = false; return; }
    const found = Array.isArray(r.data);
    if (found && !window.UCA_MOODLE) await loadScriptOnce("core/moodle.js");
    const all = readAll(), issues = Object.assign({}, all.uca_scrape_issues);
    // Recherche incomplète = problème affiché, même si des notes ont été lues.
    answer.issue = r.issue || (found ? null : "error"); answer.detail = r.detail || null;
    if (answer.issue) issues.moodle = { issue: answer.issue, at: Date.now(), detail: r.detail ? String(r.detail).slice(0, 120) : undefined };
    else delete issues.moodle;
    const extra = { uca_scrape_issues: issues };
    if (r.report) {
      extra.uca_moodle_report = r.report;
      Object.assign(answer, { courses: r.report.total, coursesRead: r.report.read, coursesFailed: r.report.failed, complete: r.report.complete });
    }
    if (r.checkpoint) extra.uca_moodle_checkpoint = r.checkpoint;
    await local.set(extra);
    if (!r.checkpoint && found) await local.remove("uca_moodle_checkpoint");
    if (!found) return;
    const { store, fresh, firstRun } = window.UCA_MOODLE.diff(readAll().uca_moodle, r.data, all.uca_releve_notes, Date.now(), { read: r.read || {}, host: r.report && r.report.host, listed: r.listed });
    await local.set({ uca_moodle: store });
    if (Array.isArray(r.deadlines)) {
      const now = readAll(), m = window.UCA_MOODLE.mergeDeadlines(now.uca_tasks, now.uca_moodle_tasks_seen, r.deadlines, Date.now());
      if (m.added || m.changed) await local.set({ uca_tasks: m.tasks, uca_moodle_tasks_seen: m.seen });
    }
    answer.read = r.data.length; answer.pending = window.UCA_MOODLE.list(store, "pending").length;
    const news = firstRun ? answer.pending : fresh.length;
    if (news && window.AndroidUCA.notifyMoodle) window.AndroidUCA.notifyMoodle(news);
  } catch (e) {
    answer.issue = "error";
  } finally {
    await moodleIdle();
    if (job) job.resolve(answer);
  }
}
// Page rechargée pendant une recherche : la barre de progression ne doit pas rester bloquée.
if (window.AndroidUCA) setTimeout(() => { const p = readAll().uca_moodle_progress; if (p && p.active && !moodleJob) moodleIdle(); }, 0);
// La démo et l'app Android se comportent comme l'app avec l'extension : bouton « Synchroniser ».
window.UCA_APP.extensionReady = DEMO || !!window.AndroidUCA;
/* Simulation pure (voir core/simulation.js et app/simulation.html) : pas d'import de données, pas de synchronisation. */
window.UCA_APP.simulation = !DEMO && !window.AndroidUCA && !!readAll().uca_simulation;
if (window.UCA_APP.simulation) {
  const st = document.createElement("style");
  st.textContent = "#syncBtn,#appImportBtn,#appImportBtn+#syncBtn,.msync,#phoneBtn{display:none!important;}";
  (document.head || document.documentElement).appendChild(st);
}
if (window.AndroidUCA) {
  hasExtensionBridge = true;
}
window.addEventListener("message", (ev) => {
  if (ev.source !== window || !ev.data || ev.data.source !== "uca-extension") return;
  const msg = ev.data;
  if (msg.type === "UCA_EXTENSION_READY") {
    hasExtensionBridge = true;
    window.UCA_APP.extensionReady = true;
    window.dispatchEvent(new Event("uca-extension-ready"));
  }
  // Les résultats de synchro de l'extension vivent dans SON stockage (origine chrome-extension://…,
  // jamais accessible depuis une page web) : on les recopie ici pour que l'app reste utilisable
  // hors ligne et après un rechargement, exactement comme un transfert par lien le ferait.
  // L'app Android envoie le texte brut de la page Odin : on le lit ici, comme le fait background.js.
  if (msg.type === "UCA_SYNC_RESULT" && msg.ok && !Array.isArray(msg.events) && typeof msg.text === "string") {
    const parsed = parseScheduleText(msg.text);
    delete msg.text;
    // Les jours passés restent ceux des anciennes synchros ; seuls aujourd'hui et le futur sont remplacés.
    const evs = parsed.length ? UCA_mergeSchedule(readAll().uca_events, parsed) : parsed;
    if (parsed.length) recordScheduleChanges(parsed);
    if (evs.length) { msg.events = evs; msg.lastSync = new Date().toISOString(); }
    else { msg.ok = false; msg.error = "Aucun cours reconnu dans la page d'Odin (emploi du temps vide ou page modifiée). Ton ancien emploi du temps est conservé."; }
  }
  // L'app Android envoie le texte iCalendar d'ADE (toute la classe) : lu ici comme le fait background.js.
  if (msg.type === "UCA_CLASS_ICS") {
    msg.type = "UCA_CLASS_RESULT";
    const text = msg.text; delete msg.text;
    const cls = msg.ok && typeof text === "string" && window.UCA_ADE ? UCA_ADE.parseAdeIcs(text) : [];
    if (cls.length) {
      const all = readAll(), mine = all.uca_events || [];
      const groups = UCA_ADE.deriveMyGroups(mine, cls);
      // Tout ce qui a changé depuis la synchro précédente, gardé pour l'affichage (Filtres > classe).
      const record = window.UCA_EDTDIFF && UCA_EDTDIFF.classRecord ? UCA_EDTDIFF.classRecord(all.uca_class_events || [], cls, Date.now()) : null;
      local.set({ uca_class_events: cls, uca_my_groups: groups, uca_class_sync: new Date().toISOString(), uca_class_diff: record,
        uca_events: groups.length ? UCA_ADE.fillPast(mine, UCA_ADE.personalFromClass(cls, groups)) : mine });
      msg.ok = true; msg.count = cls.length; msg.groups = groups; msg.changes = record ? record.changes.length : 0; msg.first = record ? record.first : false;
    } else if (msg.ok) { msg.ok = false; msg.error = "Aucun cours dans l'export ADE"; }
  }
  if (msg.type === "UCA_SYNC_RESULT" && msg.ok) {
    const out = { uca_events: msg.events, uca_last_sync: msg.lastSync, uca_session_expired: false };
    if (Array.isArray(msg.edtChanges)) out.uca_edt_changes = msg.edtChanges;
    local.set(out);
    if (window.AndroidUCA && window.AndroidUCA.onEventsUpdated && msg.events) {
      try { window.AndroidUCA.onEventsUpdated(JSON.stringify(msg.events)); } catch (_) {}
    }
  } else if (msg.type === "UCA_ABSENCES_RESULT" && msg.ok) {
    if (!msg.absences && typeof msg.text === "string") {
      const parsed = parseAbsencesText(msg.text); delete msg.text;
      const known = ["declarees", "justifiees", "nonJustifiees"].some((k) => parsed[k] != null);
      if (known) msg.absences = parsed; else msg.ok = false;
    }
    if (!msg.ok) { /* page non chargée : anciennes données conservées, rien à écrire */ }
    else {
      recordNewAbsences(readAll().uca_absences, msg.absences);
      trackAbsencesApp(readAll(), msg.absences);
      local.set({ uca_absences: msg.absences, uca_absences_sync: msg.sync || new Date().toISOString() });
    }
  } else if (msg.type === "UCA_NOTES_RESULT" && msg.ok) {
    if (!msg.releve && typeof msg.text === "string") {
      const parsed = parseNotesText(msg.text); delete msg.text;
      if (parsed.ue.length) msg.releve = parsed; else msg.ok = false;
    }
    if (!msg.ok) { /* page non chargée : ancien relevé conservé */ } else {
    // Sans les notes « vues » de l'extension, l'app ne saurait pas quelles notes sont nouvelles
    // (pas d'orange) : elles voyagent avec le relevé.
    // L'app Android n'envoie pas de date : c'est l'instant de cette synchronisation.
    const out = { uca_releve_notes: msg.releve, uca_releve_notes_sync: msg.sync || new Date().toISOString() };
    const all = readAll(), grades = window.UCA_GRADES;
    if (msg.notesSeen) {
      // Relevé venu de l'extension : on complète ce que l'appareil sait déjà, sans le remplacer.
      out.uca_notes_seen = grades ? grades.mergeSeen(all.uca_notes_seen, msg.notesSeen) : msg.notesSeen;
      if (msg.notesHistory) out.uca_notes_history = grades ? grades.mergeHistory(all.uca_notes_history, msg.notesHistory) : msg.notesHistory;
    } else if (grades && msg.releve && Array.isArray(msg.releve.ue)) {
      // App Android : Odin ne donne que le relevé. L'app retient elle-même les dates et ajoute le point de la courbe.
      out.uca_notes_seen = grades.markSeen(all.uca_notes_seen, msg.releve, Date.now()).seen;
      const history = grades.nextHistory(all.uca_notes_history, releveForAverage(all, msg.releve), Date.now());
      if (history) out.uca_notes_history = history;
    }
    local.set(out);
    }
  } else if (msg.type === "UCA_SESSION_STATE") {
    local.set({ uca_session_expired: !!msg.expired });
  }
  if (moodleNative()) {
    if (msg.type === "UCA_MOODLE_PROGRESS" && moodleJob) moodleProgressSet({ phase: "cours", done: msg.done, total: msg.total, label: msg.label });
    else if (msg.type === "UCA_MOODLE_RESULT") applyMoodleResult(msg);
    else if (msg.type === "UCA_MOODLE_LOGIN_DONE") moodleSearch(true);
    // Après la synchro d'Odin : recherche silencieuse, comme l'extension (sans session Moodle, rien n'est chargé).
    else if (msg.type === "UCA_NOTES_RESULT" && msg.ok && (readAll().uca_settings || {}).moodleNotes !== false) moodleSearch(false);
  }
  msgListeners.forEach((fn) => fn(msg));
});

/* ---------- App Android : changements (emploi du temps, absences) et pastille de la cloche ----------
   Dans le navigateur, c'est l'extension (background.js) qui s'en charge. */
function appNotifier() { return !DEMO && window.AndroidUCA && typeof window.AndroidUCA.notifyChanges === "function" ? window.AndroidUCA : null; }
function addActivity(all, entries) {
  return window.UCA_ACTIVITY.merge(all.uca_activity, entries, Date.now(), { keepDays: (all.uca_settings || {}).activityKeepDays, dismissed: all.uca_activity_dismissed });
}
function recordScheduleChanges(parsed) {
  const bridge = appNotifier(), diff = window.UCA_EDTDIFF;
  if (!bridge || !diff || !window.UCA_ACTIVITY) return;
  // Comparaison avec la dernière lecture d'Odin (même source) : l'agenda, lui, mêle aussi l'export de la classe.
  const all = readAll(), now = Date.now();
  const found = diff.diffEvents(Array.isArray(all.uca_odin_snapshot) ? all.uca_odin_snapshot : [], parsed);
  const out = { uca_odin_snapshot: parsed };
  if (found.length) {
    const fresh = new Set(found.map((c) => c.key));
    out.uca_edt_changes = (all.uca_edt_changes || []).filter((c) => now - c.at < 7 * 86400000 && !fresh.has(c.key)).concat(found.map((c) => Object.assign({ at: now }, c)));
    const entries = diff.activityEntries(found, now);
    out.uca_activity = addActivity(all, entries);
    const coming = entries.filter((e) => !e.past);
    // key : le cours concerné (id « edt|instant|rang|clé »), pour que le toucher de la notification le désigne dans l'agenda.
    if (coming.length) bridge.notifyChanges(JSON.stringify(coming.map((e) => ({ type: "edt", title: e.title, text: e.text, key: e.id.split("|").slice(3).join("|") }))));
  }
  local.set(out);
}
/* Suivi des absences (core/absence-track.js) : même logique que l'extension (background.js, trackAbsences). */
function trackAbsencesApp(all, next) {
  if (!window.UCA_ABSTRACK) return;
  try {
    const now = Date.now();
    let track = all.uca_absence_track || null;
    if (!track && all.uca_absences) track = UCA_ABSTRACK.update(null, all.uca_absences, Date.parse(all.uca_absences_sync) || now - 1000);
    local.set({ uca_absence_track: UCA_ABSTRACK.update(track, next, now) });
  } catch (e) { /* le suivi ne doit jamais bloquer la synchro */ }
}
function recordNewAbsences(before, after) {
  const bridge = appNotifier();
  if (!bridge || !before || !after || !window.UCA_ACTIVITY) return;
  const added = Number(after.declarees) - Number(before.declarees);
  if (!(added > 0)) return;
  const entry = { id: `absence|${Date.now()}`, at: Date.now(), kind: "absence", type: "absence",
    title: added > 1 ? `${added} nouvelles absences` : "Nouvelle absence", text: `${after.declarees} au total, ${after.nonJustifiees || 0} non justifiée(s)` };
  local.set({ uca_activity: addActivity(readAll(), [entry]) });
  bridge.notifyChanges(JSON.stringify([{ type: "absence", title: entry.title, text: entry.text }]));
}

/* Cloche en haut à droite de l'agenda, avec le nombre de notifications non lues (compté par l'application). Elle est dans
   la page pour rester sous les fenêtres qui s'ouvrent par-dessus. */
window.UCA_setUnread = (count) => {
  const badge = document.getElementById("appBellCount"), bell = document.getElementById("appBell");
  if (!badge || !bell) return;
  const n = Math.max(0, Number(count) || 0);
  badge.hidden = !n; badge.textContent = n > 99 ? "99+" : String(n);
  bell.setAttribute("aria-label", n ? `Notifications : ${n} non lue${n > 1 ? "s" : ""}` : "Notifications");
};
function addAppBell() {
  const bridge = window.AndroidUCA, after = document.getElementById("nextBtn");
  if (DEMO || !bridge || typeof bridge.unreadCount !== "function" || !after || document.getElementById("appBell")) return;
  const bell = document.createElement("button"); bell.type = "button"; bell.id = "appBell"; bell.className = "icon-btn";
  bell.style.cssText = "position:relative;margin-left:auto;flex:none;overflow:visible;";
  const icon = document.createElement("span"); icon.textContent = "🔔"; icon.setAttribute("aria-hidden", "true");
  const badge = document.createElement("span"); badge.id = "appBellCount"; badge.hidden = true;
  badge.style.cssText = "position:absolute;top:-5px;right:-5px;min-width:18px;height:18px;padding:0 4px;box-sizing:border-box;border-radius:9px;background:#d1343a;color:#fff;font:700 11px/18px system-ui,sans-serif;text-align:center;";
  bell.append(icon, badge);
  bell.addEventListener("click", (e) => { e.stopPropagation(); bridge.openNotifications(); });
  after.parentNode.insertBefore(bell, after.nextSibling);
  window.UCA_setUnread(bridge.unreadCount());
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addAppBell); else addAppBell();

/* ---------- Restauration d'un fichier de sauvegarde choisi dans les Préférences de l'app ---------- */
window.addEventListener("load", async () => {
  const bridge = nativeBackup();
  if (!bridge || typeof bridge.pendingImport !== "function" || !window.UCA_TRANSFER) return;
  const raw = bridge.pendingImport();
  if (!raw) return;
  try {
    await window.UCA_TRANSFER.applyImport(JSON.parse(raw));
    bridge.finishImport(true, "");
    setTimeout(() => location.reload(), 300);
  } catch (e) { bridge.finishImport(false, String((e && e.message) || e)); }
});

/* ---------- Messages vers le « service worker » de l'extension ---------- */
async function handle(msg) {
  if (!msg) return undefined;
  if (msg.type === "UCA_SET_DESIGN") {
    const designs = await fetch(ROOT + "designs/designs.json").then((r) => r.json());
    const d = designs.find((x) => x.id === msg.id);
    if (!d) return { ok: false, error: "Design inconnu" };
    await local.set({ uca_design: d.id });
    if (window.AndroidUCA && window.AndroidUCA.onDesignChanged) { try { window.AndroidUCA.onDesignChanged(d.id); } catch (_) {} }
    return { ok: true, folder: d.folder };
  }
  if (DEMO) {
    if (msg.type === "UCA_SYNC_REQUEST") {
      msgListeners.forEach((fn) => fn({ type: "UCA_SYNC_PROGRESS", stage: "resync" }));
      await sleep(900);
      const lastSync = new Date().toISOString();
      await local.set({ uca_last_sync: lastSync });
      msgListeners.forEach((fn) => fn({ type: "UCA_SYNC_RESULT", ok: true, silent: true, events: readAll().uca_events || [], lastSync }));
    }
    return undefined; // mise à jour de l'app, design, alarmes : sans objet dans la démo
  }
  if (msg.type === "UCA_MOODLE_SYNC" && moodleNative()) return moodleSearch(true);
  if (msg.type === "UCA_MOODLE_LOGIN" && moodleNative()) { window.AndroidUCA.requestMoodleLogin(); return { ok: true }; }
  if (msg.type === "UCA_SYNC_REQUEST") {
    // 1. Mode Android natif (WebView MyUCA)
    if (window.AndroidUCA && window.AndroidUCA.requestSync) {
      window.AndroidUCA.requestSync(msg.mode || "resync");
      return undefined;
    }
    // 2. Extension Chrome/Firefox détectée et pontée
    if (hasExtensionBridge) {
      window.postMessage({ source: "uca-site", type: "UCA_SYNC_REQUEST", mode: msg.mode || "resync" }, "*");
      return undefined;
    }
    // 3. Simulation active : tout est généré, rien n'est réel, et il n'y a AUCUNE synchronisation ni import.
    if (readAll().uca_simulation) {
      msgListeners.forEach((fn) => fn({ type: "UCA_SYNC_RESULT", ok: false, error: "Simulation : il n'y a rien à synchroniser, toutes les données sont générées." }));
      return undefined;
    }
    // 4. Sans extension, une page web n'a aucun accès à Odin : on propose l'extension, l'application ou la simulation.
    location.href = ROOT + "app/synchroniser.html"; return undefined;
  }
  if (msg.type === "UCA_FORCE_UPDATE_CHECK") { checkAppUpdate(); return undefined; }
  if (msg.type === "UCA_APPLY_UPDATE") { applyAppUpdate(); return undefined; }
  return undefined; // déconnexion, alarmes : sans objet dans l'app
}

window.chrome = Object.assign(window.chrome || {}, {
  storage: { local, onChanged: { addListener: (fn) => listeners.push(fn) } },
  runtime: {
    id: null,
    // Démo : toute page qui sortirait de l'agenda (réglages, design, import, aide…) devient un simple ancrage, sans navigation.
    getURL: (p) => (DEMO && /\.html(?:[?#]|$)/.test(String(p)) && !/agenda\.html/.test(String(p)) ? "#uca-demo" : ROOT + String(p).replace(/^\//, "")),
    sendMessage(msg, cb) { const p = handle(msg); if (typeof cb === "function") p.then(cb); return p; },
    onMessage: { addListener: (fn) => msgListeners.push(fn) },
  },
  tabs: { create: ({ url }) => { location.href = url; } },
});

document.documentElement.classList.add("uca-app");
if (DEMO) return;

/* ---------- Installation : manifeste, icônes, écrans de démarrage, thème ---------- */
const head = document.head;
function tag(name, attrs) { const e = document.createElement(name); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); head.appendChild(e); }
// PWA : proposée aux téléphones et tablettes seulement. Sur PC, sans manifeste, le navigateur ne propose pas l'installation.
const PC = !(/android|iphone|ipad|ipod|mobi/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
if (PC) document.querySelectorAll('link[rel="manifest"]').forEach((l) => l.remove());
else tag("link", { rel: "manifest", href: ROOT + "app.webmanifest" });
tag("link", { rel: "apple-touch-icon", href: ROOT + "app/icons/apple-touch-icon.png" });
tag("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
tag("meta", { name: "mobile-web-app-capable", content: "yes" });
tag("meta", { name: "apple-mobile-web-app-title", content: "EDT UCA" });
const SPLASH = [[1290, 2796, 3], [1179, 2556, 3], [1284, 2778, 3], [1170, 2532, 3], [1125, 2436, 3], [1242, 2688, 3], [828, 1792, 2], [750, 1334, 2]];
SPLASH.forEach(([w, h, r]) => tag("link", {
  rel: "apple-touch-startup-image", href: `${ROOT}app/splash/splash-${w}x${h}.png`,
  media: `(device-width: ${w / r}px) and (device-height: ${h / r}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)`,
}));
const viewport = document.querySelector('meta[name="viewport"]');
if (viewport) viewport.setAttribute("content", "width=device-width, initial-scale=1.0, viewport-fit=cover");
local.get("uca_design").then(({ uca_design }) => fetch(ROOT + "designs/designs.json").then((r) => r.json()).then((designs) => {
  const d = designs.find((x) => x.id === uca_design);
  const p = (d && d.preview) || {};
  const bg = p.background || "#0b57d0";
  tag("meta", { name: "theme-color", content: bg });
  const dark = parseInt(bg.slice(1, 3), 16) + parseInt(bg.slice(3, 5), 16) + parseInt(bg.slice(5, 7), 16) < 384;
  tag("meta", { name: "apple-mobile-web-app-status-bar-style", content: dark ? "black-translucent" : "default" });
  // Pages génériques app/app.css (install, import, accueil) seulement : couleurs du design déjà
  // choisi, pour qu'elles ne retombent pas sur un bleu générique entre deux écrans du design.
  // Jamais sur designs/<id>/agenda.html : ces pages ont déjà leurs propres variables --surface etc.
  // pour toute l'interface (boutons, panneaux...), qu'un style inline (toujours prioritaire)
  // écraserait entièrement — exactement ce qui a rendu tous les boutons jaunes sur carnet.
  if (d && /\/app\/(install|import|index)\.html$/.test(location.pathname)) {
    const root = document.documentElement.style;
    [["--bg", "background"], ["--surface", "surface"], ["--accent", "accent"], ["--on-accent", "onAccent"],
      ["--text", "text"], ["--text-dim", "textDim"], ["--border", "border"]].forEach(([cssVar, key]) => {
      if (p[key]) root.setProperty(cssVar, p[key]);
    });
  }
})).catch(() => {});

if ("serviceWorker" in navigator) navigator.serviceWorker.register(ROOT + "sw.js", { scope: ROOT }).catch(() => {});

/* ---------- Mode Hors-Ligne & Indicateur Réseau Intelligent (Phase 1.1 & 1.4) ---------- */
function initNetworkWatcher() {
  let banner = null;

  function formatSyncDate(isoStr) {
    if (!isoStr) return "récemment";
    try {
      const d = new Date(isoStr);
      return window.UCA_when ? window.UCA_when(d) : d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    } catch (_) {
      return "récemment";
    }
  }

  function getBanner() {
    if (banner && document.body.contains(banner)) return banner;
    banner = document.getElementById("uca-offline-banner");
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "uca-offline-banner";
      banner.style.cssText =
        // En bas : en haut, le bandeau recouvrait le menu et la navigation tant que le téléphone restait hors connexion.
        "position:fixed;bottom:10px;left:10px;right:10px;border-radius:12px;z-index:99999;display:none;align-items:center;justify-content:center;gap:8px;" +
        "padding:7px 14px;font-size:12.5px;font-weight:700;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;" +
        "box-shadow:0 2px 10px rgba(0,0,0,0.3);transition:all 0.3s cubic-bezier(0.16,1,0.3,1);";
      if (document.body) document.body.appendChild(banner);
    }
    return banner;
  }

  function showOffline() {
    const b = getBanner();
    if (!b) return;
    const store = readAll();
    const syncTime = formatSyncDate(store.uca_last_sync);
    b.style.display = "flex";
    b.style.background = "#b45309"; // Amber / Orange foncé visible
    b.style.color = "#ffffff";
    b.innerHTML = `
      <span style="font-size:14px;">⚡</span>
      <span>Mode hors-ligne · Données en cache (${syncTime})</span>
      <button id="uca-retry-net" style="margin-left:6px;background:rgba(255,255,255,0.22);border:none;color:#fff;font-size:11px;font-weight:700;padding:2px 8px;border-radius:12px;cursor:pointer;">Réessayer</button>
    `;
    const btn = b.querySelector("#uca-retry-net");
    if (btn) {
      btn.onclick = () => {
        if (navigator.onLine) {
          showOnline();
        } else {
          b.style.transform = "scale(1.03)";
          setTimeout(() => { b.style.transform = "scale(1)"; }, 150);
        }
      };
    }
  }

  function showOnline() {
    const b = getBanner();
    if (!b || b.style.display === "none") return;
    b.style.background = "#15803d"; // Vert succès
    b.style.color = "#ffffff";
    b.innerHTML = `
      <span style="font-size:14px;">🟢</span>
      <span>Connexion rétablie · Données à jour</span>
    `;
    setTimeout(() => {
      b.style.opacity = "0";
      setTimeout(() => {
        b.style.display = "none";
        b.style.opacity = "1";
      }, 300);
    }, 2400);
  }

  window.addEventListener("offline", showOffline);
  window.addEventListener("online", showOnline);

  if (!navigator.onLine) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", showOffline);
    } else {
      showOffline();
    }
  }
}

initNetworkWatcher();

/* Messages d'erreurs humains et contextuels (Phase 1.4) */
window.UCA_FORMAT_ERROR = function (err) {
  if (!err) return "Une erreur inattendue est survenue.";
  const s = String(err.message || err);
  if (/Failed to fetch|NetworkError|offline|Internet/i.test(s)) {
    return "Pas de connexion Internet. Tes données enregistrées restent consultables en mode hors-ligne.";
  }
  if (/CAS|login|session|auth|authent/i.test(s)) {
    return "Ta session ENT UCA a expiré. Clique sur Synchroniser pour te reconnecter via le CAS.";
  }
  if (/maintenance|503|502|inaccessible/i.test(s)) {
    return "Le serveur Odin ou l'ENT est en maintenance momentanée. Réessaie dans quelques minutes.";
  }
  if (/aucun emploi du temps/i.test(s)) {
    return "Aucun emploi du temps n'a pu être chargé pour cette semaine sur ton compte.";
  }
  return s;
};
})();
