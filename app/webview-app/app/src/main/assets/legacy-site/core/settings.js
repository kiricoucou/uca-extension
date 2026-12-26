/* Réglages communs à tous les designs, partagés par les pages et le service worker
   (stockés dans chrome.storage.local.uca_settings ; toute clé absente prend sa valeur par défaut). */
(function (root) {
"use strict";

const DEFAULTS = {
  startView: "auto",   // auto | list | day | 3day | 5day | 6day | week | month
  hideWeekend: false,  // vue Semaine : samedi/dimanche masqués s'il n'y a pas cours
  remindersEnabled: true,
  reminderMinutes: 15, // notification N minutes avant chaque cours
  autoSyncHours: 3,    // 0 = désactivée ; synchro silencieuse uniquement (jamais de fenêtre CAS)
  badgeMode: "next",   // next (prochain cours du jour) | remaining (cours restants aujourd'hui) | off
  notifyEdtChanges: true, // notification quand un cours est ajouté / annulé / déplacé / change de salle
  notifyNewGrades: true,  // notification quand une nouvelle note apparaît
  shareLinkHours: 48,     // durée de validité d'un lien de partage chiffré (core/transfer.js)
  compactCards: false,    // blocs de cours sans le nom de l'enseignant (visible dans le détail)
  language: "auto",       // langue de l'application : "auto" (celle de l'appareil), "fr", "en", "es" ou "uk" (core/lang.js)
  themeMode: "",          // mode clair ou sombre : "" (comme le design), "light", "dark" ou "system" (core/theme.js)
  autoDesign: false,      // le design suit le thème clair/sombre du système
  designLight: "studio",
  designDark: "anime",
  pinNext: false,         // app seulement : notification « prochain cours » épinglée (mise à jour à l'ouverture)
  taskReminders: true,    // notification la veille à 18 h pour chaque devoir à rendre et chaque examen
  absenceAlert: 0,        // 0 = désactivée ; sinon alerte à N absences non justifiées
  justifDays: 0,          // délai (jours) pour rendre un justificatif ; 0 = pas de compte à rebours (le règlement diffère)
  statusWatch: false,     // surveille Odin et la connexion toutes les 5 min, notifie panne / retour
  activityKeepDays: 30,   // jours de conservation des notifications non gardées de la cloche (0 = illimité)
  keepLogin: true,        // extension : les connexions (cookies des sessions) survivent à la fermeture du navigateur ; copie chiffrée, effacée à la déconnexion
  syncAllSessions: true,  // extension : synchronise aussi les sessions secondaires connectées en arrière-plan
  moodleNotes: true,      // cherche les nouvelles notes sur Moodle, activé par défaut (validation par l'utilisateur avant d'entrer dans les moyennes)
  noteNewDays: 2,         // note affichée en orange pendant N jours, puis en jaune pendant autant
  coeffPresets: [3, 5, 10, 6], // coefficients souvent utilisés, proposés en un clic sur une note Moodle à valider
};

/* Liste de coefficients propre : nombres entre 0 et 100 (virgule acceptée), sans doublon, 8 au plus, ordre conservé. */
const COEFF_MAX_PRESETS = 8;
function coeffNumber(v) {
  const n = typeof v === "number" ? v : Number(String(v).trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
}
function coeffList(value) {
  const out = [];
  (Array.isArray(value) ? value : []).forEach((v) => { const n = coeffNumber(v); if (n !== null && !out.includes(n)) out.push(n); });
  return out.slice(0, COEFF_MAX_PRESETS);
}
function coeffText(n) { return String(n).replace(".", ","); }
/* Éditeur de la liste (page Paramètres, et directement sur une note : l'application Android n'a pas la page Paramètres). */
function coeffEditor(initial, onSave) {
  const make = (tag, text, css) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (css) e.style.cssText = css; return e; };
  let list = coeffList(initial);
  const box = make("div", undefined, "display:flex;flex-direction:column;gap:8px;max-width:100%;"); box.className = "coeff-editor";
  const chips = make("div", undefined, "display:flex;flex-wrap:wrap;gap:6px;");
  const btnCss = "font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:10px;padding:5px 10px;min-height:36px;cursor:pointer;";
  const msg = make("div", "", "font-size:.85em;min-height:1.2em;"); msg.setAttribute("role", "status");
  const commit = () => { onSave(list.slice()); draw(); };
  const draw = () => {
    chips.textContent = "";
    if (!list.length) chips.appendChild(make("span", "Aucun coefficient enregistré.", "opacity:.8;"));
    list.forEach((n) => {
      const c = make("button", coeffText(n) + "  ", btnCss); c.type = "button"; c.className = "coeff-remove"; c.appendChild(make("span", "✕", "color:#e5383b;font-weight:900;"));
      c.setAttribute("aria-label", "Retirer le coefficient " + coeffText(n)); c.title = "Retirer";
      c.addEventListener("click", (e) => { e.stopPropagation(); list = list.filter((x) => x !== n); msg.textContent = ""; commit(); });
      chips.appendChild(c);
    });
  };
  const row = make("div", undefined, "display:flex;flex-wrap:wrap;gap:6px;align-items:center;");
  const input = make("input", undefined, "font:inherit;width:110px;min-height:36px;"); input.type = "text"; input.inputMode = "decimal"; input.placeholder = "ex. 3,5"; input.className = "coeff-new";
  input.setAttribute("aria-label", "Nouveau coefficient à enregistrer");
  const add = make("button", "Ajouter", btnCss + "font-weight:700;"); add.type = "button"; add.className = "coeff-add";
  const reset = make("button", "Valeurs par défaut", btnCss); reset.type = "button"; reset.className = "coeff-reset";
  const push = () => {
    const n = coeffNumber(input.value);
    if (n === null) { msg.textContent = "Écris un nombre entre 0 et 100, par exemple 3 ou 3,5."; input.focus(); return; }
    if (list.includes(n)) { msg.textContent = "Le coefficient " + coeffText(n) + " est déjà dans la liste."; return; }
    if (list.length >= COEFF_MAX_PRESETS) { msg.textContent = "Huit coefficients au maximum : retires-en un d'abord."; return; }
    list = list.concat(n); input.value = ""; msg.textContent = ""; commit(); input.focus();
  };
  add.addEventListener("click", (e) => { e.stopPropagation(); push(); });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); push(); } });
  input.addEventListener("click", (e) => e.stopPropagation());
  reset.addEventListener("click", (e) => { e.stopPropagation(); list = DEFAULTS.coeffPresets.slice(); msg.textContent = ""; commit(); });
  row.append(input, add, reset);
  box.append(chips, row, msg);
  draw();
  return box;
}

/* Délais de rappel avant un cours (minutes), du plus long au plus court : « reminderList » (plusieurs choix), sinon
   l'ancien réglage unique « reminderMinutes ». Valeurs entières de 1 à 2880, sans doublon, 6 au plus. */
function reminderLeads(st) {
  const raw = Array.isArray(st && st.reminderList) ? st.reminderList : [];
  const out = [];
  raw.forEach((v) => { const n = Math.round(Number(v)); if (Number.isFinite(n) && n >= 1 && n <= 2880 && !out.includes(n)) out.push(n); });
  if (!out.length) { const one = Math.round(Number(st && st.reminderMinutes)); out.push(Number.isFinite(one) && one >= 1 && one <= 2880 ? one : DEFAULTS.reminderMinutes); }
  return out.sort((a, b) => b - a).slice(0, 6);
}

/* Un réglage peut venir d'un fichier importé : valeur hors bornes ou de mauvais type = ignorée (valeur par défaut). */
const int = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max;
const oneOf = (...list) => (v) => list.includes(v);
const bool = (v) => typeof v === "boolean";
const designId = (v) => typeof v === "string" && /^[a-z0-9-]{1,30}$/.test(v);
const RULES = {
  startView: oneOf("auto", "list", "day", "3day", "5day", "6day", "week", "month"),
  hideWeekend: bool, remindersEnabled: bool, notifyEdtChanges: bool, notifyNewGrades: bool, compactCards: bool, autoDesign: bool,
  pinNext: bool, taskReminders: bool, statusWatch: bool, keepLogin: bool, syncAllSessions: bool, moodleNotes: bool,
  reminderMinutes: int(1, 2880),
  reminderList: (v) => Array.isArray(v) && v.length <= 12 && v.every(int(1, 2880)),
  autoSyncHours: oneOf(0, 1, 3, 6, 12, 24),
  badgeMode: oneOf("next", "remaining", "off"),
  shareLinkHours: int(1, 720),
  language: oneOf("auto", "fr", "en", "es", "uk"),
  themeMode: oneOf("", "light", "dark", "system"),
  designLight: designId, designDark: designId,
  absenceAlert: int(0, 100), justifDays: int(0, 90), activityKeepDays: int(0, 3650), noteNewDays: int(1, 30),
  coeffPresets: (v) => Array.isArray(v) && v.length <= COEFF_MAX_PRESETS && v.every((n) => coeffNumber(n) !== null),
};
function cleanSettings(raw, knownOnly) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  Object.keys(raw).forEach((k) => {
    if (Object.prototype.hasOwnProperty.call(RULES, k)) { if (RULES[k](raw[k])) out[k] = raw[k]; }
    else if (!knownOnly) out[k] = raw[k];
  });
  return out;
}
const DEVICE_ONLY = ["keepLogin", "syncAllSessions"];
function importSettings(mine, incoming) {
  const add = cleanSettings(incoming, true);
  DEVICE_ONLY.forEach((k) => delete add[k]);
  return Object.assign({}, mine, add);
}

function getSettings() {
  return chrome.storage.local.get("uca_settings").then((d) => {
    const raw = Object.assign({}, d.uca_settings);
    if (raw.designLight === "bulletin") raw.designLight = "lumen";
    if (raw.designDark === "bulletin") raw.designDark = "lumen";
    const st = Object.assign({}, DEFAULTS, cleanSettings(raw));
    return st;
  });
}
function saveSettings(patch) {
  return getSettings().then((s) => chrome.storage.local.set({ uca_settings: Object.assign(s, patch) }));
}

/* Fusionne un emploi du temps tout juste synchronisé avec celui déjà enregistré : la synchro ne remplace que les cours
   d'aujourd'hui et à venir ; les jours passés sont déjà connus (anciennes synchros) et restent consultables. Un jour passé
   qu'Odin renvoie encore, mais qu'on n'avait jamais vu, est ajouté. On garde 400 jours d'historique au plus. */
const HISTORY_DAYS = 400;
function mergeSchedule(old, fresh, now) {
  const t = now ? new Date(now) : new Date();
  const p = (n) => String(n).padStart(2, "0");
  const today = t.getFullYear() + "-" + p(t.getMonth() + 1) + "-" + p(t.getDate());
  const limit = new Date(t.getTime() - HISTORY_DAYS * 86400000);
  const oldest = limit.getFullYear() + "-" + p(limit.getMonth() + 1) + "-" + p(limit.getDate());
  const oldPast = (Array.isArray(old) ? old : []).filter((e) => e && e.date && e.date < today && e.date >= oldest);
  const knownDays = new Set(oldPast.map((e) => e.date));
  const out = oldPast.concat((fresh || []).filter((e) => e.date < today ? (e.date >= oldest && !knownDays.has(e.date)) : true));
  return out.sort((a, b) => (a.date + p(a.startH) + p(a.startM)).localeCompare(b.date + p(b.startH) + p(b.startM)));
}

/* Une date dite comme une phrase : « jeudi 10 décembre 2026 à 7h54 » (accepte des millisecondes, une date ISO ou un Date). */
function when(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "date inconnue";
  const day = d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return day.replace(/ 1 /, " 1er ") + " à " + d.getHours() + "h" + String(d.getMinutes()).padStart(2, "0");
}

root.UCA_when = when;
root.UCA_mergeSchedule = mergeSchedule;
root.UCA_reminderLeads = reminderLeads;
root.UCA_coeffList = coeffList;
root.UCA_coeffText = coeffText;
root.UCA_coeffEditor = coeffEditor;
root.UCA_SETTINGS_DEFAULTS = DEFAULTS;
root.UCA_getSettings = getSettings;
root.UCA_importSettings = importSettings;
root.UCA_saveSettings = saveSettings;
})(self);
