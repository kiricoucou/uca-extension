// © 2026 kiricoucou — tous droits réservés. Copie, réutilisation et entraînement d'IA interdits sans accord écrit : voir NOTICE.md.
/* Logique de l'agenda, commune à tous les designs. Tout ce qui est visuel (icônes,
   textes, couleurs, variantes de mise en page) vient de window.UCA_DESIGN, défini par
   le design.js du dossier de design chargé juste avant ce fichier (voir core/design-api.js). */
(function () {
"use strict";

const D = window.UCA_DESIGN;
const T = D.t;

let events = [];
let notes = {};
let gradeNotes = {};              // commentaires écrits sur des notes (uca_grade_notes) : clé de la note -> { text, at }
let absences = null;
let absenceTrack = null, absHistMode = "changes", absHistShown = 20;   // suivi des absences (core/absence-track.js)
let scrapeIssues = {};
let moodleReport = null;           // rapport de la dernière recherche Moodle (uca_moodle_report)
let releveNotes = null;          // relevé avec les barèmes choisis appliqués (voir UCA_GRADES.applyScales)
let releveRaw = null, scales = {}; // relevé tel que lu sur Odin ; barèmes choisis par évaluation (uca_scales)
let moodleStore = null;            // notes Moodle (uca_moodle) : en attente, validées ou refusées
// Les notes Moodle validées par l'utilisateur sont fusionnées dans le relevé Odin avant l'application des barèmes.
function setReleve(raw, sc) { releveRaw = raw || null; if (sc) scales = sc; releveNotes = UCA_GRADES.applyScales(UCA_MOODLE.mergeReleve(releveRaw, moodleStore), scales); }
let notesHistory = [];
let subjectColors = {};
let tasks = [];
let sessionIsExpired = false;
/* Emploi du temps personnel (Odin) et emploi du temps de la classe (ADE) : `events` désigne celui qui est affiché. */
let personalEvents = [], classEvents = [], classGroups = [], classBusy = false, classError = "", classProgress = { pct: 0, label: "" }, classDiff = null;
function applyScope() { events = UCA_TOOLS.isClassMode() && classEvents.length ? classEvents : personalEvents; }
/* « Récupérer l'emploi du temps de la classe » : l'extension (ou l'app) ouvre ton planning ADE (myplanning.jsp), qui montre déjà
   toute la classe, et lit le lien iCalendar qu'ADE y génère. Aucune liste de formations. */
function connectClass() {   // « Forcer la resynchronisation via ADE » : connexion ADE, nouveau lien ICS
  classBusy = true; classError = ""; classProgress = { pct: 1, label: "Démarrage…" };
  const app = window.AndroidUCA;
  if (app && app.forceClassResync) app.forceClassResync();
  else if (app && app.requestClass) app.requestClass();
  else chrome.runtime.sendMessage({ type: "UCA_CLASS_CONNECT" }, () => void chrome.runtime.lastError);
  if ($("filterPanel") && $("filterPanel").classList.contains("open")) ag.TOOL_PANELS.filterPanel.build($("filterPanel"));
}
/* « Synchroniser » : requête directe au lien ICS déjà enregistré, sans connexion à ADE ; les changements sont comparés et affichés. */
function syncClassQuick() {
  classBusy = true; classError = ""; classProgress = { pct: 1, label: "Demande du lien ICS enregistré…" };
  const app = window.AndroidUCA;
  if (app && app.syncClassQuick) app.syncClassQuick();
  else chrome.runtime.sendMessage({ type: "UCA_CLASS_SYNC" }, () => void chrome.runtime.lastError);
  if ($("filterPanel") && $("filterPanel").classList.contains("open")) ag.TOOL_PANELS.filterPanel.build($("filterPanel"));
}
/* Saisie à la main (Filtres > classe) : numéro de projet et/ou lien iCalendar. Rien n'est envoyé ailleurs qu'à edt.uca.fr. */
function setClassManual({ project, link }) {
  const app = window.AndroidUCA;
  const msgs = [];
  if (Number.isInteger(project) && project >= 1 && project <= 999) {
    chrome.storage.local.set({ uca_ade_project: project });
    if (app && app.setAdeProject) app.setAdeProject(project);
    msgs.push("Projet " + project + " enregistré.");
  } else if (project) return { ok: false, error: "Numéro de projet invalide (1 à 999)." };
  if (link) {
    const url = UCA_ADE.normalizeAdeUrl(link);
    if (!url) return { ok: false, error: "Lien refusé : il faut un lien d'export iCalendar de edt.uca.fr (avec resources=… et projectId=…)." };
    classBusy = true; classError = "";
    if (app && app.setClassUrl) app.setClassUrl(url);
    else chrome.runtime.sendMessage({ type: "UCA_CLASS_SET", url }, () => void chrome.runtime.lastError);
    msgs.push("Lien accepté : récupération en cours…");
  }
  return { ok: true, message: msgs.join(" ") || "Rien à appliquer." };
}
let simScope = "", simTarget = 10, chartScope = "overview", simPreset = "none", simCustomN = 2, simCustomCoeff = 1;
let notesSeen = {};
let activity = [], activitySeenAt = 0; // journal d'activité (cloche) : changements d'EDT, nouvelles notes, absences
let edtChanges = new Map(); // eventKey -> changement (ajouté / déplacé / salle) ; annulés : fantômes
let cancelledGhosts = [];
let settings = Object.assign({}, UCA_SETTINGS_DEFAULTS);
let currentView = "week";
let autoViewApplied = false;
let refDate = new Date(); refDate.setHours(0, 0, 0, 0);
let pendingEventKey = null;
let zoomLevel = Math.max(0.6, Math.min(1.8, parseFloat(localStorage.getItem("uca_zoom_v1")) || 1));
let colWidths = (() => {
  try { const raw = JSON.parse(localStorage.getItem("uca_col_widths_v1") || "{}"); return raw && typeof raw === "object" ? raw : {}; } catch (_) { return {}; }
})();
function saveColWidths() {
  try { localStorage.setItem("uca_col_widths_v1", JSON.stringify(colWidths)); } catch (_) {}
}

const DAY_NAMES_SHORT = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];
const DAY_NAMES_FULL = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const VIEWS = ["list", "day", "3day", "5day", "6day", "week", "month"];
const VIEW_CONTAINERS = { list: "dayView", day: "dayView", "3day": "threeDayView", "5day": "fiveDayView", "6day": "sixDayView", week: "weekView", month: "monthView" };
const MOODLE_URL = "https://moodle.uca.fr/";
const MAIL_URL = "https://mail.uca.fr/zimbra/";

function pad(n) { return String(Number(n) | 0).padStart(2, "0"); }   // toujours un nombre : la valeur finit dans du HTML
function dateKey(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
function startOfWeek(d) { const r = new Date(d); const day = (r.getDay() + 6) % 7; r.setDate(r.getDate() - day); return r; }
function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
/* « Aujourd'hui » : dans les vues 5 et 6 jours, un samedi ou un dimanche affiche la semaine suivante (la semaine en cours est
   terminée, ce qui reste à voir est devant). Les autres vues (semaine, jour, mois…) gardent la date du jour. */
function todayDate(view) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  const v = view || currentView, wd = d.getDay();
  return (v === "5day" || v === "6day") && (wd === 0 || wd === 6) ? addDays(startOfWeek(d), 7) : d;
}
function monthShort(d) { return d.toLocaleDateString("fr-FR", { month: "short" }).replace(".", ""); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function eventKey(ev) { return ev.date + "_" + pad(ev.startH) + ":" + pad(ev.startM) + "_" + ev.title; }
function isMobileUI() { return window.matchMedia("(max-width:820px)").matches; }
function $(id) { return document.getElementById(id); }
function availableViews() { return VIEWS.filter(v => $(VIEW_CONTAINERS[v])); }

function toast(msg, type) {
  const wrap = $("toast-wrap");
  const el = document.createElement("div");
  el.className = "toast" + (type === "warn" ? " warn" : type === "ok" ? " ok" : "");
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => { el.style.transition = "opacity .3s"; el.style.opacity = "0"; setTimeout(() => el.remove(), 300); }, 4200);
}

function setEdtChanges(list) {
  edtChanges = new Map(); cancelledGhosts = []; cancelledChanges.clear();
  (list || []).forEach(c => {
    if (c.type === "cancelled") { cancelledGhosts.push({ ...c.ev, cancelled: true, color: colorOf(c.ev.title) }); cancelledChanges.set(c.key, c); }
    else edtChanges.set(c.key, c);
  });
}
function eventsOnDate(d) {
  const key = dateKey(d);
  return events.concat(cancelledGhosts).filter(c => c.date === key && UCA_TOOLS.passes(c)).sort((a, b) => (a.startH * 60 + a.startM) - (b.startH * 60 + b.startM));
}
const cancelledChanges = new Map();
function changeOf(ev) { return ev.cancelled ? (cancelledChanges.get(eventKey(ev)) || { type: "cancelled" }) : edtChanges.get(eventKey(ev)); }
function changeBadgeHtml(ev) { const c = changeOf(ev); return c ? D.changeBadge(c.type) : ""; }
function courseTypeKind(ev) {
  const t = String((ev && ev.title) || "");
  if (/(?:^|[\s:_\-+])TP[A-Z0-9]*(?:\b|$)/i.test(t)) return "TP";
  if (/(?:^|[\s:_\-+]|\d[A-Z]?)TD[A-Z0-9]*(?:\b|$)/i.test(t)) return "TD";
  if (/(?:^|[\s:_\-+])CM[A-Z0-9]*(?:\b|$)/i.test(t)) return "CM";
  return "";
}
function courseTypeBadge(ev) {
  const kind = courseTypeKind(ev);
  if (!kind) return "";
  const icon = kind === "CM" ? "🎓" : kind === "TD" ? "✏️" : "💻";
  return `<span class="ev-kind ev-kind-${kind.toLowerCase()}" title="${kind}">${icon}<span class="ev-kind-lbl"> ${kind}</span></span>`;
}
function changeDetailHtml(ev) {
  const c = changeOf(ev);
  if (!c) return "";
  const b = c.before || {};
  const intro = c.type === "cancelled" ? "Ce cours n'apparaît plus sur Odin."
    : c.type === "added" ? "Ajouté depuis la synchro précédente."
    : "Modifié depuis la synchro précédente :";
  // Anciennes entrées (avant le détail des changements) : seulement salle ou horaire d'avant.
  const details = c.details && c.type !== "added" && c.type !== "cancelled" ? c.details
    : c.type === "room" ? [`Ancienne salle : ${b.room || "—"}`]
    : c.type === "moved" && b.startH != null ? [`Avant : ${pad(b.startH)}:${pad(b.startM)} – ${pad(b.endH)}:${pad(b.endM)}`] : [];
  const when = c.at ? ` <small>(détecté le ${UCA_when(c.at)})</small>` : "";
  return `<p>${D.changeBadge(c.type)} ${escapeHtml(intro)}${when}</p>${details.length ? `<ul class="chg-details">${details.map(d => `<li>${escapeHtml(d)}</li>`).join("")}</ul>` : ""}`;
}
function getFiveDayDays() {
  const start = startOfWeek(refDate);
  const days = Array.from({ length: 5 }, (_, i) => addDays(start, i));
  const sat = addDays(start, 5), sun = addDays(start, 6);
  if (eventsOnDate(sat).length > 0) days.push(sat);
  if (eventsOnDate(sun).length > 0) days.push(sun);
  return days;
}
function getSixDayDays() {
  const start = startOfWeek(refDate);
  return Array.from({ length: 6 }, (_, i) => addDays(start, i));
}

function rangeLabel(days) { const s = days[0], e = days[days.length - 1]; return `${s.getDate()} ${monthShort(s)} – ${e.getDate()} ${monthShort(e)} ${e.getFullYear()}`; }
function fmtPeriodLabel() {
  if (currentView === "month") return capitalize(refDate.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }));
  if (currentView === "day" || currentView === "list") return capitalize(refDate.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }));
  if (currentView === "3day") return rangeLabel([refDate, addDays(refDate, 2)]);
  if (currentView === "5day") return rangeLabel(getFiveDayDays());
  if (currentView === "6day") return rangeLabel(getSixDayDays());
  if (currentView === "week") return rangeLabel([startOfWeek(refDate), addDays(startOfWeek(refDate), 6)]);
  return "";
}
function fmtMonthLabel() { return capitalize(refDate.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })); }
function updateHeader() {
  const lbl = $("periodLabel");
  if (lbl) {
    lbl.textContent = isMobileUI() ? fmtMonthLabel() : fmtPeriodLabel();
    lbl.style.whiteSpace = "nowrap";
  }
  let sub = $("weekSubLabel");
  if (!sub) {
    sub = document.createElement("div");
    sub.id = "weekSubLabel"; sub.setAttribute("role", "region"); sub.setAttribute("aria-label", "Période affichée");
    sub.className = "week-sub-label";
    const hdr = document.querySelector("header");
    if (hdr && hdr.nextSibling) hdr.parentNode.insertBefore(sub, hdr.nextSibling);
    else if (hdr) hdr.appendChild(sub);
  }
  const mon = startOfWeek(refDate);
  const sun = addDays(mon, 6);
  const fmtD = (d) => `${DAY_NAMES_FULL[d.getDay()]} ${d.getDate()} ${monthShort(d)}`;
  sub.textContent = `Semaine du ${fmtD(mon)} au ${fmtD(sun)}`;
  document.querySelectorAll("#viewTabs button").forEach(b => b.classList.toggle("active", b.dataset.view === currentView));
}
function navigate(dir) {
  if (currentView === "month") refDate = new Date(refDate.getFullYear(), refDate.getMonth() + dir, 1);
  else if (currentView === "3day") refDate = addDays(refDate, 3 * dir);
  else if (currentView === "day" || currentView === "list") refDate = addDays(refDate, dir);
  else refDate = addDays(refDate, 7 * dir);
  render();
}
function switchView(v) {
  if (availableViews().includes(v)) {
    currentView = v;
    // Passage en 5 ou 6 jours un week-end, alors qu'on regarde la date du jour : on montre la semaine suivante.
    if ((v === "5day" || v === "6day") && sameDay(refDate, new Date())) refDate = todayDate(v);
  }
  render();
}

/* ============================= Aller à un cours ============================= */
function closeAllSheets() {
  Object.keys(ag.TOOL_PANELS || {}).forEach((o) => { if ($(o)) $(o).classList.remove("open"); });
  const bd = $("ucaSheetBackdrop"); if (bd) bd.hidden = true;
}
let calArrow = null, calArrowTimer = 0, calArrowFollow = 0;
function clearCalArrow() {
  clearTimeout(calArrowTimer); clearInterval(calArrowFollow);
  if (calArrow) { calArrow.remove(); calArrow = null; }
  document.querySelectorAll(".cal-target").forEach((n) => n.classList.remove("cal-target"));
}
function goToDate(d) {
  closeAllSheets(); clearCalArrow();
  refDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (currentView === "month") switchView(isMobileUI() ? "list" : "week"); else render();
}
/* Ouvre l'agenda sur le jour du cours et le désigne par une flèche animée. */
function goToEvent(ev) {
  goToDate(new Date(ev.year, ev.month, ev.day));
  const key = eventKey(ev);
  setTimeout(() => {
    const card = [...document.querySelectorAll(".view.active [data-key]")].find((n) => n.dataset.key === key);
    if (!card) return;
    card.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
    card.classList.add("cal-target");
    const arrow = document.createElement("div"); arrow.className = "cal-arrow"; arrow.textContent = "⬇"; arrow.setAttribute("aria-hidden", "true");
    document.body.appendChild(arrow); calArrow = arrow;
    const place = () => { const r = card.getBoundingClientRect(); arrow.style.left = Math.max(4, Math.min(window.innerWidth - 32, r.left + r.width / 2 - 13)) + "px"; arrow.style.top = Math.max(4, r.top - 34) + "px"; };
    place();
    calArrowFollow = setInterval(place, 80);
    calArrowTimer = setTimeout(clearCalArrow, 6000);
  }, 150);
}
/* Rubrique protégée par le verrou par code (Notes, Absences, Devoirs) : le code d'abord, puis run(). */
function withLock(kind, run) {
  const V = window.UCA_VERROU;
  if (!V) { run(); return; }
  chrome.storage.local.get(V.KEY, (d) => {
    const st = V.sanitize(d && d[V.KEY]);
    if (!st.enabled || !st.locks[kind] || V.isUnlockedSession()) { run(); return; }
    V.promptCodeModal({ title: "🔒 Zone verrouillée", subtitle: "Cette rubrique est protégée par ton code de sécurité.",
      onSuccess: () => { V.setUnlockedSession(true); V.applyLockBadges(); run(); } });
  });
}

/* ---------- Flèches d'une notification touchée ---------- */
const FOCUS_CSS = ".notif-focus{outline:3px solid #f59e0b!important;outline-offset:2px}"
  + ".notif-arrow{position:fixed;z-index:2147483000;pointer-events:none;width:30px;height:30px;display:flex;align-items:center;justify-content:center;border-radius:50%;background:linear-gradient(135deg,#ffb020,#f2650a);color:#fff;font-size:19px;line-height:1;font-weight:900;box-shadow:0 3px 10px rgba(0,0,0,.45);animation:ucaNotifIn .5s cubic-bezier(.2,1.6,.4,1) both,ucaNotifArrow .9s ease-in-out .5s infinite}"
  + "@keyframes ucaNotifIn{from{opacity:0;transform:translateY(-26px) scale(.4)}to{opacity:1;transform:translateY(0) scale(1)}}"
  + "@keyframes ucaNotifArrow{0%,100%{transform:translateY(0)}50%{transform:translateY(6px)}}"
  + "#notifBar{position:fixed;left:8px;right:8px;top:8px;z-index:2147483000;max-width:520px;margin:0 auto;background:var(--surface,#fff);color:var(--text,#111);border:2px solid #f59e0b;border-radius:14px;padding:8px 10px;box-shadow:0 8px 28px rgba(0,0,0,.35);font:600 13px/1.35 system-ui,sans-serif;max-height:38vh;overflow:auto}"
  + "#notifBar button{display:block;width:100%;text-align:left;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;padding:8px 6px;min-height:40px;cursor:pointer}"
  + "#notifBar button[aria-current=true]{background:color-mix(in srgb,#f59e0b 24%,transparent)}"
  + "#notifBar .nb-close{width:auto;float:right;padding:2px 10px;min-height:32px;font-size:16px}"
  + "@media (prefers-reduced-motion:reduce){.notif-arrow{animation:none}}";
let notifArrows = [], notifFollow = 0;
function clearNotifArrows() {
  clearInterval(notifFollow);
  notifArrows.forEach((a) => { a.arrow.remove(); a.node.classList.remove("notif-focus"); });
  notifArrows = [];
}
/* find() rend les éléments à désigner. Il est rappelé quand l'agenda se redessine (synchro, horloge) : les flèches suivent. */
function pointAt(find) {
  if (!document.getElementById("notifFocusStyle")) { const st = document.createElement("style"); st.id = "notifFocusStyle"; st.textContent = FOCUS_CSS; document.head.appendChild(st); }
  clearNotifArrows();
  let scrolled = false;
  const attach = (nodes) => {
    notifArrows.forEach((a) => a.arrow.remove()); notifArrows = [];
    nodes.forEach((node) => {
      const arrow = document.createElement("div"); arrow.className = "notif-arrow"; arrow.textContent = "⬇"; arrow.setAttribute("aria-hidden", "true");
      document.body.appendChild(arrow); notifArrows.push({ node, arrow });
    });
  };
  const place = () => {
    const nodes = find();
    if (nodes.length !== notifArrows.length || nodes.some((n, i) => notifArrows[i].node !== n)) { attach(nodes); scrolled = false; }
    if (!scrolled && nodes[0] && nodes[0].getBoundingClientRect().width) { scrolled = true; nodes[0].scrollIntoView({ block: "center", inline: "center" }); }
    notifArrows.forEach(({ node, arrow }) => {
      node.classList.add("notif-focus");
      const r = node.getBoundingClientRect();
      arrow.hidden = !r.width || r.bottom < 0 || r.top > innerHeight;
      if (arrow.hidden) return;
      arrow.style.left = Math.max(4, Math.min(innerWidth - 34, r.left + Math.min(r.width / 2, 40) - 14)) + "px";
      arrow.style.top = Math.max(2, r.top - 30) + "px";
    });
  };
  place();
  notifFollow = setInterval(place, 150);
}
// Dans un panneau : les flèches disparaissent dès qu'il est fermé.
function focusNodes(selector) { pointAt(() => [...document.querySelectorAll(selector)].filter((n) => { const p = n.closest("#notesPanel, #absencesPanel, #tasksPanel"); return !p || p.classList.contains("open"); })); }
function focusAbsences() {
  setTimeout(() => focusNodes("#apDeclarees, #apNonJustifiees"), 200);
}
/* Clé d'un cours : « AAAA-MM-JJ_HH:MM_titre ». Un cours annulé ou déplacé n'est plus à cette place : le bandeau le cite
   et la flèche désigne son jour. Plusieurs changements : tous listés, ceux du jour affiché ont chacun leur flèche. */
function focusCourses(keys) {
  const list = keys.map((k) => { const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2}:\d{2})_([\s\S]*)$/.exec(k); return m ? { key: k, date: new Date(+m[1], +m[2] - 1, +m[3]), time: m[4], title: m[5] } : null; })
    .filter(Boolean).sort((a, b) => a.key.localeCompare(b.key));
  if (!list.length) return;
  const old = document.getElementById("notifBar"); if (old) old.remove();
  const bar = document.createElement("div"); bar.id = "notifBar"; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "Cours cités par la notification");
  const close = document.createElement("button"); close.type = "button"; close.className = "nb-close"; close.textContent = "✕"; close.setAttribute("aria-label", "Fermer");
  close.addEventListener("click", () => { bar.remove(); clearNotifArrows(); });
  const head = document.createElement("div"); head.textContent = list.length > 1 ? list.length + " cours concernés" : "Cours concerné";
  bar.append(close, head);
  const LABELS = (window.UCA_EDTDIFF && UCA_EDTDIFF.LABELS) || {};
  const show = (item) => {
    bar.querySelectorAll("button[data-key]").forEach((b) => b.setAttribute("aria-current", String(b.dataset.key === item.key)));
    goToDate(item.date);
    setTimeout(() => {
      const day = dateKey(item.date);
      const wanted = new Set(list.map((x) => x.key));
      pointAt(() => {
        const nodes = [...document.querySelectorAll(".view.active [data-key]")].filter((n) => wanted.has(n.dataset.key));
        const mine = nodes.find((n) => n.dataset.key === item.key);
        if (mine) return [mine].concat(nodes.filter((n) => n !== mine));
        if (!sameDay(refDate, item.date)) return nodes;   // l'utilisateur est parti sur un autre jour
        const column = document.querySelector('.view.active [data-date="' + day + '"]') || document.querySelector(".view.active .m-strip-day.selected");
        return column ? [column].concat(nodes) : nodes;
      });
    }, 250);
  };
  list.forEach((item) => {
    const change = edtChanges.get(item.key) || cancelledChanges.get(item.key);
    const b = document.createElement("button"); b.type = "button"; b.dataset.key = item.key;
    b.textContent = (change && LABELS[change.type] ? LABELS[change.type] + " : " : "") + item.title + " — "
      + item.date.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }) + " " + item.time;
    b.addEventListener("click", () => show(item));
    bar.appendChild(b);
  });
  document.body.appendChild(bar);
  show(list[0]);
}

/* Un devoir mène au cours de sa matière le jour du rendu (ou au premier cours de la matière après), sinon au jour du rendu. */
function goToTask(t) {
  const due = UCA_TASKS.parseDue(t.due);
  if (due === null) return;
  const d = new Date(due), key = dateKey(d);
  const same = t.subject ? events.filter((e) => !e.cancelled && UCA_TOOLS.subjectOf(e.title) === t.subject).sort((a, b) => (a.date + pad(a.startH)).localeCompare(b.date + pad(b.startH))) : [];
  const ev = same.find((e) => e.date === key) || same.find((e) => e.date >= key);
  if (ev) goToEvent(ev); else goToDate(d);
}

/* ============================= Notes personnelles ============================= */
function saveNotes() { chrome.storage.local.set({ uca_notes: notes }); }

let roomWakeLock = null;
async function acquireScreenWake() {
  try {
    if (window.AndroidUCA && window.AndroidUCA.setKeepScreenOn) window.AndroidUCA.setKeepScreenOn(true);
  } catch (_) {}
  try {
    if (navigator.wakeLock && navigator.wakeLock.request && !roomWakeLock) {
      roomWakeLock = await navigator.wakeLock.request("screen");
      if (roomWakeLock && roomWakeLock.addEventListener) {
        roomWakeLock.addEventListener("release", () => { roomWakeLock = null; });
      }
    }
  } catch (_) {}
}
function releaseScreenWake() {
  try {
    if (window.AndroidUCA && window.AndroidUCA.setKeepScreenOn) window.AndroidUCA.setKeepScreenOn(false);
  } catch (_) {}
  try {
    if (roomWakeLock && roomWakeLock.release) roomWakeLock.release().catch(() => {});
  } catch (_) {}
  roomWakeLock = null;
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && $("roomBigOverlay")) acquireScreenWake();
});
function closeRoomBig() {
  const ov = $("roomBigOverlay");
  if (ov) ov.remove();
  releaseScreenWake();
}
function openRoomBig(ev) {
  if (!ev || !ev.room) return;
  closeRoomBig();
  const ov = document.createElement("div");
  ov.id = "roomBigOverlay";
  ov.className = "modal-overlay open";
  ov.setAttribute("role", "dialog");
  ov.setAttribute("aria-modal", "true");
  ov.setAttribute("aria-labelledby", "roomBigValue");
  ov.style.cssText = "position:fixed;inset:0;z-index:2147483200;display:flex;align-items:center;justify-content:center;background:var(--bg,#121418);color:var(--text,#f2f3f5);padding:24px;text-align:center;";
  const box = document.createElement("div");
  box.style.cssText = "width:100%;max-width:640px;display:flex;flex-direction:column;align-items:center;gap:14px;";
  const kicker = document.createElement("div");
  kicker.textContent = "Salle du cours";
  kicker.style.cssText = "font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--text-dim,#888);";
  const val = document.createElement("div");
  val.id = "roomBigValue";
  val.textContent = ev.room;
  val.style.cssText = "font-size:clamp(42px,13vw,108px);font-weight:900;line-height:1.08;word-break:break-word;color:var(--accent,#0b57d0);";
  const meta = document.createElement("div");
  meta.id = "roomBigMeta";
  meta.textContent = `${ev.title || ""} · ${pad(ev.startH)}:${pad(ev.startM)} – ${pad(ev.endH)}:${pad(ev.endM)}`;
  meta.style.cssText = "font-size:16px;font-weight:600;max-width:92vw;";
  const wake = document.createElement("div");
  wake.id = "roomWakeStatus";
  wake.textContent = "🔆 Écran gardé allumé";
  wake.style.cssText = "font-size:13px;padding:6px 12px;border-radius:999px;border:1px solid var(--border,#444);color:var(--text-dim,#9aa0ab);";
  const close = document.createElement("button");
  close.type = "button";
  close.id = "roomBigClose";
  close.textContent = "✕ Fermer";
  close.style.cssText = "margin-top:8px;min-height:46px;padding:10px 24px;border-radius:12px;border:0;background:var(--accent,#0b57d0);color:var(--on-accent,#fff);font:700 15px inherit;cursor:pointer;";
  close.addEventListener("click", closeRoomBig);
  ov.addEventListener("click", (e) => { if (e.target === ov) closeRoomBig(); });
  box.append(kicker, val, meta, wake, close);
  ov.appendChild(box);
  document.body.appendChild(ov);
  acquireScreenWake();
  close.focus();
}

function openDetail(ev) {
  pendingEventKey = eventKey(ev);
  const noteVal = notes[pendingEventKey] || "";
  const examCoeff = UCA_TOOLS.typeOf(ev.title) === "Examen" && UCA_GRADES.examCoeff ? UCA_GRADES.examCoeff(ev.title, releveNotes) : null;
  $("detailTitle").innerHTML = D.icon("book", "title") + escapeHtml(ev.title);
  $("detailBody").innerHTML = `
    ${changeDetailHtml(ev)}
    <p>${D.icon("clock")}<strong>Horaire :</strong> ${pad(ev.startH)}:${pad(ev.startM)} – ${pad(ev.endH)}:${pad(ev.endM)}</p>
    <p>${D.icon("calendar")}<strong>Date :</strong> ${ev.day}/${pad(ev.month + 1)}/${ev.year}</p>
    ${examCoeff != null ? `<p><strong>Coefficient :</strong> ${escapeHtml(String(examCoeff).replace(".", ","))}</p>` : ""}
    ${ev.teacher ? `<p>${D.icon("user")}<strong>Enseignant :</strong> ${escapeHtml(ev.teacher)}</p>` : ""}
    ${ev.room ? `<p id="detailRoomRow">${D.icon("pin")}<strong>Salle :</strong> ${escapeHtml(ev.room)} <button type="button" id="openRoomBigBtn" style="margin-left:8px;font:inherit;font-size:12px;font-weight:700;padding:3px 9px;border-radius:8px;border:1px solid var(--border,#bbb);background:transparent;color:inherit;cursor:pointer;">🔍 En grand</button></p>` : ""}
    ${ev.raw ? `<p style="margin-bottom:4px;"><strong>${escapeHtml(T("rawData"))}</strong></p>
    <pre style="white-space:pre-wrap;background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:10px 12px;font-size:11.5px;font-family:'Cascadia Code',Consolas,monospace;color:var(--text-dim);margin:0 0 4px;">${escapeHtml(ev.raw)}</pre>` : ""}
    <div class="subject-color" id="subjectColor"></div>
    <div class="note-label">${D.icon("note")}Note personnelle (visible seulement par toi) :</div>
    <textarea id="noteArea" placeholder="Ex: réviser le chapitre 3 avant ce cours..."></textarea>
  `;
  $("noteArea").value = noteVal;
  if ($("openRoomBigBtn")) $("openRoomBigBtn").addEventListener("click", () => { closeDetailAndSaveNote(); openRoomBig(ev); });
  const book = document.createElement("button"); book.type = "button"; book.id = "openNotebookBtn"; book.textContent = "📓 Cahier de ce cours";
  book.style.cssText = "font:inherit;font-weight:700;margin-top:8px;padding:7px 12px;border-radius:8px;border:1px solid var(--border,#bbb);background:transparent;color:inherit;cursor:pointer;";
  book.addEventListener("click", () => { closeDetailAndSaveNote(); UCA_EXTRAS.openNotebook(ev.title); });
  $("detailBody").appendChild(book);
  renderSubjectColorPicker(ev);
  $("detailOverlay").classList.add("open");
}
/* Couleur d'une matière : 10 pastilles tirées de la palette du design (ou « Auto »), mémorisées par matière
   et appliquées à tous ses cours. */
function renderSubjectColorPicker(ev) {
  const box = $("subjectColor"); if (!box) return;
  const key = eventColorKey(ev.title), cur = subjectColors[key];
  box.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:10px 0 4px;";
  const lab = document.createElement("span"); lab.textContent = "Couleur de la matière :"; lab.style.cssText = "font-size:13px;margin-right:4px;";
  box.appendChild(lab);
  const pick = (slot) => {
    if (slot === null) delete subjectColors[key]; else subjectColors[key] = slot;
    chrome.storage.local.set({ uca_subject_colors: subjectColors });
    events.forEach((e) => { e.color = colorOf(e.title); });
    cancelledGhosts.forEach((e) => { e.color = colorOf(e.title); });
    box.innerHTML = ""; renderSubjectColorPicker(ev);
    render();
  };
  const mk = (label, bg, active, slot) => {
    const b = document.createElement("button"); b.type = "button"; b.title = label; b.setAttribute("aria-label", label); b.setAttribute("aria-pressed", active ? "true" : "false");
    b.className = "sc-swatch";
    b.style.cssText = `width:24px;height:24px;border-radius:50%;padding:0;cursor:pointer;background:${bg};border:2px solid ${active ? "var(--text, #222)" : "var(--border, #bbb)"};${active ? "box-shadow:0 0 0 2px var(--surface, #fff) inset;" : ""}font:inherit;font-size:11px;line-height:1;color:var(--text, #222);`;
    if (slot === null) b.textContent = "A";
    b.addEventListener("click", () => pick(slot));
    box.appendChild(b);
  };
  mk("Couleur automatique", "transparent", !Number.isInteger(cur), null);
  for (let i = 0; i < 10; i++) mk("Couleur " + (i + 1), D.swatch(i), cur === i, i);
}
function closeDetailAndSaveNote() {
  const area = $("noteArea");
  if (area && pendingEventKey) {
    const val = area.value; // texte brut uniquement, jamais interprété comme HTML/JS
    if (val.trim()) notes[pendingEventKey] = val; else delete notes[pendingEventKey];
    saveNotes();
  }
  pendingEventKey = null;
  $("detailOverlay").classList.remove("open");
  render();
}
$("closeDetail").addEventListener("click", closeDetailAndSaveNote);
$("detailOverlay").addEventListener("click", (e) => { if (e.target === $("detailOverlay")) closeDetailAndSaveNote(); });

/* ============================= RENDER: MONTH ============================= */
/* Jour férié : infobulle + numéro du jour en couleur d'alerte ; le nom est aussi dit aux lecteurs d'écran. */
function markHoliday(node, d, numSel) {
  const name = UCA_TOOLS.holidayName(d);
  if (!name) return;
  node.classList.add("holiday"); node.title = name; node.setAttribute("aria-label", `${d.getDate()}, jour férié : ${name}`);
  const n = numSel ? node.querySelector(numSel) : node;
  // Le jour courant a un fond plein (accent) : du rouge dessus serait illisible ; l'infobulle et le libellé disent déjà « férié ».
  if (n && !node.classList.contains("today")) n.style.color = "var(--danger, #c5221f)";
}
function renderMonth() {
  const el = $("monthView"); el.innerHTML = "";
  const grid = document.createElement("div"); grid.className = "month-grid";
  DAY_NAMES_SHORT.slice(1).concat(DAY_NAMES_SHORT[0]).forEach(n => { const h = document.createElement("div"); h.className = "weekday-head"; h.textContent = n; grid.appendChild(h); });
  const year = refDate.getFullYear(), month = refDate.getMonth();
  const gridStart = startOfWeek(new Date(year, month, 1));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  for (let i = 0; i < 42; i++) {
    const d = addDays(gridStart, i); const cell = document.createElement("div"); cell.className = "month-cell"; cell.style.cursor = "pointer";
    cell.dataset.date = dateKey(d);
    if (d.getMonth() !== month) cell.classList.add("other-month");
    if (sameDay(d, today)) cell.classList.add("today");
    const num = document.createElement("div"); num.className = "month-daynum"; num.textContent = d.getDate(); cell.appendChild(num);
    markHoliday(cell, d, ".month-daynum");
    const evs = eventsOnDate(d);
    if (isMobileUI()) {
      if (evs.length) {
        const dots = document.createElement("div"); dots.className = "month-dots";
        evs.slice(0, 6).forEach(ev => { const dot = document.createElement("i"); dot.className = "month-dot"; dot.style.background = ev.color; dots.appendChild(dot); });
        cell.appendChild(dots);
      }
    } else evs.slice(0, 3).forEach(ev => { const pill = document.createElement("div"); pill.className = "month-pill"; pill.style.background = ev.color; pill.textContent = `${pad(ev.startH)}:${pad(ev.startM)} ${ev.title}`; pill.addEventListener("click", (e) => { e.stopPropagation(); openDetail(ev); }); cell.appendChild(pill); });
    if (evs.length > 3 && !isMobileUI()) { const more = document.createElement("div"); more.className = "month-more"; more.textContent = `+${evs.length - 3} autre${evs.length - 3 > 1 ? "s" : ""}`; cell.appendChild(more); }
    cell.addEventListener("click", (e) => { if (e.target.classList.contains("month-pill")) return; refDate = d; switchView("day"); });
    grid.appendChild(cell);
  }
  el.appendChild(grid);
}

function layoutOverlaps(evs) {
  const sorted = [...evs].sort((a, b) => (a.startH * 60 + a.startM) - (b.startH * 60 + b.startM));
  const result = []; let cluster = []; let clusterEnd = -1;
  // Un groupe de cours qui se chevauchent en chaîne : chaque cours prend la première colonne libre à son début
  // (au lieu d'une colonne chacun), donc le nombre de colonnes = le plus grand nombre de cours en même temps.
  function flush() {
    if (cluster.length === 0) return;
    const laneEnd = []; const placed = [];
    cluster.forEach(ev => {
      const start = ev.startH * 60 + ev.startM, end = ev.endH * 60 + ev.endM;
      let lane = laneEnd.findIndex(e => e <= start); if (lane < 0) { lane = laneEnd.length; laneEnd.push(0); }
      laneEnd[lane] = end > start ? end : start + 30; placed.push({ ev, col: lane });
    });
    const cols = laneEnd.length; placed.forEach(x => result.push({ ev: x.ev, col: x.col, cols })); cluster = [];
  }
  sorted.forEach(ev => { const start = ev.startH * 60 + ev.startM, end = ev.endH * 60 + ev.endM; if (cluster.length === 0 || start < clusterEnd) { cluster.push(ev); clusterEnd = Math.max(clusterEnd, end); } else { flush(); cluster.push(ev); clusterEnd = end; } });
  flush(); return result;
}

/* Emploi du temps de la classe : un même cours donné en même temps à plusieurs groupes (même titre, même horaire) devient une seule carte,
   avec les profs et salles réunis, au lieu d'une colonne par groupe. */
function mergeSimultaneous(evs) {
  const byKey = new Map(); const out = [];
  evs.forEach(ev => {
    const k = [ev.title, ev.startH, ev.startM, ev.endH, ev.endM, ev.cancelled ? 1 : 0].join("|");
    const prev = byKey.get(k);
    if (!prev) { const copy = { ...ev, _n: 1 }; byKey.set(k, copy); out.push(copy); return; }
    prev._n++;
    const join = (a, b) => { const l = new Set([...(a ? String(a).split(/\s*,\s*/) : []), ...(b ? String(b).split(/\s*,\s*/) : [])].filter(Boolean)); return [...l].join(", "); };
    prev.teacher = join(prev.teacher, ev.teacher); prev.room = join(prev.room, ev.room);
  });
  return out;
}

/* Colonnes étroites (beaucoup de groupes en parallèle) : texte plus petit, mots coupés proprement, prof masqué si la place manque. */
function ensureClassGridStyle() {
  if (document.getElementById("classGridStyle")) return;
  const st = document.createElement("style"); st.id = "classGridStyle";
  st.textContent = ".event-card.cv{padding:3px 4px !important;overflow:hidden;overflow-wrap:anywhere;hyphens:auto;line-height:1.15}"
    + ".event-card.cv .ev-time{font-size:9.5px !important;white-space:normal}"
    + ".event-card.cv .ev-title{font-size:11px !important;white-space:normal;-webkit-line-clamp:4;display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}"
    + ".event-card.cv .ev-sub{font-size:9.5px !important;white-space:normal;overflow:hidden;text-overflow:ellipsis}"
    + ".event-card.cv.narrow .ev-prof{display:none}"
    + ".grid-scroll{isolation:isolate}"   // les z-index internes (heures 30, poignées 40) restent dans la grille : jamais au-dessus des fenêtres flottantes (Notes…)
    + ".grid-scroll.cv-scroll{overflow-x:auto}"
    + ".grid-scroll.cv-scroll .grid-headrow,.grid-scroll.cv-scroll .grid-body{width:max-content;min-width:100%}"
    + ".grid-scroll.cv-scroll .grid-timegutter,.grid-scroll.cv-scroll .grid-timegutter-head{position:sticky;left:0;z-index:30;background:var(--cv-bg,#111)}";
  document.head.appendChild(st);
}
function ensureColResizeStyle() {
  if (document.getElementById("colResizeStyle")) return;
  const st = document.createElement("style"); st.id = "colResizeStyle";
  st.textContent = ".grid-scroll{isolation:isolate}.grid-daycol-head{position:relative}"
    + ".col-resize-handle{position:absolute;top:0;right:-4px;width:9px;height:100%;cursor:col-resize;z-index:40;touch-action:none;display:flex;align-items:center;justify-content:center}"
    + ".grid-daycol-head:last-child .col-resize-handle{right:0}"   // la dernière poignée dépassait de la grille : barre de défilement horizontale inutile
    + ".col-resize-handle::after{content:\"\";width:2px;height:55%;border-radius:2px;background:rgba(128,128,128,.32);transition:background .15s,width .15s}"
    + ".col-resize-handle:hover::after,.col-resize-handle.dragging::after{width:3px;background:#3b82f6}"
    + ".col-reset-btn{display:flex;align-items:center;justify-content:center;width:100%;height:100%;border:0;background:transparent;color:inherit;font-size:13px;cursor:pointer;opacity:.7;padding:0}"
    + ".col-reset-btn:hover{opacity:1;color:#3b82f6}";
  document.head.appendChild(st);
}
function ensureCourseKindStyle() {
  if (document.getElementById("courseKindStyle")) return;
  const st = document.createElement("style"); st.id = "courseKindStyle";
  st.textContent = ".ev-kind{display:inline-flex;align-items:center;gap:2px;font-size:10px;font-weight:800;line-height:1;padding:1px 5px;border-radius:999px;margin-left:5px;vertical-align:middle;letter-spacing:.02em;background:none;border:1px solid currentColor}"
    + ".event-card.cv .ev-kind{font-size:9px;padding:1px 4px;margin-left:3px}"
    + ".event-card.cv.narrow .ev-kind-lbl{display:none}"
    + ".m-title .ev-kind,.list-card .title .ev-kind{margin-left:0;margin-right:6px}";
  document.head.appendChild(st);
}

function metaHtml(ev, tag) {
  const teacher = settings.compactCards ? "" : ev.teacher;
  if (D.grid.metaMerged) {
    const meta = [teacher, ev.room].filter(Boolean).join(" · ");
    return meta ? `<${tag} class="ev-sub" title="${escapeHtml(meta)}">${escapeHtml(meta)}</${tag}>` : "";
  }
  return (teacher ? `<${tag} class="ev-sub">${escapeHtml(T("teacherPrefix") + teacher)}</${tag}>` : "")
    + (ev.room ? `<${tag} class="ev-sub">${escapeHtml(T("roomPrefix") + ev.room)}</${tag}>` : "");
}

/* Bloc trop court pour tout afficher (cours d'1h...) : l'horaire passe sur la ligne du
   titre, puis la police réduit par petits pas jusqu'à ce que tout tienne. */
function fitCard(card) {
  // Hauteur réelle du texte (scrollHeight : une ligne compressée par flex garde sa vraie
  // hauteur). Les badges positionnés en absolu ne comptent pas.
  const overflows = () => {
    const cs = getComputedStyle(card);
    const room = card.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
    let used = 0;
    for (const k of card.children) {
      const ks = getComputedStyle(k);
      if (ks.position === "absolute" || ks.display === "none") continue;
      used += k.scrollHeight + (parseFloat(ks.marginTop) || 0) + (parseFloat(ks.marginBottom) || 0);
    }
    return used > room + 1;
  };
  if (!overflows()) return;
  const time = card.querySelector(".ev-time"), title = card.querySelector(".ev-title");
  if (time && title) { title.insertBefore(document.createTextNode(time.textContent + " · "), title.firstChild); time.remove(); }
  let s = parseFloat(card.style.getPropertyValue("--s")) || 1;
  while (overflows() && s > 0.6) { s = Math.round((s - 0.04) * 100) / 100; card.style.setProperty("--s", s); }
}

/* Hauteur de référence pour l'échelle de police (designs avec grid.fontScale). */
const MIN_CARD_HEIGHT = 72;

function renderTimeGrid(containerId, days) {
  const el = $(containerId); el.innerHTML = "";
  const wrap = document.createElement("div"); wrap.className = "grid-view";
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const classView = UCA_TOOLS.isClassMode() && classEvents.length > 0 && days.length > 1;
  const dayEvs = days.map(d => classView ? mergeSimultaneous(eventsOnDate(d)) : eventsOnDate(d));
  const dayLay = dayEvs.map(list => layoutOverlaps(list));
  const dayLanes = dayLay.map(l => Math.max(1, ...l.map(x => x.cols)));
  const LANE_MIN = isMobileUI() ? 66 : 96;
  const hasCustomCols = days.length > 1 && days.some((d) => Number(colWidths[String(d.getDay())]) > 0);
  const dayFlex = (i) => {
    const cw = days.length > 1 ? Number(colWidths[String(days[i].getDay())]) : 0;
    if (cw > 0) return `flex:0 0 ${cw}px;min-width:${cw}px;width:${cw}px;`;
    return classView ? `flex:${dayLanes[i]} 0 ${dayLanes[i] * LANE_MIN}px;min-width:${dayLanes[i] * LANE_MIN}px;` : "";
  };
  if (classView || hasCustomCols) ensureClassGridStyle();
  if (days.length > 1) ensureColResizeStyle();
  ensureCourseKindStyle();
  const headRow = document.createElement("div"); headRow.className = "grid-headrow";
  const gutterHead = document.createElement("div"); gutterHead.className = "grid-timegutter-head"; headRow.appendChild(gutterHead);
  const addResetBtn = () => {
    if (gutterHead.querySelector(".col-reset-btn")) return;
    const rb = document.createElement("button"); rb.type = "button"; rb.className = "col-reset-btn";
    rb.title = "Réinitialiser la largeur des colonnes"; rb.setAttribute("aria-label", rb.title); rb.textContent = "↺";
    rb.addEventListener("click", (e) => { e.stopPropagation(); colWidths = {}; saveColWidths(); render(); });
    gutterHead.appendChild(rb);
  };
  if (hasCustomCols) addResetBtn();
  const headCells = [], bodyCols = [];
  days.forEach((d, di) => {
    const dh = document.createElement("div");
    dh.className = "grid-daycol-head" + (sameDay(d, today) ? " today" : "");
    const df = dayFlex(di);
    if (df) dh.style.cssText = df;
    dh.innerHTML = `<div class="dname">${DAY_NAMES_SHORT[d.getDay()]}</div><div class="dnum">${d.getDate()}</div>`;
    markHoliday(dh, d, ".dnum");
    headCells.push(dh);
    headRow.appendChild(dh);
  });
  const scroll = document.createElement("div"); scroll.className = "grid-scroll";
  const applyScrollBg = () => {
    if (scroll.classList.contains("cv-scroll")) return;
    ensureClassGridStyle();
    scroll.classList.add("cv-scroll");
    let bgEl = el, bg = "";
    while (bgEl && (!bg || bg === "transparent" || /rgba\(0, 0, 0, 0\)/.test(bg))) { bg = getComputedStyle(bgEl).backgroundColor; bgEl = bgEl.parentElement; }
    scroll.style.setProperty("--cv-bg", bg && !/rgba\(0, 0, 0, 0\)/.test(bg) ? bg : "#111");
  };
  if (classView || hasCustomCols) applyScrollBg();
  scroll.tabIndex = 0; scroll.setAttribute("role", "region"); scroll.setAttribute("aria-label", "Grille horaire des cours (" + days.length + (days.length > 1 ? " jours)" : " jour)"));
  scroll.appendChild(headRow);
  const body = document.createElement("div"); body.className = "grid-body";
  scroll.appendChild(body);
  wrap.appendChild(scroll); el.appendChild(wrap);
  const headH = headRow.offsetHeight || 0;
  // Les libellés d'heure sont centrés sur leur ligne : la moitié du premier et du dernier
  // dépasse du corps de grille. On réserve cette marge en haut et en bas.
  const probe = document.createElement("div"); probe.className = "hour-label"; probe.textContent = "00:00"; probe.style.visibility = "hidden";
  body.appendChild(probe);
  const labelHalf = Math.ceil(probe.offsetHeight / 2) + 1;
  probe.remove();
  const edge = Math.max(parseFloat(getComputedStyle(body).marginTop) || 0, labelHalf);
  body.style.marginTop = edge + "px"; body.style.marginBottom = edge + "px";
  const containerH = Math.max((scroll.clientHeight - headH - 2 * edge) || 0, 200);
  const allEvs = [].concat(...dayEvs);
  let rangeStart = 8, rangeEnd = 18;
  if (allEvs.length) {
    let minS = 24, maxE = 0;
    allEvs.forEach(ev => { minS = Math.min(minS, ev.startH + ev.startM / 60); maxE = Math.max(maxE, ev.endH + ev.endM / 60); });
    rangeStart = Math.max(0, Math.floor(minS - 0.5)); rangeEnd = Math.min(24, Math.ceil(maxE + 0.5));
    if (rangeEnd - rangeStart < 2) rangeEnd = rangeStart + 2;
  }
  const totalHours = rangeEnd - rangeStart;
  // À 100% la journée la plus longue tient pile dans la hauteur dispo (aucun scroll).
  // −/+ appliquent un multiplicateur : au-dessus de 100% un scroll apparaît.
  const pxPerHour = (containerH / totalHours) * zoomLevel;
  const bodyHeight = pxPerHour * totalHours;
  body.style.height = bodyHeight + "px";
  const topFor = (h, m) => Math.max(0, Math.min(bodyHeight, ((h + m / 60) - rangeStart) * pxPerHour));
  const gutter = document.createElement("div"); gutter.className = "grid-timegutter"; gutter.style.height = bodyHeight + "px";
  for (let h = Math.ceil(rangeStart); h <= Math.floor(rangeEnd) && h < 24; h++) { const lbl = document.createElement("div"); lbl.className = "hour-label"; lbl.style.top = topFor(h, 0) + "px"; lbl.textContent = pad(h) + ":00"; gutter.appendChild(lbl); }
  body.appendChild(gutter);
  days.forEach((d, di) => {
    const col = document.createElement("div"); col.className = "grid-daycol"; col.style.height = bodyHeight + "px";
    const df = dayFlex(di);
    if (df) col.style.cssText += df;
    bodyCols.push(col);
    for (let h = Math.ceil(rangeStart); h <= Math.floor(rangeEnd); h++) { const line = document.createElement("div"); line.className = "hour-line"; line.style.top = topFor(h, 0) + "px"; col.appendChild(line); }
    dayLay[di].forEach(({ ev, col: colIdx, cols }) => {
      const top = topFor(ev.startH, ev.startM);
      let durMin = (ev.endH * 60 + ev.endM) - (ev.startH * 60 + ev.startM); if (durMin <= 0) durMin = 30;
      const height = (durMin / 60) * pxPerHour;
      const mobile = isMobileUI();
      const scale = D.grid.fontScale && !mobile ? Math.max(0.9, Math.min(1.8, height / MIN_CARD_HEIGHT)) : 1;
      const card = document.createElement("div"); card.dataset.key = eventKey(ev); card.className = "event-card" + (classView ? " cv" + (dayLanes[di] > 1 && cols > 1 && LANE_MIN <= 70 ? " narrow" : "") : "") + (height < 26 ? " tiny" : "") + (ev.cancelled ? " ev-cancelled" : changeOf(ev) ? " ev-changed" : "");
      if (sameDay(d, today)) { const nm = new Date().getHours() * 60 + new Date().getMinutes(), sm = ev.startH * 60 + ev.startM, em = ev.endH * 60 + ev.endM; if (nm >= em) card.classList.add("past"); else if (nm >= sm) card.classList.add("current"); } else if (d < today) card.classList.add("past");
      card.style.top = top + "px"; card.style.height = height + "px"; card.style.setProperty("--s", scale);
      if (cols > 1 && D.grid.overlap === "cascade") { const step = Math.min(28, 60 / cols); card.classList.add("cascade"); card.style.left = `calc(${colIdx * step}% + 2px)`; card.style.width = `calc(${100 - colIdx * step}% - 4px)`; card.style.zIndex = String(2 + colIdx); }
      else { card.style.left = `calc(${(colIdx / cols) * 100}% + 2px)`; card.style.width = `calc(${100 / cols}% - 4px)`; }
      card.style.background = ev.color; card.style.setProperty("--evc", ev.color);
      const badge = notes[eventKey(ev)] ? D.noteBadge("grid") : "";
      const timeStr = `${pad(ev.startH)}:${pad(ev.startM)} – ${pad(ev.endH)}:${pad(ev.endM)}`;
      const teacherPart = ev.teacher ? `<div class="ev-sub ev-prof">👤 ${escapeHtml(ev.teacher)}</div>` : "";
      const roomPart = ev.room ? `<div class="ev-sub ev-room">📍 ${escapeHtml(ev.room)}</div>` : "";
      if (mobile) {
        card.classList.add("m");
        card.innerHTML = `${badge}<div class="ev-time">${timeStr}${courseTypeBadge(ev)}</div><div class="ev-title" title="${escapeHtml(ev.title)}">${changeBadgeHtml(ev)}${escapeHtml(ev.title)}</div>${teacherPart}${roomPart}`;
      } else {
        card.innerHTML = `${badge}<div class="ev-time">${timeStr}${courseTypeBadge(ev)}</div><div class="ev-title" title="${escapeHtml(ev.title)}">${changeBadgeHtml(ev)}${escapeHtml(ev.title)}</div>${metaHtml(ev, "div")}`;
      }
      card.addEventListener("click", (e) => { e.stopPropagation(); openDetail(ev); });
      addCurrentNoteButton(card, ev);
      col.appendChild(card);
    });
    if (sameDay(d, today)) {
      const now = new Date(); const nowH = now.getHours() + now.getMinutes() / 60;
      if (nowH >= rangeStart && nowH <= rangeEnd) {
        const nowLine = document.createElement("div"); nowLine.className = "now-line"; nowLine.style.top = topFor(now.getHours(), now.getMinutes()) + "px";
        const dot = document.createElement("div"); dot.className = "now-dot"; nowLine.appendChild(dot); col.appendChild(nowLine);
      }
    }
    body.appendChild(col);
  });
  if (days.length > 1) {
    days.forEach((d, di) => {
      const dh = headCells[di];
      const handle = document.createElement("div");
      handle.className = "col-resize-handle";
      handle.title = "Glisser pour élargir · Double-clic pour réinitialiser";
      handle.addEventListener("dblclick", (e) => {
        e.preventDefault(); e.stopPropagation();
        delete colWidths[String(d.getDay())];
        saveColWidths();
        render();
      });
      handle.addEventListener("pointerdown", (e) => {
        e.preventDefault(); e.stopPropagation();
        const startX = e.clientX;
        const startWidths = headCells.map((hc) => Math.round(hc.getBoundingClientRect().width));
        const startW = startWidths[di];
        let curW = startW;
        applyScrollBg();
        headCells.forEach((hc, idx) => {
          const w = startWidths[idx];
          hc.style.flex = `0 0 ${w}px`; hc.style.minWidth = `${w}px`; hc.style.width = `${w}px`;
          bodyCols[idx].style.flex = `0 0 ${w}px`; bodyCols[idx].style.minWidth = `${w}px`; bodyCols[idx].style.width = `${w}px`;
        });
        handle.classList.add("dragging");
        try { handle.setPointerCapture(e.pointerId); } catch (_) {}
        const onMove = (ev) => {
          curW = Math.round(Math.max(80, Math.min(1200, startW + (ev.clientX - startX))));
          dh.style.flex = `0 0 ${curW}px`; dh.style.minWidth = `${curW}px`; dh.style.width = `${curW}px`;
          bodyCols[di].style.flex = `0 0 ${curW}px`; bodyCols[di].style.minWidth = `${curW}px`; bodyCols[di].style.width = `${curW}px`;
        };
        const onUp = () => {
          handle.classList.remove("dragging");
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          window.removeEventListener("pointercancel", onUp);
          colWidths[String(d.getDay())] = curW;
          saveColWidths();
          addResetBtn();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
      });
      dh.appendChild(handle);
    });
  }
  if (!isMobileUI()) {
    // Deux passes : tout de suite, puis une fois polices et images du header chargées.
    const fitAll = () => body.querySelectorAll(".event-card").forEach(fitCard);
    fitAll();
    requestAnimationFrame(fitAll);
    if (document.fonts) document.fonts.ready.then(fitAll);
    window.addEventListener("load", fitAll, { once: true });
  }
}

/* ============================= Vue Jour mobile =============================
   Bandeau de la semaine (points = cours) + cartes lisibles, pauses entre cours. */
function shortTitle(title) {
  const m = title.match(/^(SAE|R)\s?\d+(?:\.\d+)*/i);
  return m ? m[0].replace(/\s/g, "") : title.split(/\s+/).slice(0, 2).join(" ");
}
function fmtGap(min) { const h = Math.floor(min / 60), m = min % 60; return h ? `${h} h${m ? " " + pad(m) : ""}` : `${m} min`; }
function nextCourseAfter(d) {
  const key = dateKey(d);
  return events.filter(e => e.date > key).sort((a, b) => a.date.localeCompare(b.date) || (a.startH * 60 + a.startM) - (b.startH * 60 + b.startM))[0];
}
function renderMobileDay() {
  const el = $("dayView"); el.innerHTML = "";
  const view = document.createElement("div"); view.className = "m-day-view";
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const strip = document.createElement("div"); strip.className = "m-strip";
  const start = startOfWeek(refDate);
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i); const evs = eventsOnDate(d);
    if (i >= 5 && !evs.length && !sameDay(d, refDate)) continue;
    const b = document.createElement("button");
    b.className = "m-strip-day" + (sameDay(d, refDate) ? " selected" : "") + (sameDay(d, today) ? " today" : "");
    b.innerHTML = `<span class="m-dn">${DAY_NAMES_SHORT[d.getDay()]}</span><span class="m-dd">${d.getDate()}</span><span class="m-dots">${evs.slice(0, 4).map(e => `<i style="background:${e.color}"></i>`).join("")}</span>`;
    b.addEventListener("click", () => { refDate = d; render(); });
    strip.appendChild(b);
  }
  view.appendChild(strip);
  const list = document.createElement("div"); list.className = "m-list";
  list.tabIndex = 0; list.setAttribute("role", "region"); list.setAttribute("aria-label", "Cours du jour");
  const head = document.createElement("div"); head.className = "m-date";
  head.textContent = capitalize(refDate.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })) + (UCA_TOOLS.holidayName(refDate) ? " · " + UCA_TOOLS.holidayName(refDate) : "");
  list.appendChild(head);
  const evs = eventsOnDate(refDate);
  if (!evs.length) {
    const empty = document.createElement("div"); empty.className = "m-empty";
    empty.innerHTML = `<div class="big">${D.emptyHtml("day")}</div><div>${escapeHtml(T("noCourse"))}</div>`;
    const next = nextCourseAfter(refDate);
    if (next) {
      const btn = document.createElement("button"); btn.className = "m-next";
      const nd = new Date(next.year, next.month, next.day);
      btn.textContent = `Prochain cours : ${DAY_NAMES_SHORT[nd.getDay()]} ${nd.getDate()} ${monthShort(nd)} · ${pad(next.startH)}:${pad(next.startM)}`;
      btn.addEventListener("click", () => { refDate = nd; render(); });
      empty.appendChild(btn);
    }
    list.appendChild(empty);
  }
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const isToday = sameDay(refDate, today);
  evs.forEach((ev, i) => {
    const sm = ev.startH * 60 + ev.startM, em = ev.endH * 60 + ev.endM;
    if (i > 0) {
      const prevEnd = evs[i - 1].endH * 60 + evs[i - 1].endM;
      if (sm - prevEnd >= 30) { const gap = document.createElement("div"); gap.className = "m-gap"; gap.textContent = "Pause · " + fmtGap(sm - prevEnd); list.appendChild(gap); }
    }
    const state = (isToday && nowMin >= em) || refDate < today ? "past" : (isToday && nowMin >= sm ? "current" : "");
    const card = document.createElement("div"); card.dataset.key = eventKey(ev); card.className = "m-card" + (state ? " " + state : "") + (ev.cancelled ? " ev-cancelled" : changeOf(ev) ? " ev-changed" : "");
    card.style.setProperty("--evc", ev.color);
    card.style.flexShrink = "0";
    card.style.minHeight = "fit-content";
    const teacherHtml = `<div class="m-meta">${D.icon("user")}<span>${escapeHtml(ev.teacher || "Enseignant non précisé")}</span></div>`;
    const roomHtml = ev.room
      ? `<div class="m-meta">${D.icon("pin")}<button type="button" class="m-room-btn" title="Afficher la salle en grand" style="border:0;background:transparent;color:inherit;font:inherit;padding:0;text-align:left;text-decoration:underline dotted;cursor:pointer;">${escapeHtml(ev.room)}</button></div>`
      : `<div class="m-meta">${D.icon("pin")}<span>Salle à définir</span></div>`;
    card.innerHTML = `<div class="m-time"><b>${pad(ev.startH)}:${pad(ev.startM)}</b><span>${pad(ev.endH)}:${pad(ev.endM)}</span></div>
      <div class="m-body">${state === "current" ? `<span class="m-badge">${escapeHtml(T("current"))}</span>` : ""}<div class="m-title">${changeBadgeHtml(ev)}${courseTypeBadge(ev)}${escapeHtml(ev.title)}</div>
      ${teacherHtml}
      ${roomHtml}</div>
      ${notes[eventKey(ev)] ? D.noteBadge("day") : ""}`;
    const roomBtn = card.querySelector(".m-room-btn");
    if (roomBtn) roomBtn.addEventListener("click", (e) => { e.stopPropagation(); openRoomBig(ev); });
    card.addEventListener("click", () => openDetail(ev));
    list.appendChild(card);
    addCourseProgress(card, ev);
    addCurrentNoteButton(card, ev);
  });
  view.appendChild(list);
  el.appendChild(view);
  // Seule la bande des jours défile : scrollIntoView ferait aussi défiler la page du site qui contient la démo.
  const sel = strip.querySelector(".selected");
  if (sel) strip.scrollLeft += sel.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - sel.offsetWidth) / 2;
}
/* Glisser le doigt vers la gauche / la droite change de période (téléphone) : jour, 3 jours, 5 jours, 6 jours, semaine, mois.
   Un geste commencé dans une zone qui défile elle-même à l'horizontale n'est pas pris pour un changement de période. */
let touchStart = null;
function scrollsHorizontally(node, stop) {
  for (let n = node; n && n !== stop && n.nodeType === 1; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return true;
  }
  return false;
}
["dayView", "threeDayView", "fiveDayView", "sixDayView", "weekView", "monthView"].forEach((id) => {
  const view = $(id);
  if (!view) return;
  view.addEventListener("touchstart", (e) => {
    touchStart = e.touches.length === 1 && !scrollsHorizontally(e.target, view)
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  view.addEventListener("touchend", (e) => {
    if (!touchStart || !isMobileUI()) return;
    const dx = e.changedTouches[0].clientX - touchStart.x, dy = e.changedTouches[0].clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) navigate(dx < 0 ? 1 : -1);
  }, { passive: true });
  view.addEventListener("touchcancel", () => { touchStart = null; }, { passive: true });
});

function renderDayList() {
  const el = $("dayView"); el.innerHTML = "";
  const list = document.createElement("div"); list.className = "day-list";
  const evs = eventsOnDate(refDate);
  if (evs.length === 0) {
    list.innerHTML = `<div class="empty-state"><div class="big">${D.emptyHtml("day")}</div><div>${escapeHtml(T("noCourse"))}</div></div>`;
  } else {
    evs.forEach(ev => {
      const card = document.createElement("div"); card.className = "day-card"; card.style.position = "relative";
      const badge = notes[eventKey(ev)] ? D.noteBadge("day") : "";
      card.innerHTML = `<div class="stripe" style="background:${ev.color}"></div><div class="content">${badge}<div class="time">${pad(ev.startH)}:${pad(ev.startM)} <small>${escapeHtml(T("timeSep"))} ${pad(ev.endH)}:${pad(ev.endM)}</small></div><div class="title">${changeBadgeHtml(ev)}${courseTypeBadge(ev)}${escapeHtml(ev.title)}</div><div class="meta">${metaHtml(ev, "span")}</div></div>`;
      card.addEventListener("click", () => openDetail(ev));
      list.appendChild(card);
      addCourseProgress(card, ev);
      addCurrentNoteButton(card, ev);
    });
  }
  el.appendChild(list);
}

function render() {
  ensureCourseKindStyle();
  if (!availableViews().includes(currentView)) currentView = availableViews().includes("week") ? "week" : availableViews()[0];
  updateHeader();
  const week = () => Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(refDate), i))
    .filter((d, i) => !settings.hideWeekend || i < 5 || eventsOnDate(d).length > 0);
  if (currentView === "month") renderMonth();
  else if (currentView === "week") renderTimeGrid("weekView", week());
  else if (currentView === "3day") renderTimeGrid("threeDayView", Array.from({ length: 3 }, (_, i) => addDays(refDate, i)));
  else if (currentView === "5day") renderTimeGrid("fiveDayView", getFiveDayDays());
  else if (currentView === "6day") renderTimeGrid("sixDayView", getSixDayDays());
  else if (currentView === "list") { if (isMobileUI()) renderMobileDay(); else renderDayList(); }
  else if (currentView === "day") renderTimeGrid("dayView", [new Date(refDate)]);
  const target = VIEW_CONTAINERS[currentView];
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === target));
  renderExamArrows();
  showClassMissing();
}
/* Vue « classe » choisie mais rien de récupéré : l'agenda garde ton emploi du temps personnel, bien visible. Une petite barre
   en bas (jamais au milieu de l'écran) le signale, avec un bouton pour lancer la récupération ; la croix la ferme. */
let classMissingDismissed = false;
function showClassMissing() {
  let box = $("classMissing");
  if (!UCA_TOOLS.isClassMode() || classEvents.length) { if (box) box.remove(); classMissingDismissed = false; return; }
  if (box || classMissingDismissed) return;
  box = document.createElement("div"); box.id = "classMissing"; box.setAttribute("role", "status");
  box.style.cssText = "position:fixed;left:50%;bottom:calc(76px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:20;display:flex;align-items:center;gap:10px;max-width:min(94vw,520px);padding:8px 8px 8px 14px;border-radius:12px;background:rgba(40,40,44,.96);color:#fff;border:1px solid rgba(255,255,255,.18);box-shadow:0 6px 20px rgba(0,0,0,.35);font:600 13px/1.3 system-ui,sans-serif;";
  const text = document.createElement("span"); text.textContent = "Classe non chargée : ton emploi du temps personnel reste affiché.";
  const go = document.createElement("button"); go.type = "button"; go.textContent = "Récupérer";
  go.style.cssText = "flex:none;padding:6px 12px;border:0;border-radius:8px;background:#26a69a;color:#fff;font:700 13px system-ui,sans-serif;cursor:pointer";
  go.addEventListener("click", () => { box.remove(); connectClass(); });
  const x = document.createElement("button"); x.type = "button"; x.textContent = "✕"; x.setAttribute("aria-label", "Fermer");
  x.style.cssText = "flex:none;width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer";
  x.addEventListener("click", () => { classMissingDismissed = true; box.remove(); });
  box.append(text, go, x); document.body.appendChild(box);
}
/* Mode « Période d'examens » : affiche une flèche par examen visible (en éventail sur la vue Mois). */
function clearExamArrows() { document.querySelectorAll(".exam-arrow").forEach((n) => n.remove()); }
function toggleExamPeriod() {
  examArrowsMode = !examArrowsMode;
  if (examArrowsMode) {
    const up = upcomingExams();
    if (up.length) refDate = new Date(up[0].year, up[0].month, up[0].day);
  }
  render();
  if ($("tasksPanel") && $("tasksPanel").classList.contains("open")) { ag.TOOL_PANELS.tasksPanel.build($("tasksPanel")); }
  if ($("notesPanel") && $("notesPanel").classList.contains("open")) renderNotesPanel();
}
function renderExamArrows() {
  clearExamArrows();
  if (!examArrowsMode) return;
  const active = document.querySelector(".view.active");
  if (!active) return;
  const exams = events.filter((ev) => !ev.cancelled && UCA_TOOLS.typeOf(ev.title) === "Examen");
  if (!exams.length) return;
  if (currentView === "month") {
    const byDate = new Map();
    exams.forEach((ev) => {
      if (!byDate.has(ev.date)) byDate.set(ev.date, []);
      byDate.get(ev.date).push(ev);
    });
    byDate.forEach((list, dk) => {
      const cell = active.querySelector(`.month-cell[data-date="${dk}"]`);
      if (!cell) return;
      const r = cell.getBoundingClientRect();
      if (!r.width || !r.height) return;
      list.forEach((ev, idx) => {
        const arr = document.createElement("div");
        arr.className = "exam-arrow";
        arr.textContent = "⬇";
        arr.title = ev.title;
        arr.setAttribute("aria-label", `Examen : ${ev.title}`);
        const side = idx === 0 ? 0 : (idx % 2 === 1 ? -1 : 1) * Math.ceil(idx / 2);
        const angle = side * 24;
        const dx = side * 12;
        arr.style.cssText = `position:fixed;z-index:390;pointer-events:none;font-size:22px;line-height:1;font-weight:900;color:var(--accent,#d93025);text-shadow:0 1px 3px rgba(0,0,0,.45);transform-origin:bottom center;transform:rotate(${angle}deg);left:${Math.round(r.left + r.width / 2 - 11 + dx)}px;top:${Math.max(4, Math.round(r.top - 12))}px;`;
        document.body.appendChild(arr);
      });
    });
    return;
  }
  const seenKeys = new Set();
  exams.forEach((ev) => {
    const key = eventKey(ev);
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const card = [...active.querySelectorAll("[data-key]")].find((n) => n.dataset.key === key);
    if (!card) return;
    const r = card.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const arr = document.createElement("div");
    arr.className = "exam-arrow";
    arr.textContent = "⬇";
    arr.title = ev.title;
    arr.setAttribute("aria-label", `Examen : ${ev.title}`);
    arr.style.cssText = `position:fixed;z-index:390;pointer-events:none;font-size:24px;line-height:1;font-weight:900;color:var(--accent,#d93025);text-shadow:0 1px 3px rgba(0,0,0,.45);left:${Math.max(4, Math.min(window.innerWidth - 32, Math.round(r.left + r.width / 2 - 12)))}px;top:${Math.max(4, Math.round(r.top - 26))}px;`;
    document.body.appendChild(arr);
  });
}

/* ============================= Menu mobile (hamburger) ============================= */
function closeMobileMenu() { $("mobileMenu").classList.remove("open"); }
/* Importer le lien de partage d'un ami (ou le sien) : emploi du temps passé et à venir, notes, notes personnelles. */
function openImportLinkModal() {
  let ov = document.getElementById("importLinkOverlay");
  if (ov) ov.remove();
  ov = document.createElement("div"); ov.id = "importLinkOverlay"; ov.className = "modal-overlay open";
  ov.innerHTML = `<div class="modal grade-modal-box" role="dialog" aria-modal="true" aria-labelledby="ilTitle">
    <div class="modal-head"><h3 id="ilTitle">Importer un lien de partage</h3><button class="close-x" id="ilClose" aria-label="Fermer">✕</button></div>
    <div class="modal-body" style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
      <label>Lien reçu<input id="ilLink" type="text" inputmode="url" autocomplete="off" placeholder="https://kiricoucou.github.io/uca-extension/#e=…" style="width:100%;box-sizing:border-box;padding:8px;margin-top:3px;font:inherit;"></label>
      <label>Code de partage<input id="ilCode" type="text" autocomplete="off" autocapitalize="characters" maxlength="12" placeholder="ABC23DEF45" style="width:100%;box-sizing:border-box;padding:8px;margin-top:3px;font:inherit;letter-spacing:.12em;text-transform:uppercase;"></label>
      <div style="opacity:.8;font-size:12px;">Remplace les données de cet appareil (emploi du temps passé et à venir, notes, notes personnelles) par celles du lien.</div>
      <div id="ilMsg" role="status" style="min-height:1.3em;font-weight:700;"></div>
      <button id="ilGo" type="button" style="font:inherit;font-weight:800;padding:10px;border-radius:10px;cursor:pointer;">Importer</button>
    </div></div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove(), msg = (t, bad) => { const m = ov.querySelector("#ilMsg"); m.textContent = t; m.style.color = bad ? "var(--danger,#d93025)" : ""; };
  ov.querySelector("#ilClose").onclick = close;
  ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
  ov.querySelector("#ilGo").onclick = async () => {
    const raw = ov.querySelector("#ilLink").value.trim(), code = ov.querySelector("#ilCode").value;
    const i = raw.indexOf("#"); if (i < 0) { msg("Colle le lien complet (il contient « #e= »).", true); return; }
    try {
      msg("Déchiffrement…");
      const snap = await UCA_TRANSFER.fromLinkHash(raw.slice(i), code);
      const res = await UCA_TRANSFER.applyImport(snap);
      msg(`Importé : ${res.events} cours. Rechargement…`);
      setTimeout(() => location.reload(), 700);
    } catch (e) { msg(e && e.message ? e.message : "Import impossible.", true); }
  };
  ov.querySelector("#ilLink").focus();
}
function menuButton(cls, html, onClick) {
  const b = document.createElement("button"); b.className = cls; b.innerHTML = html;
  b.onclick = () => { closeMobileMenu(); onClick(); };
  return b;
}
function buildMobileMenu() {
  const m = $("mobileMenu"); m.innerHTML = "";

  const head = document.createElement("div");
  head.className = "mobile-menu-header";
  let curDesign = "Design Actuel";
  try {
    const p = location.pathname;
    const names = { anime: "Animé", studio: "Studio", professionnel: "Professionnel", lumen: "Lumen", carnet: "Carnet", quai: "Quai" };
    const folder = (p.match(/designs\/([a-z]+)\//) || [])[1];
    if (names[folder]) curDesign = "Design " + names[folder];
  } catch(e) {}
  head.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;padding:12px 14px 10px;border-bottom:1px solid var(--border);background:var(--accent-tint, rgba(0,191,165,0.08));">
      <span style="font-size:20px;">🎓</span>
      <div>
        <div style="font-size:13.5px;font-weight:800;color:var(--text);">My UCA — Emploi du temps</div>
        <div style="font-size:11px;color:var(--accent, #00bfa5);font-weight:700;">${curDesign}</div>
      </div>
    </div>
  `;
  m.appendChild(head);

  const viewIcons = {
    list: "📋",
    day: "☀️",
    "3day": "📆",
    "5day": "🗓️",
    "6day": "🗓️",
    week: "📅",
    month: "🗓️"
  };

  // Certains designs mettent déjà un emoji dans le libellé : on n'en ajoute un que s'il n'y en a pas (jamais deux).
  const withIcon = (icon, label) => (/^\p{Extended_Pictographic}/u.test(label) ? label : `${icon} ${label}`);
  availableViews().forEach(v => {
    const icon = viewIcons[v] || "📅";
    m.appendChild(menuButton("mi" + (v === currentView ? " active" : ""), escapeHtml(withIcon(icon, T("view_" + v))), () => switchView(v)));
  });
  m.appendChild(menuButton("mi", escapeHtml(withIcon("📍", T("today"))), () => { refDate = todayDate(); render(); }));
  m.appendChild(Object.assign(document.createElement("div"), { className: "msep" }));
  const ueV = UCA_GRADES.ueValidation(releveNotes);
  m.appendChild(menuButton("mi", "🎓 Notes & Moyennes" + (ueV.total ? ` — ${ueV.ok} ✓ · ${ueV.ko} ✗` : ""), () => openToolPanel("notesPanel", true)));
  m.appendChild(menuButton("mi", "📊 " + escapeHtml(absences ? `Absences : ${plural(absences.declarees, "déclarée")}, ${plural(absences.nonJustifiees, "non justifiée")}` : "Absences"), () => openToolPanel("absencesPanel", true)));
  ((absences && absences.declarations) || []).slice(0, 3).forEach(d => { const n = declarationNode(d); n.classList.add("m-decl"); m.appendChild(n); });
  { const nb = UCA_ACTIVITY.unread(activity, activitySeenAt).length; m.appendChild(menuButton("mi", "🔔 Activité" + (nb ? ` (${nb})` : ""), () => openToolPanel("bellPanel", true))); }
  m.appendChild(menuButton("mi", "📝 Devoirs et examens" + (UCA_TASKS.openCount(tasks) ? ` (${UCA_TASKS.openCount(tasks)})` : ""), () => openToolPanel("tasksPanel", true)));
  m.appendChild(menuButton("mi", "🔍 Rechercher partout", () => window.UCA_SEARCH.open()));
  m.appendChild(menuButton("mi", "📓 Mon cahier de cours", () => UCA_EXTRAS.openNotebook()));
  m.appendChild(menuButton("mi", "🔗 Liens utiles (accueil, aide…)", () => openToolPanel("linksPanel", true)));
  m.appendChild(Object.assign(document.createElement("div"), { className: "msep" }));
  m.appendChild(menuButton("mi", "🌐 Moodle UCA", () => window.open(MOODLE_URL, "_blank", "noopener")));
  m.appendChild(menuButton("mi", "✉️ Messagerie Zimbra", () => window.open(MAIL_URL, "_blank", "noopener")));
  // Extension : la page Transports est incluse et interroge T2C directement. App web : la même page du site. APK : écran natif.
  if (!window.AndroidUCA) m.appendChild(menuButton("mi", "🚌 Transports (bus et tram)", () => { if (window.UCA_APP) location.href = "../../transport.html"; else window.open(chrome.runtime.getURL("transport.html"), "_blank"); }));
  m.appendChild(Object.assign(document.createElement("div"), { className: "msep" }));
  if ($("filterPanel")) m.appendChild(menuButton("mi", "🔍 Filtres" + (UCA_TOOLS.activeCount() ? ` (${UCA_TOOLS.activeCount()})` : ""), () => openToolPanel("filterPanel", true)));
  if ($("exportPanel")) m.appendChild(menuButton("mi", "📤 Exporter (.ics)", () => openToolPanel("exportPanel", true)));
  if (!window.UCA_APP || window.AndroidUCA) m.appendChild(menuButton("mi", "📥 Importer un lien de partage", () => openImportLinkModal()));
  m.appendChild(menuButton("mi", "👥 Sessions & Amis (Changer…)", () => openToolPanel("sessionSwitcherPanel", true)));
  if (!window.AndroidUCA) m.appendChild(menuButton("mi", "⚙️ Paramètres", () => UCA_CORE.openSettings()));
  if (!window.UCA_APP) m.appendChild(menuButton("mi", "🚦 Statut des sites (Odin, CAS…)", () => UCA_CORE.openSettings("#statusSection")));
  if (window.UCA_APP && !window.AndroidUCA && !(matchMedia("(display-mode: standalone)").matches || navigator.standalone === true)) {
    m.appendChild(menuButton("mi", D.icon("phone") + "Installer l'app sur l'écran d'accueil", () => { location.href = chrome.runtime.getURL("app/install.html?force=1"); }));
  }
  m.appendChild(menuButton("mi", "🎨 Changer de design", () => { location.href = chrome.runtime.getURL("choose.html?change=1&tab=1"); }));
  m.appendChild(Object.assign(document.createElement("div"), { className: "msep" }));
  if (window.UCA_APP && !window.UCA_APP.demo && !window.UCA_APP.simulation && !window.AndroidUCA) m.appendChild(menuButton("mi", "📥 Importer mes données", () => { location.href = chrome.runtime.getURL("app/import.html"); }));
  if (window.AndroidUCA && sessionIsExpired) m.appendChild(menuButton("mi", "🔑 Se connecter (session expirée)", () => window.AndroidUCA.requestSync("login")));
  if (!(window.UCA_APP && window.UCA_APP.simulation)) m.appendChild(menuButton("mi msync primary", window.UCA_APP && !window.UCA_APP.extensionReady ? "🔄 Synchroniser" : "🔄 Synchroniser Odin", triggerSync));
  const r = $("menuBtn").getBoundingClientRect();
  m.style.top = (r.bottom + 6) + "px"; m.style.left = r.left + "px";
}
$("menuBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  clearCalArrow(); // la flèche du cours désigné disparaît toujours à l'appui sur le menu, délai ou pas
  const m = $("mobileMenu");
  if (m.classList.contains("open")) { closeMobileMenu(); return; }
  buildMobileMenu(); m.classList.add("open");
});
document.addEventListener("click", (e) => { if (!e.target.closest("#mobileMenu") && !e.target.closest("#menuBtn")) closeMobileMenu(); });
window.addEventListener("resize", () => { closeMobileMenu(); render(); });
// La barre peut changer de hauteur sans redimensionner la fenêtre (police chargée après
// coup, passage à la ligne) : la grille se recalcule pour que la journée tienne toujours.
let lastMainHeight = 0;
new ResizeObserver(() => {
  requestAnimationFrame(() => {
    const mainEl = document.querySelector("main");
    if (!mainEl) return;
    const h = mainEl.clientHeight;
    if (Math.abs(h - lastMainHeight) > 1) { lastMainHeight = h; render(); }
  });
}).observe(document.querySelector("main"));

/* ============================= Session expirée ============================= */
function renderSessionState(expired) {
  sessionIsExpired = !!expired;
  $("sessionWarn").classList.toggle("hidden", !expired);
  // Dans l'app Android, le bandeau rouge natif (en bas à gauche) joue le même rôle que ce bouton.
  $("sessionBubble").classList.remove("show");
  renderSessionFab(!!expired && !window.AndroidUCA && !window.UCA_APP);
}
/* Bouton fixe, en bas à gauche, rouge et clignotant : un clic ouvre la connexion officielle (CAS). */
function renderSessionFab(show) {
  let b = document.getElementById("ucaSessionFab");
  if (!show) { if (b) b.remove(); return; }
  if (b) return;
  if (!document.getElementById("ucaSessionFabCss")) {
    const st = document.createElement("style"); st.id = "ucaSessionFabCss";
    st.textContent = `#ucaSessionFab{position:fixed;left:14px;bottom:16px;z-index:2147483000;display:flex;align-items:center;gap:9px;max-width:calc(100vw - 28px);padding:10px 16px 10px 12px;border:2px solid #fff;border-radius:999px;background:#d93025;color:#fff;font:700 13.5px/1.25 system-ui,sans-serif;cursor:pointer;box-shadow:0 6px 20px rgba(217,48,37,.55);animation:ucaFabBlink 1.2s ease-in-out infinite;}
#ucaSessionFab:hover{background:#b3261e}#ucaSessionFab:focus-visible{outline:3px solid #ffd23f;outline-offset:2px}#ucaSessionFab[disabled]{animation:none;opacity:.8;cursor:wait}
#ucaSessionFab svg{flex:0 0 auto;width:26px;height:26px;transform-origin:50% 20%;animation:ucaFabKey 1.2s ease-in-out infinite}
@keyframes ucaFabBlink{0%,100%{opacity:1;box-shadow:0 6px 20px rgba(217,48,37,.55),0 0 0 0 rgba(217,48,37,.7)}50%{opacity:.72;box-shadow:0 6px 20px rgba(217,48,37,.55),0 0 0 10px rgba(217,48,37,0)}}
@keyframes ucaFabKey{0%,100%{transform:rotate(0)}25%{transform:rotate(-14deg)}75%{transform:rotate(14deg)}}
@media (prefers-reduced-motion:reduce){#ucaSessionFab,#ucaSessionFab svg{animation:none}}`;
    document.head.appendChild(st);
  }
  b = document.createElement("button"); b.type = "button"; b.id = "ucaSessionFab";
  b.setAttribute("aria-label", "Session expirée. Veuillez vous reconnecter.");
  b.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="6" y="14" width="20" height="14" rx="3" fill="#fff"/><path d="M10 14v-4a6 6 0 0 1 12 0v4" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="20" r="2.4" fill="#d93025"/><rect x="15" y="21" width="2" height="4" rx="1" fill="#d93025"/></svg><span>Session expirée.<br>Veuillez vous reconnecter</span>';
  b.addEventListener("click", () => {
    const label = b.querySelector("span"), idle = "Session expirée.<br>Veuillez vous reconnecter";
    let back = null;
    const reset = (ms) => { clearTimeout(back); back = setTimeout(() => { b.disabled = false; label.innerHTML = idle; chrome.runtime.onMessage.removeListener(onMsg); }, ms); };
    // Ce que fait vraiment l'extension (fenêtre de connexion ouverte, refus, synchronisation déjà en cours…) : plus de blocage muet.
    function onMsg(m) {
      if (!m) return;
      if (m.type === "UCA_SYNC_PROGRESS") {
        const t = T("stage_" + m.stage);
        label.textContent = m.stage === "login-waiting" ? "Connecte-toi dans la fenêtre ouverte…" : (t || "Connexion en cours…");
        reset(15 * 60 * 1000);
      } else if (m.type === "UCA_SYNC_RESULT") {
        if (m.ok) { clearTimeout(back); chrome.runtime.onMessage.removeListener(onMsg); return; }
        label.textContent = m.cancelled ? "Connexion annulée. Réessaie." : String(m.error || "La connexion a échoué.").slice(0, 140);
        b.disabled = false; reset(m.cancelled ? 4000 : 9000);
      }
    }
    chrome.runtime.onMessage.addListener(onMsg);
    b.disabled = true; label.textContent = "Ouverture de la connexion…";
    chrome.runtime.sendMessage({ type: "UCA_SYNC_REQUEST", mode: "login" });
    reset(20000);
  });
  document.body.appendChild(b);
}

/* ============================= Sync & chargement ============================= */
let syncInfoArgs = [null, null];
const STALE_HOURS = 24;
/* Des données de plus de 24 h ne reflètent plus l'emploi du temps : rappel en rouge dans la ligne d'info.
   App : lien direct vers l'import (elle ne se synchronise pas seule). Extension : bouton « Resynchroniser »
   (même chemin que le bouton Synchroniser). Recalculé toutes les 10 min. */
function renderStaleReminder(iso, importedAt) {
  const appImport = window.UCA_APP && !window.AndroidUCA; // l'app Android se synchronise seule, comme l'extension
  const info = $("syncInfo"), old = info.querySelector("#staleInfo"); if (old) old.remove();
  const since = appImport ? (iso || importedAt) : iso;
  if (!since) return;   // jamais synchronisé (session neuve) : pas de « vieilles de 20 000 jours »
  const t = new Date(since).getTime();
  if ((appImport && !importedAt) || Number.isNaN(t)) return;
  const hours = (Date.now() - t) / 3600000;
  if (hours < STALE_HOURS) return;
  const span = document.createElement("span"); span.id = "staleInfo"; span.setAttribute("role", "status");
  span.style.cssText = "margin-left:12px;font-weight:600;color:var(--danger, #b3261e);";
  const days = Math.floor(hours / 24);
  span.append(document.createTextNode(days >= 2 ? `Données vieilles de ${days} jours. ` : appImport ? "Données de plus de 24 h. " : `Données vieilles de ${Math.floor(hours)} h. `));
  let a;
  if (appImport) { a = document.createElement("a"); a.href = chrome.runtime.getURL("app/import.html"); a.textContent = "Refaire un transfert"; }
  else {
    a = document.createElement("button"); a.type = "button"; a.id = "staleSyncBtn"; a.textContent = "Resynchroniser";
    a.addEventListener("click", () => { if (!syncBtn.disabled) triggerSync(); });
  }
  a.style.cssText = "color:inherit;text-decoration:underline;background:none;border:none;font:inherit;font-weight:600;cursor:pointer;padding:0 2px;";
  span.appendChild(a);
  info.appendChild(span);
}
setInterval(() => { renderSyncInfo(...syncInfoArgs); renderNextInfo(); }, 10 * 60 * 1000);
let lastBackupAt = 0, backupEpoch = 0;
const BACKUP_REMINDER_MS = 30 * 86400000;
function renderBackupReminder() {
  const info = $("syncInfo"); if (!info) return;
  const old = info.querySelector("#backupReminder"); if (old) old.remove();
  if (!events.length && !(releveNotes && releveNotes.ue && releveNotes.ue.length)) return;
  const ref = lastBackupAt || backupEpoch;
  if (!ref || Date.now() - ref < BACKUP_REMINDER_MS) return;
  const span = document.createElement("span"); span.id = "backupReminder"; span.setAttribute("role", "status");
  span.style.cssText = "margin-left:12px;font-weight:600;color:var(--warn, #8a5200);";
  span.append(document.createTextNode("Aucune sauvegarde depuis 30 jours. "));
  const b = document.createElement("button"); b.type = "button"; b.id = "backupNowBtn"; b.textContent = "Sauvegarder";
  b.style.cssText = "color:inherit;text-decoration:underline;background:none;border:none;font:inherit;font-weight:700;cursor:pointer;padding:0 2px;";
  b.addEventListener("click", async () => {
    if (!window.UCA_TRANSFER) return;
    try {
      const snap = await UCA_TRANSFER.snapshot();
      UCA_TRANSFER.exportFile(snap);
      lastBackupAt = Date.now();
      renderBackupReminder();
    } catch (_) { /* rien */ }
  });
  span.appendChild(b);
  info.appendChild(span);
}
function renderSyncInfo(iso, importedAt) {
  syncInfoArgs = [iso, importedAt];
  const fmt = (d) => UCA_when(d);
  if (window.UCA_APP && !window.UCA_APP.demo && !window.AndroidUCA) {
    $("syncInfo").textContent = importedAt ? `Données de l'ordinateur du ${fmt(iso || importedAt)} — refais un transfert après une synchro` : "Aucune donnée : importe-les depuis l'extension";
    renderStaleReminder(iso, importedAt);
    renderBackupReminder();
    return;
  }
  $("syncInfo").textContent = iso ? "Dernière synchro : " + UCA_when(iso) : "Jamais synchronisé";
  if (scrapeIssues.edt && scrapeIssues.edt.issue === "maintenance") {
    const m = document.createElement("span"); m.id = "maintenanceInfo"; m.setAttribute("role", "status");
    m.style.cssText = "margin-left:12px;font-weight:600;color:var(--danger, #b3261e);";
    m.textContent = "Odin est en maintenance : ancien emploi du temps conservé.";
    $("syncInfo").appendChild(m);
  }
  renderStaleReminder(iso, null);
  renderBackupReminder();
}
/* Prochain cours (ou cours en cours) dans la ligne d'info, mis à jour chaque 30 s. */
function renderNextInfo() {
  const info = $("syncInfo"); if (!info) return;
  const old = info.querySelector("#nextInfo"); if (old) old.remove();
  const oldGap = info.querySelector("#gapInfo"); if (oldGap) oldGap.remove();
  updatePinnedNext();
  paintCourseProgress();
  const gapText = UCA_TOOLS.nextGapText(UCA_TOOLS.nextGap(events));
  const text = UCA_TOOLS.nextCourseText(UCA_TOOLS.nextCourse(events));
  if (!text) return;
  const span = document.createElement("span"); span.id = "nextInfo"; span.textContent = text;
  span.style.cssText = "margin-left:14px;font-weight:600;";
  info.appendChild(span);
  if (!gapText) return;
  const gap = document.createElement("span"); gap.id = "gapInfo"; gap.textContent = gapText;
  gap.style.cssText = "margin-left:14px;font-weight:600;";
  info.appendChild(gap);
}
/* Barre de progression sous le cours en cours, en liste et sur téléphone (la grille a déjà sa ligne « maintenant »). */
function addCourseProgress(card, ev) {
  const at = (h, m) => new Date(ev.year, ev.month, ev.day, h, m).getTime(), start = at(ev.startH, ev.startM), end = at(ev.endH, ev.endM), now = Date.now();
  if (ev.cancelled || !(now >= start && now < end)) return;
  if (getComputedStyle(card).position === "static" && !card.style.position) card.style.position = "relative";
  const bar = document.createElement("div"); bar.className = "course-progress"; bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-label", "Avancement du cours");
  bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", "100"); bar.dataset.start = start; bar.dataset.end = end;
  bar.style.cssText = "position:absolute;left:12px;right:12px;bottom:4px;height:4px;border-radius:4px;overflow:hidden;background:rgba(127,127,127,.3);pointer-events:none;";
  const fill = document.createElement("div"); fill.style.cssText = "height:100%;border-radius:4px;background:var(--accent,#1d4ed8);"; bar.appendChild(fill); card.appendChild(bar);
  paintCourseProgress(bar);
}
/* Bouton « 📝 » sur le cours en cours : accès rapide à la note de séance et au cahier de la matière. */
function addCurrentNoteButton(card, ev) {
  const at = (h, m) => new Date(ev.year, ev.month, ev.day, h, m).getTime(), start = at(ev.startH, ev.startM), end = at(ev.endH, ev.endM), now = Date.now();
  if (ev.cancelled || !(now >= start && now < end)) return;
  if (getComputedStyle(card).position === "static" && !card.style.position) card.style.position = "relative";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ev-now-note";
  btn.textContent = "📝";
  btn.title = "Note de la séance et cahier de la matière";
  btn.setAttribute("aria-label", "Note de la séance et cahier de la matière");
  btn.style.cssText = "position:absolute;top:4px;right:4px;z-index:4;min-width:26px;height:24px;padding:0 5px;border-radius:7px;border:1px solid rgba(15,23,42,.25);background:rgba(255,255,255,.92);color:#0f172a;font-size:13px;line-height:1;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.18);";
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    openDetail(ev);
    setTimeout(() => { const a = $("noteArea"); if (a) { a.focus(); a.scrollIntoView({ block: "nearest" }); } }, 40);
  });
  card.appendChild(btn);
}
function paintCourseProgress(one) {
  (one ? [one] : document.querySelectorAll(".course-progress")).forEach((bar) => {
    const p = Math.max(0, Math.min(100, Math.round(((Date.now() - bar.dataset.start) / (bar.dataset.end - bar.dataset.start)) * 100)));
    bar.setAttribute("aria-valuenow", String(p)); bar.title = "Cours fait à " + p + " %"; bar.firstChild.style.width = p + "%";
  });
}
setInterval(renderNextInfo, 30000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") renderNextInfo(); });
/* App : notification « prochain cours » épinglée (réglage pinNext). L'app n'a pas de serveur de push (rien ne part
   de l'appareil) : le texte se met à jour à chaque ouverture, retour au premier plan et minute tant que l'app vit.
   Ce n'est donc pas un widget : il reste ce qu'il affichait à la dernière mise à jour. */
async function updatePinnedNext() {
  if (!window.UCA_APP || !("Notification" in window) || !navigator.serviceWorker) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const old = await reg.getNotifications({ tag: "uca-next" });
    if (!settings.pinNext || Notification.permission !== "granted") { old.forEach((n) => n.close()); return; }
    const text = UCA_TOOLS.nextCourseText(UCA_TOOLS.nextCourse(events));
    if (!text) { old.forEach((n) => n.close()); return; }
    if (old.length && old[0].body === text) return;
    await reg.showNotification("Prochain cours", { body: text, tag: "uca-next", renotify: false, silent: true, requireInteraction: true,
      icon: chrome.runtime.getURL("app/icons/icon-192.png") });
  } catch (e) { /* notification indisponible : sans conséquence */ }
}
function loadFromStorage() {
  chrome.storage.local.get(["uca_events", "uca_class_events", "uca_class_diff", "uca_my_groups", "uca_last_sync", "uca_notes", "uca_grade_notes", "uca_absences", "uca_absence_track", "uca_releve_notes", "uca_session_expired", "uca_notes_seen", "uca_settings", "uca_edt_changes", "uca_app_imported_at", "uca_scrape_issues", "uca_notes_history", "uca_subject_colors", "uca_tasks", "uca_activity", "uca_activity_seen", "uca_scales", "uca_moodle", "uca_moodle_progress", "uca_moodle_report", "uca_last_backup", "uca_backup_epoch"], (data) => {
    lastBackupAt = Number(data.uca_last_backup) || 0;
    backupEpoch = Number(data.uca_backup_epoch) || 0;
    if (!lastBackupAt && !backupEpoch) {
      backupEpoch = Date.now();
      chrome.storage.local.set({ uca_backup_epoch: backupEpoch });
    }
    // Hors Android natif (qui a sa propre synchro CAS en arrière-plan) : sans données, écran d'import.
    if (window.UCA_APP && !window.AndroidUCA && !(data.uca_events || []).length && !sessionStorage.getItem("uca_import_skip")) {
      location.href = chrome.runtime.getURL("app/import.html");
      return;
    }
    settings = Object.assign({}, UCA_SETTINGS_DEFAULTS, data.uca_settings);
    subjectColors = data.uca_subject_colors || {};
    tasks = UCA_TASKS.sanitize(data.uca_tasks);
    activity = UCA_ACTIVITY.sanitize(data.uca_activity); activitySeenAt = Number(data.uca_activity_seen) || 0; renderBellButton();
    personalEvents = (data.uca_events || []).map(ev => ({ ...ev, color: colorOf(ev.title) }));
    classEvents = (data.uca_class_events || []).map(ev => ({ ...ev, color: colorOf(ev.title) }));
    classDiff = data.uca_class_diff || null;
    classGroups = data.uca_my_groups || [];
    applyScope();
    notes = data.uca_notes || {};
    gradeNotes = data.uca_grade_notes || {};
    absences = data.uca_absences || null;
    absenceTrack = data.uca_absence_track || null;
    scrapeIssues = data.uca_scrape_issues || {};
    notesHistory = data.uca_notes_history || [];
    subjectColors = data.uca_subject_colors || {};
    moodleStore = data.uca_moodle || null; moodleProgressState = data.uca_moodle_progress || null; moodleReport = data.uca_moodle_report || null;
    setReleve(data.uca_releve_notes, data.uca_scales || {});
    notesSeen = data.uca_notes_seen || {};
    setEdtChanges(data.uca_edt_changes);
    if (!autoViewApplied) {
      autoViewApplied = true;
      const params = new URLSearchParams(location.search);
      if (params.get("view") && availableViews().includes(params.get("view"))) { settings = Object.assign({}, settings, { startView: params.get("view") }); }
      const open = params.get("open");
      // Notification touchée : le panneau visé, puis une flèche sur chaque élément annoncé (même session expirée).
      // Le verrou par code s'applique aussi ici : un lien ne doit pas ouvrir une rubrique protégée sans le code.
      if (open) setTimeout(() => withLock(open, () => {
        if (open !== "agenda") openToolPanel(open + "Panel", isMobileUI());
        if (params.get("focus") !== null) setTimeout(() => {
          let keys = [];
          try { keys = JSON.parse(params.get("focus")); } catch (_) { keys = []; }
          keys = (Array.isArray(keys) ? keys : []).filter((k) => typeof k === "string").slice(0, 50);
          if (open === "agenda") focusCourses(keys);
          else if (open === "absences") focusAbsences();
          else if (open === "notes" && keys[0] === "moodle") focusNodes(".np-moodle-card");
          else if (open === "notes" && ag.setFocusGrades) ag.setFocusGrades(keys);
          else if (open === "tasks") focusNodes(keys.map((k) => '#tasksPanel [data-task-id="' + CSS.escape(k) + '"]').join(",") || "#tasksPanel [data-task-id]");
        }, 150);
      }), 300);
      // Lien d'une notification Moodle : la carte de la note à confirmer est mise en évidence (matière puis coefficient).
      if (params.get("moodle")) setTimeout(() => {
        const card = Array.from(document.querySelectorAll(".np-moodle-card")).find((c) => c.dataset.moodleId === params.get("moodle"));
        if (!card) return;
        card.scrollIntoView({ block: "center" }); card.style.outline = "3px solid currentColor"; card.style.outlineOffset = "2px";
        const s = card.querySelector(".mdl-pick"); if (s) s.focus();
      }, 700);
      if (location.hash === "#phone" && !window.UCA_APP) setTimeout(openPhoneModal, 300);
      if (settings.startView !== "auto" && availableViews().includes(settings.startView)) currentView = settings.startView;
      else if (isMobileUI()) currentView = "list";
      else if (eventsOnDate(refDate).length === 0 && availableViews().includes("5day")) currentView = "5day";
      // Ouverture en 5 ou 6 jours un week-end : la semaine suivante, pas celle qui vient de finir.
      if (currentView === "5day" || currentView === "6day") refDate = todayDate(currentView);
    }
    renderSyncInfo(data.uca_last_sync, data.uca_app_imported_at);
    renderNextInfo();
    renderSessionState(!!data.uca_session_expired);
    renderAbsencesPanel();
    renderNotesPanel();
    renderTasksButton();
    render();
  });
}
function eventColorKey(title) { return title.replace(/\b(CM|TD|TDA|TP|TPA)\b/gi, "").trim() || title; }
function colorOf(title) {
  const key = eventColorKey(title), slot = subjectColors[key];
  return Number.isInteger(slot) ? D.swatch(slot) : D.eventColor(key);
}

/* Un panneau ancré à droite de son bouton peut sortir de l'écran si le header passe
   sur plusieurs lignes : on le recale dans la fenêtre à l'ouverture. */
function togglePanel(panel) {
  panel.style.left = ""; panel.style.right = "";
  panel.classList.toggle("open");
  if (!panel.classList.contains("open")) return;
  const r = panel.getBoundingClientRect();
  if (r.left < 8) { panel.style.left = "0"; panel.style.right = "auto"; }
  else if (r.right > window.innerWidth - 8) { panel.style.right = "0"; panel.style.left = "auto"; }
  fitPanelHeight(panel);
}
/* Un panneau déroulant (Devoirs, Filtres, Exporter…) ne dépasse jamais le bas de la fenêtre : il garde 16 px de marge (la barre
   des tâches reste visible) et défile à l'intérieur si son contenu est plus long. Recalculé quand la fenêtre change de taille. */
const PANEL_BOTTOM_MARGIN = 16;
function fitPanelHeight(panel) {
  if (!panel || panel.id === "notesPanel" || panel.classList.contains("as-sheet") || !panel.classList.contains("open")) return;
  if (panel.dataset.cssMaxH === undefined) { panel.style.maxHeight = ""; panel.dataset.cssMaxH = getComputedStyle(panel).maxHeight; }
  const top = panel.getBoundingClientRect().top, avail = Math.max(160, Math.floor(window.innerHeight - top - PANEL_BOTTOM_MARGIN));
  const css = parseFloat(panel.dataset.cssMaxH);
  panel.style.maxHeight = (Number.isFinite(css) && /px$/.test(panel.dataset.cssMaxH) ? Math.min(css, avail) : avail) + "px";
  panel.style.overflowY = "auto";
}
window.addEventListener("resize", () => { Object.keys(ag.TOOL_PANELS || {}).forEach((id) => { const p = $(id); if (p && p.classList.contains("open")) fitPanelHeight(p); }); });


/* Problème rencontré à la dernière lecture d'Odin (page d'erreur, structure changée...) : on garde les
   anciennes données et on le dit, au lieu d'afficher un résultat vide sans explication. */
const SCRAPE_ISSUE_TEXT = {
  session: "Session Odin expirée : reconnecte-toi.",
  maintenance: "Odin est en maintenance : ces données datent de la dernière synchro réussie.",
  serviceDown: "Odin est indisponible : ces données datent de la dernière synchro réussie.",
  structure: "Odin semble avoir changé sa page : ces données datent de la dernière synchro réussie. Signale-le dans l'aide si ça dure.",
  error: "Lecture impossible cette fois : ces données datent de la dernière synchro réussie.",
};
function npEl(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function scrapeIssueNode(kind) {
  const i = scrapeIssues[kind];
  if (kind === "moodle" && ag.buildMoodleIssueNode) {
    const m = ag.buildMoodleIssueNode(i);
    if (m !== undefined) return m;
  }
  if (!i || !SCRAPE_ISSUE_TEXT[i.issue]) return null;
  const n = document.createElement("div");
  n.className = "scrape-issue"; n.setAttribute("role", "status");
  n.style.cssText = "margin:0 0 8px;padding:8px 10px;border:1px solid var(--danger);border-radius:8px;color:var(--danger);font-size:12.5px;line-height:1.4;";
  n.textContent = SCRAPE_ISSUE_TEXT[i.issue] + " (" + UCA_when(i.at) + ")";
  return n;
}


let examArrowsMode = false;
let moodleProgressState = null;    // uca_moodle_progress : recherche en cours (barre de progression)
let notesProgrammaticAt = 0;
const syncBtn = $("syncBtn");
const ag = {
  D, T, $, pad, dateKey, sameDay, addDays, startOfWeek, capitalize, todayDate, monthShort,
  escapeHtml, eventKey, isMobileUI, availableViews, toast, eventsOnDate, getFiveDayDays, getSixDayDays,
  colorOf, togglePanel, fitPanelHeight, navigate, switchView, closeAllSheets, clearCalArrow, withLock, focusCourses, focusNodes, focusAbsences,
  goToDate, goToEvent, goToTask, render, closeRoomBig, closeDetailAndSaveNote, closeMobileMenu,
  toggleExamPeriod, setReleve, applyScope, connectClass, syncClassQuick, setClassManual, triggerSync, npEl, SCRAPE_ISSUE_TEXT,
  scrapeIssueNode, syncBtn, MOODLE_URL, MAIL_URL,
};
{
  const accessors = {
    events: [() => events, (v) => { events = v; }],
    notes: [() => notes, (v) => { notes = v; }],
    gradeNotes: [() => gradeNotes, (v) => { gradeNotes = v; }],
    absences: [() => absences, (v) => { absences = v; }],
    absenceTrack: [() => absenceTrack, (v) => { absenceTrack = v; }],
    absHistMode: [() => absHistMode, (v) => { absHistMode = v; }],
    absHistShown: [() => absHistShown, (v) => { absHistShown = v; }],
    scrapeIssues: [() => scrapeIssues, (v) => { scrapeIssues = v; }],
    moodleReport: [() => moodleReport, (v) => { moodleReport = v; }],
    releveNotes: [() => releveNotes, (v) => { releveNotes = v; }],
    releveRaw: [() => releveRaw, (v) => { releveRaw = v; }],
    scales: [() => scales, (v) => { scales = v; }],
    moodleStore: [() => moodleStore, (v) => { moodleStore = v; }],
    notesHistory: [() => notesHistory, (v) => { notesHistory = v; }],
    subjectColors: [() => subjectColors, (v) => { subjectColors = v; }],
    tasks: [() => tasks, (v) => { tasks = v; }],
    sessionIsExpired: [() => sessionIsExpired, (v) => { sessionIsExpired = v; }],
    personalEvents: [() => personalEvents, (v) => { personalEvents = v; }],
    classEvents: [() => classEvents, (v) => { classEvents = v; }],
    classGroups: [() => classGroups, (v) => { classGroups = v; }],
    classBusy: [() => classBusy, (v) => { classBusy = v; }],
    classProgress: [() => classProgress, (v) => { classProgress = v; }],
    classDiff: [() => classDiff, (v) => { classDiff = v; }],
    classError: [() => classError, (v) => { classError = v; }],
    simScope: [() => simScope, (v) => { simScope = v; }],
    simTarget: [() => simTarget, (v) => { simTarget = v; }],
    chartScope: [() => chartScope, (v) => { chartScope = v; }],
    simPreset: [() => simPreset, (v) => { simPreset = v; }],
    simCustomN: [() => simCustomN, (v) => { simCustomN = v; }],
    simCustomCoeff: [() => simCustomCoeff, (v) => { simCustomCoeff = v; }],
    notesSeen: [() => notesSeen, (v) => { notesSeen = v; }],
    activity: [() => activity, (v) => { activity = v; }],
    activitySeenAt: [() => activitySeenAt, (v) => { activitySeenAt = v; }],
    edtChanges: [() => edtChanges, (v) => { edtChanges = v; }],
    cancelledGhosts: [() => cancelledGhosts, (v) => { cancelledGhosts = v; }],
    settings: [() => settings, (v) => { settings = v; }],
    currentView: [() => currentView, (v) => { currentView = v; }],
    autoViewApplied: [() => autoViewApplied, (v) => { autoViewApplied = v; }],
    refDate: [() => refDate, (v) => { refDate = v; }],
    pendingEventKey: [() => pendingEventKey, (v) => { pendingEventKey = v; }],
    zoomLevel: [() => zoomLevel, (v) => { zoomLevel = v; }],
    examArrowsMode: [() => examArrowsMode, (v) => { examArrowsMode = v; }],
    moodleProgressState: [() => moodleProgressState, (v) => { moodleProgressState = v; }],
    notesProgrammaticAt: [() => notesProgrammaticAt, (v) => { notesProgrammaticAt = v; }],
  };
  Object.keys(accessors).forEach((k) => {
    Object.defineProperty(ag, k, { enumerable: true, get: accessors[k][0], set: accessors[k][1] });
  });
}
function plural(n, w) { return ag.plural(n, w); }
function declarationNode(d) { return ag.declarationNode(d); }
function renderAbsenceHistory() { return ag.renderAbsenceHistory(); }
function renderAbsencesPanel() { return ag.renderAbsencesPanel(); }
function upcomingExams() { return ag.upcomingExams(); }
function moodleProgressActive() { return ag.moodleProgressActive(); }
function paintMoodleProgress(box, p) { return ag.paintMoodleProgress(box, p); }
function renderNotesPanel(resetScroll) { return ag.renderNotesPanel(resetScroll); }
function openToolPanel(id, asSheet, opts) { return ag.openToolPanel(id, asSheet, opts); }
function renderFilterButton() { return ag.renderFilterButton(); }
function renderBellButton() { return ag.renderBellButton(); }
function renderTasksButton() { return ag.renderTasksButton(); }
function openPhoneModal() { return ag.openPhoneModal(); }

/* ============================= Navigation / zoom ============================= */
$("viewTabs").addEventListener("click", (e) => { const btn = e.target.closest("button[data-view]"); if (!btn) return; switchView(btn.dataset.view); });
$("prevBtn").addEventListener("click", () => navigate(-1));
$("nextBtn").addEventListener("click", () => navigate(1));
$("todayBtn").addEventListener("click", () => { refDate = todayDate(); render(); });

// Vue mois : un cran de molette = un mois (la grille de 42 cases ne défile pas).
let monthWheelLock = false;
$("monthView").addEventListener("wheel", (e) => {
  if (currentView !== "month" || monthWheelLock) return;
  e.preventDefault();
  monthWheelLock = true;
  navigate(e.deltaY > 0 ? 1 : -1);
  setTimeout(() => { monthWheelLock = false; }, 350);
}, { passive: false });

function setZoom(z) {
  zoomLevel = Math.max(0.6, Math.min(1.8, z));
  localStorage.setItem("uca_zoom_v1", String(zoomLevel));
  $("zoomPct").textContent = Math.round(zoomLevel * 100) + "%";
  render();
}
$("zoomOutBtn").addEventListener("click", () => setZoom(zoomLevel - 0.15));
$("zoomInBtn").addEventListener("click", () => setZoom(zoomLevel + 0.15));
$("zoomPct").textContent = Math.round(zoomLevel * 100) + "%";

/* ============================= Synchronisation ============================= */
if (window.UCA_APP) {
  // Par défaut, pas d'extension détectée dans ce navigateur : "Synchroniser" ne veut rien dire
  // (pas d'accès à Odin depuis une page web) -> "Importer" (transfert par lien/QR/fichier).
  // Si l'extension répond (core/env.js, pont avec content-bridge.js), le bouton redevient une
  // vraie synchro Odin, exactement comme dans l'extension.
  const setSyncLabel = (importer) => {
    const walker = document.createTreeWalker(syncBtn, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (importer && /Synchroniser/.test(n.textContent)) n.textContent = n.textContent.replace("Synchroniser", "Importer");
      else if (!importer && /Importer/.test(n.textContent)) n.textContent = n.textContent.replace("Importer", "Synchroniser");
    }
    syncBtn.title = importer ? "Importer les données depuis l'extension de l'ordinateur" : "Synchroniser avec Odin";
  };
  // Sans extension, « Synchroniser » ouvre la page qui propose l'extension, l'application ou la simulation (core/env.js).
  setSyncLabel(false);
  if (!window.UCA_APP.demo && !window.AndroidUCA) syncBtn.title = window.UCA_APP.extensionReady ? "Synchroniser avec Odin" : "Synchroniser : extension, application ou simulation";
  // On garde toujours un bouton Importer (lien, QR ou fichier .ucasync) à côté de « Synchroniser ».
  const addImportBtn = () => {
    if ($("appImportBtn") || isMobileUI() || window.UCA_APP.demo || window.UCA_APP.simulation || window.AndroidUCA) return;
    const imp = document.createElement("button");
    imp.id = "appImportBtn"; imp.type = "button"; imp.className = syncBtn.className.replace("primary", "").trim() + " mobile-hide-zoom";
    imp.innerHTML = D.icon("export") + "Importer";
    imp.title = "Importer un lien, un QR ou un fichier .ucasync";
    imp.addEventListener("click", () => { location.href = chrome.runtime.getURL("app/import.html"); });
    syncBtn.before(imp);
  };
  addImportBtn();
  window.addEventListener("uca-extension-ready", () => {
    setSyncLabel(false);
    addImportBtn();
    // Synchro automatique si la dernière date de plus que le réglage "synchro auto" (0 = jamais).
    chrome.storage.local.get("uca_last_sync", (d) => {
      const hours = settings.autoSyncHours;
      const age = d.uca_last_sync ? Date.now() - new Date(d.uca_last_sync).getTime() : Infinity;
      if (hours > 0 && age > hours * 3600000) doSync();
    });
  });
}
/* Première connexion : on demande une seule fois quels services l'utilisateur utilise (Odin, Moodle ou les deux). La réponse
   (uca_usage) reste sur l'appareil ; elle règle aussi « Notes Moodle » (inutile si l'utilisateur n'utilise pas Moodle).
   « Plus tard » ferme sans rien enregistrer : la question revient à la prochaine connexion. */
let usageAsking = null;   // double clic (ou minuterie de l'APK + clic) : une seule fenêtre, la même promesse
function askUsageOnce() {
  if (usageAsking) return usageAsking;
  const p = new Promise((resolve) => {
    if (window.UCA_APP && window.UCA_APP.demo) { resolve(); return; }
    const ask = () => chrome.storage.local.get(["uca_usage"], (d) => {
      if (d && d.uca_usage && d.uca_usage.v) { resolve(); return; }
      // Visite guidée ou « Quoi de neuf » à l'écran : la question attend, jamais deux fenêtres l'une sur l'autre.
      if (document.querySelector("#uxTip, #uxNews")) { setTimeout(ask, 800); return; }
      let ov = document.getElementById("usageOverlay"); if (ov) ov.remove();
      ov = document.createElement("div"); ov.id = "usageOverlay"; ov.className = "modal-overlay open";
      ov.innerHTML = `<div class="modal grade-modal-box" role="dialog" aria-modal="true" aria-labelledby="usTitle">
        <div class="modal-head"><h3 id="usTitle">Tu utilises quoi à l'UCA ?</h3><button class="close-x" id="usLater" aria-label="Plus tard">✕</button></div>
        <div class="modal-body" style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
          <div>Une seule question, pour adapter l'extension à ton usage. Ta réponse reste sur cet appareil.</div>
          <button type="button" data-v="odin" style="font:inherit;font-weight:800;padding:11px;border-radius:10px;cursor:pointer;">Odin (emploi du temps, notes, absences)</button>
          <button type="button" data-v="moodle" style="font:inherit;font-weight:800;padding:11px;border-radius:10px;cursor:pointer;">Moodle (cours, notes des enseignants)</button>
          <button type="button" data-v="both" style="font:inherit;font-weight:800;padding:11px;border-radius:10px;cursor:pointer;">Les deux</button>
          <button type="button" id="usSkip" style="font:inherit;padding:8px;border-radius:10px;cursor:pointer;opacity:.8;">Plus tard</button>
        </div></div>`;
      document.body.appendChild(ov);
      const done = (v) => {
        ov.remove();
        if (!v) { resolve(); return; }
        // Le réglage d'abord : si la page se ferme entre les deux, la question sera simplement reposée.
        const remember = () => chrome.storage.local.set({ uca_usage: { v, at: Date.now() } }, () => resolve());
        Promise.resolve(UCA_saveSettings({ moodleNotes: v !== "odin" })).then(remember, () => resolve());
      };
      ov.querySelectorAll("button[data-v]").forEach((b) => { b.onclick = () => done(b.dataset.v); });
      ov.querySelector("#usSkip").onclick = () => done(null);
      ov.querySelector("#usLater").onclick = () => done(null);
      ov.querySelector("button[data-v]").focus();
    });
    ask();
  });
  usageAsking = p;
  p.then(() => { usageAsking = null; });
  return p;
}
let manualDesktopSync = false;
function doSync() {
  syncBtn.disabled = true;
  if (window.AndroidUCA && window.AndroidUCA.desktop && sessionIsExpired) {
    manualDesktopSync = false;
    toast("Fenêtre de connexion ouverte (cherche « Connexion UCA » dans la barre des tâches)");
    chrome.runtime.sendMessage({ type: "UCA_SYNC_REQUEST", mode: "login" });
    return;
  }
  manualDesktopSync = !!(window.AndroidUCA && window.AndroidUCA.desktop);
  toast(T("syncing"));
  chrome.runtime.sendMessage({ type: "UCA_SYNC_REQUEST", mode: "resync" });
}
function triggerSync() { askUsageOnce().then(doSync); }
syncBtn.addEventListener("click", triggerSync);
// APK : la première connexion se fait dans l'écran natif ; la question est posée à la première ouverture de l'agenda.
if (window.AndroidUCA) setTimeout(() => { if (!document.hidden) askUsageOnce(); }, 1500);

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg) return;
  if (msg.type === "UCA_SYNC_PROGRESS") {
    const label = T("stage_" + msg.stage);
    if (label) toast(label);
    UCA_CORE.loginHelp(msg.stage === "login-waiting");
  } else if (msg.type === "UCA_CLASS_PROGRESS") {
    if (classBusy && typeof msg.pct === "number") {
      classProgress = { pct: Math.max(classProgress.pct, msg.pct), label: msg.label || classProgress.label };
      if ($("filterPanel") && $("filterPanel").classList.contains("open")) ag.TOOL_PANELS.filterPanel.build($("filterPanel"));
    }
  } else if (msg.type === "UCA_CLASS_RESULT") {
    classBusy = false; classProgress = { pct: 0, label: "" };
    if (msg.ok) { classError = ""; toast("Emploi du temps de la classe synchronisé (" + msg.count + " cours) : " + (msg.first ? "première synchronisation." : msg.changes ? msg.changes + " changement" + (msg.changes > 1 ? "s" : "") + ", voir Filtres." : "rien n'a changé."), "ok"); }
    else { classError = msg.cancelled ? "Connexion annulée." : (msg.error || "Échec"); toast("Emploi du temps de la classe : " + classError, "warn"); }
    if ($("filterPanel") && $("filterPanel").classList.contains("open")) ag.TOOL_PANELS.filterPanel.build($("filterPanel"));
  } else if (msg.type === "UCA_SYNC_RESULT") {
    UCA_CORE.loginHelp(false);
    if (!msg.ok) {
      if (manualDesktopSync && /expir/i.test(msg.error || "")) {
        manualDesktopSync = false;
        toast("Session expirée : ouverture de « Connexion UCA »…");
        chrome.runtime.sendMessage({ type: "UCA_SYNC_REQUEST", mode: "login" });
        return;
      }
      manualDesktopSync = false;
      if (msg.error && /maintenance/i.test(msg.error)) {
        toast("⚠️ Site Odin en maintenance : le portail IUT est temporairement indisponible.", "warn");
      } else if (msg.error && (/aucun/i.test(msg.error) || /emploi/i.test(msg.error))) {
        toast("ℹ️ Authentification réussie, mais aucun emploi du temps disponible pour votre groupe.", "warn");
      } else {
        toast(T("errorPrefix") + (msg.error || "Erreur"), "warn");
      }
      // Annulation (onglet/fenêtre fermé par l'utilisateur) : le bouton redevient cliquable tout
      // de suite. Échec réel (Odin en panne, rien détecté...) : pause avant de réessayer.
      if (msg.retryAfterMs) UCA_CORE.syncCooldown([syncBtn], msg.retryAfterMs);
      else syncBtn.disabled = false;
      return;
    }
    manualDesktopSync = false;
    syncBtn.disabled = false;
    toast(msg.silent ? T("syncSilent") : T("syncOk"), "ok");
    loadFromStorage();
  } else if (msg.type === "UCA_ABSENCES_RESULT") {
    if (msg.ok) { absences = msg.absences; renderAbsencesPanel(); }
  } else if (msg.type === "UCA_NOTES_RESULT") {
    if (msg.ok) chrome.storage.local.get(["uca_notes_seen", "uca_notes_history"], (data) => { setReleve(msg.releve); notesSeen = data.uca_notes_seen || {}; notesHistory = data.uca_notes_history || notesHistory; renderNotesPanel(); });
  } else if (msg.type === "UCA_UPDATE_STATE") {
    UCA_CORE.renderUpdate(msg.updateAvailable, msg.current, msg.latest);
  }
});

UCA_CORE.initUpdate();
/* Lecteurs d'écran : titre de page, zone de synchro repérée, bouton « Aujourd'hui » nommé même sans libellé visible. */
(function () {
  if (!document.querySelector("h1")) {
    const h = document.createElement("h1"); h.textContent = "Emploi du temps UCA";
    h.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;";
    (document.querySelector("header") || document.body).insertBefore(h, (document.querySelector("header") || document.body).firstChild);
  }
  const info = $("syncInfo");
  if (info) { info.setAttribute("role", "region"); info.setAttribute("aria-label", "Dernière synchronisation et prochain cours"); }
  if ($("todayBtn")) { $("todayBtn").setAttribute("aria-label", "Aujourd'hui"); if (!$("todayBtn").title) $("todayBtn").title = "Aujourd'hui"; }
})();
const _parts = window.UCA_AG_PARTS || {};
if (_parts.absences) Object.assign(ag, _parts.absences(ag));
if (_parts.notes) Object.assign(ag, _parts.notes(ag));
if (_parts.panels) Object.assign(ag, _parts.panels(ag));
if (_parts.search) _parts.search(ag);
if (_parts.mobile) _parts.mobile(ag);

UCA_CORE.initDesignSwitch(true);
UCA_CORE.initAutoDesign();
UCA_CORE.initSettings();
renderFilterButton();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.uca_settings) { settings = Object.assign({}, UCA_SETTINGS_DEFAULTS, changes.uca_settings.newValue); render(); renderNotesPanel(); renderAbsencesPanel(); updatePinnedNext(); }
  if (changes.uca_notes_seen || changes.uca_releve_notes) {
    if (changes.uca_notes_seen) notesSeen = changes.uca_notes_seen.newValue || {};
    if (changes.uca_releve_notes) setReleve(changes.uca_releve_notes.newValue);
    renderNotesPanel();
  }
  if (changes.uca_scales) { scales = changes.uca_scales.newValue || {}; setReleve(releveRaw); renderNotesPanel(); }
  if (changes.uca_moodle) { moodleStore = changes.uca_moodle.newValue || null; setReleve(releveRaw); renderNotesPanel(); }
  if (changes.uca_moodle_report) { moodleReport = changes.uca_moodle_report.newValue || null; renderNotesPanel(); }
  if (changes.uca_moodle_progress) {
    const was = moodleProgressActive();
    moodleProgressState = changes.uca_moodle_progress.newValue || null;
    const now = moodleProgressActive(), bar = document.getElementById("moodleProgress");
    if (now && bar) paintMoodleProgress(bar, moodleProgressState);   // simple mise à jour de la barre
    else if (now !== was || (now && !bar)) renderNotesPanel();       // début ou fin : on refait le panneau (bouton, erreur, cartes)
  }
  if (changes.uca_notes_history) { notesHistory = changes.uca_notes_history.newValue || []; renderNotesPanel(); }
  if (changes.uca_scrape_issues) { scrapeIssues = changes.uca_scrape_issues.newValue || {}; renderAbsencesPanel(); renderNotesPanel(); if (syncInfoArgs[0] || syncInfoArgs[1]) { renderSyncInfo(...syncInfoArgs); renderNextInfo(); } }
  if (changes.uca_subject_colors) { subjectColors = changes.uca_subject_colors.newValue || {}; [personalEvents, classEvents].forEach((l) => l.forEach((e) => { e.color = colorOf(e.title); })); render(); }
  if (changes.uca_edt_changes) { setEdtChanges(changes.uca_edt_changes.newValue); render(); }
  // Réinitialisation (ou son annulation) depuis Paramètres, dans un autre onglet : reflète tout de suite.
  if (changes.uca_events) { personalEvents = (changes.uca_events.newValue || []).map(ev => ({ ...ev, color: colorOf(ev.title) })); applyScope(); render(); renderNextInfo(); }
  if (changes.uca_class_diff) { classDiff = changes.uca_class_diff.newValue || null; if ($("filterPanel") && $("filterPanel").classList.contains("open")) ag.TOOL_PANELS.filterPanel.build($("filterPanel")); }
  if (changes.uca_class_events) { classEvents = (changes.uca_class_events.newValue || []).map(ev => ({ ...ev, color: colorOf(ev.title) })); classBusy = false; applyScope(); render(); }
  if (changes.uca_my_groups) { classGroups = changes.uca_my_groups.newValue || []; }
  if (changes.uca_notes) { notes = changes.uca_notes.newValue || {}; render(); }
  if (changes.uca_grade_notes) {
    const next = changes.uca_grade_notes.newValue || {};
    const sameMarks = Object.keys(next).sort().join("\n") === Object.keys(gradeNotes).sort().join("\n");
    gradeNotes = next;
    if (!sameMarks) renderNotesPanel();     // une icône apparaît ou disparaît dans le tableau
    else document.querySelectorAll(".gn-mark").forEach((b) => { const rec = gradeNotes[b.dataset.gnKey]; if (rec) b.title = "Mon commentaire : " + rec.text; });
  }
  if (changes.uca_tasks) { tasks = UCA_TASKS.sanitize(changes.uca_tasks.newValue); renderTasksButton(); }
  if (changes.uca_activity) { activity = UCA_ACTIVITY.sanitize(changes.uca_activity.newValue); renderBellButton(); }
  if (changes.uca_activity_seen) { activitySeenAt = Number(changes.uca_activity_seen.newValue) || 0; renderBellButton(); }
  if (changes.uca_absences) { absences = changes.uca_absences.newValue || null; renderAbsencesPanel(); }
  if (changes.uca_absence_track) { absenceTrack = changes.uca_absence_track.newValue || null; renderAbsenceHistory(); }
  if (changes.uca_session_expired) { renderSessionState(!!changes.uca_session_expired.newValue); }
});
// Barre du haut sur deux étages quelle que soit la police (Linux, texte agrandi) : elle n'est resserrée, palier par palier,
// que si un étage déborde réellement. Avec les polices habituelles, aucun palier n'est appliqué et rien ne change.
(function keepHeaderOnTwoRows() {
  const header = document.querySelector("header");
  if (!header || !header.querySelector(".hdr-break")) return;
  const MAX = 7, on = (n) => { const l = []; for (let i = n; i <= MAX; i++) l.push(`header[data-fit="${i}"]`); return `:is(${l.join(",")})`; };
  const st = document.createElement("style");
  st.textContent = `header.hdr-measure,header.hdr-measure *{transition:none!important;animation:none!important}
@media (min-width:821px){
${on(1)}{gap:6px!important;column-gap:6px!important}
${on(1)} > button:not(.icon-btn),${on(1)} .absences-wrap > button,${on(1)} > a:not(.icon):not(.icon-btn){padding-left:9px!important;padding-right:9px!important}
${on(1)} .view-tabs button{padding-left:8px!important;padding-right:8px!important}
${on(1)} .brand{margin-right:0!important} ${on(1)} .brand-name{display:none!important}
${on(1)} .period-label{margin-left:0!important;min-width:0!important}
${on(2)} .today-ic ~ .today-txt,${on(2)} #linksBtn .li-txt,${on(2)} #zoomCtrl{display:none!important}
${on(1)} :is(#linksBtn,#tasksBtn,#bellBtn){min-height:30px!important;min-width:30px!important}
${on(3)} > button:not(.icon-btn),${on(3)} .absences-wrap > button,${on(3)} > a:not(.icon):not(.icon-btn),${on(3)} .view-tabs button{font-size:12.5px!important;padding-left:6px!important;padding-right:6px!important;letter-spacing:0!important}
${on(3)}:not([data-icons="on"]) > a:not(.icon):not(.icon-btn) > svg,${on(3)}:not([data-icons="on"]) :is(#notesBtn,#absencesBtn,#filterBtn,#exportBtn,#settingsBtn) > :is(svg,.ic,.gi){display:none!important}
${on(3)}[data-icons="on"] :is(a:not(.icon-btn),button) > :is(svg,.ic,.gi){margin-right:3px!important}
${on(4)}{gap:4px!important;column-gap:4px!important}
${on(4)} > button:not(.icon-btn),${on(4)} .absences-wrap > button,${on(4)} > a:not(.icon):not(.icon-btn),${on(4)} .view-tabs button{font-size:11.5px!important;padding-left:4px!important;padding-right:4px!important}
${on(5)} .brand{display:none!important} ${on(5)} .period-label{font-size:12px!important}
${on(6)}[data-icons="on"] :is(a[href*="moodle.uca.fr"],a[href*="mail.uca"],#filterBtn,#exportBtn,#settingsBtn,#designBtn):has(> :is(svg,img,.gi,.ic,.tb-ico)){font-size:0!important}
${on(7)}[data-icons="on"] :is(#absencesBtn,#notesBtn,#tasksBtn,#syncBtn,.tb-custom):has(> :is(svg,img,.gi,.ic,.tb-ico)){font-size:0!important}
${on(7)}[data-icons="on"] .view-tabs button{font-size:10.5px!important;padding-left:2px!important;padding-right:2px!important}
${on(6)}[data-icons="on"] :is(a,button) > :is(svg,img,.gi,.ic,.tb-ico){width:16px!important;height:16px!important;font-size:15px!important;margin:0!important}
}`;
  document.head.appendChild(st);
  [["todayBtn", "Aujourd'hui"], ["linksBtn", "Liens"]].forEach(([id, name]) => { const b = $(id); if (b && !b.getAttribute("aria-label")) b.setAttribute("aria-label", name); });
  const onRows = () => {
    // Ordre affiché, pas ordre du HTML : des boutons déplacés (order) changent de ligne sans bouger dans la page.
    const rows = [[], []]; let row = 0;
    const shown = [...header.children].map((e, i) => ({ e, i, o: Number(getComputedStyle(e).order) || 0 })).sort((a, b) => a.o - b.o || a.i - b.i);
    for (const { e } of shown) {
      if (e.classList.contains("hdr-break")) { row = 1; continue; }
      if (!e.offsetWidth || /absolute|fixed/.test(getComputedStyle(e).position)) continue;
      const r = e.getBoundingClientRect(); rows[row].push(r.top + r.height / 2);
    }
    return rows.every((c) => !c.length || Math.max(...c) - Math.min(...c) <= 14);
  };
  const fit = () => {
    if (isMobileUI()) { delete header.dataset.fit; return; }
    header.classList.add("hdr-measure");
    delete header.dataset.fit;
    for (let n = 1; n <= MAX && !onRows(); n++) header.dataset.fit = String(n);
    void header.offsetWidth;
    header.classList.remove("hdr-measure");
  };
  let queued = false;
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; fit(); }); };
  const sizes = new ResizeObserver(later);
  const watch = () => { sizes.disconnect(); sizes.observe(header); [...header.children].forEach((e) => sizes.observe(e)); };
  new MutationObserver(() => { watch(); later(); }).observe(header, { childList: true });
  window.addEventListener("resize", () => { fit(); later(); });
  document.addEventListener("uca-header-changed", later);   // barre réorganisée (core/toolbar.js)
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(later);
  watch(); fit();
})();

UCA_TOOLS.load(() => { renderFilterButton(); loadFromStorage(); });
})();
