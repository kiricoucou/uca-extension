// © 2026 kiricoucou — tous droits réservés. Copie, réutilisation et entraînement d'IA interdits sans accord écrit : voir NOTICE.md.
// Firefox charge core/settings.js via manifest.background.scripts ; Chrome (service worker) ici.
if (typeof UCA_getSettings === "undefined" && typeof importScripts === "function") importScripts("core/settings.js");
if (typeof UCA_LANG === "undefined" && typeof importScripts === "function") { try { importScripts("core/lang.js"); } catch (e) { /* notifications en français */ } }
if (typeof UCA_GRADES === "undefined" && typeof importScripts === "function") importScripts("core/grades.js");
if (typeof UCA_MOODLE === "undefined" && typeof importScripts === "function") importScripts("core/moodle.js");
if (typeof UCA_MOODLE_SCAN === "undefined" && typeof importScripts === "function") importScripts("core/moodle-scan.js");
if (typeof UCA_STATUS === "undefined" && typeof importScripts === "function") importScripts("core/status.js");
if (typeof UCA_ADE === "undefined" && typeof importScripts === "function") importScripts("core/ade.js");
if (typeof UCA_ACTIVITY === "undefined" && typeof importScripts === "function") importScripts("core/activity.js");
if (typeof UCA_EDTDIFF === "undefined" && typeof importScripts === "function") importScripts("core/edtdiff.js");
if (typeof UCA_ABSTRACK === "undefined" && typeof importScripts === "function") importScripts("core/absence-track.js");
if (typeof UCA_VERROU === "undefined" && typeof importScripts === "function") { try { importScripts("core/verrou.js"); } catch (e) {} }
if (typeof UCA_TELEMETRY === "undefined" && typeof importScripts === "function") { try { importScripts("core/telemetry.js"); } catch (e) {} }
if (typeof UCA_SELFUPDATE === "undefined" && typeof importScripts === "function") { try { importScripts("core/selfupdate.js"); } catch (e) { /* Firefox : absent */ } }
// Contrôle d'intégrité (core/integrity.js) : s'il manque, c'est qu'un fichier de l'extension a été retiré (voir integrityCheck).
if (typeof UCA_INTEGRITY === "undefined" && typeof importScripts === "function") { try { importScripts("core/integrity.js"); } catch (e) { /* signalé par integrityCheck */ } }

const EDT_URL = "https://odin.iut.uca.fr/etudiants/?p=edt";
const ABSENCES_URL = "https://odin.iut.uca.fr/etudiants/?p=absences";
const NOTES_URL = "https://odin.iut.uca.fr/etudiants/?p=notes";
const CAS_URL = "https://ent.uca.fr/cas/login?service=" + encodeURIComponent("https://odin.iut.uca.fr/portail/");
const DATE_HEADER_RE = /\d{1,2}\s*(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)/i;
const LOGIN_WAIT_MS = 15 * 60 * 1000;
// Après un échec réel (pas une annulation), le bouton Synchroniser reste visuellement désactivé
// ce temps-là avant de réapparaître : évite de marteler une resynchro si Odin est en panne.
const SYNC_RETRY_COOLDOWN_MS = 10 * 1000;
// Odin lui-même peut répondre par une page d'erreur (service en panne, maintenance...) plutôt que
// par l'emploi du temps : repéré dans le texte de la page pour arrêter d'attendre tout de suite
// (sinon on patiente jusqu'au bout des relances en pensant que la page finira par se charger).
// Page de maintenance d'Odin (souvent servie en http, sans HTTPS) : « Site en maintenance. Les équipes sont
// mobilisées… Merci de ne pas ouvrir de ticket au support. » -> pas une panne ordinaire : on le dit tel quel.
function isMaintenance(text) {
  if (!text) return false;
  return /site en maintenance|[ée]quipes sont mobilis[ée]es|ne pas ouvrir de ticket|maintenance en cours/i.test(text.slice(0, 1500));
}
function isHttpOdin(url) {
  try { const u = new URL(url); return u.protocol === "http:" && u.hostname === "odin.iut.uca.fr"; } catch (e) { return false; }
}
const MAINTENANCE_MESSAGE = "Odin est en maintenance (les équipes de l'IUT y travaillent, inutile d'ouvrir un ticket). Ton ancien emploi du temps est conservé.";
function maintenanceError() {
  const e = new Error(MAINTENANCE_MESSAGE);
  e.serviceDown = true; e.maintenance = true;
  return e;
}
function looksLikeServiceError(text) {
  if (!text) return false;
  if (isMaintenance(text)) return true;
  const head = text.slice(0, 500);
  return /\b(404|500|502|503|504)\b/.test(head)
    || /page (introuvable|non trouv[ée]e)|erreur (serveur|interne)|service (indisponible|temporairement indisponible)|site (indisponible|en maintenance)|maintenance en cours|internal server error|not found|service unavailable|bad gateway|gateway timeout/i.test(head);
}

/* Notifications : absentes de Firefox pour Android (l'extension y fonctionne, sans alertes système). */
/* Où mène une notification Windows quand on la clique (ouverture de l'agenda). Les rappels portent le cours ou le devoir
   dans leur nom ; pour les autres, la cible est gardée à part (le service worker peut être arrêté entre-temps). */
const NOTIF_TARGETS = "uca_notif_targets";
const targetQuery = (open, keys) => `?open=${open}&focus=${encodeURIComponent(JSON.stringify(keys))}`;
async function notificationQuery(id) {
  if (id.startsWith("uca_rem|")) return targetQuery("agenda", [id.slice(8).replace(/#lead=\d+$/, "")]);
  if (id.startsWith("uca_exm|")) return targetQuery("agenda", [id.slice(8)]);
  if (id.startsWith("uca_tsk|")) return targetQuery("tasks", [id.slice(8)]);
  if (id.startsWith("uca_absence|")) return targetQuery("absences", ["absences"]);
  if (id.startsWith("uca_moodle_all|")) return targetQuery("notes", ["moodle"]);
  if (id.startsWith("uca_moodle|")) return `?open=notes&moodle=${encodeURIComponent(id.slice(11))}`;
  const saved = (await chrome.storage.local.get(NOTIF_TARGETS))[NOTIF_TARGETS] || {};
  return saved[id] || "";
}
async function rememberTarget(id, open, keys) {
  const saved = (await chrome.storage.local.get(NOTIF_TARGETS))[NOTIF_TARGETS] || {};
  const entries = Object.entries(saved).slice(-19).concat([[id, targetQuery(open, keys.slice(0, 20))]]);
  await chrome.storage.local.set({ [NOTIF_TARGETS]: Object.fromEntries(entries) });
}
function notify(id, options) {
  if (typeof chrome.notifications === "undefined" || !chrome.notifications.create) return;
  const show = (o) => { try { chrome.notifications.create(id, o); } catch (e) { /* une notification ratée ne doit jamais casser une synchro */ } };
  if (typeof UCA_LANG === "undefined" || !UCA_LANG.ready) return show(options);
  UCA_LANG.ready().then(() => {   // dans la langue choisie
    const t = UCA_LANG.tr, o = Object.assign({}, options);
    for (const k of ["title", "message", "contextMessage"]) if (o[k]) o[k] = t(o[k]);
    if (o.buttons) o.buttons = o.buttons.map((b) => Object.assign({}, b, { title: t(b.title) }));
    if (o.items) o.items = o.items.map((i) => ({ title: t(i.title), message: t(i.message) }));
    show(o);
  }, () => show(options));
}

/* Bandeaux posés sur les pages de l'université (récupération en cours, session d'un ami) : leurs textes sont remplacés par la
   traduction de la langue choisie. Fonction injectée, donc autonome ; « # » = un nombre. */
const OVERLAY_TEXTS = ["Extension UCA : récupération en cours", "Ne touche à rien sur cette page. Elle se fermera toute seule.", "Ouverture de ton planning ADE…", "Progression de la récupération",
  "Durée habituelle : # à # secondes.", "Ne touche pas à cette page !", "L'extension récupère tes notes Moodle. Ne la ferme pas et ne la recharge pas : retourne sur ton onglet, elle se fermera toute seule.",
  "Progression de la lecture des cours", "Recherche de la liste de tes cours…", "Cours lus", "Annuler la recherche", "Annulation…", "Recherche annulée", "C'est terminé !",
  "# / # cours lus (# %)", "# / # cours lus (# %) · encore environ # s", "# / # cours lus (# %) · encore environ # min", "# note", "# notes", "# note (déjà lu)", "# notes (déjà lu)", "non lu",
  "La récupération prend trop de temps. Tu peux fermer cette page et relancer la recherche.", "Tu as changé de session : cette page peut encore afficher l'ancien compte.",
  "Recharger la page", "Masquer", "ce n'est pas ton compte principal."];
function overlayTranslate(id, map) {
  const host = document.getElementById(id); if (!host || host.dataset.lang) return;
  host.dataset.lang = "1";
  const root = host.shadowRoot || host;
  const one = (s) => { const n = s.match(/\d+/g) || []; let i = 0; const v = map[s.replace(/\d+/g, "#")]; return v === undefined ? s : v.replace(/#/g, () => n[i++]); };
  const text = (n) => {
    const s = n.nodeValue.trim(); if (!s) return;
    let v = one(s);
    if (v === s) { const m = s.match(/^(.* (?:—|»\s*:) )(.+)$/); if (m) v = m[1] + one(m[2]); }
    if (v !== s) n.nodeValue = v;
  };
  const walk = (n) => {
    if (n.nodeType === 3) return text(n);
    if (n.nodeType === 1) { if (n.nodeName === "STYLE") return; const a = n.getAttribute("aria-label"); if (a && one(a) !== a) n.setAttribute("aria-label", one(a)); }
    n.childNodes.forEach(walk);
  };
  walk(root);
  new MutationObserver((l) => l.forEach((m) => (m.type === "characterData" ? text(m.target) : m.addedNodes.forEach(walk)))).observe(root, { subtree: true, childList: true, characterData: true });
}
async function translateOverlay(tabId, id, world) {
  if (typeof UCA_LANG === "undefined" || !UCA_LANG.ready) return;
  try {
    await UCA_LANG.ready(); if (UCA_LANG.lang === "fr") return;
    const map = {}; for (const t of OVERLAY_TEXTS) map[t] = UCA_LANG.tr(t);
    await chrome.scripting.executeScript({ target: { tabId }, func: overlayTranslate, args: [id, map], world: world || "ISOLATED" });
  } catch (e) { /* le bandeau reste en français */ }
}
const trNow = async (s) => { if (typeof UCA_LANG === "undefined" || !UCA_LANG.ready) return s; try { await UCA_LANG.ready(); return UCA_LANG.tr(s); } catch (e) { return s; } };
/* Fenêtres dessinées par nos scripts de contenu (accord demandé sur le site, site verrouillé). */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "UCA_TR" || !Array.isArray(msg.texts) || !sender || sender.id !== chrome.runtime.id) return false;
  Promise.all(msg.texts.slice(0, 12).map((t) => trNow(String(t).slice(0, 600)))).then((texts) => sendResponse({ texts }));
  return true;
});

/* Synchro lancée par l'utilisateur (bouton) : il regarde l'écran, pas de notification système, tout va dans la
   cloche de l'agenda. Synchro automatique (alarme) : une seule notification groupée, cours à venir seulement. */
let manualSync = false;

/* Journal d'activité (cloche de l'agenda) : on y garde tout, y compris les changements sur des cours passés. */
async function logActivity(entries) {
  if (!entries.length) return;
  const { uca_activity, uca_activity_dismissed } = await chrome.storage.local.get(["uca_activity", "uca_activity_dismissed"]);
  const st = await UCA_getSettings();
  const all = UCA_ACTIVITY.merge(uca_activity, entries, Date.now(), { keepDays: st.activityKeepDays, dismissed: uca_activity_dismissed });
  await chrome.storage.local.set({ uca_activity: all });
  broadcast({ type: "UCA_ACTIVITY", activity: all });
}

function broadcast(msg) {
  try { chrome.runtime.sendMessage(msg).catch(() => {}); } catch (e) { /* no listener open, fine */ }
}

/* ============ Vérification de mise à jour (dépôt GitHub) ============
   Compare la version chargée (chrome.runtime.getManifest().version, figée en mémoire
   depuis le dernier chargement/reload de l'extension) au manifest.json de la branche
   main sur GitHub. Vérifié au démarrage puis toutes les 5 min via chrome.alarms.
   Important : une extension chargée "non empaquetée" ne peut pas se réécrire elle-même
   depuis du JS (aucune API Chrome ne le permet, et ce serait de l'exécution de code
   distant non vérifié). "Mettre à jour" ne peut donc que recharger l'extension depuis
   les fichiers déjà présents sur le disque (chrome.runtime.reload()) — si le dossier
   local n'a pas été mis à jour (git pull / nouveau téléchargement), le reload seul ne
   suffit pas. Voir UPDATES.md à la racine du dépôt. */
const MANIFEST_RAW_URL = "https://raw.githubusercontent.com/kiricoucou/uca-extension/main/manifest.json";
const UPDATE_ALARM = "uca_update_check";

function compareVersions(a, b) {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x - y;
  }
  return 0;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// Un essai, sans effet de bord sur le stockage : juste "ça a marché ou pas".
async function fetchLatestVersion() {
  const res = await fetch(MANIFEST_RAW_URL + "?t=" + Date.now(), { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const remote = await res.json();
  if (!remote || !remote.version) throw new Error("manifest.json sans version");
  // Format strict : cette valeur finit dans une commande à coller dans un terminal (core/updategate.js).
  if (!/^\d{1,4}(\.\d{1,5}){1,3}$/.test(String(remote.version))) throw new Error("manifest.json : version invalide");
  return String(remote.version);
}

/* Paquet des magasins (addons.mozilla.org, Chrome Web Store) : le fichier store-build.txt n'existe que dans
   ce paquet (tests/build_firefox.py --store). Le magasin gère les mises à jour : pas de comparaison avec GitHub,
   pas de bouton « Mettre à jour ». */
let storeBuild = null;
async function isStoreBuild() {
  if (storeBuild === null) {
    // Firefox répond « ok » (fichier vide) pour une ressource absente de l'extension : on exige aussi le texte du fichier.
    try { const r = await fetch(chrome.runtime.getURL("store-build.txt")); storeBuild = r.ok && /magasins/.test(await r.text()); } catch (e) { storeBuild = false; }
  }
  return storeBuild;
}

/* Intégrité de l'extension (voir core/integrity.js) : version du code = version du manifeste, fichiers = fichiers publiés
   (liste signée par le projet). Le résultat est rangé dans uca_integrity ; core/updategate.js verrouille l'extension s'il signale
   une modification. Jamais bloquant en cas de panne de réseau, de paquet de magasin ou de copie de développement (uca_dev). */
async function integrityCheck(opts) {
  try {
    if (await isStoreBuild()) return;
    if (typeof UCA_INTEGRITY === "undefined") {
      const d = await chrome.storage.local.get("uca_dev");
      if (!d.uca_dev) await chrome.storage.local.set({ uca_integrity: { at: Date.now(), tampered: true, build: null, files: ["core/integrity.js"], reasons: ["Le fichier core/integrity.js (contrôle d'intégrité) est absent ou illisible."] } });
      return;
    }
    await UCA_INTEGRITY.run(Object.assign({ network: true }, opts || {}));
  } catch (e) { /* un contrôle qui échoue ne bloque jamais l'utilisateur */ }
}
// Version réellement installée : la plus ancienne du manifeste et du code (modifier seulement manifest.json ne change donc rien).
function installedVersion() {
  return typeof UCA_INTEGRITY !== "undefined" ? UCA_INTEGRITY.effectiveVersion() : chrome.runtime.getManifest().version;
}

async function checkForUpdate(opts) {
  const current = installedVersion();
  if (await isStoreBuild()) {
    await chrome.storage.local.set({ uca_store_build: true, uca_current_version: current, uca_update_available: false, uca_update_check_failed: null });
    broadcast({ type: "UCA_UPDATE_STATE", current, latest: current, updateAvailable: false });
    return;
  }
  chrome.storage.local.remove("uca_store_build");
  let latest = null, lastError = null;
  // Un échec isolé (réseau lent, DNS...) ne doit pas faire croire que la vérification "ne marche
  // pas" : un deuxième essai après une courte pause avant d'abandonner et de le signaler vraiment.
  for (let i = 0; i < 2 && !latest; i++) {
    if (i) await sleep(1200);
    try { latest = await fetchLatestVersion(); } catch (e) { lastError = e; }
  }
  await integrityCheck(opts && opts.full ? { full: true } : null);
  if (!latest) {
    await chrome.storage.local.set({ uca_update_check_failed: String(lastError), uca_update_checked_at: new Date().toISOString() });
    broadcast({ type: "UCA_UPDATE_STATE", current, latest: null, updateAvailable: false, error: String(lastError) });
    return;
  }
  const updateAvailable = compareVersions(current, latest) < 0;
  await chrome.storage.local.set({
    uca_current_version: current,
    uca_latest_version: latest,
    uca_update_available: updateAvailable,
    uca_update_checked_at: new Date().toISOString(),
    uca_update_check_failed: null,
  });
  broadcast({ type: "UCA_UPDATE_STATE", current, latest, updateAvailable });
  if (updateAvailable) forceUpdate(latest);
}

/* Mise à jour forcée dès qu'elle est détectée. Une extension chargée en mode développeur ne peut pas réécrire
   ses propres fichiers : (1) si le dossier sur le disque est déjà plus récent (git pull, dossier remplacé), on
   recharge tout de suite ; (2) sinon on ouvre une seule fois par version la page de téléchargement, qui lance le
   ZIP toute seule (?auto=1). Jamais en boucle : une version n'est « forcée » qu'une fois. */
/* Téléchargement du ZIP publié pour la mise à jour automatique (les pages de l'extension ont connect-src 'self' : c'est le
   service worker, qui a le droit d'hôte raw.githubusercontent.com, qui télécharge et renvoie le paquet en base64). */
async function fetchPackageBuffer() {
  const url = (typeof UCA_SELFUPDATE !== "undefined" ? UCA_SELFUPDATE.PACKAGE_URL : "https://raw.githubusercontent.com/kiricoucou/uca-extension/main/extension/uca-extension-chrome.zip") + "?t=" + Date.now();
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error("Téléchargement impossible (HTTP " + r.status + ").");
  return await r.arrayBuffer();
}
async function fetchSignatureText() {
  const url = (typeof UCA_SELFUPDATE !== "undefined" ? UCA_SELFUPDATE.SIG_URL : "https://raw.githubusercontent.com/kiricoucou/uca-extension/main/extension/uca-extension-chrome.zip.sig") + "?t=" + Date.now();
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error("Signature du paquet introuvable (HTTP " + r.status + ").");
  return await r.text();
}
/* Page « Statut » du site : état de l'installation, après accord de l'utilisateur (fenêtre du pont de contenu). Seulement des
   oui / non, un numéro de version et la date de la dernière synchro : ni cours, ni note, ni identifiant, ni chemin. */
async function installHealth() {
  const d = await chrome.storage.local.get(["uca_integrity", "uca_pilot_ok", "uca_last_sync", "uca_session_expired"]);
  let journal = "";
  try { const r = await fetch(chrome.runtime.getURL("pilote-journal.txt"), { cache: "no-store" }); if (r.ok) journal = await r.text(); } catch (e) { /* pas de journal */ }
  if (!/^pilote : /.test(journal)) journal = "";
  let folder = !!journal;
  if (!folder && typeof UCA_SELFUPDATE !== "undefined") { try { folder = await UCA_SELFUPDATE.hasFolder(); } catch (e) { /* Firefox */ } }
  const wanted = chrome.runtime.getManifest().host_permissions || [];
  const missing = [];
  for (const origin of wanted) {
    try { if (!(await chrome.permissions.contains({ origins: [origin] }))) missing.push(origin.replace(/^https?:\/\//, "").replace(/\/\*$/, "")); } catch (e) { /* API absente */ }
  }
  const i = d.uca_integrity || {};
  const result = /^résultat : (.*)$/m.exec(journal);
  const at = d.uca_last_sync ? new Date(d.uca_last_sync).getTime() : 0;
  return {
    integrity: i.tampered ? "modified" : i.skipped ? "skipped" : i.checked ? "ok" : "unchecked",
    pilot: !!(d.uca_pilot_ok || journal),
    pilotResult: result ? result[1].trim().slice(0, 40) : "",
    folder,
    lastSync: at || 0,
    sessionExpired: !!d.uca_session_expired,
    missing,
  };
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "UCA_HEALTH") return false;
  if (!sender || sender.id !== chrome.runtime.id || !sender.tab) return false;
  installHealth().then((health) => sendResponse({ ok: true, health })).catch(() => sendResponse({ ok: false }));
  return true;
});

/* Page « Statut » du site : l'utilisateur a autorisé la mise à jour (fenêtre du pont de contenu) puis le site a écrit les
   fichiers dans le dossier de l'extension ; on recharge pour appliquer. Seul le pont de contenu de cette extension peut le demander. */
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== "UCA_RELOAD_EXTENSION") return false;
  if (!sender || sender.id !== chrome.runtime.id || !sender.tab) return false;
  if (sessionSnapshotMem) return false;   // jamais pendant la connexion d'un autre compte
  chrome.runtime.reload();
  return false;
});
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "UCA_FETCH_PACKAGE_SIG") return false;
  if (sender && sender.id && sender.id !== chrome.runtime.id) return false;
  fetchSignatureText().then((sig) => sendResponse({ ok: true, sig })).catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
  return true;
});
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "UCA_FETCH_PACKAGE") return false;
  fetchPackageBuffer().then((buf) => {
    const a = new Uint8Array(buf); let bin = "";
    for (let i = 0; i < a.length; i += 0x8000) bin += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
    sendResponse({ ok: true, b64: btoa(bin) });
  }).catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
  return true;
});

const isBeta = () => /beta/i.test(chrome.runtime.getManifest().version_name || "");   // bêta locale : jamais de mise à jour automatique
async function forceUpdate(latest) {
  if (isBeta()) return;
  if (sessionSnapshotMem) return;   // connexion d'un autre compte en cours : recharger perdrait la session principale mise de côté
  try {
    // Dossier déjà autorisé (mise à jour automatique) : on télécharge, on applique et on recharge sans rien demander.
    if (typeof UCA_SELFUPDATE !== "undefined" && UCA_SELFUPDATE.supported(false) && !(await isStoreBuild())) {
      try { if (await UCA_SELFUPDATE.run({ interactive: false, getPackage: fetchPackageBuffer, getSignature: fetchSignatureText })) { chrome.runtime.reload(); return; } } catch (e) { /* on retombe sur la page de mise à jour */ }
    }
    const disk = await (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json();
    if (compareVersions(chrome.runtime.getManifest().version, disk.version) < 0 && compareVersions(disk.version, latest) >= 0) { chrome.runtime.reload(); return; }
    const { uca_update_forced } = await chrome.storage.local.get("uca_update_forced");
    if (uca_update_forced === latest) return;
    await chrome.storage.local.set({ uca_update_forced: latest });
    await chrome.tabs.create({ url: "https://kiricoucou.github.io/uca-extension/extension/?auto=1#maj" });
  } catch (e) { /* réessai à la prochaine vérification */ }
}

/* Verrou « mise à jour obligatoire » : tant que la version installée est plus ancienne que la dernière connue
   (uca_latest_version, jamais effacée par un échec réseau), aucune synchro n'est lancée (voir aussi core/updategate.js). */
let updateLocked = false;
async function refreshUpdateLock() {
  const d = await chrome.storage.local.get(["uca_store_build", "uca_latest_version", "uca_integrity"]);
  updateLocked = !d.uca_store_build && ((!!d.uca_latest_version && compareVersions(installedVersion(), d.uca_latest_version) < 0) || !!(d.uca_integrity && d.uca_integrity.tampered));
}
refreshUpdateLock();
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && (c.uca_latest_version || c.uca_store_build || c.uca_update_available || c.uca_integrity)) refreshUpdateLock(); });
const LOCK_MESSAGE = "Mise à jour obligatoire : mets l'extension à jour pour l'utiliser.";

/* « Mettre à jour » : recharger ne sert que si les fichiers sur le disque sont déjà plus récents
   (git pull, nouveau dossier décompressé). manifest.json est relu sur le disque (fetch, pas
   getManifest() qui reste figé) : s'il est encore ancien, on ouvre la page d'aide qui explique
   comment récupérer la nouvelle version au lieu d'un rechargement qui ne changerait rien. */
const HELP_UPDATE_URL = "https://kiricoucou.github.io/uca-extension/extension/#maj";
async function applyExtensionUpdate() {
  if (isBeta() || await isStoreBuild()) return;
  if (sessionSnapshotMem) return;
  try {
    const disk = await (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json();
    const { uca_latest_version } = await chrome.storage.local.get("uca_latest_version");
    if (uca_latest_version && compareVersions(disk.version, uca_latest_version) < 0) {
      await chrome.tabs.create({ url: HELP_UPDATE_URL });
      return;
    }
  } catch (e) { /* on tente quand même le rechargement */ }
  chrome.runtime.reload();
}

/* ============ Design choisi (registre designs/designs.json) ============
   Chaque design est un dossier (HTML/CSS/assets + design.js) ; la logique est dans core/.
   L'id choisi est stocké dans uca_design ; un id absent du registre renvoie au sélecteur. */
const ICON_SIZES = [16, 32, 48, 128];
function iconPaths(dir) {
  const out = {};
  ICON_SIZES.forEach((s) => { out[s] = `${dir}/icon${s}.png`; });
  return out;
}
async function loadDesigns() {
  const res = await fetch(chrome.runtime.getURL("designs/designs.json"));
  return res.json();
}
/* Un design retiré du registre (ex. « bulletin », remplacé par « lumen ») est migré via son champ "replaces". */
function findDesign(designs, id) {
  return designs.find((d) => d.id === id) || designs.find((d) => Array.isArray(d.replaces) && d.replaces.includes(id));
}
async function applyDesign() {
  const [{ uca_design }, designs] = await Promise.all([chrome.storage.local.get("uca_design"), loadDesigns()]);
  const design = findDesign(designs, uca_design);
  if (design && design.id !== uca_design) await chrome.storage.local.set({ uca_design: design.id });
  if (!design) {
    await chrome.action.setPopup({ popup: "choose.html" });
    await chrome.action.setIcon({ path: iconPaths("icons") });
    return null;
  }
  await chrome.action.setPopup({ popup: `${design.folder}/popup.html` });
  await chrome.action.setIcon({ path: iconPaths(`${design.folder}/icons`) });
  return design;
}
async function setDesign(id) {
  const designs = await loadDesigns();
  if (!designs.some((d) => d.id === id)) throw new Error("Design inconnu : " + id);
  await chrome.storage.local.set({ uca_design: id });
  return applyDesign();
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "UCA_SET_DESIGN") return false;
  setDesign(msg.id)
    .then((design) => sendResponse({ ok: true, folder: design.folder }))
    .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
  return true;
});
/* Bouton « Ouvrir l'agenda » des pages du site (merci.html) : ouvre l'agenda du design choisi (ou le sélecteur). */
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== "UCA_OPEN_AGENDA" || !sender || !sender.tab) return false;
  // Délai minimal entre deux ouvertures demandées par une page (anti-inondation d'onglets).
  if (Date.now() - (globalThis.__ucaLastOpenAgenda || 0) < 4000) return false;
  globalThis.__ucaLastOpenAgenda = Date.now();
  (async () => {
    // Ouverture automatique (installateur) : une seule fois, et pas si l'agenda vient déjà de s'ouvrir à l'installation.
    if (msg.auto) {
      const { uca_agenda_opened_at } = await chrome.storage.local.get("uca_agenda_opened_at");
      if (uca_agenda_opened_at && Date.now() - uca_agenda_opened_at < 120000) return;
    }
    const design = await currentDesign();
    await chrome.storage.local.set({ uca_agenda_opened_at: Date.now() });
    chrome.tabs.create({ url: chrome.runtime.getURL(design ? `${design.folder}/agenda.html` : "choose.html?tab=1") });
  })();
  return false;
});
/* Première installation : aucun design n'est imposé. L'assistant (choose.html) s'ouvre : où sont les notes, quelle interface, quel
   design ; l'agenda s'ouvre après le choix. Un design déjà connu (réinstallation) est respecté et l'agenda s'ouvre directement. */
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "update") {
    try {
      const cur = chrome.runtime.getManifest().version;
      const prev = details.previousVersion || "";
      const st = await chrome.storage.local.get(["uca_reload_reopen", "uca_design"]);
      if (prev && prev !== cur) {
        await chrome.storage.local.set({
          uca_just_updated: { from: prev, to: cur, at: Date.now() },
          uca_update_available: false,
        });
      }
      await chrome.storage.local.remove(["uca_pilot_run", "uca_pilot_pending", "uca_reload_reopen"]);
      if (st.uca_reload_reopen) {
        let url = chrome.runtime.getURL("settings.html");
        if (st.uca_reload_reopen !== "settings") {
          const designs = await loadDesigns().catch(() => []);
          const chosen = findDesign(designs, st.uca_design) || designs.find((d) => d.id === "studio");
          if (chosen) url = chrome.runtime.getURL(`${chosen.folder}/agenda.html`);
        }
        chrome.tabs.create({ url });
      }
    } catch (_) {}
    return;
  }
  if (details.reason !== "install") return;
  try {
    const [{ uca_design }, designs] = await Promise.all([chrome.storage.local.get("uca_design"), loadDesigns()]);
    const chosen = findDesign(designs, uca_design);
    if (chosen) {
      await applyDesign();
      await chrome.storage.local.set({ uca_agenda_opened_at: Date.now() });
      await chrome.tabs.create({ url: chrome.runtime.getURL(`${chosen.folder}/agenda.html`) });
      return;
    }
  } catch (e) { /* retombe sur le sélecteur */ }
  chrome.tabs.create({ url: chrome.runtime.getURL("choose.html?tab=1") });
});
chrome.runtime.onStartup.addListener(applyDesign);
applyDesign();

chrome.alarms.create(UPDATE_ALARM, { periodInMinutes: 5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === UPDATE_ALARM) {
    checkForUpdate();
    checkAnnouncements();
  }
});
chrome.runtime.onStartup.addListener(() => {
  checkForUpdate();
  checkAnnouncements();
});
chrome.runtime.onInstalled.addListener(() => {
  checkForUpdate();
  checkAnnouncements();
});
checkForUpdate();
checkAnnouncements();

const ANNOUNCES_RAW_URL = "https://raw.githubusercontent.com/kiricoucou/uca-extension/main/annonces.json";
const ANNOUNCES_FALLBACK_URL = "https://kiricoucou.github.io/uca-extension/annonces.json";

async function checkAnnouncements() {
  try {
    const ts = Date.now();
    let res = null;
    try {
      res = await fetch(`${ANNOUNCES_RAW_URL}?t=${ts}`, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
    } catch (_) {
      try {
        res = await fetch(`${ANNOUNCES_FALLBACK_URL}?t=${ts}`, { cache: "no-store" });
        if (!res.ok) throw new Error("HTTP " + res.status);
      } catch (e) {
        try {
          res = await fetch(chrome.runtime.getURL("annonces.json"), { cache: "no-store" });
        } catch (_) {
          return;
        }
      }
    }
    if (!res || !res.ok) return;
    const data = await res.json();
    const list = Array.isArray(data.annonces) ? data.annonces : [];
    if (!list.length) return;

    const unsigned = (l) => JSON.stringify((Array.isArray(l) ? l : []).map((a) => Object.assign({}, a, { _signe: undefined })));
    list.forEach((a) => { if (a) delete a._signe; });
    const { uca_annonces: known } = await chrome.storage.local.get("uca_annonces");
    if (unsigned(known) !== unsigned(list)) await chrome.storage.local.set({ uca_annonces: list });

    const now = Date.now();
    const active = list.filter((a) => {
      if (!a.active) return false;
      if (a.diffusion) {
        if (a.diffusion.debut && Date.parse(a.diffusion.debut) > now) return false;
        if (a.diffusion.fin && Date.parse(a.diffusion.fin) < now) return false;
      }
      return true;
    });

    if (active.length) {
      const entries = active.map((ann) => {
        const text = ann.contenu ? (ann.contenu.sous_titre || "") : "";
        const at = ann.diffusion && ann.diffusion.debut ? Date.parse(ann.diffusion.debut) || now : now;
        return {
          id: `ann|${ann.id}`,
          at: at,
          kind: "announcement",
          type: "announcement",
          title: (ann.contenu && ann.contenu.titre) || "Annonce",
          text: text,
          day: new Date(at).toISOString().slice(0, 10),
          past: false,
          kept: true,
        };
      });
      await logActivity(entries);
    }
  } catch (_) {}
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch (e) { return ""; }
}

// Compare le hostname exact : CAS_URL contient "odin.iut.uca.fr" en clair dans ?service=,
// une simple sous-chaîne se déclencherait dès la page de login.
// Interroge l'onglet chaque seconde au lieu d'attendre un événement onUpdated : quand la session
// CAS est déjà ouverte, la redirection vers Odin peut finir avant que l'écouteur soit posé, et
// l'événement est alors perdu (la fenêtre restait sur Odin sans que rien ne se passe).
// loginDone : l'utilisateur a cliqué "J'y suis" (UCA_LOGIN_DONE), on arrête d'attendre.
let loginDone = null;
async function waitForUrlContains(tabId, host, timeoutMs) {
  const end = Date.now() + timeoutMs;
  let manual = false;
  loginDone = () => { manual = true; };
  try {
    while (Date.now() < end) {
      const tab = await chrome.tabs.get(tabId);
      if (hostOf(tab.url || tab.pendingUrl || "") === host || manual) return tab.url;
      await sleep(1000);
    }
    throw new Error("timeout");
  } finally { loginDone = null; }
}

async function waitForComplete(tabId, timeoutMs) {
  const end = Date.now() + timeoutMs;
  await sleep(300);
  while (Date.now() < end) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === "complete") return;
    await sleep(500);
  }
  throw new Error("timeout");
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function extractScheduleText(tabId) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => (document.body ? document.body.innerText : "")
  });
  return (results && results[0] && results[0].result) || "";
}

/* La page Odin affiche d'abord l'accueil (ou un squelette vide) puis remplace le
   contenu en AJAX une fois l'emploi du temps chargé. "complete" du navigateur
   arrive avant ça : on réessaie l'extraction jusqu'à voir un vrai en-tête de date. */
async function extractScheduleTextWithRetry(tabId, tries, delayMs) {
  let last = "";
  for (let i = 0; i < tries; i++) {
    last = await extractScheduleText(tabId);
    if (DATE_HEADER_RE.test(last)) return last;
    if (isMaintenance(last)) throw maintenanceError();
    if (looksLikeServiceError(last)) {
      const e = new Error("Le service Odin semble indisponible (erreur renvoyée par le site).");
      e.serviceDown = true;
      throw e;
    }
    await sleep(delayMs);
  }
  return last;
}

async function navigateAndScrape(tabId) {
  await chrome.tabs.update(tabId, { url: EDT_URL });
  await waitForComplete(tabId, 45000);
  return extractScheduleTextWithRetry(tabId, 60, 1000);
}

async function trySilentResync(friendId) {   // friendId : lecture de la session d'un ami, le compte affiché n'est pas marqué expiré
  broadcast({ type: "UCA_SYNC_PROGRESS", stage: "resync" });
  let tab, closedByUser = false;
  // L'onglet silencieux (active:false) reste visible dans la barre d'onglets : un utilisateur
  // peut le fermer en le prenant pour une erreur. Fermeture détectée -> annulation nette plutôt
  // que de laisser le code suivant échouer en silence et enchaîner sur une fenêtre de connexion
  // complète surprise (voir trySilentResync catch ci-dessous et handleSync).
  const onRemoved = (tabId) => { if (tab && tabId === tab.id) closedByUser = true; };
  chrome.tabs.onRemoved.addListener(onRemoved);
  try {
    tab = await openReadTab(EDT_URL);
    await waitForComplete(tab.id, 30000);
    const fresh = await chrome.tabs.get(tab.id);
    const url = fresh.url || "";
    if (hostOf(url) === "ent.uca.fr") {
      await chrome.tabs.remove(tab.id);
      if (!friendId) {
        await chrome.storage.local.set({ uca_session_expired: true });
        await setSessionExpiredFlag(await activeSessionId(), true);
      }
      return null;
    }
    const text = await extractScheduleTextWithRetry(tab.id, 25, 800);
    await chrome.tabs.remove(tab.id);
    return text;
  } catch (e) {
    chrome.tabs.onRemoved.removeListener(onRemoved);
    if (tab) { try { await chrome.tabs.remove(tab.id); } catch (_) {} }
    if (closedByUser) { const err = new Error("Synchronisation annulée."); err.cancelled = true; throw err; }
    if (e && e.serviceDown) throw e;
    return null;
  } finally {
    chrome.tabs.onRemoved.removeListener(onRemoved);
  }
}

let loginAbort = null;   // annule la connexion en attente (nouvelle demande de connexion : l'ancienne ne bloque plus)
async function fullLogin(privateWindow, more) {
  broadcast({ type: "UCA_SYNC_PROGRESS", stage: "login-opening" });
  // Sans API windows (Firefox pour Android) : la connexion se fait dans un onglet normal.
  const useWindow = typeof chrome.windows !== "undefined" && !!chrome.windows.create && !!chrome.windows.onRemoved;
  if (privateWindow) {
    // Compte secondaire : fenêtre privée = jar de cookies à part, la session ENT du compte principal n'est jamais touchée.
    let allowed = false;
    try { allowed = useWindow && !!(await chrome.extension.isAllowedIncognitoAccess()); } catch (e) { allowed = false; }
    if (!allowed) throw new Error("Pour te connecter avec un autre compte sans quitter ta session, autorise l'extension en navigation privée (page des extensions, Détails, « Autoriser en navigation privée »).");
  }
  let surface, tab;
  if (useWindow) { surface = await chrome.windows.create(await inStore({ url: CAS_URL, type: "popup", width: 480, height: 700, incognito: !!privateWindow })); tab = surface.tabs[0]; }
  else { tab = await chrome.tabs.create(await inStore({ url: CAS_URL, active: true })); surface = { id: tab.id }; }
  if (tab && tab.id != null) verrouExemptTabs.add(tab.id);
  const removed = useWindow ? chrome.windows.onRemoved : chrome.tabs.onRemoved;
  let closedByUser = false;
  const onClosed = (id) => { if (id === surface.id) closedByUser = true; };
  removed.addListener(onClosed);
  try {
    broadcast({ type: "UCA_SYNC_PROGRESS", stage: "login-waiting" });
    // Fenêtre (ou onglet) fermée par l'utilisateur pendant l'attente de connexion : on abandonne tout de suite
    // (sinon le verrou de synchro resterait pris jusqu'à LOGIN_WAIT_MS et aucune nouvelle synchro
    // ne passerait). Fermée plus tard (pendant navigateAndScrape ci-dessous) : les appels sur cet
    // onglet échouent naturellement, repérés via closedByUser dans le catch.
    let onRaceClosed;
    const closed = new Promise((_, reject) => {
      onRaceClosed = (id) => { if (id === surface.id) { const e = new Error("Fenêtre de connexion fermée."); e.cancelled = true; reject(e); } };
      removed.addListener(onRaceClosed);
      loginAbort = () => { try { onRaceClosed(surface.id); } catch (e) { /* déjà fermée */ } };
    });
    try {
      await Promise.race([waitForUrlContains(tab.id, "odin.iut.uca.fr", LOGIN_WAIT_MS), closed]);
    } finally {
      removed.removeListener(onRaceClosed);
    }
    broadcast({ type: "UCA_SYNC_PROGRESS", stage: "scraping" });
    const text = await navigateAndScrape(tab.id);
    if (more) await more(tab.id).catch((e) => diag("ami-echec", String((e && e.message) || e).slice(0, 120)));
    await chrome.tabs.remove(tab.id);
    return text;
  } catch (e) {
    try { await chrome.tabs.remove(tab.id); } catch (_) {}
    if (closedByUser && !e.cancelled) { const err = new Error("Fenêtre de connexion fermée."); err.cancelled = true; throw err; }
    throw e;
  } finally {
    removed.removeListener(onClosed);
    loginAbort = null;
  }
}

/* ============ Emploi du temps de la classe (ADE, edt.uca.fr) ============
   Ton planning ADE (/direct/myplanning.jsp?projectId=N) montre déjà TOUTE la classe (tous les TD et TP). Une mini fenêtre CAS
   (comme pour Odin) l'ouvre avec ta session ; la page génère elle-même le lien iCalendar (« Exporter » > « Générer URL »), qu'on
   lit. Ce lien ne contient aucun jeton, seulement les numéros de ressources de la classe : il est gardé (uca_ade_url), puis
   chaque synchro relit l'export en HTTPS sans cookie ni nouvelle connexion. N = projet de l'année (ADE_PROJECT_ID) ; si
   l'année a changé, les deux suivants sont essayés. Aucune liste de formations n'est stockée ni affichée. */
const ADE_CAS_URL = "https://ent.uca.fr/cas/login?service=" + encodeURIComponent("http://edt.uca.fr/direct/myplanning.jsp");
const ADE_PROJECT_ID = 4;   // 2026-2027 ; à passer à 5 pour 2027-2028 (les numéros de projet suivants sont aussi essayés)

/* Bouclier : pendant que l'extension pilote la page ADE, tout clic ou touche RÉEL de l'utilisateur est bloqué (les clics de
   l'extension sont des événements non « de confiance » : ils passent). Une carte explique d'attendre ; la fenêtre se ferme seule.
   Fonction autonome (injectée par executeScript). */
function adeShieldPage() {
  if (document.getElementById("ucaAdeShield")) return true;
  const root = document.createElement("div"); root.id = "ucaAdeShield"; root.setAttribute("role", "alertdialog");
  root.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(12,22,40,.78);cursor:progress;";
  const card = document.createElement("div");
  card.style.cssText = "width:min(86vw,540px);padding:22px 26px;border-radius:16px;background:#fff;color:#14213d;font:600 16px/1.5 system-ui,sans-serif;text-align:center;box-shadow:0 12px 40px rgba(0,0,0,.45)";
  const h = document.createElement("div"); h.textContent = "Extension UCA : récupération en cours"; h.style.cssText = "font-size:19px;font-weight:800;margin-bottom:8px";
  const p = document.createElement("div"); p.textContent = "Ne touche à rien sur cette page. Elle se fermera toute seule.";
  const label = document.createElement("div"); label.id = "ucaAdeShieldLabel"; label.textContent = "Ouverture de ton planning ADE…"; label.style.cssText = "margin-top:14px;font-size:14px;font-weight:700;color:#1a56b0";
  const track = document.createElement("div"); track.id = "ucaAdeShieldTrack"; track.setAttribute("role", "progressbar"); track.setAttribute("aria-valuemin", "0"); track.setAttribute("aria-valuemax", "100"); track.setAttribute("aria-valuenow", "20"); track.setAttribute("aria-label", "Progression de la récupération");
  track.style.cssText = "margin-top:8px;height:16px;border-radius:999px;background:#dbe4f3;overflow:hidden";
  const fill = document.createElement("div"); fill.id = "ucaAdeShieldFill"; fill.style.cssText = "height:100%;width:20%;border-radius:999px;background:linear-gradient(90deg,#1a73e8,#26a69a);transition:width .35s ease";
  track.appendChild(fill);
  const pct = document.createElement("div"); pct.id = "ucaAdeShieldPct"; pct.textContent = "20 %"; pct.style.cssText = "margin-top:6px;font-size:22px;font-weight:800;color:#14213d";
  const hint = document.createElement("div"); hint.textContent = "Durée habituelle : 10 à 30 secondes."; hint.style.cssText = "margin-top:2px;font-size:12.5px;font-weight:500;color:#5b6577";
  card.append(h, p, label, track, pct, hint); root.appendChild(card);
  const block = (e) => { if (e.isTrusted) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); } };
  ["mousedown", "mouseup", "click", "dblclick", "contextmenu", "wheel", "touchstart", "touchend", "keydown", "keyup", "keypress"].forEach((t) => window.addEventListener(t, block, { capture: true, passive: false }));
  document.documentElement.appendChild(root);
  return true;
}

/* Met à jour la barre du bouclier (jamais en arrière). Autonome (injectée par executeScript). */
function adeShieldProgress(value, text) {
  const fill = document.getElementById("ucaAdeShieldFill"); if (!fill) return false;
  const now = Number(document.getElementById("ucaAdeShieldTrack").getAttribute("aria-valuenow")) || 0;
  const v = Math.max(now, Math.min(100, Math.round(value)));
  fill.style.width = v + "%";
  document.getElementById("ucaAdeShieldTrack").setAttribute("aria-valuenow", String(v));
  document.getElementById("ucaAdeShieldPct").textContent = v + " %";
  if (text) document.getElementById("ucaAdeShieldLabel").textContent = text;
  return true;
}

/* Exécutée DANS la page ADE (injectée par executeScript, donc autonome) : trouve le bouton d'export, génère l'adresse et la
   renvoie. Sur index.jsp la barre d'outils (imprimer, exporter, flux, config) est sous la liste des ressources, à gauche ;
   elle n'est donc pas repérée par sa position (qui change selon la page) mais par sa forme : un groupe d'au moins deux
   boutons-icônes `table.x-btn.x-btn-icon` proches les uns des autres, l'exportation étant toujours le deuxième du groupe. */
async function adePageDiscover() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));   // indispensable ici : la page ADE ne voit pas les fonctions de ce fichier
  const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(250); } return null; };
  const visible = (e) => !!e && !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const byText = (re) => [...document.querySelectorAll("button")].find((b) => re.test(b.textContent || "") && visible(b));
  const noResource = () => /sélectionner une ressource/i.test(document.body.innerText || "");
  const close = async () => { const b = byText(/^(Fermer|Annuler|Ok)$/i); if (b) { b.click(); await sleep(300); } };
  const toolbarGroup = () => {
    const icons = [...document.querySelectorAll("table.x-btn.x-btn-icon")].filter(visible)
      .map((t) => ({ t, r: t.getBoundingClientRect() })).sort((a, b) => a.r.left - b.r.left || a.r.top - b.r.top);
    for (let i = 0; i < icons.length; i++) {
      const groupe = [icons[i]];
      for (let j = i + 1; j < icons.length; j++) {
        const prev = groupe[groupe.length - 1].r, cur = icons[j].r;
        if (Math.abs(cur.top - prev.top) < 10 && cur.left - prev.left < 60) groupe.push(icons[j]); else break;
      }
      if (groupe.length >= 2) return groupe.map((g) => g.t);
    }
    return null;
  };
  // Barre de progression du bouclier (même logique que adeShieldProgress : fonction autonome, jamais en arrière).
  const prog = (value, text) => {
    const fill = document.getElementById("ucaAdeShieldFill"), track = document.getElementById("ucaAdeShieldTrack"); if (!fill || !track) return;
    const v = Math.max(Number(track.getAttribute("aria-valuenow")) || 0, Math.min(100, Math.round(value)));
    fill.style.width = v + "%"; track.setAttribute("aria-valuenow", String(v));
    const pct = document.getElementById("ucaAdeShieldPct"), lab = document.getElementById("ucaAdeShieldLabel");
    if (pct) pct.textContent = v + " %"; if (lab && text) lab.textContent = text;
  };
  // Attente de la barre d'outils d'ADE (jusqu'à 25 s) : la barre avance doucement de 25 % à 45 % pendant que la page se dessine.
  const waitStart = Date.now();
  const bar = await until(() => { prog(25 + Math.min(20, (Date.now() - waitStart) / 1250), "Chargement du planning ADE…"); return toolbarGroup(); }, 25000);
  if (!bar) return { error: "barre d'outils introuvable" };
  prog(50, "Planning chargé : lecture du flux de la classe…");
  // ADE affiche parfois « The call failed on the server » (erreur interne passagère) : on ferme la boîte et on recommence (3 essais).
  const failed = () => /call failed on the server/i.test(document.body.innerText || "");
  // Le lien iCalendar peut s'afficher comme lien, dans un champ de saisie ou en simple texte (webcal:// accepté, ramené en https).
  const findLink = () => {
    const a = [...document.querySelectorAll("a")].find((x) => /anonymous_cal/.test(x.href));
    let raw = a ? a.href : null;
    if (!raw) { const i = [...document.querySelectorAll("input,textarea")].find((x) => /anonymous_cal/.test(x.value || "")); raw = i ? i.value : null; }
    if (!raw) { const m = /(?:https?|webcals?):\/\/[^\s"'<>]*anonymous_cal\.jsp[^\s"'<>]*/.exec(document.body.innerText || ""); raw = m ? m[0] : null; }
    return raw ? raw.trim().replace(/^webcals?:/i, "https:") : null;
  };
  // Flux RSS (icône 3) : « Ok » dans le dialogue « Flux RSS » fait ouvrir par ADE (window.open) l'adresse du flux, qui porte les
  // numéros de ressources de la classe affichée : /direct/gwtdirectplanning/rss?projectId=4&resources=2419,1092,16432&… On capture cette
  // adresse (aucun onglet ne s'ouvre) et on en tire le lien iCalendar public. Renvoie le lien, "x" (aucune ressource), "e" (erreur
  // serveur d'ADE) ou null (dialogue inattendu).
  const rssLink = async () => {
    const t = bar[2]; const btn = t && t.querySelector("button"); if (!btn) return null;
    let captured = null; const realOpen = window.open;
    window.open = function (u) { captured = String(u); return null; };
    try {
      btn.click();
      const ok = await until(() => (/Flux RSS/i.test(document.body.innerText || "") && byText(/^Ok$/i)) || (noResource() ? "x" : null) || (failed() ? "e" : null), 4000);
      if (ok === "x" || ok === "e") { await close(); return ok; }
      if (!ok) return null;
      prog(62, "Flux RSS demandé à ADE…");
      ok.click();
      const got = await until(() => captured || (noResource() ? "x" : null) || (failed() ? "e" : null), 8000);
      if (got === "x" || got === "e") { await close(); return got; }
      if (!got) { const cancel = byText(/^Annuler$/i); if (cancel) cancel.click(); return null; }
      const u = new URL(got, "https://edt.uca.fr/"), res = u.searchParams.get("resources"), pid = u.searchParams.get("projectId");
      if (!/^\d+(,\d+){0,30}$/.test(res || "") || !/^\d{1,6}$/.test(pid || "")) return null;
      prog(75, "Lien de la classe trouvé");
      return `https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=${res}&projectId=${pid}&calType=ical`;
    } finally { window.open = realOpen; }
  };
  // Repli : l'icône « Exporter » (puis « Configuration ») avec « Générer URL » ; le lien peut s'afficher comme lien, champ ou texte.
  const order = [bar[1], bar[3]].filter(Boolean);
  for (let essai = 1; essai <= 3; essai++) {
    const viaRss = await rssLink();
    if (viaRss === "x") return { error: "ressource" };
    if (typeof viaRss === "string" && viaRss.startsWith("https://")) return { href: viaRss };
    for (const t of order) {
      const btn = t.querySelector("button"); if (!btn) continue;
      btn.click();
      const gen = await until(() => findLink() || byText(/Générer URL/i) || (noResource() ? "x" : null) || (failed() ? "e" : null), 2500);
      if (gen === "x") { await close(); return { error: "ressource" }; }
      if (gen === "e") { await close(); break; }
      if (!gen) { await close(); continue; }
      if (typeof gen === "string") { await close(); return { href: gen }; }   // le lien est déjà affiché
      gen.click();
      const a = await until(() => findLink() || (noResource() ? "x" : null) || (failed() ? "e" : null), 8000);
      if (a === "x") { await close(); return { error: "ressource" }; }
      if (a === "e") { await close(); break; }
      await close();
      if (a) return { href: a };
    }
    await sleep(1500 * essai);
  }
  return { error: "export iCalendar introuvable" };
}

/* Injecte un script dans la page ADE en le rejouant si la page se recharge pendant l'exécution (« Frame with ID 0 was removed » :
   le CAS puis ADE redirigent plusieurs fois). Le bouclier est reposé avant chaque essai ; 4 essais au plus. */
async function adeExec(tabId, func) {
  let last = null;
  for (let i = 0; i < 4; i++) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, func: adeShieldPage, world: "MAIN" });
      translateOverlay(tabId, "ucaAdeShield", "MAIN");
      const [r] = await chrome.scripting.executeScript({ target: { tabId }, func, world: "MAIN" });   // monde principal : c'est le window.open d'ADE qu'on capte
      return r;
    } catch (e) {
      last = e;
      if (!/frame|removed|no tab|context|receiving end|cannot access|closed|navigat/i.test(String((e && e.message) || e))) throw e;
      await sleep(1500);
      try { await waitForComplete(tabId, 30000); } catch (_) { /* on réessaie quand même */ }
    }
  }
  throw last;
}

/* Progression de la récupération de la classe (0 à 100 %) : montrée dans la barre du bouclier de la fenêtre ADE et dans le panneau
   « Filtres » de l'agenda. L'étape ne recule jamais. */
let adeProgressTab = null;
function classProgress(stage, pct, label) {
  broadcast({ type: "UCA_CLASS_PROGRESS", stage, pct, label });
  if (adeProgressTab != null) { const tab = adeProgressTab; trNow(label || "").then((l) => chrome.scripting.executeScript({ target: { tabId: tab }, world: "MAIN", func: adeShieldProgress, args: [pct, l] })).catch(() => {}); }
}

/* Onglet qui s'ouvre sur ADE (connecté) -> lien iCalendar de la classe, sans rien enregistrer. */
async function adeReadLink(tabId, wait = LOGIN_WAIT_MS) {
  await waitForUrlContains(tabId, "edt.uca.fr", wait);
  await waitForComplete(tabId, 30000);
  classProgress("scraping", 20, "Ouverture de ton planning ADE…");
  let found = null;
  const { uca_ade_project } = await chrome.storage.local.get("uca_ade_project");   // réglé à la main dans Filtres > classe
  const first = Number.isInteger(uca_ade_project) && uca_ade_project >= 1 && uca_ade_project <= 999 ? uca_ade_project : ADE_PROJECT_ID;
  for (const pid of [first, first + 1, first + 2]) {
    await chrome.tabs.update(tabId, { url: `https://edt.uca.fr/direct/myplanning.jsp?projectId=${pid}` });
    await sleep(1500);
    await waitForComplete(tabId, 30000);
    const res = await adeExec(tabId, adePageDiscover);   // bouclier posé avant chaque essai ; rejoué si la page se recharge
    found = res && res.result;
    if (found && found.href) break;
  }
  const url = found && found.href ? UCA_ADE.normalizeAdeUrl(found.href) : null;
  if (!url) throw new Error("Lien de l'emploi du temps de la classe introuvable dans ton planning ADE.");
  classProgress("link", 80, "Lien lu : téléchargement de l'emploi du temps…");
  return url;
}
async function adeDiscover() {
  classProgress("login-opening", 3, "Ouverture de la fenêtre ADE…");
  const useWindow = typeof chrome.windows !== "undefined" && !!chrome.windows.create && !!chrome.windows.onRemoved;
  let surface, tab;
  if (useWindow) { surface = await chrome.windows.create(await inStore({ url: ADE_CAS_URL, type: "popup", width: 1200, height: 800 })); tab = surface.tabs[0]; }
  else { tab = await chrome.tabs.create(await inStore({ url: ADE_CAS_URL, active: true })); surface = { id: tab.id }; }
  if (tab && tab.id != null) { verrouExemptTabs.add(tab.id); adeProgressTab = tab.id; }
  const removed = useWindow ? chrome.windows.onRemoved : chrome.tabs.onRemoved;
  let closedByUser = false;
  const onClosed = (id) => { if (id === surface.id) closedByUser = true; };
  removed.addListener(onClosed);
  try {
    classProgress("login-waiting", 8, "Connexion : tape tes identifiants si ADE les demande…");
    const url = await adeReadLink(tab.id);
    await chrome.storage.local.set({ uca_ade_url: url });
    return url;
  } catch (e) {
    if (closedByUser) { const err = new Error("Fenêtre de connexion fermée."); err.cancelled = true; throw err; }
    throw e;
  } finally {
    removed.removeListener(onClosed);
    adeProgressTab = null;
    try { await chrome.tabs.remove(tab.id); } catch (_) {}
  }
}

/* Relit l'export de la classe (année universitaire entière + 150 jours à venir) ; retient les groupes de l'utilisateur
   (cours d'Odin retrouvés dans la classe) et reconstitue les jours passés qu'Odin n'a jamais renvoyés. */
function syncClassSchedule(opts) { return withBusy("Lecture de l'emploi du temps de la classe en cours", () => syncClassScheduleRun(opts)); }
async function syncClassScheduleRun(opts) {
  if (opts && (opts.discover || opts.force) && await isSecondaryProfile()) return null;
  let { uca_ade_url } = await chrome.storage.local.get("uca_ade_url");
  uca_ade_url = uca_ade_url && UCA_ADE.normalizeAdeUrl(uca_ade_url);
  if (opts && opts.force) uca_ade_url = null;   // « Forcer la resynchronisation via ADE » : on repasse par ADE même si un lien est gardé
  if (!uca_ade_url) {
    if (!(opts && opts.discover)) return null;
    uca_ade_url = await adeDiscover();
  } else classProgress("start", 10, "Demande du lien ICS enregistré à ADE…");
  const last = new Date(Date.now() + 150 * 86400000);
  const lastDate = last.getFullYear() + "-" + pad(last.getMonth() + 1) + "-" + pad(last.getDate());
  classProgress("download", 84, "Téléchargement de l'emploi du temps de la classe…");
  const text = await UCA_ADE.fetchIcs(UCA_ADE.adeRangeUrl(uca_ade_url, UCA_ADE.academicYearStart(), lastDate));
  classProgress("parse", 94, "Lecture des cours de la classe…");
  const classEvents = UCA_ADE.parseAdeIcs(text);
  if (!classEvents.length) throw new Error("Aucun cours dans l'export ADE");
  const { uca_events, uca_class_events: previousClass } = await chrome.storage.local.get(["uca_events", "uca_class_events"]);
  const record = UCA_EDTDIFF.classRecord(previousClass || [], classEvents, Date.now());   // tout ce qui a changé depuis la synchro précédente
  const groups = UCA_ADE.deriveMyGroups(uca_events || [], classEvents);
  const personal = groups.length ? UCA_ADE.fillPast(uca_events || [], UCA_ADE.personalFromClass(classEvents, groups)) : (uca_events || []);
  await chrome.storage.local.set({ uca_class_events: classEvents, uca_my_groups: groups, uca_class_sync: new Date().toISOString(), uca_class_diff: record, uca_events: personal });
  await diag("ade-ok", `${classEvents.length} cours · ${groups.length} groupe(s)`);
  classProgress("done", 100, "Terminé");
  broadcast({ type: "UCA_CLASS_RESULT", ok: true, count: classEvents.length, groups, changes: record.changes.length, first: record.first });
  return { count: classEvents.length, groups, changes: record.changes.length };
}

let classSyncInProgress = false;
/* Formation choisie dans la liste : l'adresse d'export se construit toute seule, aucune connexion à ADE. */
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== "UCA_CLASS_SET") return false;
  // Lien saisi à la main : seules les pages de l'extension (agenda) peuvent l'envoyer, jamais un script de contenu ni une autre extension.
  if (!sender || sender.id !== chrome.runtime.id || (sender.tab && !String(sender.url || "").startsWith(chrome.runtime.getURL("")))) return false;
  const fail = (error) => broadcast({ type: "UCA_CLASS_RESULT", ok: false, error });
  const url = UCA_ADE.normalizeAdeUrl(msg.url);
  if (!url) { fail("Adresse ADE refusée"); return false; }
  if (updateLocked) { fail(LOCK_MESSAGE); return false; }
  if (classSyncInProgress) { fail("Une récupération est déjà en cours, réessaie dans un instant."); return false; }
  classSyncInProgress = true;
  chrome.storage.local.set({ uca_ade_url: url })
    .then(() => syncClassSchedule())
    .then((r) => { if (!r) fail("Aucun lien d'emploi du temps pour cette session : synchronise-la d'abord."); })
    .catch((err) => fail(String((err && err.message) || err)))
    .finally(() => { classSyncInProgress = false; });
  return false;
});
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== "UCA_CLASS_CONNECT") return false;
  if (classSyncInProgress) return false;
  if (updateLocked) { broadcast({ type: "UCA_CLASS_RESULT", ok: false, error: LOCK_MESSAGE }); return false; }
  classSyncInProgress = true;
  syncClassSchedule({ discover: true, force: true })
    .catch((err) => broadcast({ type: "UCA_CLASS_RESULT", ok: false, error: String((err && err.message) || err), cancelled: !!(err && err.cancelled) }))
    .finally(() => { classSyncInProgress = false; });
  return false;
});
/* « Synchroniser » : requête directe au lien ICS déjà gardé, sans connexion à ADE ; les changements sont comparés et gardés (uca_class_diff). */
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== "UCA_CLASS_SYNC") return false;
  if (!sender || sender.id !== chrome.runtime.id || (sender.tab && !String(sender.url || "").startsWith(chrome.runtime.getURL("")))) return false;
  const fail = (error) => broadcast({ type: "UCA_CLASS_RESULT", ok: false, error });
  if (updateLocked) { fail(LOCK_MESSAGE); return false; }
  if (classSyncInProgress) { fail("Une récupération est déjà en cours, réessaie dans un instant."); return false; }
  classSyncInProgress = true;
  syncClassSchedule({})
    .then((r) => { if (!r) fail("Aucun lien d'emploi du temps enregistré : utilise « Forcer la resynchronisation via ADE »."); })
    .catch((err) => fail(String((err && err.message) || err)))
    .finally(() => { classSyncInProgress = false; });
  return false;
});

/* ============ Absences ============ */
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
/* Liste des déclarations d'absence (bloc caché #id_liste_justifications d'Odin, format
   confirmé) : « • Du JJ/MM/AAAA à HHhMM au JJ/MM/AAAA à HHhMM (Déposée le JJ/MM/AAAA à HHhMM)
   [icône de statut, texte dans alt/title] Motif : … ». Odin ne détaille pas les absences
   relevées sans déclaration (seulement leur nombre). */
const DECLARATION_RE = /Du\s+(\d{2}\/\d{2}\/\d{4})\s+à\s+(\d{1,2})h(\d{2})\s+au\s+(\d{2}\/\d{2}\/\d{4})\s+à\s+(\d{1,2})h(\d{2})\s*\(\s*Déposée le\s+(\d{2}\/\d{2}\/\d{4})\s+à\s+(\d{1,2})h(\d{2})\s*\)\s*(?:Motif\s*:\s*(.*))?/i;
function isoFromFr(d, h, m) { const [dd, mm, yy] = d.split("/"); return `${yy}-${mm}-${dd}T${String(h).padStart(2, "0")}:${m}`; }
function declarationStatus(label) {
  const l = (label || "").toLowerCase();
  if (/refus|rejet/.test(l)) return "refusee";
  if (/attente|cours d'examen|à traiter/.test(l)) return "attente";
  if (/justifi|valid/.test(l)) return "justifiee";
  return label ? "autre" : "inconnu";
}
function parseDeclarations(entries) {
  return (entries || []).map((e) => {
    const m = e.text.match(DECLARATION_RE);
    if (!m) return null;
    return {
      debut: isoFromFr(m[1], m[2], m[3]), fin: isoFromFr(m[4], m[5], m[6]), depose: isoFromFr(m[7], m[8], m[9]),
      motif: (m[10] || "").trim().slice(0, 300), statut: declarationStatus(e.status), statutLibelle: (e.status || "").slice(0, 200),
    };
  }).filter(Boolean).sort((a, b) => b.debut.localeCompare(a.debut));
}
async function extractDeclarations(tabId) {
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const box = document.getElementById("id_liste_justifications");
        if (!box) return null;
        const entries = []; let cur = null;
        box.childNodes.forEach((n) => {
          if (n.nodeType === 3 && n.textContent.includes("•")) { cur = { parts: [], status: "" }; entries.push(cur); }
          if (!cur) return;
          if (n.nodeType === 1 && n.tagName === "IMG") cur.status = n.alt || n.title || "";
          else cur.parts.push(n.textContent);
        });
        return entries.map((e) => ({ text: e.parts.join(" ").replace(/\s+/g, " ").trim(), status: e.status }));
      },
    });
    return res && res.result ? parseDeclarations(res.result) : null;
  } catch (e) {
    return null;
  }
}

/* Page Odin secondaire (absences, notes) : { text, issue }. issue = "session" (renvoyé vers CAS),
   "serviceDown" (page d'erreur d'Odin), "structure" (page chargée mais contenu attendu absent :
   Odin a changé, ou page vide), "error" (onglet fermé, délai dépassé...), ou null si tout va bien.
   Ne lève jamais : l'appelant garde alors les anciennes données. */
async function scrapeOdinPage(url, isReady, extra) {
  let tab;
  const t0 = Date.now();
  try {
    tab = await openReadTab(url);
    await waitForComplete(tab.id, 20000);
    const fresh = await chrome.tabs.get(tab.id);
    if (hostOf(fresh.url || "") === "ent.uca.fr") { await chrome.tabs.remove(tab.id); return { text: "", issue: "session" }; }
    let text = "", ready = false;
    for (let i = 0; i < 10; i++) {
      text = await extractScheduleText(tab.id);
      if (isReady(text)) { ready = true; break; }
      if (isMaintenance(text) || (looksLikeServiceError(text) && text.trim().length < 800)) break;
      await sleep(500);
    }
    const more = ready && extra ? await extra(tab.id) : null;
    await chrome.tabs.remove(tab.id);
    if (ready) return { text, more, issue: null };
    if (isMaintenance(text)) return { text, issue: "maintenance" };
    return { text, issue: looksLikeServiceError(text) && text.trim().length < 800 ? "serviceDown" : "structure" };
  } catch (e) {
    if (tab) { try { await chrome.tabs.remove(tab.id); } catch (_) {} }
    return { text: "", issue: "error", detail: String((e && e.message) || e).slice(0, 80), ms: Date.now() - t0 };
  }
}

/* Même lecture que scrapeOdinPage, mais dans un onglet déjà connecté (compte secondaire : sa fenêtre privée), sans en ouvrir
   un autre : un nouvel onglet normal utiliserait la session du compte principal. */
function tabReader(tabId) {
  return async (url, isReady, extra) => {
    try {
      await chrome.tabs.update(tabId, { url });
      await waitForComplete(tabId, 20000);
      if (hostOf((await chrome.tabs.get(tabId)).url || "") !== "odin.iut.uca.fr") return { text: "", issue: "session" };
      let text = "";
      for (let i = 0; i < 10; i++) {
        text = await extractScheduleText(tabId);
        if (isReady(text)) return { text, more: extra ? await extra(tabId) : null, issue: null };
        await sleep(500);
      }
      return { text, issue: "structure" };
    } catch (e) { return { text: "", issue: "error", detail: String((e && e.message) || e).slice(0, 80) }; }
  };
}

async function scrapeAbsences(read = scrapeOdinPage) {
  const r = await read(ABSENCES_URL, (t) => /absences?/i.test(t), extractDeclarations);
  if (r.issue) return { data: null, issue: r.issue, detail: r.detail };
  const out = parseAbsencesText(r.text);
  if (r.more) out.declarations = r.more;
  // Page lue mais aucun compteur reconnu : Odin a changé son affichage.
  const known = ["declarees", "justifiees", "nonJustifiees"].some((k) => out[k] !== null && out[k] !== undefined);
  return known ? { data: out, issue: null } : { data: null, issue: "structure" };
}

/* ============ Relevé de notes ============
   Format réel Odin (?p=notes, confirmé) : tableau hiérarchique UE > matière (R1.xx/SAEx.xx)
   > évaluation ("Nom (sur 20.0)"), chaque ligne se terminant par 5 colonnes tabulées
   Coeff/Note/Moy/Maxi/Mini ("-" ou vide si pas encore noté). innerText rend les cellules
   de table séparées par des tabulations (et les cellules vides par deux tabulations
   consécutives), d'où le split sur \t plutôt que sur des espaces. */
function cleanNoteNum(v) {
  if (v === undefined) return null;
  const t = v.trim();
  if (t === "" || t === "-") return null;
  const n = parseFloat(t.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
function parseNotesText(text) {
  const ues = [];
  // Une même matière (R1.01, SAE1.02...) peut apparaître sous plusieurs UE à la fois
  // (elle compte pour le coefficient de chacune) — Odin répète alors la ligne telle
  // quelle. On ne veut l'afficher qu'une fois : dédup par titre exact, on garde la
  // première occurrence rencontrée et on lui rattache les évaluations des occurrences
  // suivantes (au cas où une réapparition apporterait une éval pas encore vue).
  // Deux évaluations de même libellé dans une même matière (ex. deux « Contrôle (sur 20) ») sont
  // deux notes distinctes : la 2e reçoit la clé « libellé #2 ». Une matière répétée sous une autre
  // UE ne rajoute que les évaluations de rang pas encore vu.
  const matiereByLabel = new Map();
  const ueByLabel = new Map();
  let currentUE = null, currentMatiere = null, occCounts = new Map();
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const cols = raw.trim().split(/\t| {2,}/);
    const label = (cols[0] || "").trim();
    if (!label || cols.length < 2) continue;
    const [coeff, note, moy, maxi, mini] = cols.slice(1).map((c) => cleanNoteNum(c));
    const row = { label: label.slice(0, 200), coeff, note, moy, maxi, mini };
    if (/^UE\s/.test(label)) {
      if (ueByLabel.has(label)) {
        currentUE = ueByLabel.get(label);
      } else {
        currentUE = { ...row, matieres: [] };
        ues.push(currentUE);
        ueByLabel.set(label, currentUE);
      }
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
      const n = (occCounts.get(label) || 0) + 1;
      occCounts.set(label, n);
      const key = n > 1 ? `${row.label} #${n}` : row.label;
      if (!currentMatiere._evalKeys.has(key)) {
        currentMatiere._evalKeys.add(key);
        currentMatiere.evals.push({ ...row, key });
      }
    }
  }
  ues.forEach((u) => u.matieres.forEach((m) => delete m._evalKeys));
  return { ue: ues.slice(0, 100) };
}
/* Odin n'affiche qu'un semestre à la fois (liste + « Valider »). Les autres semestres proposés sont choisis l'un après
   l'autre, comme à la main, et lus quand le titre du tableau a changé. La liste revient ensuite sur son choix de départ. */
async function readSemesters(tabId) {
  const run = async (func, args) => { const [res] = await chrome.scripting.executeScript({ target: { tabId }, func, args }); return res && res.result; };
  // Liste illisible : une page à un seul semestre, comme avant (le relevé affiché reste bon).
  const options = (await run(() => { const s = document.getElementById("id_selecteur_semestre"); return s ? [...s.options].map((o) => ({ value: o.value, text: o.text.trim(), selected: o.selected })) : []; }, []).catch(() => [])) || [];
  if (options.length < 2) return [];
  const pick = (value) => run((v) => {
    const s = document.getElementById("id_selecteur_semestre"), ok = document.getElementById("bfmw_update_submit");
    if (!s || !ok) return false;
    s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); ok.click(); return true;
  }, [value]);
  const first = options.find((o) => o.selected) || options[0], texts = [];
  for (const o of options.filter((x) => x !== first)) {
    const header = new RegExp("^\\s*" + o.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s+Coeff\\b", "m");
    if (!(await pick(o.value))) throw new Error("sélecteur de semestre introuvable");
    let text = "";
    for (let i = 0; i < 20 && !header.test(text); i++) { await sleep(500); text = await extractScheduleText(tabId).catch(() => ""); }
    if (!header.test(text)) throw new Error(o.text + " non affiché");
    texts.push({ name: o.text, text });
  }
  await pick(first.value).catch(() => {});
  return texts;
}
const semesterNumber = (name) => { const m = /(\d+)/.exec(name || ""); return m ? +m[1] : null; };

async function scrapeNotes(read = scrapeOdinPage) {
  const r = await read(NOTES_URL, (t) => /\bCoeff\b/.test(t) && /\bMaxi\b/.test(t), readSemesters);
  if (r.issue) return { data: null, issue: r.issue, detail: r.detail };
  const releve = parseNotesText(r.text);
  const head = /^\s*(Semestre\s*\d+)\s+Coeff\b/m.exec(r.text || "");
  if (head) releve.ue.forEach((u) => { u.sem = semesterNumber(head[1]); });
  (r.more || []).forEach((s) => { parseNotesText(s.text).ue.forEach((u) => { if (!releve.ue.some((x) => x.label === u.label)) releve.ue.push(Object.assign(u, { sem: semesterNumber(s.name) })); }); });
  releve.ue.sort((x, y) => (x.sem || 0) - (y.sem || 0));
  return releve.ue.length ? { data: releve, issue: null } : { data: null, issue: "structure" };
}

/* ============ Mini parseur texte (duplique la logique du site) ============ */
const MONTH_INDEX = {
  "janvier": 0, "février": 1, "fevrier": 1, "mars": 2, "avril": 3, "mai": 4, "juin": 5,
  "juillet": 6, "août": 7, "aout": 7, "septembre": 8, "octobre": 9, "novembre": 10, "décembre": 11, "decembre": 11
};
function pad(n) { return String(n).padStart(2, "0"); }
function dateKey(y, mo, d) { return y + "-" + pad(mo + 1) + "-" + pad(d); }
const EVENT_PALETTE = ["#1967d2","#0b8043","#8e24aa","#c5221f","#b06000","#3f51b5","#00796b","#ad1457","#5f6368","#795548"];
function colorFor(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return EVENT_PALETTE[h % EVENT_PALETTE.length]; }
function parseScheduleText(raw) {
  const text = raw.replace(/\?\?/g, "é").replace(/[ \t]+/g, " ").replace(/ /g, " ");
  const dayNamesAlt = "lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche";
  const monthsAlt = Object.keys(MONTH_INDEX).sort((a, b) => b.length - a.length).join("|");
  const dateHeaderRe = new RegExp(`(${dayNamesAlt})\\s+(\\d{1,2})\\s+(${monthsAlt})\\s+(\\d{4})`, "gi");
  const headers = []; let m;
  while ((m = dateHeaderRe.exec(text)) !== null) {
    headers.push({ index: m.index, end: m.index + m[0].length, day: parseInt(m[2], 10), month: MONTH_INDEX[m[3].toLowerCase()], year: parseInt(m[4], 10) });
  }
  if (headers.length === 0) return [];
  const timeSlotRe = /(\d{1,2})[:h](\d{2})\s*-\s*(\d{1,2})[:h](\d{2})/g;
  const events = [];
  for (let hIdx = 0; hIdx < headers.length; hIdx++) {
    const h = headers[hIdx];
    const blockEnd = hIdx + 1 < headers.length ? headers[hIdx + 1].index : text.length;
    const block = text.slice(h.end, blockEnd);
    const slots = []; let sm; timeSlotRe.lastIndex = 0;
    while ((sm = timeSlotRe.exec(block)) !== null) slots.push({ index: sm.index, end: sm.index + sm[0].length, sh: sm[1], sm_: sm[2], eh: sm[3], em: sm[4] });
    for (let sIdx = 0; sIdx < slots.length; sIdx++) {
      const s = slots[sIdx];
      const contentEnd = sIdx + 1 < slots.length ? slots[sIdx + 1].index : block.length;
      const content = block.slice(s.end, contentEnd);
      const teacherMatch = content.match(/enseignants?\s*:\s*([\s\S]+?)(?=(salle\s*:)|$)/i);
      const roomMatch = content.match(/salle\s*:\s*([\s\S]+?)(?=(\d{1,2}[:h]\d{2}\s*-)|$)/i);
      const teacher = teacherMatch ? teacherMatch[1].replace(/\s+/g, " ").trim() : "";
      const room = roomMatch ? roomMatch[1].replace(/\s+/g, " ").trim() : "";
      let titlePart = content;
      const encIdx = content.search(/enseignants?\s*:/i);
      if (encIdx >= 0) titlePart = content.slice(0, encIdx);
      const title = titlePart.replace(/[\n\r]+/g, " ").replace(/\s+/g, " ").trim();
      if (!title) continue;
      const raw = content.replace(/\n{2,}/g, "\n").trim();
      events.push({
        date: dateKey(h.year, h.month, h.day), year: h.year, month: h.month, day: h.day,
        startH: parseInt(s.sh, 10), startM: parseInt(s.sm_, 10), endH: parseInt(s.eh, 10), endM: parseInt(s.em, 10),
        title, teacher, room, raw, color: colorFor(title.replace(/\b(CM|TD|TDA|TP|TPA)\b/gi, "").trim() || title)
      });
    }
  }
  return events;
}

async function storeResult(text) {
  const { uca_events } = await chrome.storage.local.get("uca_events");
  // Les jours passés restent ceux des anciennes synchros ; seuls aujourd'hui et le futur sont remplacés.
  const events = UCA_mergeSchedule(uca_events, parseScheduleText(text));
  const lastSync = new Date().toISOString();
  await chrome.storage.local.set({ uca_events: events, uca_last_sync: lastSync });
  await applyEdtChanges(uca_events || [], events);
  if (typeof UCA_TELEMETRY !== "undefined" && UCA_TELEMETRY.report) {
    UCA_TELEMETRY.report("sync_success", { status: 200, details: "Synchro EDT réussie (" + (events ? events.length : 0) + " cours)" });
  }
  return { events, lastSync };
}

/* Journal de diagnostic local (200 lignes max) : codes et durées seulement, jamais de contenu de page,
   de nom, de note ni d'identifiant. Copiable depuis Paramètres pour signaler un bug. */
const DIAG_MAX = 200;
async function diag(event, detail) {
  try {
    const { uca_diag_log } = await chrome.storage.local.get("uca_diag_log");
    const log = (uca_diag_log || []).concat({ at: Date.now(), event, detail: detail || "" }).slice(-DIAG_MAX);
    await chrome.storage.local.set({ uca_diag_log: log });
  } catch (e) { /* le journal ne doit jamais casser une synchro */ }
}
const ISSUE_LABEL = { session: "session expirée", maintenance: "Odin en maintenance", serviceDown: "Odin indisponible", structure: "page non reconnue (Odin a peut-être changé)", error: "erreur de chargement" };

/* Mémorise (ou efface) le problème rencontré sur une page secondaire ; les anciennes données restent. */
async function recordScrapeIssue(kind, r) {
  const { uca_scrape_issues } = await chrome.storage.local.get("uca_scrape_issues");
  const issues = Object.assign({}, uca_scrape_issues);
  if (r.issue) { issues[kind] = { issue: r.issue, at: Date.now(), detail: r.detail ? String(r.detail).slice(0, 120) : undefined }; await diag("scrape-" + kind, r.issue + (r.detail ? " : " + r.detail : "")); }
  else delete issues[kind];
  await chrome.storage.local.set({ uca_scrape_issues: issues });
}

/* Alerte d'absences (réglage absenceAlert) : une notification chaque fois que le nombre d'absences non
   justifiées atteint le seuil ou le dépasse (une seule par valeur) ; repasser sous le seuil la réarme. */
async function checkAbsenceAlert(absences) {
  const settings = await UCA_getSettings(), th = Number(settings.absenceAlert) || 0, n = absences.nonJustifiees || 0;
  const { uca_absence_alert } = await chrome.storage.local.get("uca_absence_alert");
  const last = (uca_absence_alert && uca_absence_alert.count) || 0;
  if (!th || n < th) { if (last) await chrome.storage.local.remove("uca_absence_alert"); return; }
  if (n <= last) return;
  await chrome.storage.local.set({ uca_absence_alert: { count: n, at: Date.now() } });
  await logActivity([{ id: `absence|${Date.now()}`, at: Date.now(), kind: "absence", type: "absence", title: `${n} absence${n > 1 ? "s" : ""} non justifiée${n > 1 ? "s" : ""}`, text: `Le seuil d'alerte (${th}) est atteint.` }]);
  if (manualSync) return;
  const design = await currentDesign();
  notify("uca_absence|" + Date.now(), {
    type: "basic",
    iconUrl: chrome.runtime.getURL(`${design ? design.folder + "/icons" : "icons"}/icon128.png`),
    title: `${n} absence${n > 1 ? "s" : ""} non justifiée${n > 1 ? "s" : ""}`,
    message: `Le seuil d'alerte (${th}) est atteint. Pense à déposer un justificatif sur Odin.`,
    priority: 1,
  });
}

/* Suivi des absences (core/absence-track.js) : compare ce relevé au précédent et ajoute une ligne d'historique s'il y a
   une différence. Premier relevé : point de départ ; s'il existait déjà des absences enregistrées (avant le suivi),
   elles servent de point de départ, daté de leur propre synchro. */
async function trackAbsences(next, now) {
  try {
    const { uca_absence_track, uca_absences, uca_absences_sync } = await chrome.storage.local.get(["uca_absence_track", "uca_absences", "uca_absences_sync"]);
    let track = uca_absence_track || null;
    if (!track && uca_absences) track = UCA_ABSTRACK.update(null, uca_absences, Date.parse(uca_absences_sync) || now - 1000);
    await chrome.storage.local.set({ uca_absence_track: UCA_ABSTRACK.update(track, next, now) });
  } catch (e) { await diag("absence-track", String((e && e.message) || e).slice(0, 120)); }
}

async function syncAbsencesQuietly() {
  if (await isSecondaryProfile()) return;
  const account = await activeAccount();
  const r = await scrapeAbsences();
  if ((await activeAccount()) !== account) return;
  await recordScrapeIssue("absences", r);
  if (r.data) {
    const sync = new Date().toISOString();
    await trackAbsences(r.data, Date.now());
    await chrome.storage.local.set({ uca_absences: r.data, uca_absences_sync: sync });
    broadcast({ type: "UCA_ABSENCES_RESULT", ok: true, absences: r.data, sync });
    await checkAbsenceAlert(r.data);
  }
}

/* Odin ne date pas les notes : on retient quand chaque note est vue pour la première fois
   (ou quand sa valeur change) pour signaler les notes récentes. Clé : "matière|évaluation"
   ("matière|" pour la note de matière). Au tout premier relevé, tout compte comme ancien. */
async function recordNotesSeen(releve) {
  const { uca_notes_seen } = await chrome.storage.local.get("uca_notes_seen");
  const { seen, fresh } = UCA_GRADES.markSeen(uca_notes_seen, releve, Date.now());
  await chrome.storage.local.set({ uca_notes_seen: seen });
  if (fresh.length) await notifyNewGrades(fresh);
  return fresh;
}

/* Moodle d'un compte secondaire, dans son onglet de connexion : la session CAS qu'il vient d'ouvrir suffit en général ;
   sinon le bouton CAS de la page est cliqué (ou la personne le fait elle-même dans la fenêtre). */
async function scrapeSecondaryMoodle(tabId) {
  if (!(await UCA_getSettings()).moodleNotes) return null;
  let last = { issue: "session" };
  for (const base of moodleBases()) {
    try {
      await chrome.tabs.update(tabId, { url: base + "/login/index.php" });
      await waitForComplete(tabId, 25000);
      let url = (await chrome.tabs.get(tabId)).url || "";
      if (hostOf(url) === new URL(base).host && /\/login\//i.test(url)) {
        await chrome.scripting.executeScript({ target: { tabId }, func: () => { const a = document.querySelector('a[href*="authCAS"], a[href*="/auth/cas"], .login-identityprovider-btn'); if (a) a.click(); } });
      }
      const end = Date.now() + 60000;
      for (;;) {
        await sleep(1000);
        url = (await chrome.tabs.get(tabId)).url || "";
        if (url.startsWith(base + "/") && !/\/login\/|\/cas\//i.test(url)) break;
        if (Date.now() > end) throw new Error("session");
      }
      await waitForComplete(tabId, 25000);
      await markTabBusy(tabId);
      const out = await runMoodleInTab(tabId, base);
      moodleBusyDone();
      if (out.data) return out;
      last = out;
    } catch (e) { moodleBusyDone(); await diag("ami-moodle-echec", `${new URL(base).host} : ${String((e && e.message) || e).slice(0, 80)}`); }
  }
  return last;
}
/* Devoirs et quiz du calendrier Moodle -> liste « Devoirs » du compte affiché. */
async function storeMoodleDeadlines(r) {
  if (!r || !Array.isArray(r.deadlines)) return 0;
  const d = await chrome.storage.local.get(["uca_tasks", "uca_moodle_tasks_seen"]);
  const m = UCA_MOODLE.mergeDeadlines(d.uca_tasks, d.uca_moodle_tasks_seen, r.deadlines, Date.now());
  if (m.added || m.changed) await chrome.storage.local.set({ uca_tasks: m.tasks, uca_moodle_tasks_seen: m.seen });
  return m.added;
}
async function storeSecondaryMoodle(r) {
  await chrome.storage.local.set({ uca_moodle_progress: { active: false, at: Date.now() } });
  if (!r || !r.data) return;
  if (r.report) await chrome.storage.local.set({ uca_moodle_report: r.report });
  const { uca_moodle, uca_releve_notes } = await chrome.storage.local.get(["uca_moodle", "uca_releve_notes"]);
  const { store } = UCA_MOODLE.diff(uca_moodle, r.data, uca_releve_notes, Date.now(), { read: r.read, host: r.report && r.report.host, listed: r.listed });
  await chrome.storage.local.set({ uca_moodle: store });
  await storeMoodleDeadlines(r);
}
/* Emploi du temps de la classe d'un compte secondaire : lien ADE lu dans son onglet (aucun lien déjà enregistré). */
async function secondaryAdeLink(tabId) {
  if ((await chrome.storage.local.get("uca_ade_url")).uca_ade_url) return null;
  adeProgressTab = tabId;
  try {
    await chrome.tabs.update(tabId, { url: ADE_CAS_URL });
    await sleep(1500);
    return await adeReadLink(tabId, 45000);   // déjà connecté : ADE en panne ne doit pas retenir la synchro
  } finally { adeProgressTab = null; }
}

/* Notes et absences d'un compte secondaire : rangées dans sa session, sans alerte ni notification. */
async function storeSecondaryData(absences, notes) {
  const sync = new Date().toISOString();
  if (absences && absences.data) {
    await trackAbsences(absences.data, Date.now());
    await chrome.storage.local.set({ uca_absences: absences.data, uca_absences_sync: sync });
    broadcast({ type: "UCA_ABSENCES_RESULT", ok: true, absences: absences.data, sync });
  }
  if (notes && notes.data) {
    const releve = notes.data;
    const { uca_notes_seen } = await chrome.storage.local.get("uca_notes_seen");
    const { seen } = UCA_GRADES.markSeen(uca_notes_seen, releve, Date.now());
    await chrome.storage.local.set({ uca_notes_seen: seen, uca_releve_notes: releve, uca_releve_notes_sync: sync });
    const history = await recordAverageHistory(releve);
    broadcast({ type: "UCA_NOTES_RESULT", ok: true, releve, sync, notesSeen: seen, notesHistory: history || [] });
  }
  await diag("ami-ok", `notes ${notes && notes.data ? "lues" : (notes && notes.issue) || "non lues"} · absences ${absences && absences.data ? "lues" : (absences && absences.issue) || "non lues"}`);
}

async function syncNotesQuietly() {
  if (await isSecondaryProfile()) return;
  const account = await activeAccount();
  const r = await scrapeNotes();
  if ((await activeAccount()) !== account) return;
  await recordScrapeIssue("notes", r);
  if (r.data) {
    const releve = r.data;
    await recordNotesSeen(releve);
    const sync = new Date().toISOString();
    await chrome.storage.local.set({ uca_releve_notes: releve, uca_releve_notes_sync: sync });
    const { uca_notes_seen, uca_notes_history } = await chrome.storage.local.get(["uca_notes_seen", "uca_notes_viewed", "uca_notes_history"]);
    const history = await recordAverageHistory(releve);
    broadcast({ type: "UCA_NOTES_RESULT", ok: true, releve, sync, notesSeen: uca_notes_seen || {}, notesHistory: history || uca_notes_history || [] });
  }
}

/* Historique de la moyenne générale : un point seulement quand elle change. Compte les notes Moodle validées. */
async function recordAverageHistory(releve) {
  const { uca_notes_history, uca_scales, uca_moodle } = await chrome.storage.local.get(["uca_notes_history", "uca_scales", "uca_moodle"]);
  const history = UCA_GRADES.nextHistory(uca_notes_history, UCA_GRADES.applyScales(UCA_MOODLE.mergeReleve(releve, uca_moodle), uca_scales), Date.now());
  if (history) await chrome.storage.local.set({ uca_notes_history: history });
  return history;
}
// Validation ou refus d'une note Moodle (notification, fenêtre Notes) : la moyenne a pu changer.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local" || !changes.uca_moodle) return;
  const { uca_releve_notes } = await chrome.storage.local.get("uca_releve_notes");
  if (uca_releve_notes) await recordAverageHistory(uca_releve_notes);
});

/* ============ Notes Moodle (validation par l'utilisateur, voir core/moodle.js) ============ */
/* Chrome refuse un motif d'hôte comme « moodle*.uca.fr » (le joker n'est permis qu'en tête, « *.uca.fr ») : l'accès est
   donné année par année dans le manifeste. L'adresse de l'année en cours est essayée d'abord (rentrée en septembre). */
function moodleBases(now) {
  const d = new Date(now || Date.now()), y = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1;
  return [y, y + 1, y - 1].map((n) => `https://moodle${n}.uca.fr`);
}
/* Progression de la recherche (barre de la fenêtre Notes) : uca_moodle_progress = { active, phase, done, total, label, at }. */
async function moodleProgress(p) {
  try { await chrome.storage.local.set({ uca_moodle_progress: Object.assign({ active: true, phase: "", done: 0, total: 0, label: "" }, p, { at: Date.now() }) }); } catch (e) { /* sans conséquence */ }
}
/* Progression et point de reprise envoyés par la lecture faite dans l'onglet Moodle. Le point de reprise reste dans le
   stockage de l'extension (il contient des notes) et il est effacé dès qu'une recherche est complète. */
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "UCA_MOODLE_PROGRESS") moodleProgress({ phase: msg.phase, done: msg.done, total: msg.total, label: msg.label });
  else if (msg && msg.type === "UCA_MOODLE_CHECKPOINT" && msg.checkpoint) chrome.storage.local.set({ uca_moodle_checkpoint: msg.checkpoint });
});
/* Les points de reprise arrivent par messages : l'un d'eux peut être enregistré APRÈS la fin d'une recherche complète.
   Un point de reprise qui n'est pas plus récent qu'une recherche complète est donc ignoré : sinon la recherche suivante
   ne relirait pas les cours. */
async function moodleCheckpoint() {
  const { uca_moodle_checkpoint: cp, uca_moodle_report: rep } = await chrome.storage.local.get(["uca_moodle_checkpoint", "uca_moodle_report"]);
  if (!cp || (rep && rep.complete && cp.at <= rep.startedAt)) return null;
  return cp;
}

/* La lecture (cours un par un, nouvelles tentatives, reprise, rapport) est faite par core/moodle-scan.js, le même
   moteur que l'application Android. Ici : seulement où l'exécuter.
   L'adresse de Moodle change chaque année (moodle2026 -> moodle2027) et les cours aussi : rien n'est codé en dur. */
async function scrapeMoodleDirect() {
  let last = null;
  for (const b of moodleBases()) {
    let allowed = true;
    try { allowed = await chrome.permissions.contains({ origins: [b + "/*"] }); } catch (e) { allowed = true; }
    if (!allowed) { last = last || { issue: "permission", detail: new URL(b).host }; continue; }
    const r = await UCA_MOODLE_SCAN.run({
      origin: b, calendar: true, get: UCA_MOODLE_SCAN.pageGet(b), listCourses: UCA_MOODLE_SCAN.pageList(b), checkpoint: await moodleCheckpoint(),
      onCheckpoint: (c) => chrome.storage.local.set({ uca_moodle_checkpoint: c }),
      onProgress: (p) => moodleProgress({ phase: "cours", done: p.done, total: p.total, label: p.label }),
    });
    if (r.data || r.issue === "session" || r.issue === "serviceDown") return r;
    last = last && last.issue !== "permission" ? last : r;
  }
  return last || { issue: "error", detail: "Moodle injoignable" };
}

/* Secours : si la lecture directe échoue (cookies de session non transmis par le service worker, boucle de
   redirection vers le CAS...), on ouvre Moodle dans un onglet en arrière-plan et la lecture se fait DEPUIS la page
   (même origine : les cookies de l'utilisateur passent forcément). core/moodle.js et moodle-scan.js sont injectés. */
/* Exécutée DANS la page Moodle (chrome.scripting.executeScript). Aucune variable du service worker. */
async function moodleInPageScrape(checkpoint) {
  const send = (msg) => { try { chrome.runtime.sendMessage(msg); } catch (e) { /* progression facultative */ } };
  return UCA_MOODLE_SCAN.run({
    origin: location.origin, calendar: true, get: UCA_MOODLE_SCAN.pageGet(location.origin), listCourses: UCA_MOODLE_SCAN.pageList(location.origin), checkpoint,
    onCheckpoint: (c) => send({ type: "UCA_MOODLE_CHECKPOINT", checkpoint: c }),
    onProgress: (p) => { if (window.__ucaBusy) window.__ucaBusy.progress(p); send({ type: "UCA_MOODLE_PROGRESS", phase: "cours", done: p.done, total: p.total, label: p.label }); },
    onCourse: (entry, p) => { if (window.__ucaBusy) window.__ucaBusy.course(entry, p); },   // même monde isolé que la fenêtre de l'onglet
    shouldStop: () => !!(window.__ucaBusy && window.__ucaBusy.cancelled),
  });
}

/* Lecture DEPUIS une page Moodle : la requête part de la page elle-même (même origine), donc aucune règle CORS et les
   cookies de l'utilisateur passent toujours. C'est la méthode principale. Un onglet Moodle déjà ouvert est réutilisé ;
   sinon un onglet est ouvert en arrière-plan puis refermé. */
async function runMoodleInTab(tabId, base) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["core/moodle.js", "core/moodle-scan.js"] });
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, args: [await moodleCheckpoint()], func: moodleInPageScrape });
  return (res && res.result) || { issue: "error", detail: "onglet sans réponse" };
}
function moodleScriptIssue(e) {
  const msg = String((e && e.message) || e);
  return /cannot access|must request permission|permission|host/i.test(msg) ? { issue: "permission", detail: msg.slice(0, 80) } : { issue: "error", detail: msg.slice(0, 80) };
}
/* Onglet ouvert par l'extension pour lire Moodle : son titre devient « Ne pas fermer » (au lieu de « Erreur | U.C.A » ou autre
   titre de Moodle) et le reste même si la page le change ; une fenêtre « Ne touche pas à cette page » recouvre la page.
   Sans effet si le script ne peut pas s'y injecter. La lecture passe par des requêtes, pas par l'écran : rien n'est gêné. */
/* Exécutée DANS la page Moodle (injectée par executeScript, donc autonome). */
function moodleBusyOverlay() {
  const T = "⏳ Ne pas fermer — récupération des notes";
  const set = () => { if (document.title !== T) document.title = T; };
  set();
  new MutationObserver(set).observe(document.head || document.documentElement, { subtree: true, childList: true, characterData: true });
  if (document.getElementById("uca-busy")) return;
  const host = document.createElement("div");
  host.id = "uca-busy";
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "open" });   // isolé des styles de Moodle
  root.innerHTML = '<style>.bg{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(10,14,24,.82);font-family:system-ui,sans-serif;cursor:not-allowed}'
    + '.box{max-width:460px;background:#fff;color:#141a26;border-radius:16px;padding:28px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.5);outline:none}'
    + '.box{width:100%;cursor:default}.ico{font-size:44px;line-height:1}progress{width:100%;height:12px;margin:18px 0 6px;accent-color:#2f6fed}.count{font-size:13px;font-weight:600}button{margin-top:14px;font:600 14px system-ui,sans-serif;padding:8px 18px;border-radius:10px;border:1px solid #8a93a6;background:#fff;color:#141a26;cursor:pointer}button:disabled{opacity:.55;cursor:default}'
    + 'ul{list-style:none;margin:10px 0 0;padding:8px 10px;max-height:168px;overflow-y:auto;background:#f2f4f8;border-radius:8px;text-align:left;font-size:13px;line-height:1.6}li.ok{color:#146c2e}li.ko{color:#c1121f}li.run{color:#34405a;font-weight:600}h1{font-size:22px;margin:14px 0 10px;color:#c1121f}p{font-size:15px;line-height:1.5;margin:0}</style>'
    + '<div class="bg"><div class="box" role="alertdialog" aria-modal="true" aria-labelledby="t" aria-describedby="d" tabindex="-1">'
    + '<div class="ico" aria-hidden="true">✋</div><h1 id="t">Ne touche pas à cette page !</h1>'
    + '<p id="d">L\'extension récupère tes notes Moodle. Ne la ferme pas et ne la recharge pas : retourne sur ton onglet, elle se fermera toute seule.</p>'
    + '<progress aria-label="Progression de la lecture des cours"></progress><div class="count">Recherche de la liste de tes cours…</div>'
    + '<ul role="log" aria-label="Cours lus" hidden></ul><button type="button">Annuler la recherche</button></div></div>';
  document.documentElement.appendChild(host);
  if (document.body) document.body.inert = true;   // ni clic ni clavier sur la page en dessous
  root.querySelector(".box").focus();
  // Progression et journal des cours (appelés par moodleInPageScrape). Les noms viennent de Moodle : textContent uniquement.
  const bar = root.querySelector("progress"), count = root.querySelector(".count"), log = root.querySelector("ul");
  const stop = root.querySelector("button");
  stop.addEventListener("click", () => { window.__ucaBusy.cancelled = true; stop.disabled = true; stop.textContent = "Annulation…"; });
  let line = null, since = 0, read = 0;   // temps restant : moyenne des cours réellement lus
  const write = (cls, text) => {
    if (!line) { line = document.createElement("li"); log.appendChild(line); }
    line.className = cls; line.textContent = text; log.hidden = false; log.scrollTop = log.scrollHeight;
  };
  const gauge = (done, total) => {
    if (!total) return;
    bar.max = total; bar.value = done;
    const left = read && done < total ? Math.ceil(((Date.now() - since) / read) * (total - done) / 1000) : 0;
    count.textContent = done + " / " + total + " cours lus (" + Math.round((done / total) * 100) + " %)"
      + (left ? " · encore environ " + (left < 90 ? left + " s" : Math.round(left / 60) + " min") : "");
  };
  window.__ucaBusy = {
    cancelled: false,
    progress(p) { if (!since) since = Date.now(); gauge(p.done, p.total); line = null; write("run", "⏳ Lecture : " + p.label); },
    course(c, p) {
      if (!c.resumed && c.status !== "non lu") read++;
      gauge(p.done, p.total);
      if (c.status === "lu") write("ok", "✓ " + c.name + " — " + c.notes + (c.notes > 1 ? " notes" : " note") + (c.resumed ? " (déjà lu)" : ""));
      else write("ko", "✗ " + c.name + " — " + (c.reason || "non lu"));
      line = null;
    },
    summary(text) {
      root.querySelector("h1").textContent = this.cancelled ? "Recherche annulée" : "C'est terminé !";
      root.getElementById("d").textContent = text + " Cette page se ferme toute seule.";
      root.querySelector(".ico").textContent = this.cancelled ? "✋" : "✅";
      stop.hidden = true;
    },
  };
  // Filet de sécurité : si l'extension a été arrêtée en route, l'onglet ne reste pas bloqué avec une consigne fausse.
  setTimeout(() => { root.getElementById("d").textContent = "La récupération prend trop de temps. Tu peux fermer cette page et relancer la recherche."; }, 10 * 60 * 1000);
}
let moodleBusyTabId = null;   // onglet de lecture en cours : l'ouvrir affiche une notification
function moodleBusyTabActivated({ tabId }) {
  if (tabId !== moodleBusyTabId) return;
  notify("uca_busy_tab", { type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"), title: "Ne touche pas à cette page !", message: "Récupération de tes notes Moodle en cours. Elle se fermera toute seule.", priority: 2 });
}
chrome.tabs.onActivated.addListener(moodleBusyTabActivated);
/* Résumé affiché dans l'onglet avant sa fermeture : 3 secondes si on le regarde, aucune attente sinon. */
async function moodleBusySummary(tabId, out) {
  try {
    if (!out || (!out.data && !out.cancelled)) return;
    let text = "Aucune note lue.";
    if (out.data) {
      const { uca_moodle, uca_releve_notes } = await chrome.storage.local.get(["uca_moodle", "uca_releve_notes"]);
      const d = UCA_MOODLE.diff(uca_moodle, out.data, uca_releve_notes, Date.now(), { read: out.read, host: out.report && out.report.host, listed: out.listed });
      const fresh = d.firstRun ? UCA_MOODLE.list(d.store, "pending").length : d.fresh.length;
      text = out.data.length + (out.data.length > 1 ? " notes lues" : " note lue") + ", " + (fresh ? fresh + (fresh > 1 ? " nouvelles à valider." : " nouvelle à valider.") : "rien de nouveau.");
    }
    await chrome.scripting.executeScript({ target: { tabId }, args: [await trNow(text)], func: (t) => { if (window.__ucaBusy) window.__ucaBusy.summary(t); } });
    if ((await chrome.tabs.get(tabId)).active) await new Promise((r) => setTimeout(r, 3000));
  } catch (e) { /* le résumé est un plus : la lecture est déjà faite */ }
}
function moodleBusyDone() {
  moodleBusyTabId = null;
  if (typeof chrome.notifications !== "undefined" && chrome.notifications.clear) chrome.notifications.clear("uca_busy_tab");
}
async function markTabBusy(tabId) {
  moodleBusyTabId = tabId;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func: moodleBusyOverlay });
    translateOverlay(tabId, "uca-busy");
  } catch (e) { /* page sans accès : tant pis */ }
}
async function scrapeMoodleViaTab(base) {
  let tab, mine = false;
  try {
    // Conteneurs : seulement les onglets de la session affichée (le compte principal : magasin par défaut).
    const wanted = (await activeStoreId()) || ((await containersOn()) ? "firefox-default" : null);
    const open = (await chrome.tabs.query({ url: base + "/*" })).filter((t) => !wanted || t.cookieStoreId === wanted);
    const usable = open.find((t) => { try { const u = new URL(t.url); return u.origin === base && !/\/login\/|\/cas\//i.test(u.pathname) && !t.discarded; } catch (e) { return false; } });
    if (usable) {
      try { return await runMoodleInTab(usable.id, base); } catch (e) { /* onglet inutilisable : on en ouvre un propre */ }
    }
    tab = await chrome.tabs.create(await inStore({ url: base + "/grade/report/overview/index.php", active: false })); mine = true;
    if (tab && tab.id != null) verrouExemptTabs.add(tab.id);
    await waitForComplete(tab.id, 25000);
    await markTabBusy(tab.id);
    const fresh = await chrome.tabs.get(tab.id);
    let u; try { u = new URL(fresh.url || ""); } catch (e) { u = null; }
    if (!u || u.origin !== base || /\/login\/|\/cas\//i.test(u.pathname)) { await chrome.tabs.remove(tab.id); return { issue: "session" }; }
    const out = await runMoodleInTab(tab.id, base);
    await moodleBusySummary(tab.id, out);
    await chrome.tabs.remove(tab.id);
    return out;
  } catch (e) {
    if (tab && mine) { try { await chrome.tabs.remove(tab.id); } catch (_) {} }
    return moodleScriptIssue(e);
  } finally {
    if (mine) moodleBusyDone();
  }
}
/* Session Moodle présente dans ce navigateur : un cookie « MoodleSession… » existe pour l'hôte. Sans l'API des cookies, on suppose que oui. */
async function hasMoodleSession(base) {
  try {
    const all = await chrome.cookies.getAll({ url: base + "/" });
    return all.some((c) => /^MoodleSession/i.test(c.name));
  } catch (e) { return true; }
}
async function scrapeMoodlePage() {
  let last = null;
  for (const b of moodleBases()) {
    let allowed = false;
    try { allowed = await chrome.permissions.contains({ origins: [b + "/*"] }); } catch (e) { allowed = false; }
    if (!allowed) { last = last || { issue: "permission", detail: new URL(b).host }; continue; }
    // Synchro automatique (en arrière-plan) : tant que l'utilisateur n'a pas de session Moodle dans ce navigateur, on ne fait rien
    // (aucun onglet ouvert pour rien) ; la recherche lancée à la main, elle, essaie toujours et propose de se connecter.
    if (!manualSync && !(await hasMoodleSession(b))) { last = last || { issue: "session" }; continue; }
    await moodleProgress({ phase: "onglet", done: 0, total: 0, label: "Lecture de Moodle (" + new URL(b).host + ")…" });
    const r = await scrapeMoodleViaTab(b);
    if (r.data || r.cancelled || r.issue === "session" || r.issue === "serviceDown") return r;
    last = r.issue === "structure" && last && last.issue !== "permission" ? last : r;
  }
  return last || { issue: "error", detail: "Moodle injoignable" };
}

/* Ordre des méthodes : « page » (depuis un onglet Moodle, sans CORS) puis « direct » (requête du service worker, en
   dernier recours : elle dépend des autorisations du navigateur et peut être refusée par CORS). */
async function scrapeMoodle(releve) {
  const order = self.__moodleOrder || ["page", "direct"];
  let best = null;
  for (const mode of order) {
    const r = mode === "page" ? await scrapeMoodlePage() : await scrapeMoodleDirect(releve);
    if (r.data || r.cancelled) return r;
    if (!best || best.issue === "permission" || (r.issue !== "permission" && r.issue !== "error")) best = r.issue === "permission" && best ? best : r;
    await diag("moodle-" + mode + "-echec", `${r.issue}${r.detail ? " (" + r.detail + ")" : ""}`);
    if (r.issue === "session" || r.issue === "serviceDown") return r;   // inutile d'insister : connexion ou site en cause
  }
  return best || { issue: "error", detail: "Moodle injoignable" };
}

/* Opérations longues qui lisent le compte affiché : tant qu'une tourne, on ne change pas de session (sinon elle lirait le mauvais compte). */
const busyOps = new Map();
let busySeq = 0;
async function withBusy(label, fn) {
  const id = ++busySeq;
  busyOps.set(id, label);
  try { return await fn(); } finally { busyOps.delete(id); }
}
function busyReason() {
  if (syncInProgress) return "Une synchronisation est en cours : attends qu'elle se termine pour changer de session.";
  const label = [...busyOps.values()][0];
  return label ? `${label} : attends la fin pour changer de session.` : null;
}
function syncMoodleQuietly(...args) { return withBusy("Lecture de Moodle en cours", () => syncMoodleQuietlyRun(...args)); }
async function syncMoodleQuietlyRun() {
  // Compte secondaire : Moodle est lisible quand les cookies de Chrome sont bien ceux de sa session.
  if (await isSecondaryProfile()) {
    const session = (await activeAccount()).split("|")[0];
    if (session === "session_main" || (await cookieOwner()) !== session) return { read: 0, pending: 0, issue: null, detail: "compte secondaire" };
  }
  const settings = await UCA_getSettings();
  if (!settings.moodleNotes) return { read: 0, pending: 0, issue: null, detail: null };
  await moodleProgress({ phase: "connexion", done: 0, total: 0, label: "Connexion à Moodle…" });
  try { return await syncMoodleInner(); }
  finally { await chrome.storage.local.set({ uca_moodle_progress: { active: false, at: Date.now() } }); }
}
async function syncMoodleInner() {
  const result = { read: 0, pending: 0, issue: null, detail: null };
  const before = await chrome.storage.local.get(["uca_releve_notes"]);
  const account = await activeAccount();
  const r = await scrapeMoodle(before.uca_releve_notes);
  if ((await activeAccount()) !== account) return result;
  if (r.data) await moodleProgress({ phase: "analyse", done: 1, total: 1, label: "Analyse des notes…" });
  // Recherche incomplète = problème affiché, même si des notes ont été lues. Rapport et point de reprise conservés.
  if (!r.cancelled) await recordScrapeIssue("moodle", r);
  if (r.report) await chrome.storage.local.set({ uca_moodle_report: r.report });
  if (r.checkpoint) await chrome.storage.local.set({ uca_moodle_checkpoint: r.checkpoint });
  else if (r.data) await chrome.storage.local.remove("uca_moodle_checkpoint");
  result.issue = r.cancelled ? null : r.issue || null; result.detail = r.cancelled ? "recherche annulée" : r.detail || null;
  if (r.report) Object.assign(result, { courses: r.report.total, coursesRead: r.report.read, coursesFailed: r.report.failed, complete: r.report.complete });
  if (!r.data) return result;
  // Relu APRÈS la lecture (longue) : une note validée ou refusée pendant la recherche ne doit pas être écrasée.
  const { uca_moodle, uca_releve_notes } = await chrome.storage.local.get(["uca_moodle", "uca_releve_notes"]);
  const { store, fresh, firstRun } = UCA_MOODLE.diff(uca_moodle, r.data, uca_releve_notes, Date.now(), { read: r.read, host: r.report && r.report.host, listed: r.listed });
  await chrome.storage.local.set({ uca_moodle: store });
  await storeMoodleDeadlines(r);
  if (r.issue !== "session") {
    const { uca_session_expired } = await chrome.storage.local.get("uca_session_expired");
    const host = (r.report && r.report.host) ? "https://" + r.report.host : moodleBases()[0];
    if (uca_session_expired && await hasMoodleSession(host)) {
      await chrome.storage.local.set({ uca_session_expired: false });
  await setSessionExpiredFlag(await activeSessionId(), false);
    }
  }
  await diag(r.issue ? "moodle-incomplet" : "moodle-ok", `${r.data.length} notes lues · ${fresh.length} à examiner${r.detail ? " · " + r.detail : ""}`);
  result.read = r.data.length; result.pending = UCA_MOODLE.list(store, "pending").length;
  if (firstRun) {
    const n = UCA_MOODLE.list(store, "pending").length;
    if (n) await notifyMoodleSummary(n);
  } else if (fresh.length) {
    await logActivity(fresh.map((it) => ({ id: `moodle|${it.id}|${it.change ? it.change.raw : it.raw}`, at: it.change ? it.change.at : it.at, kind: "grade", type: "grade", title: it.change ? "Note Moodle modifiée" : "Note Moodle à valider", text: UCA_MOODLE.describe(it).line })));
    // Une note modifiée se confirme dans la fenêtre Notes : pas de boutons « Valider / Refuser » dans sa notification.
    if (fresh.length > 3 || fresh.some((it) => it.change)) await notifyMoodleSummary(fresh.length);
    else for (const it of fresh) await notifyMoodle(it);
  }
  return result;
}

const IS_FIREFOX = typeof navigator !== "undefined" && /firefox/i.test(navigator.userAgent || "");
async function notifyMoodle(it) {
  if (manualSync) return;
  const settings = await UCA_getSettings();
  if (!settings.notifyNewGrades) return;
  const d = UCA_MOODLE.describe(it), design = await currentDesign();
  const opts = {
    type: "basic",
    iconUrl: chrome.runtime.getURL(`${design ? design.folder + "/icons" : "icons"}/icon128.png`),
    title: d.title,
    message: d.line + (d.feedback ? "\n" + d.feedback.slice(0, 160) : ""),
    priority: 2, requireInteraction: true,
  };
  // Boutons : Chrome / Edge de bureau seulement. Ailleurs, la note se valide dans la fenêtre Notes.
  if (!IS_FIREFOX) opts.buttons = [{ title: "Valider la note" }, { title: "Refuser la note" }];
  notify("uca_moodle|" + it.id, opts);
}
async function notifyMoodleSummary(n) {
  if (manualSync) return;
  const settings = await UCA_getSettings();
  if (!settings.notifyNewGrades) return;
  const design = await currentDesign();
  notify("uca_moodle_all|" + Date.now(), {
    type: "basic", iconUrl: chrome.runtime.getURL(`${design ? design.folder + "/icons" : "icons"}/icon128.png`),
    title: n === 1 ? "1 note Moodle à valider" : `${n} notes Moodle à valider`,
    message: "Ouvre la fenêtre Notes pour valider ou refuser chaque note.", priority: 1,
  });
}

/* Refuser se fait directement depuis la notification. Valider n'ajoute jamais la note toute seule : la matière
   proposée et le coefficient doivent être confirmés par l'utilisateur, dans la fenêtre Notes (la carte de la note
   est ouverte et mise en évidence). */
async function refuseMoodle(id) {
  const { uca_moodle } = await chrome.storage.local.get("uca_moodle");
  const it = uca_moodle && uca_moodle.items && uca_moodle.items[id];
  if (!it || it.status !== "pending") return false;   // une note déjà validée ne se refuse pas depuis une vieille notification
  await chrome.storage.local.set({ uca_moodle: UCA_MOODLE.decide(uca_moodle, id, "refused", {}, Date.now()) });
  return true;
}
async function moodleReviewUrl(id) {
  const design = await currentDesign();
  return chrome.runtime.getURL(design ? `${design.folder}/agenda.html?open=notes&moodle=${encodeURIComponent(id)}` : "choose.html?tab=1");
}
if (typeof chrome.notifications !== "undefined" && chrome.notifications.onButtonClicked) chrome.notifications.onButtonClicked.addListener(async (nid, idx) => {
  if (!nid.startsWith("uca_moodle|")) return;
  const id = nid.slice("uca_moodle|".length);
  if (idx === 1) await refuseMoodle(id);
  else chrome.tabs.create({ url: await moodleReviewUrl(id) });
  chrome.notifications.clear(nid);
});

/* « Me connecter à Moodle » : ouvre la page de connexion (CAS) dans une petite fenêtre par-dessus l'agenda, comme la
   synchronisation (onglet seulement sans API windows, sur Firefox pour Android), et mémorise son onglet. Dès qu'il arrive sur
   Moodle, connecté (le CAS peut demander plusieurs minutes de double authentification), la fenêtre se ferme et la recherche
   des notes se lance toute seule.
   Mémorisé dans chrome.storage (pas en mémoire) : le service worker peut être arrêté pendant la connexion. */
const MOODLE_LOGIN_WAIT_MS = 20 * 60 * 1000;
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "UCA_MOODLE_LOGIN") return;
  openMoodleLogin(moodleBases()[0]).then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
  return true;
});
async function openMoodleLogin(base) {
  const useWindow = typeof chrome.windows !== "undefined" && !!chrome.windows.create;
  // Déjà ouverte (deuxième clic) : on la ramène devant au lieu d'en empiler une autre.
  const { uca_moodle_login: previous } = await chrome.storage.local.get("uca_moodle_login");
  if (previous && previous.windowId !== undefined && useWindow && Date.now() - previous.at <= MOODLE_LOGIN_WAIT_MS) {
    try { await chrome.windows.update(previous.windowId, { focused: true }); return; } catch (e) { /* fenêtre disparue : on la rouvre */ }
  }
  const url = base + "/login/index.php";
  const login = { base, at: Date.now() };
  if (useWindow) {
    const surface = await chrome.windows.create(await inStore({ url, type: "popup", width: 480, height: 700 }));
    login.tabId = surface.tabs[0].id;
    login.windowId = surface.id;
  } else login.tabId = (await chrome.tabs.create(await inStore({ url, active: true }))).id;
  if (login.tabId != null) verrouExemptTabs.add(login.tabId);
  await chrome.storage.local.set({ uca_moodle_login: login });
  await diag("moodle-connexion", useWindow ? "fenêtre de connexion ouverte" : "onglet de connexion ouvert");
}
async function moodleLoginTabUpdated(tabId, info, tab) {
  if (!info || info.status !== "complete") return;
  const { uca_moodle_login } = await chrome.storage.local.get("uca_moodle_login");
  if (!uca_moodle_login || uca_moodle_login.tabId !== tabId) return;
  if (Date.now() - uca_moodle_login.at > MOODLE_LOGIN_WAIT_MS) { await chrome.storage.local.remove("uca_moodle_login"); return; }
  let u; try { u = new URL((tab && tab.url) || ""); } catch (e) { return; }
  if (u.origin !== uca_moodle_login.base || /\/login\/|\/cas\//i.test(u.pathname)) return;   // pas encore connecté
  await chrome.storage.local.remove("uca_moodle_login");
  await diag("moodle-connexion", "connecté : recherche des notes");
  // La fenêtre ouverte par ce bouton a fini son rôle : on la ferme pour laisser voir l'agenda (la session reste ouverte).
  if (uca_moodle_login.windowId !== undefined) { try { await chrome.tabs.remove(tabId); } catch (e) { /* déjà fermée */ } }
  const { uca_session_expired } = await chrome.storage.local.get("uca_session_expired");
  const moodleOk = await hasMoodleSession(uca_moodle_login.base);
  if (uca_session_expired && (moodleOk || u.origin === uca_moodle_login.base)) {
    await chrome.storage.local.set({ uca_session_expired: false });
  await setSessionExpiredFlag(await activeSessionId(), false);
  }
  if (updateLocked) return;
  manualSync = true;
  try { await syncMoodleQuietly(); } finally { manualSync = false; }
  if ((uca_session_expired || moodleOk) && !(await isSecondaryProfile()) && !syncInProgress) {
    // La connexion Moodle via CAS renouvelle la session : si l'EDT était en « Session expirée », on relance une synchro silencieuse.
    if (uca_session_expired) {
      syncInProgress = true;
      manualSync = true;
      try {
        const text = await trySilentResync();
        if (text && DATE_HEADER_RE.test(text)) await syncSucceeded(text, true);
      } catch (e) {
        await diag("moodle-resync-echec", String((e && e.message) || e).slice(0, 80));
      } finally {
        syncInProgress = false;
        manualSync = false;
      }
    }
  }
}
chrome.tabs.onUpdated.addListener((tabId, info, tab) => { moodleLoginTabUpdated(tabId, info, tab).catch(() => {}); });
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { uca_moodle_login } = await chrome.storage.local.get("uca_moodle_login");
  if (uca_moodle_login && uca_moodle_login.tabId === tabId) await chrome.storage.local.remove("uca_moodle_login");
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "UCA_MOODLE_SYNC") return;
  if (updateLocked) { sendResponse({ ok: false, error: LOCK_MESSAGE }); return false; }
  manualSync = true;
  syncMoodleQuietly().then((res) => sendResponse(Object.assign({ ok: true }, res)), (e) => sendResponse({ ok: false, error: String((e && e.message) || e) })).finally(() => { manualSync = false; });
  return true;
});

/* Page lue, en-têtes de date présents, mais aucun cours reconnu alors que l'ancien emploi du temps en contient
   encore à venir : Odin a sans doute changé son affichage. On garde l'ancien emploi du temps (jamais écrasé
   par du vide) et on le dit clairement. Une vraie semaine vide (vacances) passe : plus rien à venir dans l'ancien. */
async function looksLikeStructureChange(text) {
  if (parseScheduleText(text).length) return false;
  const { uca_events } = await chrome.storage.local.get("uca_events");
  const today = dateKey(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  return (uca_events || []).some((e) => e.date >= today);
}
const STRUCTURE_MESSAGE = "Odin a peut-être changé son affichage : aucun cours reconnu. Ton ancien emploi du temps est conservé.";

async function syncSucceeded(text, silent, account, checked) {
  account = account || (await activeAccount());
  if (!checked && !(await isSecondaryProfile())) {
    const refusal = await accountRefusal(await readIdentity());
    if (refusal) { await refuseSync(refusal); return; }
  }
  if ((await activeAccount()) !== account) { await refuseSync("Tu as changé de session pendant la synchronisation : rien n'a été enregistré."); return; }
  if (await looksLikeStructureChange(text)) {
    await diag("sync-structure", silent ? "silencieuse" : "connexion");
    await recordScrapeIssue("edt", { issue: "structure" });
    broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: STRUCTURE_MESSAGE, retryAfterMs: SYNC_RETRY_COOLDOWN_MS });
    return;
  }
  await recordScrapeIssue("edt", { issue: null });
  const { events, lastSync } = await storeResult(text);
  await diag("sync-ok", `${silent ? "silencieuse" : "connexion"} · ${events.length} cours`);
  await chrome.storage.local.set({ uca_session_expired: false });
  await setSessionExpiredFlag(await activeSessionId(), false);
  const { uca_edt_changes } = await chrome.storage.local.get("uca_edt_changes");
  broadcast({ type: "UCA_SYNC_RESULT", ok: true, text, events, lastSync, silent, edtChanges: uca_edt_changes || [] });
  if (await isSecondaryProfile()) return; // notes, absences, Moodle et ADE passent par la session du navigateur : réservés au compte principal
  await syncAbsencesQuietly();
  await syncNotesQuietly();
  await syncMoodleQuietly().catch((e) => diag("moodle-echec", String((e && e.message) || e).slice(0, 120)));
  await syncClassSchedule().catch((e) => diag("ade-echec", String((e && e.message) || e).slice(0, 120)));
}

/* mode "background" (synchro automatique) : uniquement la reconnexion silencieuse,
   jamais la fenêtre CAS. Session expirée : trySilentResync met uca_session_expired. */
const PAGE_LOGIN_NEEDED = "Session expirée : reconnecte-toi avec le bouton Synchroniser de l'extension.";
async function handleSync(mode) {
  try {
    return await handleSyncCore(mode);
  } finally {
    try {
      const d = await chrome.storage.local.get("uca_verrou");
      const v = d && d.uca_verrou;
      if (v && v.logoutAfterSync) await removeSessionCookies("full").catch(() => {});
    } catch (_) {}
  }
}
async function handleSyncCore(mode) {
  manualSync = mode !== "background";
  const account = await activeAccount();   // session visée : si elle change en route, rien n'est écrit
  const sessionId = account.split("|")[0];
  // La connexion de Chrome doit être celle de la session affichée (sinon rien n'est lu).
  const jar = await switchCookies(sessionId);
  if (!jar.ok) { if (mode !== "background") await refuseSync(jar.error); return; }
  const ownCookies = sessionId !== "session_main";   // ami : ses cookies sont dans Chrome, connexion dans une fenêtre normale
  let text = null;
  if (await isSecondaryProfile()) {
    // Autre compte que le principal : jamais de lecture avec la session du navigateur (ce serait le compte principal).
    // Connexion à chaque fois dans une fenêtre privée, fermée juste après (la session privée disparaît avec elle).
    if (mode === "background") return;
    if (mode === "page") { broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: PAGE_LOGIN_NEEDED, retryAfterMs: 0 }); return; }
    let absences = null, notes = null, moodle = null, adeUrl = null, identity = null;
    // Tout est lu dans l'onglet connecté, avant sa fermeture. Une étape en échec n'empêche pas les suivantes.
    const more = async (tabId) => {
      const read = tabReader(tabId);
      identity = await readIdentity(read);
      absences = await scrapeAbsences(read);
      notes = await scrapeNotes(read);
      moodle = await scrapeSecondaryMoodle(tabId).catch(() => null);
      adeUrl = await secondaryAdeLink(tabId).catch((e) => { diag("ami-ade-echec", String((e && e.message) || e).slice(0, 80)); return null; });
    };
    if (ownCookies && mode === "login") await removeSessionCookies("full").catch(() => {});
    try { text = ownCookies ? await fullLogin(false, more) : (await incognitoAllowed()) ? await fullLogin(true, more) : await withIsolatedSession(() => fullLogin(false, more)); } catch (e) { if (e && e.maintenance) await recordScrapeIssue("edt", { issue: "maintenance" }); throw e; }
    if ((await activeAccount()) !== account) {   // changé de session pendant la connexion : rien n'est écrit chez un autre
      broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: "Tu as changé de session pendant la connexion : rien n'a été enregistré.", retryAfterMs: 0 });
      return;
    }
    const refusal = await accountRefusal(identity);
    if (refusal) { await refuseSync(refusal); return; }
    await storeSecondaryData(absences, notes);
    await storeSecondaryMoodle(moodle);
    if (!text || !DATE_HEADER_RE.test(text)) {
      broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: "Aucun emploi du temps reconnu sur la page. L'ancien emploi du temps de ce compte est conservé.", retryAfterMs: SYNC_RETRY_COOLDOWN_MS });
      return;
    }
    await syncSucceeded(text, false, account, true);
    if (adeUrl) await chrome.storage.local.set({ uca_ade_url: adeUrl });
    await syncClassSchedule().catch((e) => diag("ami-ade-echec", String((e && e.message) || e).slice(0, 80)));
    return;
  }
  if (mode === "resync" || mode === "background" || mode === "page") {
    try {
      text = await trySilentResync();
    } catch (e) {
      // "background" (synchro auto) : échec silencieux, elle réessaiera à la prochaine alarme.
      // "resync" (bouton) : annulation ou service Odin en panne -> remonte tel quel, sans jamais
      // enchaîner sur une fenêtre de connexion complète que l'utilisateur n'a pas demandée.
      if (e && e.maintenance) await recordScrapeIssue("edt", { issue: "maintenance" });
      await diag("sync-echec", `${mode} : ${e && e.maintenance ? "Odin en maintenance" : e && e.serviceDown ? "Odin indisponible" : e && e.cancelled ? "annulée" : String((e && e.message) || e).slice(0, 80)}`);
      if (mode === "background") return;
      throw e;
    }
    if (text && DATE_HEADER_RE.test(text)) { await syncSucceeded(text, true, account); return; }
    if (mode === "background") return;
    // Demande venue d'une page web (pont) : jamais de fenêtre de connexion sans geste dans l'extension.
    if (mode === "page") { broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: PAGE_LOGIN_NEEDED, retryAfterMs: 0 }); return; }
  }
  try {
    // Connexion demandée explicitement (nouvel utilisateur, session expirée) : on oublie la session CAS déjà ouverte
    // dans le navigateur. Sinon le CAS rouvre tout seul le compte précédent, sans demander ni identifiant ni mot de passe.
    if (mode === "login") await removeSessionCookies("full").catch(() => {});
    text = await fullLogin();
  } catch (e) {
    if (e && e.maintenance) { await recordScrapeIssue("edt", { issue: "maintenance" }); await diag("sync-echec", "login : Odin en maintenance"); }
    throw e;
  }
  if (!text || !DATE_HEADER_RE.test(text)) {
    broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: "Aucun emploi du temps reconnu sur la page : Odin a peut-être changé son affichage. Ton ancien emploi du temps est conservé.", retryAfterMs: SYNC_RETRY_COOLDOWN_MS });
    return;
  }
  await syncSucceeded(text, false, account);
  // La classe (ADE) n'est récupérée que sur demande (Filtres → emploi du temps de la classe) ; ensuite seul le rafraîchissement silencieux la tient à jour.
}

/* ============ Session cookie (durée restante / déconnexion) ============ */
const SESSION_DOMAINS = ["ent.uca.fr", "odin.iut.uca.fr"];
async function getSessionCookies() {
  const all = [];
  for (const domain of SESSION_DOMAINS) {
    const cookies = await chrome.cookies.getAll({ domain });
    all.push(...cookies);
  }
  return all;
}
async function getSessionMsRemaining() {
  const cookies = await getSessionCookies();
  if (!cookies.length) return null;
  let maxExp = null;
  cookies.forEach((c) => { if (c.expirationDate) maxExp = Math.max(maxExp || 0, c.expirationDate); });
  if (!maxExp) return null;
  return Math.max(0, Math.round(maxExp * 1000 - Date.now()));
}
/* Cookies à supprimer pour une déconnexion. « full » : ENT (CAS), Odin et Moodle -> mot de passe et double authentification
   redemandés. « light » : Odin et Moodle seulement ; la connexion à l'ENT est gardée -> reconnexion sans retaper de code. */
/* Les cookies « partitionnés » (attribut Partitioned) ne sont renvoyés par Chrome que si on le demande : sans partitionKey, ils seraient
   ni copiés ni effacés au changement de session. Refusé par un navigateur qui ne connaît pas l'option : lecture simple. */
async function allCookies(filter) {
  try { return await chrome.cookies.getAll(Object.assign({}, filter, { partitionKey: {} })); }
  catch (e) { return chrome.cookies.getAll(filter); }
}
async function removeOneCookie(c) {
  const url = (c.secure ? "https://" : "http://") + c.domain.replace(/^\./, "") + c.path;
  const details = { url, name: c.name };
  if (c.partitionKey) details.partitionKey = c.partitionKey;
  if (CI && c.storeId) details.storeId = c.storeId;
  try { await chrome.cookies.remove(details); } catch (e) { /* cookie déjà parti */ }
}
async function getLogoutCookies(mode) {
  const domains = (mode === "light" ? ["odin.iut.uca.fr"] : SESSION_DOMAINS.concat("edt.uca.fr")).concat(moodleBases().map((b) => new URL(b).hostname));
  const all = [];
  for (const domain of [...new Set(domains)]) {
    try { all.push(...await allCookies({ domain })); } catch (e) { /* domaine sans autorisation */ }
  }
  return all;
}
/* ============ Deux sessions UCA en même temps (compte principal + ami) ============
   Un autre compte ne doit jamais utiliser la session ENT du navigateur (ce serait celle du compte principal : le serveur ne verrait
   qu'une seule personne). Deux moyens, du meilleur au repli :
   1. une fenêtre privée (autre jar de cookies : le serveur voit un autre navigateur ; les deux sessions existent vraiment en même temps) ;
   2. sans accès à la navigation privée : la session du compte principal est MISE DE CÔTÉ (mémoire du navigateur seulement, jamais écrite
      sur le disque par l'extension), le compte ami se connecte dans une session vierge, puis ses cookies sont effacés et ceux du compte
      principal remis en place. Le principal reste connecté ; l'ami n'est jamais mélangé avec lui. */
let sessionSnapshotMem = null;
async function incognitoAllowed() {
  try { return typeof chrome.windows !== "undefined" && !!chrome.windows.create && !!(await chrome.extension.isAllowedIncognitoAccess()); } catch (e) { return false; }
}
function serializeCookies(list) { return list.map((c) => ({ name: c.name, value: c.value, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, hostOnly: c.hostOnly, expirationDate: c.expirationDate, session: c.session, partitionKey: c.partitionKey })); }
async function snapshotSession() {
  const cookies = await getLogoutCookies("full");
  const snap = serializeCookies(cookies);
  sessionSnapshotMem = snap;
  try { if (chrome.storage.session) await chrome.storage.session.set({ uca_session_snapshot: snap }); } catch (e) { /* la copie en mémoire du service worker suffit */ }
  return snap;
}
/* Réglage « Rester connecté » : c'est le coffre chiffré (plus bas) qui fait la reprise après fermeture du navigateur, 7 jours au plus.
   Un cookie est toujours remis avec sa nature d'origine : un cookie de session (CAS) n'est jamais rendu persistant sur le disque. */
const KEEP_LOGIN_SECONDS = 7 * 24 * 3600;
async function keepLoginOn() { try { return (await UCA_getSettings()).keepLogin !== false; } catch (e) { return true; } }
async function setCookies(list, storeId) {
  for (const c of list || []) {
    const host = String(c.domain || "").replace(/^\./, "");
    const details = { url: (c.secure ? "https://" : "http://") + host + c.path, name: c.name, value: c.value, path: c.path, secure: !!c.secure, httpOnly: !!c.httpOnly };
    if (!c.hostOnly) details.domain = c.domain;
    if (c.sameSite && c.sameSite !== "unspecified") details.sameSite = c.sameSite;
    if (!c.session && c.expirationDate) details.expirationDate = c.expirationDate;
    if (c.partitionKey) details.partitionKey = c.partitionKey;
    if (storeId) details.storeId = storeId;
    try { await chrome.cookies.set(details); } catch (e) { /* cookie refusé : la session principale devra être rouverte */ }
  }
}
async function restoreSession(snap) {
  await removeSessionCookies("full").catch(() => {});   // les cookies de l'ami ne restent jamais
  await setCookies(snap);
  sessionSnapshotMem = null;
  try { if (chrome.storage.session) await chrome.storage.session.remove("uca_session_snapshot"); } catch (e) { /* ignoré */ }
}
async function withIsolatedSession(fn) {
  const snap = await snapshotSession();
  try { await removeSessionCookies("full").catch(() => {}); return await fn(); }
  finally { await restoreSession(snap); }
}
// Service worker arrêté en pleine connexion d'un ami : la session principale mise de côté est remise en place au redémarrage.
(async () => { try { const d = chrome.storage.session && await chrome.storage.session.get("uca_session_snapshot"); if (d && d.uca_session_snapshot && !sessionSnapshotMem) await restoreSession(d.uca_session_snapshot); } catch (e) { /* ignoré */ } })();

/* ============ Firefox : une session = un conteneur ============
   Firefox sait isoler les cookies par « conteneur » : plus d'échange de cookies, les connexions des sessions existent en même temps,
   et un onglet de messagerie ou de Moodle ouvert dans le conteneur d'un ami ne voit jamais le compte principal. Les sessions
   d'amis ont chacune leur conteneur ; le compte principal reste dans le magasin par défaut (ses cookies ne sont jamais déplacés).
   Sans cette API (Chrome), tout le reste du code garde l'échange de cookies. */
const CI = (typeof chrome !== "undefined" && chrome.contextualIdentities && typeof chrome.contextualIdentities.create === "function") ? chrome.contextualIdentities : null;
let containersOkPromise = null;
function containersOn() {
  if (!CI) return Promise.resolve(false);
  if (!containersOkPromise) containersOkPromise = Promise.resolve().then(() => CI.query({})).then(() => true, () => false);
  return containersOkPromise;
}
let storeQueue = Promise.resolve();
function storeFor(id) {
  const run = async () => {
    if (id === "session_main" || !(await containersOn())) return null;
    const d = await chrome.storage.local.get(["uca_session_containers", "uca_sessions"]);
    const map = Object.assign({}, d.uca_session_containers);
    if (map[id]) { try { if (await CI.get(map[id])) return map[id]; } catch (e) { /* conteneur supprimé à la main : on le recrée */ } }
    const name = ((d.uca_sessions || []).find((s) => s.id === id) || {}).name || "Ami";
    try {
      const c = await CI.create({ name: "UCA : " + String(name).slice(0, 30), color: "turquoise", icon: "circle" });
      map[id] = c.cookieStoreId;
      await chrome.storage.local.set({ uca_session_containers: map });
      return c.cookieStoreId;
    } catch (e) { return null; }
  };
  const next = storeQueue.then(run, run);
  storeQueue = next.catch(() => {});
  return next;
}
async function activeSessionId() { return (await chrome.storage.local.get("uca_active_session_id")).uca_active_session_id || "session_main"; }
async function activeStoreId() { return storeFor(await activeSessionId()); }
/* Ouvre un onglet ou une fenêtre dans le conteneur de la session affichée (rien à changer sans conteneurs). */
async function inStore(opts) {
  const store = await activeStoreId();
  return store ? Object.assign({}, opts, { cookieStoreId: store }) : opts;
}
async function sessionStores() {   // { sessionId: cookieStoreId } des sessions qui ont un conteneur
  return (await containersOn()) ? Object.assign({}, (await chrome.storage.local.get("uca_session_containers")).uca_session_containers) : {};
}
chrome.storage.local.set({ uca_container_mode: false });
containersOn().then((on) => chrome.storage.local.set({ uca_container_mode: on }));

/* ============ Cookies par session : changer de session change aussi la connexion de Chrome ============
   Chrome n'a qu'une boîte de cookies. À chaque changement, celle de la session quittée est mise de côté (mémoire du navigateur,
   jamais sur le disque) et celle de la session ouverte est remise : synchro, messagerie, Moodle et ENT suivent le même compte.
   Tous les cookies uca.fr sont concernés (messagerie comprise), d'où l'autorisation facultative « *.uca.fr ». */
const UCA_ORIGINS = ["https://*.uca.fr/*"];
let jarsMem = {};
let jarQueue = Promise.resolve();
async function hasUcaAccess() { try { return await chrome.permissions.contains({ origins: UCA_ORIGINS }); } catch (e) { return false; } }
async function readJars() { try { const d = await chrome.storage.session.get("uca_cookie_jars"); return d.uca_cookie_jars || {}; } catch (e) { return jarsMem; } }
async function writeJars(jars) { jarsMem = jars; try { await chrome.storage.session.set({ uca_cookie_jars: jars }); } catch (e) { /* mémoire du service worker */ } }
function ucaCookies() { return allCookies({ domain: "uca.fr" }); }
async function removeCookies(list) { for (const c of list) await removeOneCookie(c); }
/* Session dont les cookies sont dans Chrome. Au premier usage : le compte principal. */
async function cookieOwner() { return (await chrome.storage.local.get("uca_cookie_session")).uca_cookie_session || "session_main"; }
/* ============ Connexions gardées après la fermeture du navigateur ============
   Les cookies de toutes les sessions sont copiés, CHIFFRÉS (AES-GCM, clé non exportable gardée dans IndexedDB de l'extension), dans
   storage.local. Au démarrage du navigateur, la session affichée retrouve ses cookies (ceux « de session » ont été supprimés par le
   navigateur) et les autres sessions retrouvent leur copie. Aucune phrase secrète : le chiffrement protège la lecture directe du
   fichier de profil, pas un logiciel qui tourne dans le profil du navigateur. Désactivable (« Rester connecté »), effacé à la déconnexion. */
const VAULT_KEY = "uca_cookie_vault";
const VAULT_PASS_SESSION = "uca_vault_pass";
const EXP_MAP_KEY = "uca_session_expired_map";
async function activeSessionId() {
  const d = await chrome.storage.local.get("uca_active_session_id");
  return d.uca_active_session_id || "session_main";
}
async function setSessionExpiredFlag(id, expired) {
  if (!id) return;
  const d = await chrome.storage.local.get(EXP_MAP_KEY);
  const map = Object.assign({}, d[EXP_MAP_KEY] || {});
  if (expired) map[id] = true; else delete map[id];
  await chrome.storage.local.set({ [EXP_MAP_KEY]: map });
}
function idb(request) { return new Promise((res, rej) => { request.onsuccess = () => res(request.result); request.onerror = () => rej(request.error); }); }
async function vaultKey() {
  const open = indexedDB.open("uca-vault", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("k");
  const db = await idb(open);
  try {
    let key = await idb(db.transaction("k").objectStore("k").get("main"));
    if (!key) {
      key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await idb(db.transaction("k", "readwrite").objectStore("k").put(key, "main"));
    }
    return key;
  } finally { db.close(); }
}
const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
async function deriveVaultKey(pass, saltBytes) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(pass)), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: saltBytes, iterations: 100000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
async function sessionVaultPass() {
  try { return (await chrome.storage.session.get(VAULT_PASS_SESSION))[VAULT_PASS_SESSION] || ""; }
  catch (e) { return ""; }
}
async function sealJson(obj, pass, saltB64) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = pass && saltB64 ? await deriveVaultKey(pass, fromB64(saltB64)) : await vaultKey();
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  return toB64(iv) + "." + toB64(ct);
}
async function openJson(text, pass, saltB64) {
  const [iv, ct] = String(text).split(".");
  const key = pass && saltB64 ? await deriveVaultKey(pass, fromB64(saltB64)) : await vaultKey();
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) }, key, fromB64(ct));
  return JSON.parse(new TextDecoder().decode(plain));
}
/* Conteneurs : { sessionId: cookies du conteneur } ; le compte principal : magasin par défaut. */
async function containerJars() {
  const out = { session_main: serializeCookies(await allCookies({ domain: "uca.fr" })) };
  const stores = await sessionStores();
  for (const id of Object.keys(stores)) out[id] = serializeCookies(await allCookies({ domain: "uca.fr", storeId: stores[id] }));
  return out;
}
async function saveVault() {
  if (!(await keepLoginOn())) { await chrome.storage.local.remove(VAULT_KEY); return; }
  const cur = (await chrome.storage.local.get(VAULT_KEY))[VAULT_KEY];
  const pass = await sessionVaultPass();
  const usePin = !!(cur && cur.v === 2 && cur.salt);
  if (usePin && !pass) return;   // coffre protégé encore verrouillé : ne pas écraser en clair/v1
  const payload = (await containersOn()) ? await containerJars() : Object.assign({}, await readJars(), { [await cookieOwner()]: serializeCookies(await ucaCookies()) });
  const entry = usePin
    ? { v: 2, at: Date.now(), salt: cur.salt, data: await sealJson(payload, pass, cur.salt) }
    : { v: 1, at: Date.now(), data: await sealJson(payload) };
  await chrome.storage.local.set({ [VAULT_KEY]: entry });
}
let vaultTimer = null;
function scheduleVault() {
  clearTimeout(vaultTimer);
  vaultTimer = setTimeout(() => { jarQueue = jarQueue.then(saveVault).catch(() => {}); }, 2000);
}
/* Phrase du coffre : 5 essais libres puis attente croissante (30 s à 15 min), essais traités un par un. */
const VAULT_MIN_PIN = 8;
const VAULT_FAILS = "uca_vault_fails";
let vaultCheckQueue = Promise.resolve();
function checkVaultPass(vault, pass) {
  const run = async () => {
    const f = (await chrome.storage.local.get(VAULT_FAILS))[VAULT_FAILS] || {};
    const now = Date.now();
    if (Number(f.until) > now) return { ok: false, error: "Trop d'essais. Réessaie dans " + Math.ceil((f.until - now) / 1000) + " s." };
    const n = (Number(f.n) || 0) + 1;
    const wait = n < 5 ? 0 : Math.min(30000 * Math.pow(2, n - 5), 15 * 60000);
    await chrome.storage.local.set({ [VAULT_FAILS]: { n, until: wait ? now + wait : 0 } });
    try { await openJson(vault.data, pass, vault.salt); } catch (_) { return { ok: false, error: "Phrase secrète incorrecte." }; }
    await chrome.storage.local.remove(VAULT_FAILS);
    return { ok: true };
  };
  const next = vaultCheckQueue.then(run, run);
  vaultCheckQueue = next.catch(() => {});
  return next;
}
const cookieId = (c) => [c.domain, c.path, c.name, JSON.stringify(c.partitionKey || null)].join("|");
/* Démarrage du navigateur (storage.session vide) : on remet les copies. Un simple réveil du service worker ne refait rien. */
async function restoreVault(force = false) {
  if (!(await keepLoginOn())) { await chrome.storage.local.remove(VAULT_KEY); return false; }
  let marked = false;
  if (!force) {
    try { marked = !!(await chrome.storage.session.get("uca_vault_loaded")).uca_vault_loaded; await chrome.storage.session.set({ uca_vault_loaded: true }); } catch (e) { /* pas de storage.session : on restaure */ }
    if (marked) return false;
  }
  const { [VAULT_KEY]: vault } = await chrome.storage.local.get(VAULT_KEY);
  if (!vault || !vault.data) return false;
  let pass = "";
  if (vault.v === 2) {
    pass = await sessionVaultPass();
    if (!pass) { try { await chrome.storage.local.set({ uca_vault_locked: true }); } catch (_) {} return false; }
  }
  let jars;
  try { jars = await openJson(vault.data, vault.v === 2 ? pass : "", vault.v === 2 ? vault.salt : ""); }
  catch (e) { try { await diag("coffre-illisible", String((e && e.name) || e).slice(0, 40)); } catch (_) { /* ignoré */ } return false; }
  if (!(Date.now() - Number(vault.at) < KEEP_LOGIN_SECONDS * 1000)) { await chrome.storage.local.remove(VAULT_KEY); return false; }   // plus de 7 jours : effacée
  try { await chrome.storage.local.remove("uca_vault_locked"); } catch (_) {}
  if (await containersOn()) {   // chaque conteneur retrouve ses cookies manquants
    const stores = await sessionStores();
    for (const id of Object.keys(jars)) {
      const store = id === "session_main" ? undefined : stores[id];
      if (id !== "session_main" && !store) continue;   // session supprimée depuis
      const have = new Set((await allCookies(store ? { domain: "uca.fr", storeId: store } : { domain: "uca.fr" })).map(cookieId));
      await setCookies((jars[id] || []).filter((c) => !have.has(cookieId(c))), store);
    }
    try { await diag("connexion-reprise", Object.keys(jars).length + " session(s), conteneurs"); } catch (e) { /* ignoré */ }
    return true;
  }
  const owner = await cookieOwner();
  const own = jars[owner] || [];
  delete jars[owner];
  await writeJars(Object.assign({}, jars, await readJars()));
  const have = new Set((await ucaCookies()).map(cookieId));
  await setCookies(own.filter((c) => !have.has(cookieId(c))));
  try { await diag("connexion-reprise", Object.keys(jars).length + 1 + " session(s)"); } catch (e) { /* ignoré */ }
  return true;
}
chrome.cookies.onChanged.addListener((info) => {
  const d = String((info.cookie && info.cookie.domain) || "").replace(/^\./, "");
  if (d === "uca.fr" || d.endsWith(".uca.fr")) scheduleVault();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.uca_settings) scheduleVault();   // « Rester connecté » activé ou désactivé
});

/* ============ Bandeau sur les pages uca.fr ============
   Le navigateur n'a qu'une boîte de cookies : tous les onglets uca.fr (messagerie, Moodle, ENT) suivent la session affichée.
   « friend » : bandeau permanent quand la session affichée n'est pas le compte principal.
   « stale » : après un changement de session, les onglets déjà ouverts affichent peut-être l'ancien compte ; le bandeau propose de
   recharger (jamais de rechargement automatique : un texte en cours de saisie serait perdu). Nom de session posé par textContent. */
function ucaBannerPage(kind, name) {
  const ID = "uca-session-banner";
  const old = document.getElementById(ID);
  if (old) old.remove();
  if (kind === "none") return;
  const host = document.createElement("div");
  host.id = ID; host.dataset.kind = kind;
  host.style.cssText = "all:initial;position:fixed;left:0;right:0;bottom:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "open" });
  const bar = document.createElement("div");
  bar.style.cssText = "font:600 13px system-ui,sans-serif;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:center;padding:8px 12px;color:#fff;box-shadow:0 -2px 8px rgba(0,0,0,.3);background:" + (kind === "stale" ? "#b45309" : "#1d4ed8");
  const text = document.createElement("span");
  text.textContent = kind === "stale" ? "Tu as changé de session : cette page peut encore afficher l'ancien compte." : "Session « " + name + " » : ce n'est pas ton compte principal.";
  bar.appendChild(text);
  const button = (label, run) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label;
    b.style.cssText = "font:700 12px system-ui,sans-serif;padding:5px 10px;border-radius:6px;border:1px solid #fff;background:transparent;color:#fff;cursor:pointer;";
    b.addEventListener("click", run); bar.appendChild(b);
  };
  if (kind === "stale") button("Recharger la page", () => location.reload());
  button("Masquer", () => host.remove());
  root.appendChild(bar);
  document.documentElement.appendChild(host);
}
const UCA_TAB_URL = /^https:\/\/([^/]+\.)?uca\.fr\//;
async function showBanner(tabId, kind, name) {
  try { await chrome.scripting.executeScript({ target: { tabId }, func: ucaBannerPage, args: [kind, name || ""] }); translateOverlay(tabId, "uca-session-banner"); } catch (e) { /* onglet fermé ou sans autorisation */ }
}
async function activeSessionName() {
  const d = await chrome.storage.local.get(["uca_active_session_id", "uca_sessions"]);
  const id = d.uca_active_session_id || "session_main";
  if (id === "session_main") return null;
  const s = (d.uca_sessions || []).find((x) => x.id === id);
  return (s && s.name) || "Ami";
}
async function bannerOnOpenTabs() {
  if (await containersOn()) return;   // un conteneur ne change jamais de compte : pas d'onglet « périmé »
  let tabs = [];
  try { tabs = await chrome.tabs.query({ url: ["https://*.uca.fr/*"] }); } catch (e) { return; }
  for (const t of tabs) await showBanner(t.id, "stale");
}
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== "complete" || !UCA_TAB_URL.test(tab.url || "")) return;
  (async () => {
    if (await containersOn()) {   // le bandeau suit le CONTENEUR de l'onglet, pas la session affichée
      const stores = await sessionStores();
      const id = Object.keys(stores).find((k) => stores[k] === tab.cookieStoreId);
      if (!id) return;
      const d = await chrome.storage.local.get("uca_sessions");
      const s = (d.uca_sessions || []).find((x) => x.id === id);
      showBanner(tabId, "friend", (s && s.name) || "Ami");
      return;
    }
    const name = await activeSessionName();
    if (name) showBanner(tabId, "friend", name);
  })().catch(() => {});
});

/* Journal de l'échange (uca_cookie_txn) : écrit avant, mis à jour à chaque étape, effacé à la fin. S'il en reste un (navigateur fermé ou
   service worker arrêté en plein échange), on REVIENT toujours à la session de départ : la page n'a pas encore été prévenue du
   changement, c'est donc elle qui fait foi. Sans copie des cookies de départ (jars perdus), on efface tout : reconnexion, jamais de mélange. */
async function txnStep(txn, step) { txn.step = step; await chrome.storage.local.set({ uca_cookie_txn: txn }); }
async function rollbackCookies(from) {
  const jars = await readJars();
  await removeCookies(await ucaCookies());
  if (jars[from]) await setCookies(jars[from]);
  await chrome.storage.local.set({ uca_cookie_session: from });
}
async function recoverCookieTxn() {
  if (await containersOn()) return false;
  const { uca_cookie_txn: txn } = await chrome.storage.local.get("uca_cookie_txn");
  if (!txn) return false;
  // « saving » : rien n'a encore été effacé, les cookies sont toujours ceux de la session de départ.
  if (txn.step !== "saving") await rollbackCookies(txn.from);
  await chrome.storage.local.remove("uca_cookie_txn");
  try { await diag("cookies-reprise", txn.step); } catch (e) { /* journal indisponible */ }
  return true;
}
/* Au démarrage : les cookies du navigateur doivent être ceux de la session affichée (un arrêt juste après l'échange, avant que la
   page ne note la nouvelle session, les laisserait à l'autre). */
async function reconcileCookies() {
  if (await containersOn()) return false;
  if (!(await hasUcaAccess())) return false;
  const d = await chrome.storage.local.get("uca_active_session_id");
  const active = d.uca_active_session_id || "session_main";
  if ((await cookieOwner()) === active) return false;
  await swapCookies(active);   // directement : on est déjà dans la file de jarQueue
  try { await diag("cookies-reprise", "session"); } catch (e) { /* journal indisponible */ }
  return true;
}
async function swapCookies(target) {
    if (await containersOn()) { await storeFor(target); return { ok: true }; }   // conteneurs : rien à échanger
    await recoverCookieTxn();
    const owner = await cookieOwner();
    if (owner === target) return { ok: true };
    if (!(await hasUcaAccess())) return { ok: false, error: "Pour séparer les connexions, l'extension a besoin de l'accès aux sites uca.fr : repasse sur ton compte puis choisis de nouveau la session, et accepte la demande." };
    const txn = { from: owner, to: target, step: "saving", at: Date.now() };
    await chrome.storage.local.set({ uca_cookie_txn: txn });
    try {
      const jars = await readJars(), current = await ucaCookies();
      jars[owner] = serializeCookies(current);
      await writeJars(jars);   // mis de côté AVANT tout effacement
      await txnStep(txn, "saved");
      await removeCookies(current);
      await txnStep(txn, "cleared");
      await setCookies(jars[target]);
      await chrome.storage.local.set({ uca_cookie_session: target });
      await chrome.storage.local.remove("uca_cookie_txn");
      bannerOnOpenTabs();   // onglets uca.fr déjà ouverts : ils affichent peut-être l'ancien compte
    } catch (e) {
      await recoverCookieTxn();   // échec en route : retour à la session de départ
      throw e;
    }
    return { ok: true };
}
function switchCookies(target) {
  const run = () => swapCookies(target);
  const next = jarQueue.then(run, run);
  jarQueue = next.catch(() => {});
  return next;
}
async function swapMainSessionCookies(target) {
  if (!target || target === "session_main") return { ok: true };
  if (await containersOn()) {
    const store = await storeFor(target);
    const mainRaw = await ucaCookies();
    const targetRaw = store ? await allCookies({ domain: "uca.fr", storeId: store }) : [];
    const mainList = serializeCookies(mainRaw);
    const targetList = serializeCookies(targetRaw);
    await removeCookies(mainRaw);
    await setCookies(targetList);
    if (store) {
      await removeCookies(targetRaw);
      await setCookies(mainList, store);
    }
  } else {
    if (!(await hasUcaAccess())) return { ok: false, error: "Pour séparer les connexions, l'extension a besoin de l'accès aux sites uca.fr." };
    await recoverCookieTxn();
    const owner = await cookieOwner();
    const jars = await readJars();
    if (owner === "session_main" || owner === target) jars[owner] = serializeCookies(await ucaCookies());
    const tmp = jars.session_main;
    jars.session_main = jars[target] || [];
    jars[target] = tmp || [];
    await writeJars(jars);
    if (owner === "session_main") await chrome.storage.local.set({ uca_cookie_session: target });
    else if (owner === target) await chrome.storage.local.set({ uca_cookie_session: "session_main" });
  }
  const st = await chrome.storage.local.get([EXP_MAP_KEY, "uca_session_owners", "uca_active_profile"]);
  const expMap = Object.assign({}, st[EXP_MAP_KEY] || {});
  const oldMainExp = !!expMap.session_main;
  if (expMap[target]) expMap.session_main = true; else delete expMap.session_main;
  if (oldMainExp) expMap[target] = true; else delete expMap[target];
  const owners = Object.assign({}, st.uca_session_owners || {});
  const mainKey = Object.keys(owners).find((k) => k.startsWith("session_main|")) || ("session_main|" + (st.uca_active_profile || "p1"));
  const oldMainOwner = owners[mainKey];
  const oldTargetOwner = owners[target];
  if (oldTargetOwner) owners[mainKey] = oldTargetOwner; else delete owners[mainKey];
  if (oldMainOwner) owners[target] = oldMainOwner; else delete owners[target];
  await chrome.storage.local.set({ [EXP_MAP_KEY]: expMap, uca_session_owners: owners });
  // Le navigateur doit porter les connexions du nouveau principal, pas celles restées en place avant l'échange.
  // En cas d'échec l'étiquette des cookies reste juste : le prochain changement de session les remettra.
  try { await swapCookies("session_main"); } catch (e) { await diag("promotion-cookies", String((e && e.message) || e).slice(0, 80)); }
  scheduleVault();
  bannerOnOpenTabs();
  return { ok: true };
}
function promoteSessionCookies(target) {
  const run = () => swapMainSessionCookies(target);
  const next = jarQueue.then(run, run);
  jarQueue = next.catch(() => {});
  return next;
}
// Reprise au démarrage du navigateur ou du service worker.
// Chaque étape est indépendante : un navigateur qui refuse l'une (chiffrement, IndexedDB, API de cookies limitée) n'empêche pas les autres.
jarQueue = jarQueue.then(async () => {
  for (const step of [restoreVault, recoverCookieTxn, reconcileCookies]) { try { await step(); } catch (e) { /* étape ignorée */ } }
}).catch(() => {});
/* État de la connexion de chaque session, lu dans ses cookies de connexion (ENT et Odin) : copie mise de côté, ou cookies du navigateur
   pour la session dont les cookies sont en place. « connected » = au moins un cookie de connexion encore valable (le serveur reste
   juge : un cookie de session sans date est compté valable) ; « expired » = connexion déjà vue mais plus de cookie valable ;
   « never » = jamais connectée. */
const AUTH_HOST = /(^|\.)(ent\.uca\.fr|odin\.iut\.uca\.fr)$|^\.?uca\.fr$/;
function sessionState(cookies, knownBefore) {
  const now = Date.now() / 1000;
  const auth = (cookies || []).filter((c) => AUTH_HOST.test(String(c.domain || "")));
  if (!auth.length) return knownBefore ? "expired" : "never";
  return auth.some((c) => c.session || !c.expirationDate || c.expirationDate > now) ? "connected" : "expired";
}
async function cookieStatuses() {
  const d = await chrome.storage.local.get(["uca_sessions", "uca_session_owners", EXP_MAP_KEY]);
  const ids = (d.uca_sessions || []).map((s) => s.id);
  if (!ids.includes("session_main")) ids.unshift("session_main");
  const owners = Object.keys(d.uca_session_owners || {});
  const expMap = d[EXP_MAP_KEY] || {};
  if (await containersOn()) {
    const stores = await sessionStores(), states = {};
    for (const id of ids) {
      const known = owners.some((k) => k === id || k.startsWith(id + "|"));
      if (id !== "session_main" && !stores[id]) { states[id] = known ? "expired" : "never"; continue; }
      const cookies = [];
      for (const domain of ["ent.uca.fr", "odin.iut.uca.fr"]) { try { cookies.push(...await allCookies(id === "session_main" ? { domain } : { domain, storeId: stores[id] })); } catch (e) { /* ignoré */ } }
      const st = sessionState(cookies, known);
      states[id] = st === "connected" && expMap[id] ? "expired" : st;
    }
    return { ok: true, states };
  }
  const owner = await cookieOwner(), jars = await readJars();
  const live = [];
  for (const domain of ["ent.uca.fr", "odin.iut.uca.fr"]) { try { live.push(...await allCookies({ domain })); } catch (e) { /* ignoré */ } }
  const states = {};
  ids.forEach((id) => {
    const known = owners.some((k) => k === id || k.startsWith(id + "|"));
    const st = sessionState(id === owner ? live : jars[id], known || (jars[id] || []).length > 0);
    states[id] = st === "connected" && expMap[id] ? "expired" : st;
  });
  return { ok: true, states };
}
async function forgetSessionCookies(id) {
  const j = await readJars();
  delete j[id];
  await writeJars(j);
  await setSessionExpiredFlag(id, false);
  const stores = await sessionStores();
  if (stores[id]) {   // le conteneur et ses cookies sont supprimés
    try { await CI.remove(stores[id]); } catch (e) { /* déjà supprimé */ }
    delete stores[id];
    await chrome.storage.local.set({ uca_session_containers: stores });
  }
}
/* Diagnostic : quels cookies uca.fr existent (nom, partitionné ou non, durée), JAMAIS les valeurs. Pages de l'extension seulement. */
async function cookieReport() {
  if (!(await hasUcaAccess())) return { ok: true, lines: ["accès « *.uca.fr » non accordé : les cookies des autres sites ne sont pas lus"] };
  const now = Date.now() / 1000;
  const lines = (await ucaCookies()).map((c) => {
    const life = c.session || !c.expirationDate ? "session" : c.expirationDate < now ? "expiré" : "expire dans " + Math.max(1, Math.round((c.expirationDate - now) / 3600)) + " h";
    return `${String(c.domain).replace(/^\./, "")}  ${c.name}  ${c.partitionKey ? "partitionné" : "simple"}  ${life}${c.httpOnly ? "  httpOnly" : ""}`;
  }).sort();
  return { ok: true, lines: lines.length ? lines : ["aucun cookie uca.fr"] };
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "UCA_OPEN_IN_SESSION") {   // lien uca.fr d'une page de l'extension : ouvert dans le conteneur de la session affichée
    let ok = !!sender.url && sender.url.indexOf(chrome.runtime.getURL("")) === 0;
    let url = null;
    try { url = new URL(String(msg.url)); ok = ok && url.protocol === "https:" && /(^|\.)uca\.fr$/.test(url.hostname); } catch (e) { ok = false; }
    if (!ok) { sendResponse({ ok: false }); return false; }
    inStore({ url: url.href, active: true }).then((o) => chrome.tabs.create(o)).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }
  if (msg && msg.type === "UCA_COOKIE_STATUS") {
    if (!sender.url || sender.url.indexOf(chrome.runtime.getURL("")) !== 0) { sendResponse({ ok: false }); return false; }
    cookieStatuses().then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  if (msg && msg.type === "UCA_COOKIE_REPORT") {
    if (!sender.url || sender.url.indexOf(chrome.runtime.getURL("")) !== 0) { sendResponse({ ok: false }); return false; }
    cookieReport().then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  if (msg && msg.type === "UCA_VAULT_STATUS") {
    if (!sender.url || sender.url.indexOf(chrome.runtime.getURL("")) !== 0) { sendResponse({ ok: false }); return false; }
    (async () => {
      const d = await chrome.storage.local.get([VAULT_KEY, "uca_vault_locked"]);
      const v = d[VAULT_KEY];
      const prot = !!(v && v.v === 2 && v.salt);
      const pass = await sessionVaultPass();
      return { ok: true, protected: prot, locked: prot && (!pass || !!d.uca_vault_locked) };
    })().then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  if (msg && msg.type === "UCA_VAULT_SET_PIN") {
    if (!sender.url || sender.url.indexOf(chrome.runtime.getURL("")) !== 0) { sendResponse({ ok: false }); return false; }
    (async () => {
      const pin = String(msg.pin || "");
      const cur = (await chrome.storage.local.get(VAULT_KEY))[VAULT_KEY];
      const prot = !!(cur && cur.v === 2 && cur.salt);
      if (pin && pin.length < VAULT_MIN_PIN) return { ok: false, error: "La phrase secrète doit faire au moins " + VAULT_MIN_PIN + " caractères." };
      if (!pin && !prot) return { ok: false, error: "Aucune phrase secrète à retirer." };
      if (prot) {   // changer ou retirer la phrase demande l'ancienne, avec la même limite d'essais qu'au déverrouillage
        const check = await checkVaultPass(cur, String(msg.oldPin || ""));
        if (!check.ok) return check;
      }
      const payload = (await containersOn()) ? await containerJars() : Object.assign({}, await readJars(), { [await cookieOwner()]: serializeCookies(await ucaCookies()) });
      if (!pin) {
        try { await chrome.storage.session.remove(VAULT_PASS_SESSION); } catch (_) {}
        await chrome.storage.local.remove("uca_vault_locked");
        await chrome.storage.local.set({ [VAULT_KEY]: { v: 1, at: Date.now(), data: await sealJson(payload) } });
        return { ok: true, protected: false };
      }
      const salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
      try { await chrome.storage.session.set({ [VAULT_PASS_SESSION]: pin }); } catch (_) {}
      await chrome.storage.local.remove("uca_vault_locked");
      await chrome.storage.local.set({ [VAULT_KEY]: { v: 2, at: Date.now(), salt, data: await sealJson(payload, pin, salt) } });
      return { ok: true, protected: true };
    })().then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  if (msg && msg.type === "UCA_VAULT_UNLOCK") {
    if (!sender.url || sender.url.indexOf(chrome.runtime.getURL("")) !== 0) { sendResponse({ ok: false }); return false; }
    (async () => {
      const pin = String(msg.pin || "");
      const v = (await chrome.storage.local.get(VAULT_KEY))[VAULT_KEY];
      if (!v || v.v !== 2 || !v.salt) return { ok: true, unlocked: true };
      const check = await checkVaultPass(v, pin);
      if (!check.ok) return check;
      try { await chrome.storage.session.set({ [VAULT_PASS_SESSION]: pin }); } catch (_) {}
      await restoreVault(true);
      return { ok: true, unlocked: true };
    })().then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  if (msg && msg.type === "UCA_SYNC_ALL_SESSIONS") {
    if (!sender.url || sender.url.indexOf(chrome.runtime.getURL("")) !== 0) { sendResponse({ ok: false }); return false; }
    ucaTabsOpen().catch(() => false).then((open) => open
      ? { ok: false, error: "Ferme d'abord les onglets UCA (messagerie, Moodle, ENT)." }
      : syncSecondarySessionsBackground(true).then((n) => ({ ok: true, synced: n }))).then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  return false;
});
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || (msg.type !== "UCA_COOKIE_SWITCH" && msg.type !== "UCA_COOKIE_FORGET" && msg.type !== "UCA_COOKIE_PROMOTE")) return false;
  if (!sender.url || sender.url.indexOf(chrome.runtime.getURL("")) !== 0 || !/^session_[A-Za-z0-9_]{1,40}$/.test(msg.id)) { sendResponse({ ok: false, error: "refusé" }); return false; }
  if (msg.type === "UCA_COOKIE_FORGET") { forgetSessionCookies(msg.id).then(() => { scheduleVault(); sendResponse({ ok: true }); }); return true; }
  const busy = busyReason();
  if (busy) { sendResponse({ ok: false, error: busy }); return false; }
  if (msg.type === "UCA_COOKIE_PROMOTE") {
    promoteSessionCookies(msg.id).then(sendResponse, (e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  switchCookies(msg.id).then(sendResponse, (e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
  return true;
});

async function removeSessionCookies(mode) {
  const cookies = await getLogoutCookies(mode === "light" ? "light" : "full");
  for (const c of cookies) await removeOneCookie(c);
}
async function doLogout() {
  // La session est aussi fermée côté ENT, puis tous les cookies sont supprimés : la synchro suivante redemande l'identifiant.
  try { await fetch("https://ent.uca.fr/cas/logout", { credentials: "include" }); } catch (e) { /* hors ligne : les cookies suffisent */ }
  await removeSessionCookies("full");
  if (await hasUcaAccess()) await removeCookies(await ucaCookies());   // messagerie comprise
  const stores = await sessionStores();   // conteneurs des amis : leurs cookies aussi
  for (const id of Object.keys(stores)) await removeCookies(await allCookies({ domain: "uca.fr", storeId: stores[id] }));
  await writeJars({});
  clearTimeout(vaultTimer);
  await chrome.storage.local.remove(VAULT_KEY);   // aucune copie des connexions ne reste
  // Le compte principal oublie à qui il appartenait : la prochaine connexion peut être celle d'un autre compte.
  const { uca_session_owners } = await chrome.storage.local.get("uca_session_owners");
  if (uca_session_owners) await chrome.storage.local.set({ uca_session_owners: Object.fromEntries(Object.entries(uca_session_owners).filter(([k]) => !k.startsWith("session_main|"))) });
  await chrome.storage.local.set({ uca_session_expired: true });
}

/* ============ Plusieurs comptes ============
   Les données du compte actif restent dans les clés habituelles (tout le reste du code les lit tel quel). Les autres comptes
   sont rangés à part (uca_profile_data_<id>). Changer de compte : on range les données du compte actif, on charge celles de l'autre,
   et on oublie la session CAS du navigateur (une seule session ENT à la fois) : la prochaine synchro redemande l'identifiant.
   Aucun cookie ni mot de passe n'est conservé. */
const PROFILE_KEYS = ["uca_events", "uca_last_sync", "uca_notes", "uca_grade_notes", "uca_absences", "uca_absences_sync", "uca_absence_track",
  "uca_releve_notes", "uca_releve_notes_sync", "uca_notes_seen", "uca_notes_viewed", "uca_moodle", "uca_moodle_all", "uca_moodle_report", "uca_moodle_checkpoint",
  "uca_moodle_progress", "uca_notes_history", "uca_tasks", "uca_absence_alert", "uca_edt_changes", "uca_activity", "uca_activity_seen",
  "uca_activity_dismissed", "uca_notif_targets", "uca_scales", "uca_class_events", "uca_class_diff", "uca_my_groups", "uca_class_sync", "uca_ade_url", "uca_scrape_issues",
  "uca_app_imported_at", "uca_app_exported_at"];
const profileSlot = (id) => "uca_profile_data_" + id;
function cleanProfileName(n, fallback) { return String(n == null ? "" : n).replace(/\s+/g, " ").trim().slice(0, 40) || fallback; }

async function profilesState() {
  const { uca_profiles, uca_active_profile } = await chrome.storage.local.get(["uca_profiles", "uca_active_profile"]);
  let list = Array.isArray(uca_profiles) ? uca_profiles.filter((p) => p && typeof p.id === "string") : [];
  let active = uca_active_profile;
  if (!list.length) { list = [{ id: "p1", name: "Compte 1" }]; active = "p1"; await chrome.storage.local.set({ uca_profiles: list, uca_active_profile: active }); }
  else if (!list.some((p) => p.id === active)) { active = list[0].id; await chrome.storage.local.set({ uca_active_profile: active }); }
  return { list, active };
}
async function activateProfile(id, list, from) {
  const data = await chrome.storage.local.get(PROFILE_KEYS);
  await chrome.storage.local.set({ [profileSlot(from)]: data });
  const slot = profileSlot(id);
  const { [slot]: saved } = await chrome.storage.local.get(slot);
  await chrome.storage.local.remove(PROFILE_KEYS);
  if (saved && typeof saved === "object") await chrome.storage.local.set(saved);
  await chrome.storage.local.remove(slot);
  // La session ENT du navigateur n'est pas touchée : c'est celle du compte principal. Les autres comptes se connectent en fenêtre privée.
  await chrome.storage.local.set({ uca_profiles: list, uca_active_profile: id, uca_session_expired: false });
}
async function activeAccount() {
  const d = await chrome.storage.local.get(["uca_active_session_id", "uca_active_profile"]);
  return `${d.uca_active_session_id || "session_main"}|${d.uca_active_profile || "p1"}`;
}
/* Un compte par session : avant d'enregistrer, on lit sur Odin à qui appartient la connexion. Un compte différent de celui
   de la session est refusé et rien n'est écrit (jamais les notes d'une personne dans la session d'une autre). */
const ODIN_HOME_URL = "https://odin.iut.uca.fr/etudiants/";
function odinIdentity(text) {
  const mail = /[A-Za-z0-9._%+-]+@etu\.uca\.fr/i.exec(text || "");
  if (mail) return mail[0].toLowerCase();
  const num = /(?:N°\s*(?:d['’])?[ée]tudiant|Num[ée]ro\s*[ée]tudiant)\s*:?\s*(\d{6,10})/i.exec(text || "");
  return num ? num[1] : null;
}
async function readIdentity(read = scrapeOdinPage) {
  return odinIdentity((await read(ODIN_HOME_URL, (t) => !!odinIdentity(t))).text);
}
/* Renvoie le message de refus, ou null (le compte est alors retenu comme propriétaire de la session). */
async function accountRefusal(id) {
  const d = await chrome.storage.local.get(["uca_active_session_id", "uca_sessions", "uca_profiles", "uca_session_owners"]);
  const owners = d.uca_session_owners || {};
  const session = d.uca_active_session_id || "session_main", main = !(await isSecondaryProfile());
  const key = session === "session_main" ? (await activeAccount()) : session;
  const mainKey = Object.keys(owners).find((k) => k.startsWith("session_main|"));
  if (!id) {
    // Identité illisible : acceptée seulement tant qu'aucun propriétaire n'est enregistré (et sans ami ni autre profil).
    const several = (d.uca_sessions || []).length > 1 || (d.uca_profiles || []).length > 1;
    return several || Object.keys(owners).length ? "Impossible de vérifier à qui appartient ce compte : rien n'a été modifié. Réessaie." : null;
  }
  const own = owners[key];
  if (own && own !== id) return `Ce n'est pas le compte de cette session (${own} attendu, ${id} connecté) : rien n'a été modifié. Déconnecte-toi puis reconnecte-toi avec le bon compte.`;
  const taken = main ? Object.keys(owners).some((k) => k !== key && owners[k] === id) : mainKey !== key && owners[mainKey] === id;
  if (taken) return `Le compte connecté (${id}) est celui d'une autre session : rien n'a été modifié. Déconnecte-toi puis reconnecte-toi avec le bon compte.`;
  await chrome.storage.local.set({ uca_session_owners: Object.assign({}, owners, { [key]: id }) });
  return null;
}
async function refuseSync(message) {
  await diag("sync-refusee", message.slice(0, 120));
  broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: message, retryAfterMs: 0 });
}
/* Compte principal = le premier de la liste. Les autres ne se synchronisent que par fenêtre privée. */
async function isSecondaryProfile() {
  const { list, active } = await profilesState();
  if (list.length > 1 && list[0].id !== active) return true;
  const { uca_active_session_id } = await chrome.storage.local.get("uca_active_session_id");
  return !!uca_active_session_id && uca_active_session_id !== "session_main";
}
async function profilesApi(msg) {
  const { list, active } = await profilesState();
  const find = (id) => list.find((p) => p.id === id);
  switch (msg.action) {
    case "list": return { ok: true, list, active };
    case "add": {
      if (list.length >= 8) return { ok: false, error: "8 comptes au maximum." };
      let n = 1; while (find("p" + n)) n++;
      const id = "p" + n, next = list.concat({ id, name: cleanProfileName(msg.name, "Compte " + (list.length + 1)) });
      await activateProfile(id, next, active);
      return { ok: true, list: next, active: id };
    }
    case "switch": {
      if (!find(msg.id) || msg.id === active) return { ok: false, error: "Compte introuvable." };
      await activateProfile(msg.id, list, active);
      return { ok: true, list, active: msg.id };
    }
    case "rename": {
      if (!find(msg.id)) return { ok: false, error: "Compte introuvable." };
      const next = list.map((p) => p.id === msg.id ? { id: p.id, name: cleanProfileName(msg.name, p.name) } : p);
      await chrome.storage.local.set({ uca_profiles: next });
      return { ok: true, list: next, active };
    }
    case "delete": {
      if (!find(msg.id) || list.length < 2) return { ok: false, error: "Il faut garder au moins un compte." };
      const next = list.filter((p) => p.id !== msg.id);
      if (msg.id === active) {
        await activateProfile(next[0].id, next, active);
        await chrome.storage.local.remove(profileSlot(active));
        return { ok: true, list: next, active: next[0].id };
      }
      await chrome.storage.local.remove(profileSlot(msg.id));
      await chrome.storage.local.set({ uca_profiles: next });
      return { ok: true, list: next, active };
    }
    default: return { ok: false, error: "Action inconnue." };
  }
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "UCA_PROFILES") return false;
  // Seules les pages de l'extension (Paramètres) changent de compte, jamais une page web relayée par le content script.
  if (!sender.url || sender.url.indexOf(chrome.runtime.getURL("")) !== 0) { sendResponse({ ok: false, error: "refusé" }); return false; }
  if (msg.action !== "list" && syncInProgress) { sendResponse({ ok: false, error: "Une synchronisation est en cours." }); return false; }
  profilesApi(msg).then(sendResponse, (e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
  return true;
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "UCA_SESSION_INFO_REQUEST") return false;
  getSessionMsRemaining().then((ms) => sendResponse({ ms })).catch(() => sendResponse({ ms: null }));
  return true;
});
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "UCA_LOGOUT_REQUEST") return false;
  doLogout().then(() => sendResponse({ ok: true })).catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
  return true;
});

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg) return false;
  if (msg.type === "UCA_FORCE_UPDATE_CHECK") { checkForUpdate({ full: true }); return false; }
  if (msg.type === "UCA_LOGIN_DONE") { if (loginDone) loginDone(); return false; }
  if (msg.type === "UCA_APPLY_UPDATE") { applyExtensionUpdate(); return false; }
  return false;
});

let syncInProgress = false;
let lastSyncRequestAt = 0;
const ALLOWED_SYNC_MODES = new Set(["resync", "login"]);
// Une page matchée par le content script (localhost, file://) peut envoyer des demandes :
// on limite le débit pour qu'elle ne puisse pas ouvrir onglets/popups CAS en boucle.
const PAGE_SYNC_COOLDOWN_MS = 30 * 1000;
const OWN_PAGE_SYNC_COOLDOWN_MS = 3 * 1000;

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== "UCA_SYNC_REQUEST") return false;
  if (!ALLOWED_SYNC_MODES.has(msg.mode)) return false;
  if (updateLocked) { broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: LOCK_MESSAGE }); return false; }
  const fromPage = !!sender.tab;
  // « resync » relayé par le pont depuis une page web : reconnexion silencieuse seulement.
  const webPage = !(sender.url && sender.url.startsWith(chrome.runtime.getURL("")));
  const syncMode = webPage && msg.mode === "resync" ? "page" : msg.mode;
  const startSync = () => {
    lastSyncRequestAt = Date.now();
    syncInProgress = true;
    handleSync(syncMode)
      .catch((err) => {
        const cancelled = !!(err && err.cancelled);
        broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: String((err && err.message) || err), cancelled, retryAfterMs: cancelled ? 0 : SYNC_RETRY_COOLDOWN_MS });
      })
      .finally(() => { syncInProgress = false; });
  };
  if (syncInProgress) {
    // Une connexion explicite reprend la main sur une fenêtre de connexion restée en attente (fermée par erreur, oubliée) :
    // l'ancienne est abandonnée, la nouvelle démarre. Sans cela, « Ouverture de la connexion… » restait bloqué.
    if (msg.mode === "login" && typeof loginAbort === "function") {
      broadcast({ type: "UCA_SYNC_PROGRESS", stage: "login-opening" });
      loginAbort();
      let waited = 0;
      const wait = setInterval(() => {
        waited += 200;
        if (!syncInProgress) { clearInterval(wait); startSync(); }
        else if (waited >= 4000) { clearInterval(wait); broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: "Une synchronisation est déjà en cours : ferme sa fenêtre de connexion puis réessaie." }); }
      }, 200);
      return false;
    }
    broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: "Une synchronisation est déjà en cours : patiente un instant ou ferme sa fenêtre de connexion." });
    return false;
  }
  const now = Date.now();
  // Les pages de l'extension elle-même (agenda, popup) : 3 s entre deux synchronisations ; le bouton affiche le compte à rebours.
  // Les pages web (pont localhost / file://) gardent les 30 s ci-dessus.
  const ownPage = !!(sender.url && sender.url.startsWith(chrome.runtime.getURL("")));
  const cooldownMs = ownPage ? OWN_PAGE_SYNC_COOLDOWN_MS : PAGE_SYNC_COOLDOWN_MS;
  if (fromPage && now - lastSyncRequestAt < cooldownMs) {
    broadcast({ type: "UCA_SYNC_RESULT", ok: false, error: "Patiente quelques secondes avant de resynchroniser", retryAfterMs: Math.max(1000, Math.min(OWN_PAGE_SYNC_COOLDOWN_MS, cooldownMs - (now - lastSyncRequestAt))) });
    return false;
  }
  startSync();
  return false;
});

/* ============ Rappels, synchro automatique, pastille ============ */
const REMINDER_PREFIX = "uca_rem|";
const REMINDER_LEAD_SEP = "#lead=";   // fin du nom d'alarme : « #lead=15 » (plusieurs rappels par cours)
const AUTO_SYNC_ALARM = "uca_auto_sync";
const BADGE_ALARM = "uca_badge";

function eventKey(ev) { return ev.date + "_" + pad(ev.startH) + ":" + pad(ev.startM) + "_" + ev.title; }
function eventStart(ev) { return new Date(ev.year, ev.month, ev.day, ev.startH, ev.startM).getTime(); }
function eventEnd(ev) { return new Date(ev.year, ev.month, ev.day, ev.endH, ev.endM).getTime(); }

async function currentDesign() {
  const [{ uca_design }, designs] = await Promise.all([chrome.storage.local.get("uca_design"), loadDesigns()]);
  return findDesign(designs, uca_design) || null;
}

async function scheduleReminders() {
  const [settings, { uca_events }, alarms] = await Promise.all([UCA_getSettings(), chrome.storage.local.get("uca_events"), chrome.alarms.getAll()]);
  await Promise.all(alarms.filter((a) => a.name.startsWith(REMINDER_PREFIX)).map((a) => chrome.alarms.clear(a.name)));
  if (!settings.remindersEnabled) return;
  const now = Date.now(), horizon = now + 7 * 86400000;
  const leads = UCA_reminderLeads(settings);   // un rappel par délai choisi (ex. 1 jour et 15 min avant)
  (uca_events || []).forEach((ev) => {
    const start = eventStart(ev);
    leads.forEach((lead) => {
      const when = start - lead * 60000;
      if (when > now + 5000 && start < horizon) chrome.alarms.create(REMINDER_PREFIX + eventKey(ev) + REMINDER_LEAD_SEP + lead, { when });
    });
  });
}

/* Un rappel ne sert que s'il annonce un cours À VENIR. Navigateur fermé pendant des heures ou des jours, Chrome et
   Firefox déclenchent d'un coup, au démarrage, toutes les alarmes manquées : sans ce garde-fou, on recevait « Dans 1 min »
   pour des cours déjà passés. scheduledTime = l'heure prévue de l'alarme (absent quand on l'appelle à la main). */
const REMINDER_MAX_LATE_MS = 5 * 60000;
function reminderStillUseful(ev, scheduledTime, now) {
  if (eventStart(ev) <= now) return false;                                   // le cours a déjà commencé ou est passé
  if (scheduledTime && now - scheduledTime > REMINDER_MAX_LATE_MS) return false; // alarme manquée, déclenchée en retard
  return true;
}
async function onReminderAlarm(name, scheduledTime) {
  const key = name.slice(REMINDER_PREFIX.length).replace(/#lead=\d+$/, "");
  const [{ uca_events }, design] = await Promise.all([chrome.storage.local.get("uca_events"), currentDesign()]);
  const ev = (uca_events || []).find((e) => eventKey(e) === key);
  if (!ev || ev.cancelled || !reminderStillUseful(ev, scheduledTime, Date.now())) return;
  const minutes = Math.max(1, Math.round((eventStart(ev) - Date.now()) / 60000));
  notify(name, {
    type: "basic",
    iconUrl: chrome.runtime.getURL(`${design ? design.folder + "/icons" : "icons"}/icon128.png`),
    title: `Dans ${minutes} min : ${ev.title}`,
    message: [ev.room && "Salle " + ev.room, ev.teacher].filter(Boolean).join(" · ") || `${pad(ev.startH)}:${pad(ev.startM)} – ${pad(ev.endH)}:${pad(ev.endM)}`,
    priority: 1,
  });
}

/* Devoirs et examens (réglage taskReminders) : une notification la veille à 18 h pour chaque devoir à rendre
   (non terminé) et chaque examen de l'emploi du temps. Plan calculé à part pour pouvoir être testé. */
const TASK_ALARM_PREFIXES = ["uca_tsk|", "uca_exm|"];
function taskReminderPlan(tasks, events, now) {
  const plan = [], horizon = now + 14 * 86400000;
  const eve = (y, mo, d) => new Date(y, mo, d - 1, 18, 0, 0, 0).getTime();
  (Array.isArray(tasks) ? tasks : []).forEach((t) => {
    const m = t && !t.done && typeof t.title === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.due || "");
    if (!m) return;
    const when = eve(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (when > now + 5000 && when < horizon) plan.push({ name: "uca_tsk|" + t.id, when, title: "Demain : " + t.title.slice(0, 120), message: t.subject ? "Devoir · " + String(t.subject).slice(0, 60) : "Devoir à rendre" });
  });
  (events || []).forEach((ev) => {
    if (ev.cancelled || !/\b(Examen|DS|Partiel)\b/i.test(ev.title || "")) return;
    const when = eve(ev.year, ev.month, ev.day);
    if (when > now + 5000 && when < horizon) plan.push({ name: "uca_exm|" + eventKey(ev), when, title: "Demain : " + ev.title, message: `Examen à ${pad(ev.startH)}h${pad(ev.startM)}${ev.room ? " · " + ev.room : ""}` });
  });
  return plan;
}
async function scheduleTaskReminders() {
  const [settings, data, alarms] = await Promise.all([UCA_getSettings(), chrome.storage.local.get(["uca_tasks", "uca_events"]), chrome.alarms.getAll()]);
  await Promise.all(alarms.filter((a) => TASK_ALARM_PREFIXES.some((p) => a.name.startsWith(p))).map((a) => chrome.alarms.clear(a.name)));
  if (!settings.taskReminders) return;
  taskReminderPlan(data.uca_tasks, data.uca_events, Date.now()).forEach((r) => chrome.alarms.create(r.name, { when: r.when }));
}
async function onTaskAlarm(name, scheduledTime) {
  const [settings, data, design] = await Promise.all([UCA_getSettings(), chrome.storage.local.get(["uca_tasks", "uca_events"]), currentDesign()]);
  if (!settings.taskReminders) return;
  // Le plan est recalculé juste avant l'heure : un devoir terminé ou supprimé entre-temps ne notifie plus.
  const r = taskReminderPlan(data.uca_tasks, data.uca_events, Date.now() - 6 * 3600000).find((x) => x.name === name);
  if (!r) return;
  // Alarme manquée (navigateur fermé) : au-delà de 6 h de retard, le « demain » n'a plus de sens.
  if (scheduledTime && Date.now() - scheduledTime > 6 * 3600000) return;
  notify(name, { type: "basic", iconUrl: chrome.runtime.getURL(`${design ? design.folder + "/icons" : "icons"}/icon128.png`), title: r.title, message: r.message, priority: 1 });
}

if (typeof chrome.notifications !== "undefined" && chrome.notifications.onClicked) chrome.notifications.onClicked.addListener(async (id) => {
  if (!id.startsWith("uca_")) return;
  if (id === "uca_busy_tab") { chrome.notifications.clear(id); return; }   // simple avertissement : rien à ouvrir
  const design = await currentDesign();
  chrome.tabs.create({ url: chrome.runtime.getURL(design ? `${design.folder}/agenda.html${await notificationQuery(id)}` : "choose.html?tab=1") });
  chrome.notifications.clear(id);
});

async function configureAutoSync() {
  const { autoSyncHours } = await UCA_getSettings();
  await chrome.alarms.clear(AUTO_SYNC_ALARM);
  if (autoSyncHours > 0) chrome.alarms.create(AUTO_SYNC_ALARM, { periodInMinutes: autoSyncHours * 60 });
}

/* Les autres sessions se lisent en mettant leurs cookies dans le navigateur : jamais en arrière-plan (un onglet mail ou Moodle
   agirait alors sous le compte de l'ami). Seulement sur demande (bouton « Tout ») et sans aucun onglet uca.fr ouvert. */
/* Pendant « Tout », le navigateur porte les cookies d'un ami : toute page uca.fr ouverte ailleurs que dans nos onglets de lecture est
   bloquée AVANT sa première requête (règle de session, permission sans avertissement, limitée aux sites déjà autorisés). */
const GUARD_RULE = 9101;
let ucaGuardOn = false;
const guardApi = () => (chrome.declarativeNetRequest && chrome.declarativeNetRequest.updateSessionRules ? chrome.declarativeNetRequest : null);
async function setUcaGuard(on) {
  const api = guardApi(); if (!api) return;
  const own = on ? [...verrouExemptTabs] : [];
  const rule = { id: GUARD_RULE, priority: 1, action: { type: "block" },
    condition: Object.assign({ requestDomains: ["uca.fr"], resourceTypes: ["main_frame", "sub_frame"] }, own.length ? { excludedTabIds: own } : {}) };
  await api.updateSessionRules({ removeRuleIds: [GUARD_RULE], addRules: on ? [rule] : [] });
  ucaGuardOn = on;
}
// Service worker arrêté en plein « Tout » : la règle ne doit pas survivre.
if (guardApi()) setUcaGuard(false).catch(() => {});
/* Onglet de lecture : sous la garde, il est créé vide, autorisé, puis envoyé vers la page. */
async function openReadTab(url) {
  const tab = await chrome.tabs.create(await inStore({ url: ucaGuardOn ? "about:blank" : url, active: false }));
  if (tab && tab.id != null) verrouExemptTabs.add(tab.id);
  if (ucaGuardOn) { await setUcaGuard(true); await chrome.tabs.update(tab.id, { url }); }
  return tab;
}
async function ucaTabsOpen() { return (await chrome.tabs.query({ url: UCA_ORIGINS })).length > 0; }
async function syncSecondarySessionsBackground(requested) {
  if (!requested || syncInProgress || updateLocked || (await containersOn()) || !(await hasUcaAccess()) || (await ucaTabsOpen())) return 0;
  const { uca_sessions } = await chrome.storage.local.get("uca_sessions");
  const list = Array.isArray(uca_sessions) ? uca_sessions : [];
  if (list.length <= 1) return 0;
  const { states } = await cookieStatuses();
  const originOwner = await cookieOwner();
  let synced = 0;
  syncInProgress = true;
  // Onglet uca.fr ouvert par la personne pendant l'échange : son compte est remis aussitôt et l'onglet rechargé.
  let interrupted = false;
  const seen = new Set();
  const onTab = (tabId, info, tab) => {
    const url = (tab && (tab.pendingUrl || tab.url)) || "";
    if (seen.has(tabId) || !/^https:\/\/([\w-]+\.)*uca\.fr\.?\//i.test(url)) return;
    setTimeout(async () => {   // le temps que nos propres onglets de lecture soient inscrits dans verrouExemptTabs
      if (verrouExemptTabs.has(tabId) || seen.has(tabId)) return;
      seen.add(tabId); interrupted = true;
      try { await switchCookies(originOwner); await setUcaGuard(false); await chrome.tabs.reload(tabId); } catch (e) { /* onglet déjà fermé */ }
    }, 150);
  };
  chrome.tabs.onUpdated.addListener(onTab);
  try {
    await setUcaGuard(true);
    const known = (await chrome.storage.local.get("uca_session_owners")).uca_session_owners || {};
    for (const s of list) {
      if (!s || s.id === originOwner || states[s.id] !== "connected") continue;
      if (!known[s.id]) continue;   // compte jamais identifié : l'ami synchronise d'abord sa session lui-même, rien n'est deviné ici
      if (interrupted || (await ucaTabsOpen())) break;   // un onglet UCA vient d'être ouvert : on s'arrête et on remet le compte
      const sw = await switchCookies(s.id);
      if (!sw || !sw.ok) continue;
      const text = await trySilentResync(s.id);
      if (text && !text.startsWith("ERROR:")) {
        const parsed = parseScheduleText(text);
        // Rien n'est écrit sans avoir vérifié sur Odin que la connexion est bien celle de cette session.
        const who = parsed.length ? await readIdentity().catch(() => null) : null;
        const owners = (await chrome.storage.local.get("uca_session_owners")).uca_session_owners || {};
        const mine = !!who && owners[s.id] === who;
        if (interrupted) break;
        if (parsed.length && mine) {
          const key = "uca_session_data_" + s.id;
          const prev = (await chrome.storage.local.get(key))[key] || {};
          const merged = UCA_mergeSchedule(prev.uca_events || [], parsed);
          await chrome.storage.local.set({ [key]: Object.assign({}, prev, { uca_events: merged, uca_last_sync: new Date().toISOString() }) });
          await setSessionExpiredFlag(s.id, false);
          synced++;
        }
      } else {
        await setSessionExpiredFlag(s.id, true);
      }
    }
  } finally {
    try { await switchCookies(originOwner); } catch (_) {}
    await setUcaGuard(false).catch(() => {});   // après le retour de son propre compte
    chrome.tabs.onUpdated.removeListener(onTab);
    syncInProgress = false;
  }
  return synced;
}

async function runBackgroundSync() {
  const { uca_last_sync } = await chrome.storage.local.get("uca_last_sync");
  if (!uca_last_sync || syncInProgress) return; // jamais connecté : rien à resynchroniser
  if (updateLocked) return;
  syncInProgress = true;
  try { await handleSync("background"); } catch (e) { /* réessai à la prochaine alarme */ } finally { syncInProgress = false; }
  try {
    const settings = await UCA_getSettings();
    if (settings.syncAllSessions !== false) await syncSecondarySessionsBackground();   // sans demande explicite : ne fait rien
  } catch (e) { /* ignoré */ }
}

/* « 25m » si un cours commence dans moins d'une heure, sinon l'heure du prochain cours du
   jour (« 14h ») ; « ! » si la session a expiré. Le détail est dans l'infobulle. */
async function updateBadge() {
  const [settings, data, design] = await Promise.all([UCA_getSettings(), chrome.storage.local.get(["uca_events", "uca_session_expired", "uca_last_sync"]), currentDesign()]);
  const color = (design && design.badgeColor) || "#5f6368";
  let text = "", title = "Emploi du temps UCA";
  if (data.uca_session_expired && data.uca_last_sync) { text = "!"; title = "Session Odin expirée : reconnecte-toi"; }
  else if (settings.badgeMode !== "off") {
    const now = Date.now(), today = new Date();
    const key = dateKey(today.getFullYear(), today.getMonth(), today.getDate());
    const todayEvs = (data.uca_events || []).filter((e) => e.date === key).sort((a, b) => eventStart(a) - eventStart(b));
    if (settings.badgeMode === "remaining") {
      const left = todayEvs.filter((e) => eventEnd(e) > now);
      if (left.length) { text = String(left.length); title = `${left.length} cours restant${left.length > 1 ? "s" : ""} aujourd'hui`; }
    } else {
      const next = todayEvs.find((e) => eventStart(e) > now);
      if (next) {
        const mins = Math.round((eventStart(next) - now) / 60000);
        text = mins < 60 ? `${mins}m` : `${next.startH}h`;
        title = `Prochain cours : ${pad(next.startH)}:${pad(next.startM)} ${next.title}${next.room ? " — " + next.room : ""}`;
      }
    }
  }
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: text === "!" ? "#d93025" : color });
  await chrome.action.setTitle({ title });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name.startsWith(REMINDER_PREFIX)) onReminderAlarm(alarm.name, alarm.scheduledTime);
  else if (alarm.name === AUTO_SYNC_ALARM) runBackgroundSync();
  else if (alarm.name === BADGE_ALARM) updateBadge();
  else if (alarm.name === STATUS_ALARM) runStatusWatch();
  else if (TASK_ALARM_PREFIXES.some((p) => alarm.name.startsWith(p))) onTaskAlarm(alarm.name, alarm.scheduledTime);
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.uca_events || changes.uca_settings) scheduleReminders();
  if (changes.uca_events || changes.uca_tasks || changes.uca_settings) scheduleTaskReminders();
  if (changes.uca_settings) { configureAutoSync(); configureStatusWatch(); }
  if (changes.uca_events || changes.uca_settings || changes.uca_session_expired || changes.uca_design) updateBadge();
});
chrome.alarms.create(BADGE_ALARM, { periodInMinutes: 1 });

/* Surveillance du statut (réglage statusWatch) : Odin et la connexion toutes les 5 min,
   notification seulement quand l'état passe de en ligne à en panne, ou l'inverse. */
const STATUS_ALARM = "uca_status";
async function configureStatusWatch() {
  const { statusWatch } = await UCA_getSettings();
  await chrome.alarms.clear(STATUS_ALARM);
  if (statusWatch) chrome.alarms.create(STATUS_ALARM, { periodInMinutes: 5 });
}
async function runStatusWatch() {
  if (!(await UCA_getSettings()).statusWatch) return;
  const ids = UCA_STATUS.SITES.filter((s) => s.watch).map((s) => s.id);
  const { previous, current } = await UCA_STATUS.checkAll(ids);
  const design = await currentDesign();
  ids.forEach((id) => {
    const before = previous[id] && previous[id].state, now = current[id].state;
    if (!before || (before === "down") === (now === "down")) return;
    const label = UCA_STATUS.SITES.find((s) => s.id === id).label;
    notify("uca_status|" + id + "|" + Date.now(), {
      type: "basic",
      iconUrl: chrome.runtime.getURL(`${design ? design.folder + "/icons" : "icons"}/icon128.png`),
      title: now === "down" ? `${label} est en panne` : `${label} est de nouveau disponible`,
      message: now === "down" ? current[id].reason || "Le service ne répond pas." : "Tu peux relancer ta synchronisation.",
      priority: 1,
    });
  });
}
chrome.runtime.onStartup.addListener(() => { scheduleReminders(); scheduleTaskReminders(); configureAutoSync(); configureStatusWatch(); updateBadge(); });
chrome.runtime.onInstalled.addListener(() => { scheduleReminders(); scheduleTaskReminders(); configureAutoSync(); configureStatusWatch(); updateBadge(); });

/* ============ Changements d'emploi du temps ============
   Comparaison sur la plage de dates couverte par les deux synchros et à partir
   d'aujourd'hui (un cours passé sorti de la fenêtre Odin n'est pas une annulation).
   Appariement ancien → nouveau, du plus sûr au moins sûr :
     1. même jour + même début + même intitulé : compare fin, salle, enseignant, infos ;
     2. même intitulé, même jour, autre heure : déplacé ;
     3. même jour + même créneau, autre intitulé : intitulé modifié (TD → TP, autre matière...) ;
     4. même intitulé, autre jour (≤ 7 jours d'écart, le plus proche) : déplacé à un autre jour ;
     5. le reste : ajouté / annulé.
   Chaque changement garde `details` (« Salle : B102 → B205 »...), affichés dans l'agenda et la
   notification. Gardés 7 jours dans uca_edt_changes. */
const EDT_CHANGE_TTL_MS = 7 * 86400000;
const CHANGE_LABELS_BG = UCA_EDTDIFF.LABELS;
const diffEvents = UCA_EDTDIFF.diffEvents;

async function applyEdtChanges(prev, next) {
  const found = diffEvents(prev, next);
  const now = Date.now();
  const { uca_edt_changes } = await chrome.storage.local.get("uca_edt_changes");
  const nextKeys = new Set(next.map(eventKey));
  const fresh = new Set(found.map((c) => c.key));
  const kept = (uca_edt_changes || []).filter((c) => now - c.at < EDT_CHANGE_TTL_MS && !fresh.has(c.key)
    && (c.type === "cancelled" ? !nextKeys.has(c.key) : nextKeys.has(c.key)));
  const all = kept.concat(found.map((c) => ({ ...c, at: now })));
  await chrome.storage.local.set({ uca_edt_changes: all });
  await logActivity(UCA_EDTDIFF.activityEntries(found, now));
  if (found.length && !manualSync) await notifyEdtChanges(found);
  return found;
}

function fmtEvShort(ev) {
  const d = new Date(ev.year, ev.month, ev.day);
  return `${d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })} ${pad(ev.startH)}:${pad(ev.startM)}`;
}

async function notifyEdtChanges(all) {
  const settings = await UCA_getSettings();
  if (!settings.notifyEdtChanges) return;
  // Seuls les cours à venir comptent : après 48 h sans synchro, on ne notifie pas ce qui est déjà passé.
  const list = all.filter((c) => c.ev && eventEnd(c.ev) > Date.now());
  if (!list.length) return;
  const design = await currentDesign();
  const lines = list.slice(0, 4).map((c) => `${CHANGE_LABELS_BG[c.type]} : ${c.ev.title} (${fmtEvShort(c.ev)})${c.details && c.details.length && c.type !== "added" && c.type !== "cancelled" ? " — " + c.details.join(" ; ") : ""}`);
  if (list.length > 4) lines.push(`… et ${list.length - 4} autre(s)`);
  const id = "uca_edt|" + Date.now();
  await rememberTarget(id, "agenda", list.map((c) => c.key));
  notify(id, {
    type: "basic",
    iconUrl: chrome.runtime.getURL(`${design ? design.folder + "/icons" : "icons"}/icon128.png`),
    title: list.length === 1 ? "Emploi du temps modifié" : `${list.length} changements d'emploi du temps`,
    message: lines.join("\n"),
    priority: 1,
  });
}

async function notifyNewGrades(list) {
  const fmtG = (n) => String(n).replace(".", ",");
  const at = Date.now();
  await logActivity(list.map((g, i) => ({ id: `grade|${at}|${i}`, at, kind: "grade", type: "grade", title: "Nouvelle note", text: `${g.label} : ${fmtG(g.note)}`, focus: g.key })));
  if (manualSync) return;
  const settings = await UCA_getSettings();
  if (!settings.notifyNewGrades) return;
  const design = await currentDesign();
  const fmt = (n) => String(n).replace(".", ",");
  const id = "uca_grade|" + Date.now();
  await rememberTarget(id, "notes", list.map((g) => g.key).filter(Boolean));
  notify(id, {
    type: "basic",
    iconUrl: chrome.runtime.getURL(`${design ? design.folder + "/icons" : "icons"}/icon128.png`),
    title: list.length === 1 ? `Nouvelle note : ${fmt(list[0].note)}` : `${list.length} nouvelles notes`,
    message: list.slice(0, 4).map((g) => `${g.label} : ${fmt(g.note)}`).join("\n"),
    priority: 1,
  });
}

/* ============ Verrou par code (sites Mail / Moodle / ENT-Odin) ============ */
const verrouExemptTabs = new Set();
const verrouUnlockedTabs = new Map();   // onglet -> { ent|mail|moodle : fin du déverrouillage }
const VERROU_UNLOCK_MS = 30 * 60 * 1000;
let verrouCached = { enabled: false, locks: {} };
const refreshVerrouCache = () => {
  chrome.storage.local.get("uca_verrou", (d) => {
    verrouCached = typeof UCA_VERROU !== "undefined" ? UCA_VERROU.sanitize(d && d.uca_verrou) : { enabled: false, locks: {} };
  });
};
refreshVerrouCache();
chrome.storage.onChanged.addListener((c, area) => {
  if (area === "local" && c.uca_verrou) {
    verrouCached = typeof UCA_VERROU !== "undefined" ? UCA_VERROU.sanitize(c.uca_verrou.newValue) : { enabled: false, locks: {} };
    if (!verrouCached.enabled) verrouUnlockedTabs.clear();
  }
});
chrome.tabs.onRemoved.addListener((tabId) => { verrouExemptTabs.delete(tabId); verrouUnlockedTabs.delete(tabId); });
// Service worker réveillé par la navigation : le cache n'est pas encore lu, on lit le stockage avant de décider
// (sinon le tout premier site tapé passerait sans contrôle).
let verrouCacheReady = false;
chrome.storage.local.get("uca_verrou", () => { verrouCacheReady = true; });
async function verrouState() {
  if (verrouCacheReady) return verrouCached;
  const d = await chrome.storage.local.get("uca_verrou");
  return typeof UCA_VERROU !== "undefined" ? UCA_VERROU.sanitize(d && d.uca_verrou) : { enabled: false, locks: {} };
}
const VERROU_PAGE = "verrou-bloque.html";
const verrouSending = new Set();
/* Chrome accepte parfois la redirection puis l'abandonne (page en cours de chargement) : le site verrouillé restait affiché.
   On vérifie que l'onglet est bien parti, on recommence sinon, et le panneau de secours vient en dernier. */
async function sendToLockPage(tabId, url) {
  if (verrouSending.has(tabId)) return;
  verrouSending.add(tabId);
  const page = chrome.runtime.getURL(VERROU_PAGE);
  const go = (u) => chrome.tabs.update(tabId, { url: page + "?u=" + encodeURIComponent(u) }).catch(() => {});
  try {
    await go(url);
    for (let i = 0; i < 16; i++) {
      await sleep(250);
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab || String(tab.url || "").startsWith(page)) return;   // onglet fermé, ou page de blocage affichée
      if (tab.pendingUrl) continue;                                 // une navigation est en route
      const key = UCA_VERROU.lockedSiteHost(tab.url, await verrouState());
      if (!key || (verrouUnlockedTabs.get(tabId) || {})[key] > Date.now()) return;
      if (tab.status === "complete") await go(tab.url);             // le site est toujours affiché : on recommence
    }
    await chrome.scripting.executeScript({ target: { tabId }, files: ["core/verrou-site.js"] });
  } finally { verrouSending.delete(tabId); }
}
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (!info.url && info.status !== "loading" && info.status !== "complete") return;
  if (!tab || tab.incognito || verrouExemptTabs.has(tabId)) return;
  if (typeof UCA_VERROU === "undefined") return;
  const v = await verrouState();
  const url = info.url || tab.url || tab.pendingUrl;
  const key = UCA_VERROU.lockedSiteHost(url, v);
  if (!key) return;
  if ((verrouUnlockedTabs.get(tabId) || {})[key] > Date.now()) return;   // code donné pour CE site dans CET onglet
  // Le site n'est jamais affiché : l'onglet part vers la page de blocage de l'extension (un panneau posé sur la page
  // se retirait avec F12). Si la redirection échoue, panneau de secours.
  sendToLockPage(tabId, url).catch(() => {});
});
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "UCA_VERROU_UNLOCK_SITE") return false;
  if (!sender || sender.id !== chrome.runtime.id || !sender.tab || sender.tab.id == null) return false;
  (async () => {
    if (typeof UCA_VERROU === "undefined") { sendResponse({ ok: false, error: "Verrou indisponible." }); return; }
    const r = await UCA_VERROU.checkCode(String(msg.code || ""));
    if (!r.ok) { sendResponse({ ok: false, error: r.error || "Code incorrect.", wait: r.wait || 0 }); return; }
    const tabId = sender.tab.id;
    // Retour au site demandé, seulement s'il fait partie des sites verrouillables (jamais une adresse quelconque).
    const st = await verrouState();
    const back = String(msg.url || "");
    const all = Object.assign({}, st, { enabled: true, locks: { ent: true, mail: true, moodle: true } });
    const key = UCA_VERROU.lockedSiteHost(back, all);
    if (key) {
      verrouUnlockedTabs.set(tabId, Object.assign({}, verrouUnlockedTabs.get(tabId), { [key]: Date.now() + VERROU_UNLOCK_MS }));
      chrome.tabs.update(tabId, { url: back }).catch(() => {});
    } else {   // panneau de secours posé sur la page elle-même : le site est celui de l'onglet
      const own = UCA_VERROU.lockedSiteHost(sender.tab.url || sender.url, all);
      if (own) verrouUnlockedTabs.set(tabId, Object.assign({}, verrouUnlockedTabs.get(tabId), { [own]: Date.now() + VERROU_UNLOCK_MS }));
    }
    sendResponse({ ok: true });
  })();
  return true;
});
