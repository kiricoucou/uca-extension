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
let personalEvents = [], classEvents = [], classGroups = [], classBusy = false, classError = "";
function applyScope() { events = UCA_TOOLS.isClassMode() && classEvents.length ? classEvents : personalEvents; }
function connectClass() {
  classBusy = true; classError = "";
  if (window.AndroidUCA && window.AndroidUCA.requestClass) window.AndroidUCA.requestClass();
  else chrome.runtime.sendMessage({ type: "UCA_CLASS_CONNECT" }, () => void chrome.runtime.lastError);
  if ($("filterPanel") && $("filterPanel").classList.contains("open")) TOOL_PANELS.filterPanel.build($("filterPanel"));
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
  const when = c.at ? ` <small>(détecté le ${new Date(c.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })})</small>` : "";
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
  Object.keys(TOOL_PANELS).forEach((o) => { if ($(o)) $(o).classList.remove("open"); });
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
/* Un devoir mène au cours de sa matière le jour du rendu (ou au premier cours de la matière après), sinon au jour du rendu. */
function goToTask(t) {
  const due = UCA_TASKS.parseDue(t.due);
  if (due === null) return;
  const d = new Date(due), key = dateKey(d.getFullYear(), d.getMonth(), d.getDate());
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
    + ".grid-scroll.cv-scroll{overflow-x:auto}"
    + ".grid-scroll.cv-scroll .grid-headrow,.grid-scroll.cv-scroll .grid-body{width:max-content;min-width:100%}"
    + ".grid-scroll.cv-scroll .grid-timegutter,.grid-scroll.cv-scroll .grid-timegutter-head{position:sticky;left:0;z-index:30;background:var(--cv-bg,#111)}";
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
  const dayFlex = (i) => classView ? `flex:${dayLanes[i]} 0 ${dayLanes[i] * LANE_MIN}px;min-width:${dayLanes[i] * LANE_MIN}px;` : "";
  if (classView) ensureClassGridStyle();
  const headRow = document.createElement("div"); headRow.className = "grid-headrow";
  const gutterHead = document.createElement("div"); gutterHead.className = "grid-timegutter-head"; headRow.appendChild(gutterHead);
  days.forEach((d, di) => { const dh = document.createElement("div"); dh.className = "grid-daycol-head" + (sameDay(d, today) ? " today" : ""); if (classView) dh.style.cssText = dayFlex(di); dh.innerHTML = `<div class="dname">${DAY_NAMES_SHORT[d.getDay()]}</div><div class="dnum">${d.getDate()}</div>`; markHoliday(dh, d, ".dnum"); headRow.appendChild(dh); });
  const scroll = document.createElement("div"); scroll.className = "grid-scroll";
  if (classView) { scroll.classList.add("cv-scroll"); let bgEl = el, bg = ""; while (bgEl && (!bg || bg === "transparent" || /rgba\(0, 0, 0, 0\)/.test(bg))) { bg = getComputedStyle(bgEl).backgroundColor; bgEl = bgEl.parentElement; } scroll.style.setProperty("--cv-bg", bg && !/rgba\(0, 0, 0, 0\)/.test(bg) ? bg : "#111"); }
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
    const col = document.createElement("div"); col.className = "grid-daycol"; col.style.height = bodyHeight + "px"; if (classView) col.style.cssText += dayFlex(di);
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
        card.innerHTML = `${badge}<div class="ev-time">${timeStr}</div><div class="ev-title" title="${escapeHtml(ev.title)}">${changeBadgeHtml(ev)}${escapeHtml(ev.title)}</div>${teacherPart}${roomPart}`;
      } else {
        card.innerHTML = `${badge}<div class="ev-time">${timeStr}</div><div class="ev-title" title="${escapeHtml(ev.title)}">${changeBadgeHtml(ev)}${escapeHtml(ev.title)}</div>${metaHtml(ev, "div")}`;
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
      <div class="m-body">${state === "current" ? `<span class="m-badge">${escapeHtml(T("current"))}</span>` : ""}<div class="m-title">${changeBadgeHtml(ev)}${escapeHtml(ev.title)}</div>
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
      card.innerHTML = `<div class="stripe" style="background:${ev.color}"></div><div class="content">${badge}<div class="time">${pad(ev.startH)}:${pad(ev.startM)} <small>${escapeHtml(T("timeSep"))} ${pad(ev.endH)}:${pad(ev.endM)}</small></div><div class="title">${changeBadgeHtml(ev)}${escapeHtml(ev.title)}</div><div class="meta">${metaHtml(ev, "span")}</div></div>`;
      card.addEventListener("click", () => openDetail(ev));
      list.appendChild(card);
      addCourseProgress(card, ev);
      addCurrentNoteButton(card, ev);
    });
  }
  el.appendChild(list);
}

function render() {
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
}
/* Mode « Période d'examens » : affiche une flèche par examen visible (en éventail sur la vue Mois). */
let examArrowsMode = false;
function clearExamArrows() { document.querySelectorAll(".exam-arrow").forEach((n) => n.remove()); }
function toggleExamPeriod() {
  examArrowsMode = !examArrowsMode;
  if (examArrowsMode) {
    const up = upcomingExams();
    if (up.length) refDate = new Date(up[0].year, up[0].month, up[0].day);
  }
  render();
  if ($("tasksPanel") && $("tasksPanel").classList.contains("open")) { TOOL_PANELS.tasksPanel.build($("tasksPanel")); }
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
      <label>Code de partage<input id="ilCode" type="text" autocomplete="off" autocapitalize="characters" maxlength="12" placeholder="ABC123" style="width:100%;box-sizing:border-box;padding:8px;margin-top:3px;font:inherit;letter-spacing:.12em;text-transform:uppercase;"></label>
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
  const t = new Date(appImport ? (iso || importedAt) : iso).getTime();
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
  const fmt = (d) => new Date(d).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  if (window.UCA_APP && !window.UCA_APP.demo && !window.AndroidUCA) {
    $("syncInfo").textContent = importedAt ? `Données de l'ordinateur du ${fmt(iso || importedAt)} — refais un transfert après une synchro` : "Aucune donnée : importe-les depuis l'extension";
    renderStaleReminder(iso, importedAt);
    renderBackupReminder();
    return;
  }
  $("syncInfo").textContent = iso ? "Dernière synchro : " + new Date(iso).toLocaleString("fr-FR") : "Jamais synchronisé";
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
  chrome.storage.local.get(["uca_events", "uca_class_events", "uca_my_groups", "uca_last_sync", "uca_notes", "uca_grade_notes", "uca_absences", "uca_absence_track", "uca_releve_notes", "uca_session_expired", "uca_notes_seen", "uca_settings", "uca_edt_changes", "uca_app_imported_at", "uca_scrape_issues", "uca_notes_history", "uca_subject_colors", "uca_tasks", "uca_activity", "uca_activity_seen", "uca_scales", "uca_moodle", "uca_moodle_progress", "uca_moodle_report", "uca_last_backup", "uca_backup_epoch"], (data) => {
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
      if (params.get("open")) setTimeout(() => openToolPanel(params.get("open") + "Panel", isMobileUI()), 300);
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
window.addEventListener("resize", () => { Object.keys(TOOL_PANELS).forEach((id) => { const p = $(id); if (p && p.classList.contains("open")) fitPanelHeight(p); }); });

/* ============================= Absences ============================= */
function plural(n, w) { if (n === null || n === undefined) return "? " + w; return n + " " + w + (n > 1 ? "s" : ""); }
/* Déclarations d'absence (dates, horaires, motif, statut) sous les compteurs. */
const DECL_STATUS = { justifiee: "Justifiée", refusee: "Refusée", attente: "En attente" };
function fmtDeclWhen(d) {
  const a = new Date(d.debut), b = new Date(d.fin);
  const day = (x) => capitalize(x.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }));
  const hm = (x) => pad(x.getHours()) + ":" + pad(x.getMinutes());
  return sameDay(a, b) ? `${day(a)}, ${hm(a)} → ${hm(b)}` : `${day(a)} ${hm(a)} → ${day(b)} ${hm(b)}`;
}
function declarationNode(d) {
  const item = document.createElement("div"); item.className = "ap-decl";
  const top = document.createElement("div"); top.className = "ap-decl-top";
  const when = document.createElement("span"); when.className = "ap-decl-when"; when.textContent = fmtDeclWhen(d);
  const st = document.createElement("span"); st.className = "ap-status " + d.statut;
  st.textContent = DECL_STATUS[d.statut] || d.statutLibelle || "Statut inconnu";
  if (d.statutLibelle) st.title = d.statutLibelle;
  top.append(when, st);
  item.appendChild(top);
  if (d.motif) { const m = document.createElement("div"); m.className = "ap-decl-motif"; m.textContent = d.motif; item.appendChild(m); }
  const dep = document.createElement("div"); dep.className = "ap-decl-dep";
  dep.textContent = "Déposée le " + new Date(d.depose).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  item.appendChild(dep);
  return item;
}
function renderDeclarations() {
  const panel = $("absencesPanel");
  let box = panel.querySelector(".ap-details");
  if (!box) { box = document.createElement("div"); box.className = "ap-details"; panel.insertBefore(box, panel.querySelector(".ap-link")); }
  box.innerHTML = "";
  const list = absences && absences.declarations;
  if (!list) return;
  const head = document.createElement("div"); head.className = "ap-dh"; head.textContent = `Mes déclarations (${list.length})`;
  box.appendChild(head);
  if (!list.length) { const e = document.createElement("div"); e.className = "ap-decl-empty"; e.textContent = "Aucune déclaration."; box.appendChild(e); }
  list.forEach(d => box.appendChild(declarationNode(d)));
  const note = document.createElement("div"); note.className = "ap-decl-note";
  note.textContent = "Odin ne détaille pas les absences relevées sans déclaration (seulement leur nombre).";
  box.appendChild(note);
}


/* Justificatifs à rendre : le délai dépend de la formation, l'étudiant le choisit (rien n'est supposé). */
function renderJustify() {
  const panel = $("absencesPanel"); if (!panel || typeof UCA_ABSTRACK === "undefined") return;
  let box = panel.querySelector(".ap-justif");
  if (!box) { box = document.createElement("div"); box.className = "ap-justif"; box.style.cssText = "margin-top:12px;padding:0 16px;text-align:left;font-size:12.5px;"; panel.insertBefore(box, panel.querySelector(".ap-link")); }
  box.innerHTML = "";
  if (!absences) return;
  const label = document.createElement("label"); label.textContent = "Délai de ta formation pour justifier : ";
  const sel = document.createElement("select"); sel.id = "justifDays"; sel.style.cssText = "font:inherit;";
  [[0, "non réglé"], [1, "1 jour"], [2, "2 jours"], [3, "3 jours"], [5, "5 jours"], [7, "7 jours"], [15, "15 jours"]].forEach(([v, t]) => sel.add(new Option(t, v, false, Number(settings.justifDays) === v)));
  sel.addEventListener("click", (e) => e.stopPropagation());
  sel.addEventListener("change", () => { settings = Object.assign({}, settings, { justifDays: Number(sel.value) }); UCA_saveSettings({ justifDays: Number(sel.value) }); renderJustify(); });
  label.appendChild(sel); box.appendChild(label);
  const days = Number(settings.justifDays) || 0; if (!days) return;
  const list = UCA_ABSTRACK.deadlines(absenceTrack, absences, days, Date.now());
  if (!list.length) { const e = document.createElement("div"); e.className = "aj-none"; e.textContent = "Aucun justificatif en attente repéré."; box.appendChild(e); return; }
  list.slice(0, 6).forEach((d) => {
    const row = document.createElement("div"); row.className = "aj-row"; row.style.cssText = "margin-top:6px;";
    const chip = document.createElement("span"); chip.className = "aj-left";
    chip.textContent = d.left > 1 ? `Encore ${d.left} jours` : d.left === 1 ? "Dernier jour" : "Délai dépassé";
    chip.style.cssText = "display:inline-block;border-radius:6px;padding:0 7px;margin-right:6px;font-weight:700;" + (d.left > 1 ? "background:#ff8a00;color:#1a1200;" : "background:#c1121f;color:#fff;");
    row.append(chip, document.createTextNode(d.label)); box.appendChild(row);
  });
}

/* Historique des absences (suivi à chaque synchro, core/absence-track.js) : changements entre deux synchros, ou totaux par
   semaine, mois et année scolaire. Hausse en orange, baisse en vert, inchangé en gris. */
const AH_CSS = `.ap-hist{margin-top:12px;border-top:1px solid var(--border,#ccc);padding:10px 16px 0;text-align:left}
.ah-head{font-weight:700;font-size:13px;margin:0 0 6px}
.ah-tabs{display:flex;gap:4px;flex-wrap:wrap;margin:0 0 8px}
.ah-tab{font:inherit;font-size:12px;padding:4px 10px;border-radius:999px;border:1px solid var(--border,#ccc);background:transparent;color:inherit;cursor:pointer;white-space:nowrap}
.ah-tab[aria-pressed="true"]{background:var(--accent,#0b57d0);border-color:transparent;color:#fff}
.ah-tab:focus-visible,.ah-more:focus-visible{outline:2px solid var(--accent,#0b57d0);outline-offset:2px}
.ah-start,.ah-empty{font-size:12px;opacity:.8;margin:2px 0 6px}
.ah-item{padding:8px 0;border-top:1px solid var(--border,#ccc)}
.ah-item:first-of-type{border-top:none}
.ah-when{font-size:12.5px;font-weight:600}
.ah-chips{display:flex;flex-wrap:wrap;gap:4px;margin:5px 0 3px}
.ah-chip{font-size:11.5px;padding:2px 8px;border-radius:999px;border:1px solid var(--border,#ccc);white-space:nowrap}
.ah-chip.up{color:#d97706;border-color:#d97706;background:rgba(217,119,6,.13);font-weight:700}
.ah-chip.down{color:#22a455;border-color:#22a455;background:rgba(34,164,85,.13);font-weight:700}
.ah-chip.same{opacity:.65}
.ah-note{font-size:12px;margin:2px 0}
.ah-decl{font-size:11.5px;opacity:.9;margin:2px 0}
.ah-more{font:inherit;font-size:12px;margin-top:6px;padding:5px 10px;border-radius:8px;border:1px solid var(--border,#ccc);background:transparent;color:inherit;cursor:pointer}`;
function ahChips(delta, before, after) {
  const row = document.createElement("div"); row.className = "ah-chips";
  UCA_ABSTRACK.COUNTERS.forEach((c) => {
    const n = (delta && delta[c.key]) || 0, chip = document.createElement("span");
    chip.className = "ah-chip " + (n > 0 ? "up" : n < 0 ? "down" : "same");
    chip.textContent = c.label + " " + (n ? UCA_ABSTRACK.signed(n) : "inchangé");
    if (before && after && before[c.key] != null && after[c.key] != null) chip.title = c.label + " : " + before[c.key] + " → " + after[c.key];
    row.appendChild(chip);
  });
  return row;
}
function ahLine(cls, text) { const d = document.createElement("div"); d.className = cls; d.textContent = text; return d; }
function renderAbsenceHistory() {
  const panel = $("absencesPanel"); if (!panel || typeof UCA_ABSTRACK === "undefined") return;
  if (!document.getElementById("ahStyle")) { const st = document.createElement("style"); st.id = "ahStyle"; st.textContent = AH_CSS; document.head.appendChild(st); }
  let box = panel.querySelector(".ap-hist");
  if (!box) { box = document.createElement("div"); box.className = "ap-hist"; panel.insertBefore(box, panel.querySelector(".ap-link")); }
  box.innerHTML = "";
  const t = absenceTrack, entries = t && Array.isArray(t.entries) ? t.entries : [];
  box.appendChild(ahLine("ah-head", `Historique des absences${entries.length ? " (" + entries.length + ")" : ""}`));
  if (!t || !t.last) { box.appendChild(ahLine("ah-empty", "Le suivi commence à la prochaine synchronisation : chaque différence d'absences sera notée ici, avec la date et l'heure.")); return; }
  const tabs = document.createElement("div"); tabs.className = "ah-tabs"; tabs.setAttribute("role", "group"); tabs.setAttribute("aria-label", "Regroupement de l'historique");
  [["changes", "Changements"], ["week", "Semaines"], ["month", "Mois"], ["year", "Année scolaire"]].forEach(([mode, label]) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "ah-tab"; b.textContent = label; b.dataset.mode = mode; b.setAttribute("aria-pressed", String(absHistMode === mode));
    b.addEventListener("click", (e) => { e.stopPropagation(); absHistMode = mode; absHistShown = 20; renderAbsenceHistory(); });
    tabs.appendChild(b);
  });
  box.appendChild(tabs);
  const s = t.start, sc = (s && s.counts) || {};
  box.appendChild(ahLine("ah-start", `Suivi commencé le ${UCA_ABSTRACK.fmtDate(s ? s.at : t.last.at)}${sc.declarees != null ? " : " + sc.declarees + " déclarée(s), " + (sc.nonJustifiees != null ? sc.nonJustifiees : "?") + " non justifiée(s)" : ""}. Dernière synchro vérifiée le ${UCA_ABSTRACK.fmtDate(t.last.at)}.`));
  if (!entries.length) { box.appendChild(ahLine("ah-empty", "Aucun changement détecté depuis le début du suivi.")); return; }
  if (absHistMode === "changes") {
    entries.slice().reverse().slice(0, absHistShown).forEach((e) => {
      const it = document.createElement("div"); it.className = "ah-item";
      it.appendChild(ahLine("ah-when", UCA_ABSTRACK.fmtRange(e.from, e.to)));
      it.appendChild(ahChips(e.delta, e.before, e.after));
      (e.notes || []).forEach((n) => it.appendChild(ahLine("ah-note", n)));
      (e.added || []).forEach((d) => it.appendChild(ahLine("ah-decl", "Apparue : " + fmtDeclWhen(d) + (d.motif ? " · " + d.motif : "") + " · " + (DECL_STATUS[d.statut] || d.statutLibelle || "statut inconnu"))));
      (e.removed || []).forEach((d) => it.appendChild(ahLine("ah-decl", "Disparue : " + fmtDeclWhen(d) + (d.motif ? " · " + d.motif : ""))));
      (e.changed || []).forEach((d) => it.appendChild(ahLine("ah-decl", "Statut : " + fmtDeclWhen(d) + " · " + (DECL_STATUS[d.from] || d.from || "?") + " → " + (DECL_STATUS[d.to] || d.to || "?"))));
      box.appendChild(it);
    });
    if (entries.length > absHistShown) {
      const more = document.createElement("button"); more.type = "button"; more.className = "ah-more"; more.textContent = `Voir plus (${entries.length - absHistShown} de plus)`;
      more.addEventListener("click", (e) => { e.stopPropagation(); absHistShown += 20; renderAbsenceHistory(); });
      box.appendChild(more);
    }
  } else {
    UCA_ABSTRACK.group(entries, absHistMode).forEach((g) => {
      const it = document.createElement("div"); it.className = "ah-item";
      it.appendChild(ahLine("ah-when", g.label + " · " + g.count + " changement" + (g.count > 1 ? "s" : "")));
      it.appendChild(ahChips(g.delta));
      box.appendChild(it);
    });
  }
}

/* Problème rencontré à la dernière lecture d'Odin (page d'erreur, structure changée...) : on garde les
   anciennes données et on le dit, au lieu d'afficher un résultat vide sans explication. */
const SCRAPE_ISSUE_TEXT = {
  session: "Session Odin expirée : reconnecte-toi.",
  maintenance: "Odin est en maintenance : ces données datent de la dernière synchro réussie.",
  serviceDown: "Odin est indisponible : ces données datent de la dernière synchro réussie.",
  structure: "Odin semble avoir changé sa page : ces données datent de la dernière synchro réussie. Signale-le dans l'aide si ça dure.",
  error: "Lecture impossible cette fois : ces données datent de la dernière synchro réussie.",
};
function moodleInApp() { return !!(window.AndroidUCA && typeof window.AndroidUCA.requestMoodle === "function"); }
const MOODLE_ISSUE_TEXT = {
  session: "Session Moodle introuvable : ouvre Moodle dans ce navigateur, connecte-toi, puis relance la recherche.",
  permission: "Autorisation d'accès à Moodle manquante : ouvre chrome://extensions, « Détails » de cette extension, et autorise l'accès au site.",
  serviceDown: "Moodle est indisponible : réessaie plus tard.",
  structure: "Moodle semble avoir changé sa page de notes : aucune note n'a pu être lue.",
  error: "Lecture de Moodle impossible cette fois.",
  partial: "Recherche INCOMPLÈTE : certaines notes peuvent manquer.",
};
/* Détail cours par cours, directement dans l'avertissement. */
let moodleDetailOpen = false;   // gardé quand le panneau est redessiné
function moodleReportFor(issue) {
  const r = moodleReport;
  // Le rapport doit être celui de la recherche signalée, pas celui d'une recherche plus ancienne.
  const gap = r && Array.isArray(r.courses) ? (issue.at || 0) - (r.at || 0) : NaN;
  return gap > -60000 && gap < 15 * 60000 ? r : null;
}
const moodleCourseProblem = (c) => c.status !== "lu" ? c.status + (c.reason ? " (" + c.reason + ")" : "")
  : (c.anomalies || []).length ? c.anomalies.length + " ligne" + (c.anomalies.length > 1 ? "s" : "") + " illisible" + (c.anomalies.length > 1 ? "s" : "") : "";
function moodleCourseList(r) {
  const box = document.createElement("div"); box.id = "moodleDetail"; box.style.cssText = "margin-top:8px;max-height:46vh;overflow:auto;overflow-wrap:anywhere;";
  const group = (id, title, tone, courses, text) => {
    if (!courses.length) return;
    const head = npEl("div", "", `${title} (${courses.length})`); head.style.cssText = `font-weight:800;margin:6px 0 2px;color:${tone};`;
    const ul = document.createElement("ul"); ul.dataset.group = id; ul.style.cssText = "list-style:none;margin:0;padding:0;color:var(--text,inherit);";
    courses.forEach((c) => { const li = npEl("li", "", text(c)); li.style.cssText = "padding:3px 0;"; ul.appendChild(li); });
    box.append(head, ul);
  };
  group("echec", "En échec", MDL_RED, r.courses.filter((c) => c.status === "échec"), (c) => `✗ ${c.name} : ${c.reason || "lecture impossible"}`);
  group("nonlu", "Non lus", MDL_AMBER, r.courses.filter((c) => c.status === "non lu"), (c) => `✗ ${c.name}${c.reason ? " : " + c.reason : ""}`);
  group("partiel", "Lus avec des lignes illisibles", MDL_AMBER, r.courses.filter((c) => c.status === "lu" && (c.anomalies || []).length), (c) => `⚠ ${c.name} : ${moodleCourseProblem(c)}`);
  group("lu", "Lus en entier", MDL_GREEN, r.courses.filter((c) => c.status === "lu" && !(c.anomalies || []).length), (c) => `✓ ${c.name} : ${c.notes} note${c.notes > 1 ? "s" : ""}`);
  if (r.truncated) box.appendChild(npEl("div", "", `✗ ${r.truncated} cours au-delà de la limite n'ont pas été lus.`));
  return box;
}
/* « Ignorer » masque l'avertissement de CETTE recherche : le rapport reste « incomplet » et la suivante prévient de nouveau. */
function ignoreMoodleIssue() {
  chrome.storage.local.get("uca_scrape_issues", (d) => {
    const issues = Object.assign({}, d.uca_scrape_issues);
    if (!issues.moodle) return;
    issues.moodle = Object.assign({}, issues.moodle, { ignored: true });
    moodleDetailOpen = false;
    chrome.storage.local.set({ uca_scrape_issues: issues });
  });
}
function scrapeIssueNode(kind) {
  const i = scrapeIssues[kind];
  if (kind === "moodle" && i && i.ignored && i.issue === "partial") return null;
  if (kind === "moodle" && i && MOODLE_ISSUE_TEXT[i.issue]) {
    const n = document.createElement("div");
    n.className = "scrape-issue"; n.setAttribute("role", "status");
    n.style.cssText = "margin:0 0 8px;padding:8px 10px;border:1px solid var(--danger);border-radius:8px;color:var(--danger);font-size:12.5px;line-height:1.4;";
    const why = i.issue === "session" && moodleInApp() ? "Pas encore connecté à Moodle dans l'application : touche « Me connecter à Moodle »." : MOODLE_ISSUE_TEXT[i.issue];
    n.textContent = why + (i.detail ? " [" + i.detail + "]" : "");
    // Les cours à problème sont nommés tout de suite (3 au plus ; la liste entière est dans « Détail »).
    const report = moodleReportFor(i);
    const bad = report ? report.courses.filter(moodleCourseProblem) : [];
    bad.slice(0, 3).forEach((c) => { const l = npEl("div", "np-moodle-bad", `✗ ${c.name} : ${moodleCourseProblem(c)}`); l.style.cssText = "margin-top:4px;font-weight:700;overflow-wrap:anywhere;"; n.appendChild(l); });
    if (bad.length > 3) n.appendChild(npEl("div", "", `+ ${bad.length - 3} autres cours dans « Détail »`));
    // Boutons d'action : se connecter à Moodle (la recherche reprend toute seule une fois connecté) ou relancer la recherche.
    const acts = document.createElement("div"); acts.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;";
    const mk = (label, bg, id, fn) => { const b = document.createElement("button"); b.type = "button"; b.id = id; b.textContent = label; b.style.cssText = mdlSolid(bg); b.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); return b; };
    if (i.issue === "session") {
      acts.append(
        mk("🔑 Me connecter à Moodle", MDL_BLUE, "moodleLoginBtn", () => { try { chrome.runtime.sendMessage({ type: "UCA_MOODLE_LOGIN" }, () => { void chrome.runtime.lastError; }); } catch (e) { window.open(moodleCandidateOrigin().replace("/*", "") + "/login/index.php", "_blank", "noopener"); } toast("Connecte-toi à Moodle dans " + (moodleInApp() ? "l'écran" : "la fenêtre") + " qui s'ouvre : la recherche reprendra toute seule", "ok"); }),
        mk("↻ Relancer la recherche", MDL_GREEN, "moodleRetryBtn", () => runMoodleSearch()));
    } else if (i.issue === "permission") {
      acts.append(mk("Autoriser l'accès à Moodle", MDL_BLUE, "moodleAllowBtn", () => runMoodleSearch()));
    } else {
      acts.append(mk("↻ Réessayer", MDL_GREEN, "moodleRetryBtn", () => runMoodleSearch()));
    }
    let list = null;
    if (report && report.courses.length) {
      list = moodleCourseList(report); list.hidden = !moodleDetailOpen;
      const label = () => moodleDetailOpen ? "Masquer le détail" : "📋 Détail";
      const toggle = mk(label(), MDL_BLUE, "moodleDetailBtn", () => { moodleDetailOpen = !moodleDetailOpen; list.hidden = !moodleDetailOpen; toggle.textContent = label(); toggle.setAttribute("aria-expanded", String(moodleDetailOpen)); });
      toggle.setAttribute("aria-expanded", String(moodleDetailOpen)); toggle.setAttribute("aria-controls", "moodleDetail");
      acts.appendChild(toggle);
    }
    if (i.issue === "partial") acts.appendChild(mk("Ignorer", "#5f6368", "moodleIgnoreBtn", ignoreMoodleIssue));
    n.appendChild(acts);
    if (list) n.appendChild(list);
    return n;
  }
  if (!i || !SCRAPE_ISSUE_TEXT[i.issue]) return null;
  const n = document.createElement("div");
  n.className = "scrape-issue"; n.setAttribute("role", "status");
  n.style.cssText = "margin:0 0 8px;padding:8px 10px;border:1px solid var(--danger);border-radius:8px;color:var(--danger);font-size:12.5px;line-height:1.4;";
  n.textContent = SCRAPE_ISSUE_TEXT[i.issue] + " (" + new Date(i.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + ")";
  return n;
}
function renderAbsencesIssue() {
  const panel = $("absencesPanel");
  const old = panel.querySelector(".scrape-issue"); if (old) old.remove();
  const n = scrapeIssueNode("absences");
  if (n) panel.insertBefore(n, panel.firstChild);
}
function renderAbsenceAlert() {
  const panel = $("absencesPanel");
  const old = panel.querySelector(".absence-alert"); if (old) old.remove();
  const th = Number(settings.absenceAlert) || 0, n = absences && absences.nonJustifiees;
  if (!th || !n || n < th) return;
  const node = document.createElement("div");
  node.className = "absence-alert"; node.setAttribute("role", "status");
  node.style.cssText = "margin:0 0 8px;padding:8px 10px;border:1px solid var(--danger);border-radius:8px;color:var(--danger);font-size:12.5px;line-height:1.4;font-weight:600;";
  node.textContent = `${n} absence${n > 1 ? "s" : ""} non justifiée${n > 1 ? "s" : ""} : le seuil d'alerte (${th}) est atteint. Pense à déposer un justificatif sur Odin.`;
  const issue = panel.querySelector(".scrape-issue");
  panel.insertBefore(node, issue ? issue.nextSibling : panel.firstChild);
}
function renderAbsencesPanel() {
  renderAbsencesIssue();
  renderAbsenceAlert();
  const fmt = (v) => (v === null || v === undefined ? "—" : v);
  const set = (id, key) => { document.querySelector(`#${id} .ap-val`).textContent = absences ? fmt(absences[key]) : "—"; };
  set("apDeclarees", "declarees"); set("apJustifiees", "justifiees"); set("apNonJustifiees", "nonJustifiees");
  set("apMotifs", "avecMotifs"); set("apJourneesNJ", "journeesNonJustifiees");
  renderDeclarations();
  renderJustify();
  renderAbsenceHistory();
  $("absencesBtn").innerHTML = D.icon("chart") + '<span class="btn-label">Absences</span>' + (absences && Number(absences.nonJustifiees) > 0 ? ` (${Number(absences.nonJustifiees) | 0})` : "");
  renderAbsenceDot();
}
/* Pastille d'alerte sur le bouton Absences (réglage absenceAlert) : orange à un pas du seuil, rouge une fois atteint. */
function renderAbsenceDot() {
  const btn = $("absencesBtn"), th = Number(settings.absenceAlert) || 0, n = (absences && absences.nonJustifiees) || 0;
  const level = !th || !n ? "" : n >= th ? "reached" : n >= th - 1 ? "near" : "";
  if (!level) { btn.title = "Voir mes absences"; return; }
  const dot = document.createElement("span"); dot.className = "abs-dot " + level; dot.setAttribute("role", "img");
  const label = level === "reached" ? `Seuil d'absences atteint (${n} sur ${th})` : `Seuil d'absences bientôt atteint (${n} sur ${th})`;
  dot.setAttribute("aria-label", label);
  dot.style.cssText = `display:inline-block;width:9px;height:9px;border-radius:50%;margin-left:6px;vertical-align:middle;background:${level === "reached" ? "var(--danger, #b3261e)" : "#f29900"};`;
  btn.appendChild(dot); btn.title = label;
}
$("absencesBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  $("notesPanel").classList.remove("open");
  togglePanel($("absencesPanel"));
});
// Ferme le panneau sur un clic dehors. Le panneau peut être déplacé en feuille (téléphone) :
// un clic dedans, dans le menu qui l'ouvre ou sur un élément qu'il vient de reconstruire ne compte pas.
let pressStartedInNotes = false;
document.addEventListener("pointerdown", (e) => { pressStartedInNotes = !!(e.target && e.target.closest && e.target.closest("#notesPanel, #moodleSide, .mdl-pop, #chartOverlay")); }, true);
function closeOnOutsideClick(panelId, wrapId) {
  document.addEventListener("click", (e) => {
    const p = $(panelId);
    if (panelId === "notesPanel" && pressStartedInNotes) return;
    if (!p.classList.contains("open") || !document.contains(e.target)) return;
    if (p.contains(e.target) || $(wrapId).contains(e.target) || e.target.closest("#mobileMenu, #ucaMobileTabs")) return;
    // Le détail d'une note (fenêtre par-dessus le panneau) fait partie du panneau : sa croix ou un clic à côté ne ferme que lui.
    if (e.target.closest && e.target.closest("#gradeDetailOverlay")) return;
    if (panelId === "notesPanel" && e.target.closest && e.target.closest("#moodleSide, .mdl-pop")) return;
    if (panelId === "notesPanel" && e.target.closest && e.target.closest("#tasksPanel, #tasksWrap, #chartOverlay")) return;
    if (panelId === "tasksPanel" && e.target.closest && e.target.closest("#notesPanel, #moodleSide, .mdl-pop")) return;
    p.classList.remove("open");
    if ($("ucaSheetBackdrop")) $("ucaSheetBackdrop").hidden = true;
  });
}
closeOnOutsideClick("absencesPanel", "absencesWrap");

/* ============================= Relevé de notes =============================
   Tableau hiérarchique UE > matière > évaluation (format Odin, voir background.js
   parseNotesText). Construit en DOM : les libellés viennent d'une page externe. */
function fmtNote(v) { return v === null || v === undefined || Number.isNaN(Number(v)) ? "—" : Number(v).toLocaleString("fr-FR", { maximumFractionDigits: 2 }); }
function ntCell(text, cls) {
  const td = document.createElement("td");
  if (cls) td.className = cls;
  td.textContent = text;
  return td;
}
// Note apparue (ou modifiée) depuis moins de N jours (Paramètres, 2 par défaut) : orange ;
// moins de 2N jours : jaune ; ensuite normale. Comparaison numérique : 12 et 12.0 sont la même note.
function noteDays() { return Math.max(1, Number(settings.noteNewDays) || 2); }
// Échelle : nouvelle (< N j, orange), récente (< 2N j, jaune), cette semaine (< 7 j, bleu), il y a quinze jours (< 15 j, violet),
// plus ancienne (rouge). Une note sans date connue (relevé d'avant le suivi) compte comme ancienne.
function noteAgeClass(seenKey, note) {
  if (note == null) return "";
  const seen = seenKey && notesSeen[seenKey];
  if (!seen || !seen.at || Number(seen.note) !== Number(note)) return " note-old";
  const day = 86400000, n = noteDays(), days = (Date.now() - seen.at) / day;
  return days < n ? " note-new" : days < 2 * n ? " note-recent" : days < 7 ? " note-week" : days < 15 ? " note-fortnight" : " note-old";
}
(function injectNoteScale() {
  const st = document.createElement("style");
  st.textContent = ".notes-table td.note.note-week{color:#4d9fff!important;font-weight:800}.notes-table td.note.note-fortnight{color:#14b8a6!important;font-weight:800}.notes-table td.note.note-old{color:#e5383b!important}.event-card .ev-note{bottom:7px!important;right:8px!important;line-height:1.15!important;font-size:calc(15px * var(--s,1))!important;overflow:visible!important;z-index:2}.event-card:has(.ev-note){padding-bottom:max(var(--pb,0px),4px)}.day-note{line-height:1.2;padding:2px 3px;overflow:visible}";
  document.head.appendChild(st);
})();
/* Date précise à laquelle l'extension a vu la note apparaître (infobulle au survol) ; vide si la note était déjà là au premier relevé. */
function noteDateTitle(seenKey) {
  const s = seenKey && notesSeen[seenKey];
  if (!s || !s.at) return "";
  const d = new Date(s.at);
  return "Note qui date du " + d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + " à " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}
function noteAgeTitle(cls) {
  const n = noteDays();
  return { " note-new": `Nouvelle note (moins de ${n} jour${n > 1 ? "s" : ""})`, " note-recent": `Note récente (moins de ${2 * n} jours)`, " note-week": "Note de cette semaine (moins de 7 jours)",
    " note-fortnight": "Note d'il y a une à deux semaines (moins de 15 jours)", " note-old": "Note ancienne (plus de 15 jours)" }[cls] || "";
}
/* Légende complète sous le relevé : la couleur d'une note dit depuis quand elle est apparue, pas si elle est bonne.
   Chaque pastille reprend la couleur réellement appliquée par le design affiché. */
function paintNotesLegend() {
  const n = noteDays(), days = (d) => `${d} jour${d > 1 ? "s" : ""}`;
  const ages = [["note-new", "Orange", `moins de ${days(n)}`], ["note-recent", "Jaune", `moins de ${days(2 * n)}`]];
  if (2 * n < 7) ages.push(["note-week", "Bleu", "moins de 7 jours"]);
  if (2 * n < 15) ages.push(["note-fortnight", "Turquoise", "moins de 15 jours"]);
  ages.push(["note-old", "Rouge", "plus ancienne, ou date inconnue"]);
  document.querySelectorAll(".notes-legend").forEach((box) => {
    box.textContent = "";
    box.style.cssText = "display:flex;flex-direction:column;align-items:stretch;gap:5px;white-space:normal;flex:1 1 100%;margin:8px 14px 6px;line-height:1.35;";
    const line = () => { const d = npEl("span", ""); d.style.cssText = "display:flex;flex-wrap:wrap;gap:4px 12px;"; box.appendChild(d); return d; };
    const item = (parent, cls, text) => {
      // Cellule témoin, dans un tableau de notes : elle reçoit les mêmes règles de couleur que les vraies notes.
      const table = npEl("table", "notes-table"); table.style.cssText = "position:absolute;visibility:hidden;width:auto;";
      const cell = table.insertRow().insertCell(); cell.className = "num note note-val " + cls;
      box.appendChild(table);
      const color = getComputedStyle(cell).color; table.remove();
      const it = npEl("span", ""); it.style.cssText = "display:inline-flex;align-items:center;gap:5px;";
      const dot = npEl("i", ""); dot.setAttribute("aria-hidden", "true"); dot.style.cssText = `width:9px;height:9px;border-radius:50%;flex:none;background:${color};`;
      it.append(dot, document.createTextNode(text)); parent.appendChild(it);
    };
    const title = npEl("strong", "", "La couleur dit depuis quand la note est apparue, pas si elle est bonne :");
    box.appendChild(title);
    const first = line();
    ages.forEach(([cls, name, text]) => item(first, cls, `${name} : ${text}`));
    const second = line();
    item(second, "sc-note-ask", "Violet : barème à choisir (sur 20 ou sur N)");
    item(second, "sc-note-done", "Rose : barème choisi (⇄ pour le changer)");
    box.appendChild(npEl("span", "", "Dans le graphique, c'est différent : la couleur y dit le niveau (vert, jaune, orange)."));
  });
}

/* ---- Commentaire personnel sur une note : enregistré sur cet appareil seulement (uca_grade_notes). ---- */
const GRADE_NOTE_MAX = 2000;
let gradeNoteEdit = null;          // { key, label, area, status, timer, dirty }
function flushGradeNote() {
  const ed = gradeNoteEdit;
  if (!ed || !ed.dirty) return;
  clearTimeout(ed.timer); ed.dirty = false;
  const text = ed.area.value.slice(0, GRADE_NOTE_MAX);      // texte brut, jamais interprété comme du HTML
  chrome.storage.local.get("uca_grade_notes", (d) => {
    const all = Object.assign({}, d.uca_grade_notes);
    if (text.trim()) all[ed.key] = { text, at: Date.now(), label: ed.label };
    else delete all[ed.key];
    chrome.storage.local.set({ uca_grade_notes: all }, () => { if (!ed.dirty) ed.status.textContent = text.trim() ? "✓ Enregistré sur cet appareil" : "Commentaire supprimé"; });
  });
}
window.addEventListener("pagehide", flushGradeNote);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushGradeNote(); });
function closeGradeDetail() {
  const overlay = $("gradeDetailOverlay");
  if (!overlay || !overlay.classList.contains("open")) return false;
  flushGradeNote(); gradeNoteEdit = null;
  overlay.classList.remove("open");
  return true;
}
window.ucaHandleBack = () => {                             // bouton « retour » d'Android : ferme la fenêtre du dessus
  if ($("roomBigOverlay")) { closeRoomBig(); return true; }
  if (closeGradeDetail()) return true;
  if ($("chartOverlay")) { closeChartOverlay(); return true; }
  const search = document.querySelector(".mdl-pop .mdl-search");   // menu des matières d'une note Moodle
  if (search) { search.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return true; }
  if ($("phoneOverlay")) { closePhoneModal(); return true; }
  if ($("importLinkOverlay")) { $("importLinkOverlay").remove(); return true; }
  if ($("mobileMenu") && $("mobileMenu").classList.contains("open")) { closeMobileMenu(); return true; }
  if ($("detailOverlay") && $("detailOverlay").classList.contains("open")) { closeDetailAndSaveNote(); return true; }
  if ($("moodleSide")) { closeMoodleSide(); return true; }
  const opened = Object.keys(TOOL_PANELS).filter((id) => $(id) && $(id).classList.contains("open"));
  if (!opened.length) return false;
  if (opened.includes("tasksPanel") && $("tasksBackBtn")) { $("tasksBackBtn").click(); return true; }   // devoirs ouverts depuis les notes : retour aux notes
  closeAllSheets();
  return true;
};
/* Ordinateur : le titre tient sur UNE ligne (la fenêtre s'élargit, puis le texte rétrécit un peu). Téléphone : il passe à la ligne proprement. */
function fitGradeTitle() {
  const overlay = $("gradeDetailOverlay"); if (!overlay || !overlay.classList.contains("open")) return;
  const box = overlay.querySelector(".grade-modal-box"), title = $("gdmTitle");
  const wide = window.innerWidth > 700 && !(typeof isMobileUI === "function" && isMobileUI());
  const set = (el, name, value) => el.style.setProperty(name, value, "important");
  if (!wide) {
    set(box, "width", "min(94vw, 480px)"); set(box, "max-width", "94vw");
    set(title, "white-space", "normal"); set(title, "font-size", "clamp(18px, 5.4vw, 24px)"); set(title, "line-height", "1.25");
    title.style.textWrap = "balance"; set(title, "overflow-wrap", "break-word");
    return;
  }
  set(title, "white-space", "nowrap"); set(title, "line-height", "1.3"); set(title, "overflow", "hidden"); set(title, "text-overflow", "ellipsis");
  title.style.removeProperty("font-size");
  const maxWidth = Math.min(1100, Math.round(window.innerWidth * 0.96));
  let size = Math.min(26, parseFloat(getComputedStyle(title).fontSize) || 22);
  set(title, "font-size", size + "px"); set(box, "max-width", maxWidth + "px"); set(box, "width", "480px");
  const missing = () => title.scrollWidth - title.clientWidth;
  if (missing() > 0) set(box, "width", Math.min(maxWidth, 480 + missing() + 6) + "px");
  while (missing() > 0 && size > 15) { size -= 1; set(title, "font-size", size + "px"); }
}
window.addEventListener("resize", fitGradeTitle);
function openGradeDetailModal(label, row, seenKey, opts) {
  flushGradeNote(); gradeNoteEdit = null;
  let overlay = $("gradeDetailOverlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "gradeDetailOverlay";
    overlay.className = "modal-overlay";
    overlay.style.zIndex = "6000"; // au-dessus du panneau Notes (z-index 150) et de ses feuilles : le détail passe au premier plan
    overlay.innerHTML = `
      <div class="modal grade-modal-box" role="dialog" aria-modal="true" aria-labelledby="gdmTitle">
        <div class="modal-head gdm-head">
          <button type="button" id="gdmBack" aria-label="Retour aux notes">← Retour</button>
          <button class="close-x" id="closeGdm" aria-label="Fermer">✕</button>
          <h3 id="gdmTitle">Évaluation</h3>
        </div>
        <div class="modal-body" id="gdmBody"></div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector("#closeGdm").onclick = (e) => { e.stopPropagation(); closeGradeDetail(); };
    overlay.querySelector("#gdmBack").onclick = (e) => { e.stopPropagation(); closeGradeDetail(); };
    overlay.querySelector("#gdmBack").style.cssText = "justify-self:start;font:inherit;font-size:13px;font-weight:700;color:inherit;background:transparent;border:1px solid currentColor;border-radius:999px;padding:6px 14px;min-height:36px;cursor:pointer;white-space:nowrap;";
    const head = overlay.querySelector(".gdm-head");
    head.style.cssText = "display:grid;grid-template-columns:1fr auto;gap:8px 12px;align-items:center;";
    overlay.querySelector("#closeGdm").style.cssText = "justify-self:end;min-width:40px;min-height:40px;cursor:pointer;";
    const h3 = overlay.querySelector("#gdmTitle"); h3.style.cssText = "grid-column:1 / -1;margin:0;display:block;min-width:0;text-align:left;";
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && overlay.classList.contains("open")) { e.stopPropagation(); closeGradeDetail(); } }, true);
    overlay.onclick = (e) => { e.stopPropagation(); if (e.target === overlay) closeGradeDetail(); };
  }
  $("gdmTitle").textContent = label; $("gdmTitle").title = label;
  const note = row.note != null ? fmtNote(row.note) + " / 20" : "En attente de notation";
  const coeff = row.coeff != null ? fmtNote(row.coeff) : "1.0";
  const moy = row.moy != null ? fmtNote(row.moy) + " / 20" : "—";
  const maxi = row.maxi != null ? fmtNote(row.maxi) + " / 20" : "—";
  const mini = row.mini != null ? fmtNote(row.mini) + " / 20" : "—";
  const diff = (row.note != null && row.moy != null) ? (row.note - row.moy) : null;
  const diffHtml = diff != null ? `<span style="font-weight:700;color:${diff >= 0 ? '#2fd68f' : '#f87171'};">${diff >= 0 ? '+' : ''}${diff.toFixed(2)} pts</span> par rapport à la moyenne de promo` : "";

  $("gdmBody").innerHTML = `
    <div style="background:var(--accent-light, rgba(0,191,165,0.12));border:1px solid var(--accent,#00bfa5);border-radius:12px;padding:14px;text-align:center;margin-bottom:12px;">
      <div style="font-size:11.5px;color:var(--text-dim);font-weight:700;text-transform:uppercase;">Note obtenue</div>
      <div style="font-size:26px;font-weight:900;color:var(--accent,#00bfa5);margin:4px 0;">${note}</div>
      <div style="font-size:12px;color:var(--text);">${diffHtml}</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px;">
      <div style="background:var(--surface,#1e2229);border:1px solid var(--border);padding:9px 11px;border-radius:8px;">
        <span style="color:var(--text-dim);font-size:11px;display:block;">Coefficient</span>
        <strong>${coeff}</strong>
      </div>
      <div style="background:var(--surface,#1e2229);border:1px solid var(--border);padding:9px 11px;border-radius:8px;">
        <span style="color:var(--text-dim);font-size:11px;display:block;">Moyenne promo</span>
        <strong>${moy}</strong>
      </div>
      <div style="background:var(--surface,#1e2229);border:1px solid var(--border);padding:9px 11px;border-radius:8px;">
        <span style="color:var(--text-dim);font-size:11px;display:block;">Note la plus haute</span>
        <strong style="color:#2fd68f;">${maxi}</strong>
      </div>
      <div style="background:var(--surface,#1e2229);border:1px solid var(--border);padding:9px 11px;border-radius:8px;">
        <span style="color:var(--text-dim);font-size:11px;display:block;">Note la plus basse</span>
        <strong style="color:#f87171;">${mini}</strong>
      </div>
    </div>
    <div style="margin-top:12px;font-size:11.5px;color:var(--text-dim);text-align:center;">
      Données officielles synchronisées avec le portail Odin UCA.
    </div>
  `;
  overlay.classList.add("open");
  // Sous le titre d'une évaluation : sa matière, pour savoir à quoi se rattache la note (et son commentaire).
  const parent = seenKey ? seenKey.slice(0, seenKey.indexOf("|")) : "";
  if (parent && parent !== "UE" && parent !== label) {
    const sub = npEl("div", "gdm-sub", parent); sub.title = parent; sub.style.cssText = "font-size:12.5px;color:var(--text-dim);margin:0 0 8px;overflow-wrap:break-word;";
    $("gdmBody").prepend(sub);
  }
  if (seenKey) addGradeNoteEditor($("gdmBody"), seenKey, label, !!(opts && opts.editNote));
  fitGradeTitle(); requestAnimationFrame(fitGradeTitle);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitGradeTitle);
}
function addGradeNoteEditor(body, key, label, focus) {
  const box = npEl("div", "gdm-note"); box.style.cssText = "margin-top:12px;border:1px solid var(--border);border-radius:12px;padding:10px 12px;";
  const head = npEl("label", "", "📝 Mon commentaire sur cette note"); head.htmlFor = "gdmNote"; head.style.cssText = "display:block;font-weight:700;font-size:13px;margin-bottom:6px;";
  const area = npEl("textarea"); area.id = "gdmNote"; area.rows = 3; area.maxLength = GRADE_NOTE_MAX;
  area.placeholder = "Ex. : contrôle de binaire, première année — pourquoi cette note ?";
  area.style.cssText = "display:block;width:100%;box-sizing:border-box;resize:vertical;min-height:76px;font:inherit;font-size:16px;line-height:1.4;color:var(--text);background:var(--surface);border:1px solid var(--border-strong, var(--border));border-radius:8px;padding:8px 10px;";
  const stored = gradeNotes[key];
  area.value = stored ? stored.text : "";
  const foot = npEl("div"); foot.style.cssText = "display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-top:6px;";
  const status = npEl("span", "gdm-note-status", stored && stored.at ? "Enregistré le " + new Date(stored.at).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) + " · sur cet appareil" : "Enregistrement automatique, sur cet appareil seulement");
  status.setAttribute("role", "status"); status.style.cssText = "font-size:11.5px;color:var(--text-dim);flex:1;min-width:0;";
  const erase = npEl("button", "gdm-note-erase", "Effacer"); erase.type = "button"; erase.hidden = !area.value;
  erase.style.cssText = "font:inherit;font-size:12.5px;color:inherit;background:transparent;border:1px solid currentColor;border-radius:8px;padding:5px 12px;min-height:34px;cursor:pointer;";
  const edit = { key, label, area, status, timer: 0, dirty: false };
  const changed = () => {
    edit.dirty = true; erase.hidden = !area.value; status.textContent = "Enregistrement…";
    clearTimeout(edit.timer); edit.timer = setTimeout(flushGradeNote, 400);
  };
  area.addEventListener("input", changed);
  area.addEventListener("blur", flushGradeNote);
  // Effacer demande un second clic : un commentaire ne disparaît pas par accident.
  let armed = 0;
  erase.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!armed) { erase.textContent = "Confirmer l'effacement"; armed = setTimeout(() => { armed = 0; erase.textContent = "Effacer"; }, 4000); return; }
    clearTimeout(armed); armed = 0; erase.textContent = "Effacer";
    area.value = ""; changed(); flushGradeNote();
  });
  foot.append(status, erase); box.append(head, area, foot);
  // Les designs imposent une grande hauteur à leurs zones de texte : ici elle reste compacte, pour tout voir sans défiler.
  area.style.setProperty("height", "78px", "important"); area.style.setProperty("min-height", "78px", "important"); area.style.setProperty("margin", "0", "important");
  const grid = body.querySelector(":scope > div[style*='grid-template-columns']");
  if (grid) grid.after(box); else body.appendChild(box);
  gradeNoteEdit = edit;
  if (focus) setTimeout(() => { area.focus(); area.setSelectionRange(area.value.length, area.value.length); area.scrollIntoView({ block: "nearest" }); }, 60);
}
/* Petit logo « note » dans le tableau, entre le titre et le coefficient : un clic ouvre le commentaire prêt à être modifié. */
function gradeNoteMark(key, label, row) {
  const rec = gradeNotes[key];
  if (!rec) return null;
  const b = npEl("button", "gn-mark"); b.type = "button"; b.dataset.gnKey = key;
  // Dessin intégré : tous les designs n'ont pas le symbole « i-note » (le design animé n'en a aucun).
  b.innerHTML = '<svg class="ic" aria-hidden="true" viewBox="0 0 24 24" style="width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><path d="M5 4.5h14v11l-4.5 4.5H5z"/><path d="M14.5 20v-4.5H19M8.5 9h7M8.5 12.5h4"/></svg>';
  b.title = "Mon commentaire : " + rec.text;
  b.setAttribute("aria-label", `${label} : voir et modifier mon commentaire`);
  b.style.cssText = "flex:none;display:inline-flex;align-items:center;justify-content:center;width:30px;height:28px;padding:0;cursor:pointer;color:#1a1a1a;background:#ffd84d;border:1px solid #8a6d00;border-radius:8px;";
  b.addEventListener("click", (e) => { e.stopPropagation(); openGradeDetailModal(label, row, key, { editNote: true }); });
  b.addEventListener("keydown", (e) => e.stopPropagation());
  return b;
}

/* Barème d'une évaluation « (sur 12.0) » : tant que l'utilisateur n'a pas dit si la note est déjà sur 20 ou sur 12, deux
   boutons sous la ligne ; ensuite le barème choisi suivi d'une flèche pour basculer vite. Les notes sur 20 n'ont rien.
   Renvoie [nœud d'intitulé, nœud de question ou null], ou null si l'évaluation n'est pas concernée. */
function setScale(key, value) {
  const next = Object.assign({}, scales, { [key]: value });
  const panel = $("notesPanel"), top = panel ? panel.scrollTop : 0;
  scales = next; setReleve(releveRaw); renderNotesPanel();
  if (panel) panel.scrollTop = top;
  chrome.storage.local.set({ uca_scales: next });
}
(function injectScaleStyle() {
  const st = document.createElement("style");
  st.textContent = `.sc-ask{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:5px 0 2px;font-size:12px;white-space:normal}
.sc-ask button,.sc-flip{font:inherit;font-size:12px;border:1px solid var(--border,#888);background:var(--surface,transparent);color:var(--text,inherit);border-radius:8px;padding:3px 10px;cursor:pointer;min-height:28px}
.sc-ask button:hover,.sc-flip:hover{border-color:var(--accent,#18b7b0);color:var(--accent,#18b7b0)}
.sc-flip{padding:0 6px!important;margin-left:4px;height:22px!important;min-height:0!important;line-height:18px;vertical-align:baseline;border-radius:8px!important}
.sc-ask button{height:auto!important;min-height:30px!important}
.sc-ask .sc-q{font-weight:700;color:var(--danger,#d93025)}
.sc-line{display:flex;align-items:center;gap:5px;flex:1 1 100%;min-width:0;white-space:nowrap}
.sc-ask .sc-line .sc-q{white-space:nowrap;font-size:clamp(10px,3vw,12px)}
.notes-table tr.has-ask>td{border-bottom:0!important}
.notes-table tr.sc-row>td{text-align:left!important;padding:0 4px 6px 8px!important;white-space:nowrap}
.notes-table tr.sc-row .sc-ask{margin:0}
.sc-arrow{flex:none;display:inline-block;font-size:19px;line-height:1;font-weight:900;color:var(--danger,#d93025);animation:sc-point .6s ease-in-out infinite}
@keyframes sc-point{0%,100%{transform:translateX(-2px)}50%{transform:translateX(4px)}}
@media (prefers-reduced-motion:reduce){.sc-arrow{animation:none}}
.note-val.sc-note-ask,.notes-table td.note.note-val.sc-note-ask,.np-mat .sc-note-ask{color:var(--sc-ask,#a78bfa)!important;font-weight:800}
.note-val.sc-note-done,.notes-table td.note.note-val.sc-note-done,.np-mat .sc-note-done{color:var(--sc-done,#ff4fd8)!important;font-weight:800}
.notes-avg{transition:background-color .15s ease}
.notes-avg:hover,.notes-avg:focus-visible{background:color-mix(in srgb,var(--accent,#18b7b0) 10%,transparent);outline:none}
.notes-avg .na-lbl,.notes-avg .na-val{white-space:nowrap}
.notes-avg .na-arrow{display:inline-block;margin-left:4px;font-size:1.05em}
.np-ue-dropdown{padding:8px 0 12px;border-bottom:1px solid var(--border,rgba(128,128,128,.28));margin-bottom:4px}
.np-ue-dropdown .np-ue-hint{padding:2px 16px 6px;font-size:.82em;opacity:.85}
.np-ue-dropdown .np-ue-sub{padding:4px 16px 2px;font-size:.88em;font-weight:800}
.np-ue-dropdown .np-ue-list{list-style:none;margin:6px 0 0;padding:0 16px;display:flex;flex-direction:column;gap:2px;font-size:13px}
.np-ue-dropdown .np-ue-link{display:flex;gap:8px;align-items:center;min-height:32px;border-radius:8px;padding:2px 6px}
.np-ue-dropdown .np-ue-link:hover{background:color-mix(in srgb,var(--accent,#18b7b0) 10%,transparent)}
.np-bar-actions{display:inline-flex;align-items:center;gap:6px;flex:none;margin-left:auto}
.np-bar-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:26px;padding:0 8px;border-radius:7px;border:1px solid currentColor;background:transparent;color:inherit;font:inherit;font-size:12px;font-weight:700;cursor:pointer;flex:none;opacity:.82;transition:opacity .15s,background-color .15s}
.np-bar-btn:hover,.np-bar-btn:focus-visible{opacity:1;background:color-mix(in srgb,var(--accent,#18b7b0) 14%,transparent);outline:none}
.np-bar-close{width:26px;padding:0;font-size:14px}
.ue-count{display:inline-block;white-space:nowrap;font-weight:800;line-height:1.45;padding:0 9px;border-radius:999px;background:#e2e8f0;color:#0f172a;border:1px solid rgba(15,23,42,.14)}.ue-count .ue-ok{color:#166534}.ue-count .ue-ko{color:#e5383b;margin-left:.5em}.ue-count.ue-s-all{background:#bbf7d0;border:2px solid #16a34a}.ue-count.ue-s-eq{background:#fed7aa;border:2px solid #f97316}.ue-count.ue-s-less{background:#fecaca;border:2px solid #dc2626}.ue-count.ue-s-all .ue-ok,.ue-count.ue-s-eq .ue-ok,.ue-count.ue-s-less .ue-ok{color:#14532d}.ue-count.ue-s-all .ue-ko,.ue-count.ue-s-eq .ue-ko,.ue-count.ue-s-less .ue-ko{color:#a30d17}
.notes-avg-badge:has(.ue-count){background:transparent!important;border:0!important;padding:0!important;margin-left:4px!important}.notes-avg-badge .ue-count,.notes-avg-inline .ue-count{font-size:.92em;padding:0 7px}.notes-avg-badge .ue-ko{margin-left:.3em}`;
  document.head.appendChild(st);
})();
function scaleBlock(key, ev, label, inTable) {
  if (!ev || !ev.max || ev.max === 20 || (ev.note == null && ev.rawNote == null)) return null;
  const fmtMax = (n) => String(n).replace(".", ",");
  const title = document.createElement("span");
  // Le barème est toujours rajouté par ce bloc : on retire celui de l'intitulé (« (sur 22.0) ») pour ne pas l'afficher deux fois.
  title.append(document.createTextNode(String(label).replace(/\s*\(\s*sur\s*\d+(?:[.,]\d+)?\s*\)/i, "")));
  let ask = null;
  if (ev.choice == null) {
    title.append(document.createTextNode(` (sur ${fmtMax(ev.max)})`));
    ask = document.createElement("div"); ask.className = "sc-ask";
    const q = document.createElement("span"); q.className = "sc-q"; q.textContent = `Cette note (${fmtNote(ev.rawNote)}) est sur combien ?`;
    const arrow = npEl("span", "sc-arrow", "➜"); arrow.setAttribute("aria-hidden", "true");
    const line = npEl("span", "sc-line"); line.append(arrow, q);
    ask.appendChild(line);
    [20, ev.max].forEach((v) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = "sur " + fmtMax(v);
      b.addEventListener("click", (e) => { e.stopPropagation(); setScale(key, v); });
      ask.appendChild(b);
    });
  } else {
    title.append(document.createTextNode(` (sur ${fmtMax(ev.choice)})`));
    const other = ev.choice === 20 ? ev.max : 20;
    const flip = document.createElement("button"); flip.type = "button"; flip.className = "sc-flip"; flip.textContent = "⇄";
    flip.title = `Changer : passer en « sur ${fmtMax(other)} »`;
    flip.setAttribute("aria-label", `Barème de ${label} : actuellement sur ${fmtMax(ev.choice)}, passer sur ${fmtMax(other)}`);
    flip.addEventListener("click", (e) => { e.stopPropagation(); setScale(key, other); });
    title.appendChild(flip);
    if (ev.scaled) title.append(document.createTextNode(` = ${fmtNote(ev.note)} / 20`));
  }
  return [title, ask];
}

function ntRow(cls, label, row, seenKey) {
  const tr = document.createElement("tr");
  tr.className = cls + " clickable-grade-row";
  tr.title = "Cliquer pour voir le détail de cette évaluation";
  tr.addEventListener("click", () => {
    openGradeDetailModal(label, row, seenKey);
  });
  const lblTd = ntCell(label, "lbl");
  let ask = null;
  if (cls.startsWith("eval-row")) { const sc = scaleBlock(seenKey, row, label, true); if (sc) { lblTd.textContent = ""; lblTd.append(sc[0]); ask = sc[1]; } }
  const mark = gradeNoteMark(seenKey, label, row);
  if (mark) {
    const line = npEl("div"); line.style.cssText = "display:flex;gap:8px;align-items:center;justify-content:space-between;";
    const text = npEl("div"); text.style.cssText = "min-width:0;"; text.append(...lblTd.childNodes);
    line.append(text, mark); lblTd.appendChild(line);
  }
  tr.appendChild(lblTd);
  tr.appendChild(ntCell(fmtNote(row.coeff), "num"));
  const ageCls = noteAgeClass(seenKey, row.rawNote !== undefined ? row.rawNote : row.note);
  const noteTd = ntCell(fmtNote(row.note), "num note note-val" + ageCls);
  if (ageCls) noteTd.title = noteDateTitle(seenKey) || noteAgeTitle(ageCls);
  // Note dont le barème peut changer (sur 20 ou sur N) : violette tant que l'étudiant n'a pas répondu, rose ensuite.
  if (cls.startsWith("eval-row") && row.max && row.max !== 20 && (row.note != null || row.rawNote != null)) {
    const asked = row.choice == null;
    noteTd.classList.add(asked ? "sc-note-ask" : "sc-note-done");
    noteTd.title = asked ? "Barème à confirmer : réponds « sur 20 » ou « sur " + String(row.max).replace(".", ",") + " »" : "Barème choisi (⇄ pour le changer)";
  }
  tr.appendChild(noteTd);
  tr.appendChild(ntCell(fmtNote(row.moy), "num"));
  tr.appendChild(ntCell(fmtNote(row.maxi), "num"));
  tr.appendChild(ntCell(fmtNote(row.mini), "num"));
  if (!ask) return tr;
  tr.classList.add("has-ask");
  const askRow = npEl("tr", "sc-row"), askCell = npEl("td");
  askCell.colSpan = tr.children.length; askCell.appendChild(ask); askRow.appendChild(askCell);
  const both = document.createDocumentFragment(); both.append(tr, askRow);
  return both;
}
// Odin ne remplit souvent la note de matière/UE qu'au jury de semestre ("-" avant ça) :
// on la reconstruit depuis le niveau en dessous avec le Coeff de chaque ligne du tableau
// (éval -> matière -> UE), jamais avec un poids par défaut inventé.
const weightedAvg = UCA_GRADES.weightedAvg;
const matiereEffectiveNote = UCA_GRADES.matiereNote;
const ueEffectiveNote = UCA_GRADES.ueNote;
function generalAverage() { return UCA_GRADES.generalAvg(releveNotes); }
/* Nombre d'UE validées / non validées, affiché à la place de la moyenne générale. */
function ueCountState(v) { return { green: "ue-s-all", orange: "ue-s-eq", red: "ue-s-less" }[ueTone(v.ok, v.total)]; }
function ueCountHtml(v) { return `<span class="ue-count ${ueCountState(v)}"><span class="ue-ok" title="UE validées">✓ ${v.ok}</span><span class="ue-ko" title="UE non validées">✗ ${v.ko}</span></span>`; }
/* Couleur d'un nombre d'UE validées, quel que soit le total (3 ou 20) : toutes = vert, au moins la moitié = orange, moins = rouge. */
function ueTone(ok, total) { return ok >= total ? "green" : ok * 2 >= total ? "orange" : "red"; }
function ueBadge(ok, total, text) {
  const tone = ueTone(ok, total), b = document.createElement("span");
  b.className = "ue-badge ue-" + tone; b.textContent = text;
  b.style.cssText = "display:inline-block;border-radius:6px;padding:0 7px;font-weight:800;" + { green: "background:#157a4c;color:#fff;", orange: "background:#ff8a00;color:#1a1200;", red: "background:#c1121f;color:#fff;" }[tone];
  return b;
}
function ueCountLabel(v) { return `${v.ok} UE validée${v.ok > 1 ? "s" : ""}, ${v.ko} non validée${v.ko > 1 ? "s" : ""}`; }


/* ---- Outils de la fenêtre Notes : examens à venir, simulateur d'objectif, évolution ----
   Construits avec les classes communes (.fp-h, .fp-search, .fp-empty) : chaque design les habille. */
function npEl(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
const NP_ROW = "display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:4px 16px;font-size:13px;";
const NP_EXAM = "display:flex;flex-direction:column;gap:1px;padding:5px 16px;font-size:13px;line-height:1.35;";
/* Les fenêtres des designs ont leurs propres fonds (parfois sombres même en thème clair) : le texte des
   blocs ajoutés suit la luminosité réelle du fond de la fenêtre Notes, pas le thème de la page. */
function panelInk() {
  let n = $("notesPanel");
  while (n) {
    const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(n).backgroundColor || "");
    if (m) {
      const [r, g, b, al] = m[1].split(",").map((x) => parseFloat(x));
      if (al === undefined || al > 0.5) return (0.299 * r + 0.587 * g + 0.114 * b) < 140 ? "#ececec" : "#1f1f1f";
    }
    n = n.parentElement;
  }
  return "#1f1f1f";
}
/* La couleur du texte dépend du fond réel de la fenêtre, qui n'est connu qu'une fois celle-ci ouverte : on la recalcule
   à chaque ouverture (classe « open ») et après sa transition, sinon le texte reste clair sur fond blanc. */
function reinkNotes() {
  const ink = panelInk();
  document.querySelectorAll("#npContent .np-inked").forEach((n) => {
    n.style.color = ink;
    n.querySelectorAll(".fp-h, .fp-empty").forEach((e) => { e.style.color = ink; });
  });
}
function inkify(node) {
  if (!node) return node;
  const ink = panelInk();
  node.classList.add("np-inked");
  node.style.color = ink;
  node.querySelectorAll(".fp-h, .fp-empty").forEach((e) => { e.style.color = ink; e.style.opacity = ".72"; });
  return node;
}
function daysUntil(ev) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((new Date(ev.year, ev.month, ev.day) - t) / 86400000);
}
function countdownText(n) { return n <= 0 ? "Aujourd'hui" : n === 1 ? "Demain" : `Dans ${n} jours`; }
function upcomingExams() {
  const now = Date.now();
  return events.filter((ev) => UCA_TOOLS.typeOf(ev.title) === "Examen" && new Date(ev.year, ev.month, ev.day, ev.endH, ev.endM).getTime() > now)
    .sort((a, b) => new Date(a.year, a.month, a.day, a.startH, a.startM) - new Date(b.year, b.month, b.day, b.startH, b.startM)).slice(0, 12);
}
function examsBlock() {
  const exams = upcomingExams();
  if (!exams.length) return null;
  const box = npEl("div", "np-exams");
  box.appendChild(npEl("div", "fp-h", "Examens à venir"));
  exams.forEach((ev) => {
    const row = npEl("div", "np-exam"); row.style.cssText = NP_EXAM;
    const left = npEl("b", "", ev.title);
    const hm = `${String(ev.startH).padStart(2, "0")}h${String(ev.startM).padStart(2, "0")}`;
    const date = new Date(ev.year, ev.month, ev.day).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
    const right = npEl("span", "", `${countdownText(daysUntil(ev))} · ${date} ${hm}${ev.room ? " · " + ev.room : ""}`);
    right.style.opacity = ".85";
    row.append(left, right); box.appendChild(row);
    // Un clic ouvre le jour de l'examen dans l'agenda.
    row.tabIndex = 0; row.setAttribute("role", "button"); row.style.cursor = "pointer"; row.title = "Voir ce jour dans l'agenda";
    const go = () => goToEvent(ev);
    row.addEventListener("click", go); row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  });
  return box;
}

/* Les examens à venir ne sont plus listés dans la fenêtre Notes : un bouton ouvre le panneau « À faire et examens » (celui du
   bouton Devoirs), qui les affiche déjà avec leur compte à rebours. La fenêtre Notes se referme, comme pour tout autre outil. */
function examsButtonBlock() {
  const n = upcomingExams().length;
  if (!n) return null;
  const box = npEl("div", "np-exams-open"); box.style.cssText = "padding:8px 16px 0;display:flex;flex-direction:column;gap:6px;";
  const b = npEl("button", "", `📅 Ouvrir les examens à venir (${n})`); b.type = "button"; b.id = "examsOpenBtn";
  b.style.cssText = MOODLE_BTN_CSS + "display:flex;width:100%;max-width:100%;align-items:center;gap:8px;justify-content:space-between;box-sizing:border-box;text-align:left;white-space:normal;";
  b.setAttribute("aria-label", `Ouvrir les ${n} examen${n > 1 ? "s" : ""} à venir dans le panneau À faire et examens`);
  const arrow = npEl("span", "", "›"); arrow.setAttribute("aria-hidden", "true"); arrow.style.cssText = "font-weight:800;flex:none;";
  b.appendChild(arrow);
  b.addEventListener("click", (e) => { e.stopPropagation(); openToolPanel("tasksPanel", isMobileUI(), { back: true }); });
  const ep = npEl("button", "", examArrowsMode ? "🎯 Masquer les flèches d'examens" : "🎯 Période d'examens"); ep.type = "button"; ep.id = "notesExamPeriodBtn";
  ep.style.cssText = MOODLE_BTN_CSS + "display:flex;width:100%;max-width:100%;align-items:center;justify-content:center;box-sizing:border-box;";
  ep.addEventListener("click", (e) => { e.stopPropagation(); toggleExamPeriod(); });
  box.append(b, ep);
  return box;
}

/* Compositions prédéfinies pour simuler : des évaluations FICTIVES (sans note) ajoutées à chaque matière dont la note n'est pas déjà fixée
   par le jury. Rien n'est enregistré : c'est un calcul « et si… ». Chaque ligne = [intitulé, coefficient]. */
const SIM_PRESETS = [
  { id: "none", label: "Mon relevé tel quel (évaluations réelles à venir)", evals: [] },
  { id: "ds1", label: "1 DS final par matière (coeff 2)", evals: [["DS final", 2]] },
  { id: "ds1c3", label: "1 DS final par matière (coeff 3)", evals: [["DS final", 3]] },
  { id: "exam", label: "Un examen final seul (coeff 4)", evals: [["Examen final", 4]] },
  { id: "ctrl2", label: "2 contrôles (coeff 1 + coeff 2)", evals: [["Contrôle 1", 1], ["Contrôle 2", 2]] },
  { id: "tpdsproj", label: "TP noté (1) + DS (2) + projet (2)", evals: [["TP noté", 1], ["DS", 2], ["Projet", 2]] },
  { id: "qcm3", label: "3 QCM (coeff 0,5 chacun)", evals: [["QCM 1", 0.5], ["QCM 2", 0.5], ["QCM 3", 0.5]] },
  { id: "sae", label: "SAÉ : livrable (1) + soutenance (2)", evals: [["Livrable", 1], ["Soutenance", 2]] },
  { id: "oral-ecrit", label: "Oral (1) + écrit (2)", evals: [["Oral", 1], ["Écrit", 2]] },
  { id: "rattrapage", label: "Rattrapage : 1 évaluation (coeff 3)", evals: [["Rattrapage", 3]] },
  { id: "dernier", label: "Un dernier contrôle (coeff 1)", evals: [["Dernier contrôle", 1]] },
  { id: "dm2", label: "2 devoirs maison (coeff 0,5 chacun)", evals: [["Devoir maison 1", 0.5], ["Devoir maison 2", 0.5]] },
  { id: "semestre", label: "Semestre complet à refaire : 4 évaluations (1, 1, 2, 2)", evals: [["Éval 1", 1], ["Éval 2", 1], ["Éval 3", 2], ["Éval 4", 2]] },
  { id: "pondere", label: "Une grosse évaluation (coeff 5)", evals: [["Grosse évaluation", 5]] },
  { id: "custom", label: "Personnalisée (nombre et coefficient à choisir)", evals: null },
];
function simPresetEvals() {
  const pr = SIM_PRESETS.find((x) => x.id === simPreset) || SIM_PRESETS[0];
  if (pr.evals) return pr.evals;
  const n = Math.max(1, Math.min(8, Math.round(simCustomN) || 1)), c = Math.max(0.5, Math.min(10, Number(simCustomCoeff) || 1));
  return Array.from({ length: n }, (_, i) => ["Éval " + (i + 1), c]);
}
/* Relevé sur lequel simuler : le vrai, ou le vrai + les évaluations fictives de la composition choisie. */
function simRel() {
  const add = simPresetEvals();
  if (!add.length || !releveNotes || !releveNotes.ue) return releveNotes;
  return { ...releveNotes, ue: releveNotes.ue.map((ue) => (ue.note != null ? ue : { ...ue, matieres: (ue.matieres || []).map((m) => (m.note != null || !(m.coeff > 0) ? m : { ...m, evals: (m.evals || []).concat(add.map(([label, coeff], i) => ({ label: label + " (simulé)", key: "sim" + i, coeff, note: null, moy: null, maxi: null, mini: null }))) })) })) };
}
function simResultText(r, target, label) {
  const f = fmtNote, n = r.pending, ev = `${n} évaluation${n > 1 ? "s" : ""} à venir (coeff ${f(r.coeff)})`;
  const cur = r.current == null ? "" : ` Actuellement : ${f(r.current)} / 20.`;
  if (r.status === "nothing") return "Aucune évaluation à venir à simuler ici.";
  if (r.status === "reached") return `Objectif déjà atteint : ${f(target)} en ${label}, même avec 0 sur les ${ev}.${cur}`;
  if (r.status === "impossible") return `Impossible d'atteindre ${f(target)} en ${label} : même 20 / 20 sur les ${ev} donne ${r.max == null ? "—" : f(r.max)}.${cur}`;
  return `Il faut au moins ${f(r.needed)} / 20 de moyenne sur les ${ev} pour atteindre ${f(target)} en ${label}.${cur}`;
}
function simulatorBlock() {
  const list = UCA_GRADES.scopes(simRel());
  const box = npEl("div", "np-sim");
  box.appendChild(npEl("div", "fp-h", "Simulateur d'objectif"));
  // Composition d'évaluations fictives : permet de simuler même quand plus rien n'est à venir dans le relevé.
  const comp = npEl("select", "fp-search"); comp.id = "simPreset"; comp.setAttribute("aria-label", "Composition d'évaluations à simuler");
  SIM_PRESETS.forEach((x) => { const o = npEl("option", "", x.label); o.value = x.id; comp.appendChild(o); });
  comp.value = simPreset;
  comp.addEventListener("change", () => { simPreset = comp.value; renderNotesPanel(); });
  box.appendChild(comp);
  if (simPreset === "custom") {
    const cr = npEl("div", "np-sim-row"); cr.style.cssText = NP_ROW + "align-items:center;";
    const nIn = npEl("input", "fp-search"); nIn.id = "simCustomN"; nIn.type = "number"; nIn.min = "1"; nIn.max = "8"; nIn.step = "1"; nIn.value = String(simCustomN); nIn.style.cssText = "width:70px;margin:0;display:inline-block;"; nIn.setAttribute("aria-label", "Nombre d'évaluations");
    const cIn = npEl("input", "fp-search"); cIn.id = "simCustomCoeff"; cIn.type = "number"; cIn.min = "0.5"; cIn.max = "10"; cIn.step = "0.5"; cIn.value = String(simCustomCoeff); cIn.style.cssText = "width:70px;margin:0;display:inline-block;"; cIn.setAttribute("aria-label", "Coefficient de chaque évaluation");
    const upd = () => { simCustomN = parseFloat(nIn.value) || 1; simCustomCoeff = parseFloat(cIn.value) || 1; renderNotesPanel(); };
    nIn.addEventListener("change", upd); cIn.addEventListener("change", upd);
    cr.append(npEl("label", "", "Évaluations"), nIn, npEl("label", "", "de coeff"), cIn);
    box.appendChild(cr);
  }
  if (simPreset !== "none") box.appendChild(npEl("div", "fp-empty", "Simulation : évaluations fictives ajoutées à chaque matière sans note de jury. Rien n'est enregistré."));
  if (!list.length) { box.appendChild(npEl("div", "fp-empty", "Aucune évaluation à venir dans ton relevé : choisis une composition ci-dessus pour simuler.")); return box; }
  if (!list.some((x) => x.id === simScope)) simScope = list[0].id;
  const sel = npEl("select", "fp-search"); sel.id = "simScope"; sel.setAttribute("aria-label", "Matière, UE ou moyenne à viser");
  list.forEach((x) => { const o = npEl("option", "", x.label); o.value = x.id; sel.appendChild(o); });
  sel.value = simScope;
  const row = npEl("div", "np-sim-row"); row.style.cssText = NP_ROW + "align-items:center;";
  const lbl = npEl("label", "", "Objectif (sur 20)"); lbl.htmlFor = "simTarget";
  const inp = npEl("input", "fp-search"); inp.id = "simTarget"; inp.type = "number"; inp.min = "0"; inp.max = "20"; inp.step = "0.5"; inp.value = String(simTarget);
  inp.style.cssText = "width:96px;margin:0;display:inline-block;";
  row.append(lbl, inp);
  const out = npEl("div", "np-sim-out"); out.id = "simOut"; out.setAttribute("role", "status"); out.setAttribute("aria-live", "polite");
  out.style.cssText = "padding:6px 16px 4px;font-size:13px;line-height:1.45;";
  const update = () => {
    const t = Math.max(0, Math.min(20, parseFloat(String(inp.value).replace(",", "."))));
    if (Number.isNaN(t)) { out.textContent = "Entre un objectif entre 0 et 20."; return; }
    simTarget = t; simScope = sel.value;
    out.textContent = simResultText(UCA_GRADES.simulate(simRel(), simScope, t), t, (list.find((x) => x.id === simScope) || {}).label || "");
  };
  sel.addEventListener("change", update); inp.addEventListener("input", update);
  box.append(sel, row, out); update();
  box.appendChild(projectionBlock());
  const prio = prioritiesBlock(() => simTarget);
  box.appendChild(prio.node);
  inp.addEventListener("input", prio.update);
  return box;
}
/* Projection du semestre : moyenne générale selon la note obtenue sur tout le reste. */
function projectionBlock() {
  const rows = UCA_GRADES.projection(simRel(), [6, 8, 10, 12, 14, 16, 18]);
  const node = npEl("div", "np-proj");
  if (!rows.length) return node;
  node.appendChild(npEl("div", "fp-h", "Projection du semestre"));
  const ul = npEl("ul", "np-proj-list"); ul.setAttribute("aria-label", "Moyenne générale selon la note obtenue sur toutes les évaluations à venir");
  ul.style.cssText = "list-style:none;margin:0;padding:0 16px;display:flex;flex-wrap:wrap;gap:6px;";
  rows.forEach((r) => {
    const li = npEl("li", "", `${fmtNote(r.x)} partout → ${fmtNote(r.avg)}`);
    li.style.cssText = "font-size:12.5px;padding:3px 9px;border:1px solid var(--border);border-radius:12px;" + (r.avg >= 10 ? "font-weight:700;" : "color:var(--text-dim);");
    ul.appendChild(li);
  });
  node.appendChild(ul);
  return node;
}
/* Matières à prioriser : celles qui peuvent le plus faire bouger la moyenne générale. */
function prioritiesBlock(getTarget) {
  const node = npEl("div", "np-prio");
  const update = () => {
    node.textContent = "";
    const list = UCA_GRADES.priorities(simRel(), getTarget()).slice(0, 5);
    if (!list.length) return;
    node.appendChild(npEl("div", "fp-h", "Matières à prioriser"));
    const ol = npEl("ol", "np-prio-list"); ol.setAttribute("aria-label", "Matières classées par effet possible sur la moyenne générale");
    ol.style.cssText = "margin:0;padding:0 16px 0 34px;font-size:13px;line-height:1.45;";
    list.forEach((p) => {
      const hint = p.status === "reached" ? "objectif déjà atteint dans la matière" : p.status === "impossible" ? "objectif hors d'atteinte dans la matière" : `il faut ${fmtNote(p.needed)} / 20 pour ${fmtNote(getTarget())} dans la matière`;
      const li = npEl("li", "", `${p.label} : jusqu'à ${fmtNote(p.lever)} pt sur la moyenne générale (${p.pending} évaluation${p.pending > 1 ? "s" : ""}, coeff ${fmtNote(p.coeff)}) — ${hint}.`);
      li.style.marginBottom = "4px";
      ol.appendChild(li);
    });
    node.appendChild(ol);
  };
  update();
  return { node, update };
}

/* Couleur d'une note sur 20 : vert ≥ 14, jaune de 10 à 14, orange sous 10. */
function gradeColor(v) { return v >= 14 ? "#2fd68f" : v >= 10 ? "#ffd23f" : "#ff8c1a"; }
/* Légende des couleurs du graphique des notes : même seuils que gradeColor. */
function gradeLegend() {
  const box = npEl("div", "grade-legend"); box.setAttribute("role", "list");
  box.style.cssText = "display:flex;flex-wrap:wrap;gap:6px 14px;padding:8px 16px 2px;font-size:12.5px;line-height:1.3;";
  [[gradeColor(15), 1, "14 et plus : très bien"], [gradeColor(12), 1, "de 10 à 14 : correct"], [gradeColor(5), 1, "moins de 10 : à améliorer"], ["currentColor", .35, "moyenne de la classe"], ["#a78bfa", 1, "violet : barème à choisir (sur 20 ou sur N)"], ["#ff4fd8", 1, "rose : barème choisi"]].forEach(([c, op, txt]) => {
    const it = npEl("span", ""); it.setAttribute("role", "listitem"); it.style.cssText = "display:inline-flex;align-items:center;gap:6px;";
    const sw = npEl("i", ""); sw.setAttribute("aria-hidden", "true"); sw.style.cssText = `width:12px;height:12px;border-radius:3px;background:${c};opacity:${op};flex:none;`;
    it.append(sw, document.createTextNode(txt)); box.appendChild(it);
  });
  return box;
}
const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs) { const e = document.createElementNS(SVG_NS, tag); Object.keys(attrs || {}).forEach((k) => e.setAttribute(k, attrs[k])); return e; }
/* Largeur en pixels (pas 100 %) : plus il y a de matières, plus le graphique est large et défile à l'horizontale
   dans son cadre, au lieu d'écraser les barres. min-width:100% l'étire quand le cadre est plus large. */
(function injectNotesStyles() {
  if (document.getElementById("ucaNotesExtra")) return;
  const st = document.createElement("style"); st.id = "ucaNotesExtra";
  st.textContent = `
.np-chart-scroll{overflow-x:auto;overscroll-behavior-x:contain;padding-bottom:4px;scrollbar-width:thin;}
.np-chart-scroll svg text.np-lab{cursor:pointer;text-decoration:underline dotted;}
.np-chart-scroll svg text.np-lab:hover,.np-chart-scroll svg text.np-lab:focus{fill:var(--accent);outline:none;}
.np-chart-scroll svg rect.np-bar{cursor:pointer;}
.np-mat-head{display:flex;justify-content:space-between;align-items:baseline;gap:10px;font-weight:700;font-size:13px;}
.np-mat-head .np-mat-name{flex:1 1 auto;min-width:0;overflow-wrap:anywhere;}
.np-mat-head .np-mat-val{flex:0 0 auto;white-space:nowrap;}
.np-arrow{display:inline-block;color:var(--accent);font-weight:900;margin-right:6px;animation:np-point .6s ease-in-out infinite;}
@keyframes np-point{0%,100%{transform:translateX(0)}50%{transform:translateX(7px)}}
.np-mat{scroll-margin-top:72px;}
.np-eval-row{cursor:pointer;border-radius:8px;padding:3px 4px;margin-left:-4px;margin-right:-4px;transition:background .15s;}
.np-eval-row:hover{background:rgba(127,127,127,.12);}
.np-eval-row:focus-visible{outline:2px solid var(--accent,#18b7b0);outline-offset:1px;}
.np-chart-scroll svg text.np-lab{cursor:pointer;}
.np-mat.np-flash{border-radius:8px;animation:np-flash 1.2s ease-out 2;}
@keyframes np-flash{0%{background:rgba(127,127,127,.3)}100%{background:transparent}}
.cal-arrow{position:fixed;z-index:400;pointer-events:none;font-size:26px;line-height:1;font-weight:900;color:var(--accent,#00bfa5);text-shadow:0 1px 3px rgba(0,0,0,.5);animation:cal-bounce .6s ease-in-out infinite;}
@keyframes cal-bounce{0%,100%{transform:translateY(0)}50%{transform:translateY(8px)}}
.cal-target{animation:cal-pulse 1.1s ease-in-out 5;}
@keyframes cal-pulse{0%,100%{box-shadow:0 0 0 0 var(--accent,#00bfa5)}50%{box-shadow:0 0 0 5px var(--accent,#00bfa5)}}
@media (max-width:700px){
  .notes-panel.as-sheet{position:fixed!important;left:20px!important;right:20px!important;top:calc(env(safe-area-inset-top,0px) + 56px)!important;bottom:auto!important;transform:none!important;width:calc(100vw - 40px)!important;max-width:none!important;
    height:calc(100vh - 120px)!important;max-height:calc(100vh - 120px)!important;height:calc(100dvh - 120px)!important;max-height:calc(100dvh - 120px)!important;
    overflow-y:auto!important;overflow-x:hidden!important;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scrollbar-width:thin;border-radius:18px!important;}
  .notes-panel.as-sheet::-webkit-scrollbar{width:6px}
  .notes-panel.as-sheet::-webkit-scrollbar-thumb{background:rgba(127,127,127,.6);border-radius:3px}
  .notes-panel.as-sheet .panel-modal-topbar{position:sticky;top:0;z-index:5;background:var(--surface,#1e2229);}
  .notes-panel.as-sheet .panel-close-x{width:44px;height:44px;min-width:44px;font-size:24px;line-height:1;display:flex;align-items:center;justify-content:center;padding:0;}
}`;
  document.head.appendChild(st);
})();
let npNeed = 0;
/* La fenêtre des notes s'élargit à la largeur du graphique (dans la limite de l'écran) : le défilement horizontal
   n'apparaît que si l'écran lui-même est trop étroit. */
function fitNotesPanel() {
  const p = $("notesPanel"); if (!p) return;
  notesProgrammaticAt = performance.now();
  if (p.dataset.userSized === "1") return;          // largeur choisie par l'utilisateur : jamais écrasée par l'ajustement automatique
  if (window.innerWidth <= 700 || npNeed <= 440) { p.style.removeProperty("max-width"); p.style.removeProperty("width"); return; }
  const w = Math.round(Math.min(npNeed + 84, window.innerWidth * 0.96));
  p.style.setProperty("max-width", w + "px", "important"); p.style.setProperty("width", w + "px", "important");
}
function chartSvg(w, h) {
  npNeed = Math.max(npNeed, w);
  const svg = svgEl("svg", { viewBox: `0 0 ${w} ${h}`, role: "group", width: String(w) });
  // Hauteur plafonnée : sur un panneau large, le graphique grandissait avec la largeur et devenait immense.
  // La largeur minimale est celle du dessin à cette hauteur : une boîte plus large le centrait, avec un grand vide à gauche
  // et la droite hors du cadre. Il remplit le cadre, rétrécit au besoin (jusqu'à 20 %), et ne défile qu'au-delà.
  const maxH = Math.round(Math.min(170, h * 0.78));
  svg.style.cssText = `display:block;margin:4px auto 0;width:100%;min-width:${Math.floor(w * maxH / h * 0.8)}px;max-width:none;max-height:${maxH}px;`;
  return svg;
}
function chartScroll(svg) {
  const sc = npEl("div", "np-chart-scroll"); sc.appendChild(svg); return sc;
}
function svgText(x, y, text, anchor) { const t = svgEl("text", { x, y, "font-size": 10, "text-anchor": anchor || "middle", fill: "currentColor", opacity: ".75" }); t.textContent = text; return t; }
function historyChart() {
  // Moyenne à chaque date où une note est apparue (reconstruite depuis les dates de première vue), fusionnée avec les points de synchro.
  const pts = UCA_GRADES.reconstructHistory(releveNotes, notesSeen, notesHistory);
  // Le dernier point est toujours la moyenne actuelle (même si aucune note datée ni synchro enregistrée : au moins 1 point).
  const cur = generalAverage();
  if (cur != null) { const r = Math.round(cur * 100) / 100; if (!pts.length || pts[pts.length - 1].avg !== r) pts.push({ at: Date.now(), avg: r }); }
  const wrap = npEl("div", "np-chart-body");
  if (pts.length === 1) {
    // Un seul point : on le montre quand même (la courbe apparaît dès la 2e valeur de moyenne).
    const svg1 = chartSvg(300, 90); svg1.setAttribute("aria-label", `Moyenne générale actuelle : ${fmtNote(pts[0].avg)} sur 20`);
    svg1.appendChild(svgEl("line", { x1: 20, x2: 280, y1: 50, y2: 50, stroke: "currentColor", "stroke-opacity": ".15" }));
    svg1.appendChild(svgEl("circle", { cx: 150, cy: 50, r: 5, fill: "var(--accent)" }));
    svg1.appendChild(svgText(150, 36, fmtNote(pts[0].avg) + " / 20", "middle"));
    svg1.appendChild(svgText(150, 74, new Date(pts[0].at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }), "middle"));
    wrap.appendChild(chartScroll(svg1));
  }
  if (pts.length < 2) {
    wrap.appendChild(npEl("div", "fp-empty", pts.length ? `Moyenne actuelle : ${fmtNote(pts[0].avg)} / 20. La courbe se dessine à chaque synchro où ta moyenne change.` : "Pas encore d'historique : la courbe se dessine à chaque synchro où ta moyenne change."));
    return wrap;
  }
  const W = Math.max(300, 60 + pts.length * 46), H = 160, L = 30, Rr = 16, T = 18, B = 26;  // plus il y a de synchros, plus le graphique s'élargit (il défile)
  const lo = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.avg)) - 1)), hi = Math.min(20, Math.ceil(Math.max(...pts.map((p) => p.avg)) + 1));
  const x = (i) => L + (W - L - Rr) * i / (pts.length - 1), y = (v) => T + (H - T - B) * (1 - (v - lo) / Math.max(1, hi - lo));
  const svg = chartSvg(W, H); svg.setAttribute("aria-label", `Évolution de la moyenne générale : de ${fmtNote(pts[0].avg)} à ${fmtNote(pts[pts.length - 1].avg)}`);
  [lo, (lo + hi) / 2, hi].forEach((v) => {
    svg.appendChild(svgEl("line", { x1: L, x2: W - Rr, y1: y(v), y2: y(v), stroke: "currentColor", "stroke-opacity": ".15" }));
    svg.appendChild(svgText(L - 4, y(v) + 3, fmtNote(v), "end"));
  });
  if (lo < 10 && hi > 10) svg.appendChild(svgEl("line", { x1: L, x2: W - Rr, y1: y(10), y2: y(10), stroke: "currentColor", "stroke-opacity": ".4", "stroke-dasharray": "3 3" }));
  svg.appendChild(svgEl("polyline", { points: pts.map((p, i) => `${x(i)},${y(p.avg)}`).join(" "), fill: "none", stroke: "var(--accent)", "stroke-width": 2, "stroke-linejoin": "round" }));
  pts.forEach((p, i) => {
    const c = svgEl("circle", { cx: x(i), cy: y(p.avg), r: 3, fill: "var(--accent)" });
    const tt = svgEl("title"); tt.textContent = `${new Date(p.at).toLocaleDateString("fr-FR")} : ${fmtNote(p.avg)} / 20`; c.appendChild(tt);
    svg.appendChild(c);
  });
  const d = (p) => new Date(p.at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  const step = Math.max(1, Math.ceil(pts.length / Math.floor((W - L) / 62)));
  pts.forEach((p, i) => {
    if (i % step === 0 || i === pts.length - 1) svg.appendChild(svgText(x(i), H - 6, d(p), i === 0 ? "start" : i === pts.length - 1 ? "end" : "middle"));
    if (pts.length <= 12 || i === 0 || i === pts.length - 1) svg.appendChild(svgText(x(i), y(p.avg) - 7, fmtNote(p.avg), "middle"));
  });
  wrap.appendChild(chartScroll(svg));
  // Un clic sur le graphique l'ouvre en grand.
  const zoom = npEl("button", "np-chart-zoom", "⛶ Voir le graphique en grand"); zoom.type = "button"; zoom.id = "chartZoomBtn";
  zoom.style.cssText = MOODLE_BTN_CSS + "margin:6px 0 2px;";
  zoom.addEventListener("click", (e) => { e.stopPropagation(); openChartOverlay(zoom); });
  svg.style.cursor = "zoom-in";
  svg.addEventListener("click", (e) => { e.stopPropagation(); openChartOverlay(zoom); });
  wrap.appendChild(zoom);
  return wrap;
}

/* ---- Évolution de la moyenne, en grand, par-dessus tout : plus haute, plus basse, actuelle ; détail de chaque point ---- */
function historyPoints() {
  const pts = UCA_GRADES.reconstructHistory(releveNotes, notesSeen, notesHistory);
  const cur = generalAverage();
  if (cur != null) { const r = Math.round(cur * 100) / 100; if (!pts.length || pts[pts.length - 1].avg !== r) pts.push({ at: Date.now(), avg: r, now: true }); }
  return pts;
}
/* Notes apparues à ce moment-là (Odin ne les date pas : l'extension retient quand elle les a vues pour la première fois). */
function notesAppearedAt(at) {
  const out = [], seen = new Set();
  ((releveNotes && releveNotes.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => (m.evals || []).forEach((ev) => {
    const key = m.label + "|" + (ev.key || ev.label), rec = notesSeen && notesSeen[key];
    if (ev.note == null || !rec || !rec.at || Math.abs(rec.at - at) > 90000 || seen.has(key)) return;
    seen.add(key); out.push({ matiere: m.label, label: String(ev.label).replace(/\s*\(sur[^)]*\)/i, ""), note: ev.note });
  })));
  return out;
}
let chartOverlayTimer = 0;
function closeChartOverlay() {
  const o = $("chartOverlay"); if (!o) return;
  clearInterval(chartOverlayTimer);
  const from = o._from; o.remove(); document.removeEventListener("keydown", chartOverlayKeys, true);
  const back = from && document.contains(from) ? from : $("chartZoomBtn"); if (back) back.focus();
}
function chartOverlayKeys(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeChartOverlay(); } }
async function openChartOverlay(from) {
  closeChartOverlay();
  const allPts = historyPoints(); if (allPts.length < 2) return;
  const stored = await new Promise((res) => chrome.storage.local.get(["uca_releve_notes_sync", "uca_last_sync"], res));
  const syncAt = Date.parse(stored.uca_releve_notes_sync || stored.uca_last_sync || "") || null;
  const panel = $("notesPanel") || document.body;
  let bg = getComputedStyle(panel).backgroundColor; if (!bg || /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) bg = getComputedStyle(document.body).backgroundColor;
  const ink = panelInk();
  const o = npEl("div", "chart-overlay"); o.id = "chartOverlay"; o._from = from;
  o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); o.setAttribute("aria-label", "Évolution de la moyenne générale");
  o.style.cssText = "position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;";
  const box = npEl("div", "chart-box"); box.style.cssText = `background:${bg};color:${ink};width:min(1200px,100%);max-height:100%;overflow:auto;border-radius:16px;padding:16px;box-sizing:border-box;box-shadow:0 24px 60px rgba(0,0,0,.45);`;
  const head = npEl("div"); head.style.cssText = "display:flex;align-items:center;gap:12px;flex-wrap:wrap;";
  const title = npEl("h2", "", "Évolution de la moyenne générale"); title.style.cssText = "margin:0;font-size:1.25em;flex:0 1 auto;min-width:0;";

  const day = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const full = (t) => new Date(t).toLocaleDateString("fr-FR", { weekday: "long" }) + " " + day(t) + " à " + new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

  // Référence d'année universitaire d'après les notes
  const refDate = new Date((allPts[allPts.length - 1] && allPts[allPts.length - 1].at) || Date.now());
  const yearStart = refDate.getMonth() >= 8 ? refDate.getFullYear() : refDate.getFullYear() - 1;

  // Filtres : Semestre, Trimestre ou Année entière
  const filterWrap = npEl("div", "chart-filters"); filterWrap.id = "chartFilters";
  const slim = window.innerWidth < 700;   // téléphone : les deux listes passent l'une sous l'autre au lieu de déborder
  filterWrap.style.cssText = "display:flex;align-items:center;gap:10px;" + (slim ? "flex-wrap:wrap;width:100%;min-width:0;" : "flex-wrap:nowrap;");
  const selBaseStyle = "font:inherit;font-size:.88em;font-weight:700;border-radius:10px;border:1.5px solid var(--border,rgba(128,128,128,.4));background:transparent;color:inherit;cursor:pointer;outline:none;box-sizing:border-box;height:38px;line-height:1.2;";

  const selType = npEl("select", "np-chart-filter"); selType.id = "chartFilterType"; selType.setAttribute("aria-label", "Type de filtre");
  selType.style.cssText = selBaseStyle + (slim ? "flex:1 1 145px;min-width:0;max-width:100%;" : "min-width:145px;") + "padding:6px 32px 6px 14px;";
  const optAnnee = npEl("option", "", "Année entière"); optAnnee.value = "annee";
  const optSem = npEl("option", "", "Par semestre"); optSem.value = "semestre";
  const optTrim = npEl("option", "", "Par trimestre"); optTrim.value = "trimestre";
  selType.append(optAnnee, optSem, optTrim);

  const selPeriod = npEl("select", "np-chart-filter"); selPeriod.id = "chartFilterPeriod"; selPeriod.setAttribute("aria-label", "Période");
  selPeriod.style.cssText = selBaseStyle + (slim ? "flex:1 1 245px;min-width:0;max-width:100%;" : "min-width:245px;") + "padding:6px 36px 6px 14px;";

  function populatePeriods() {
    selPeriod.innerHTML = "";
    const t = selType.value;
    if (t === "annee") {
      const o1 = npEl("option", "", `Année ${yearStart}–${yearStart + 1}`); o1.value = "annee"; selPeriod.appendChild(o1);
      const hasOutside = allPts.some((p) => p.at < new Date(yearStart, 8, 1).getTime() || p.at > new Date(yearStart + 1, 7, 31, 23, 59, 59, 999).getTime());
      if (hasOutside) { const o2 = npEl("option", "", "Tout l'historique"); o2.value = "all"; selPeriod.appendChild(o2); }
    } else if (t === "semestre") {
      const s1 = npEl("option", "", "Semestre 1 (sept. – janv.)"); s1.value = "s1";
      const s2 = npEl("option", "", "Semestre 2 (févr. – août)"); s2.value = "s2";
      selPeriod.append(s1, s2);
      const m = new Date().getMonth();
      selPeriod.value = (m >= 8 || m <= 0) ? "s1" : "s2";
    } else if (t === "trimestre") {
      const t1 = npEl("option", "", "Trimestre 1 (sept. – nov.)"); t1.value = "t1";
      const t2 = npEl("option", "", "Trimestre 2 (déc. – févr.)"); t2.value = "t2";
      const t3 = npEl("option", "", "Trimestre 3 (mars – août)"); t3.value = "t3";
      selPeriod.append(t1, t2, t3);
      const m = new Date().getMonth();
      selPeriod.value = (m >= 8 && m <= 10) ? "t1" : (m === 11 || m <= 1) ? "t2" : "t3";
    }
  }

  function getRange() {
    const t = selType.value, p = selPeriod.value;
    if (t === "annee") {
      if (p === "all") return { start: -Infinity, end: Infinity };
      return { start: new Date(yearStart, 8, 1, 0, 0, 0, 0).getTime(), end: new Date(yearStart + 1, 7, 31, 23, 59, 59, 999).getTime() };
    }
    if (t === "semestre") {
      if (p === "s1") return { start: new Date(yearStart, 8, 1, 0, 0, 0, 0).getTime(), end: new Date(yearStart + 1, 0, 31, 23, 59, 59, 999).getTime() };
      return { start: new Date(yearStart + 1, 1, 1, 0, 0, 0, 0).getTime(), end: new Date(yearStart + 1, 7, 31, 23, 59, 59, 999).getTime() };
    }
    if (t === "trimestre") {
      if (p === "t1") return { start: new Date(yearStart, 8, 1, 0, 0, 0, 0).getTime(), end: new Date(yearStart, 10, 30, 23, 59, 59, 999).getTime() };
      if (p === "t2") return { start: new Date(yearStart, 11, 1, 0, 0, 0, 0).getTime(), end: new Date(yearStart + 1, 2, 0, 23, 59, 59, 999).getTime() };
      return { start: new Date(yearStart + 1, 2, 1, 0, 0, 0, 0).getTime(), end: new Date(yearStart + 1, 7, 31, 23, 59, 59, 999).getTime() };
    }
    return { start: -Infinity, end: Infinity };
  }

  populatePeriods();
  filterWrap.append(selType, selPeriod);

  const close = npEl("button", "", "✕ Fermer le graphique"); close.type = "button"; close.id = "chartOverlayClose"; close.style.cssText = MOODLE_BTN_CSS + "margin-left:auto;min-height:40px;";
  close.addEventListener("click", closeChartOverlay);
  head.append(title, filterWrap, close); box.appendChild(head);

  const bodyContainer = npEl("div", "chart-body-container");
  box.appendChild(bodyContainer);

  function renderChartBody() {
    bodyContainer.innerHTML = "";
    clearInterval(chartOverlayTimer);
    const range = getRange();
    const pts = allPts.filter((p) => p.at >= range.start && p.at <= range.end);
    if (!pts.length) {
      const emp = npEl("div", "fp-empty", "Aucune note enregistrée pour cette période (" + selPeriod.options[selPeriod.selectedIndex].text + ").");
      emp.style.cssText = "padding:48px 16px;text-align:center;font-size:1.05em;color:inherit;opacity:.85;font-weight:600;";
      bodyContainer.appendChild(emp);
      return;
    }
    const last = pts[pts.length - 1];
    const high = pts.reduce((a, p) => (p.avg > a.avg ? p : a), pts[0]), low = pts.reduce((a, p) => (p.avg < a.avg ? p : a), pts[0]);
    const tiles = npEl("div"); tiles.style.cssText = `display:grid;grid-template-columns:repeat(auto-fit,minmax(${window.innerWidth < 700 ? 135 : 190}px,1fr));gap:10px;margin:14px 0;`;
    const tile = (id, name, value, line, color) => {
      const t = npEl("div"); t.id = id; t.style.cssText = `border:2px solid ${color};border-radius:12px;padding:10px 12px;`;
      const n = npEl("div", "", name); n.style.cssText = "font-size:.82em;font-weight:700;opacity:.85;";
      const v = npEl("div", "chart-tile-value", fmtNote(value) + " / 20"); v.style.cssText = "font-size:1.7em;font-weight:800;";
      const d = npEl("div", "chart-tile-date", line); d.style.cssText = "font-size:.85em;";
      t.append(n, v, d); return t;
    };
    const current = tile("chartNow", (last.now || selType.value === "annee") ? "Moyenne actuelle" : "Dernière moyenne", last.avg, day(last.now && syncAt ? syncAt : last.at), "var(--accent)");
    const ago = npEl("div", "chart-tile-ago", ""); ago.id = "chartSyncAgo"; ago.style.cssText = "font-size:.85em;font-weight:700;"; current.appendChild(ago);
    tiles.append(tile("chartHigh", "Moyenne la plus haute", high.avg, day(high.at), MDL_GREEN), tile("chartLow", "Moyenne la plus basse", low.avg, day(low.at), MDL_RED), current);
    bodyContainer.appendChild(tiles);
    const paintAgo = () => { ago.textContent = syncAt ? "Dernière synchronisation : " + relTimeFr(Date.now() - syncAt) : "Date de la dernière synchronisation inconnue"; };
    if (window.innerWidth < 700) current.style.gridColumn = "1 / -1";
    paintAgo(); chartOverlayTimer = setInterval(paintAgo, 1000);

    if (pts.length < 2) {
      const single = npEl("div", "fp-empty", `Un seul point enregistré pour cette période : ${fmtNote(pts[0].avg)} / 20 le ${day(pts[0].at)}.`);
      single.style.cssText = "padding:32px 16px;text-align:center;font-size:1.05em;";
      bodyContainer.appendChild(single);
      return;
    }

    const stage = npEl("div"); stage.style.cssText = "position:relative;";
    const detail = npEl("div", "chart-detail"); detail.id = "chartPointDetail"; detail.setAttribute("role", "status");
    detail.style.cssText = "margin-top:10px;border:1px solid rgba(127,127,127,.55);border-radius:12px;padding:10px 12px;min-height:5.2em;";
    detail.textContent = "Passe la souris sur un point (ou touche-le) pour voir sa date, ses notes, la moyenne et le nombre d'UE validées.";
    const tip = npEl("div"); tip.id = "chartTip"; tip.hidden = true;
    tip.style.cssText = `position:absolute;pointer-events:none;background:${bg};color:${ink};border:2px solid var(--accent);border-radius:10px;padding:6px 10px;font-size:.85em;font-weight:700;white-space:nowrap;box-shadow:0 8px 20px rgba(0,0,0,.35);z-index:2;`;
    const narrow = window.innerWidth < 700;
    const W = narrow ? 360 : 1000, H = narrow ? 300 : 460, L = narrow ? 34 : 46, Rr = narrow ? 14 : 24, T = narrow ? 18 : 26, B = narrow ? 34 : 40;
    const lo = Math.max(0, Math.floor(low.avg - 1)), hi = Math.min(20, Math.ceil(high.avg + 1));
    const x = (i) => L + (W - L - Rr) * i / (pts.length - 1), y = (v) => T + (H - T - B) * (1 - (v - lo) / Math.max(1, hi - lo));
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "group", "aria-label": `Évolution de la moyenne générale : ${pts.length} points, de ${fmtNote(pts[0].avg)} à ${fmtNote(last.avg)}` });
    svg.style.cssText = "display:block;width:100%;height:auto;min-height:220px;max-height:56vh;";
    const label = (tx, ty, text, anchor, size) => { const t = svgEl("text", { x: tx, y: ty, "font-size": size || 14, "text-anchor": anchor || "middle", fill: "currentColor", opacity: ".8" }); t.textContent = text; return t; };
    const ticks = []; for (let v = lo; v <= hi; v += Math.max(1, Math.ceil((hi - lo) / 6))) ticks.push(v);
    ticks.forEach((v) => { svg.appendChild(svgEl("line", { x1: L, x2: W - Rr, y1: y(v), y2: y(v), stroke: "currentColor", "stroke-opacity": ".15" })); svg.appendChild(label(L - 8, y(v) + 5, fmtNote(v), "end")); });
    if (lo < 10 && hi > 10) svg.appendChild(svgEl("line", { x1: L, x2: W - Rr, y1: y(10), y2: y(10), stroke: "currentColor", "stroke-opacity": ".4", "stroke-dasharray": "5 5" }));
    const guide = svgEl("line", { x1: 0, x2: 0, y1: T, y2: H - B, stroke: "currentColor", "stroke-opacity": ".35", "stroke-dasharray": "3 4", visibility: "hidden" });
    svg.appendChild(guide);
    svg.appendChild(svgEl("polyline", { points: pts.map((p, i) => `${x(i)},${y(p.avg)}`).join(" "), fill: "none", stroke: "var(--accent)", "stroke-width": 3, "stroke-linejoin": "round" }));
    const every = Math.max(1, Math.ceil(pts.length / (narrow ? 4 : 9)));
    pts.forEach((p, i) => {
      if (i % every === 0 || i === pts.length - 1) {
        if (i !== pts.length - 1 && pts.length - 1 - i < every) return;
        svg.appendChild(label(x(i), H - 12, new Date(p.at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }), i === 0 ? "start" : i === pts.length - 1 ? "end" : "middle", 13));
      }
    });
    const dots = [];
    const ueCountFor = (p) => (p.now ? UCA_GRADES.ueValidation(releveNotes) : UCA_GRADES.ueCountAt(releveNotes, notesSeen, p.at));
    const show = (i) => {
      const p = pts[i], prev = i ? pts[i - 1] : null, added = notesAppearedAt(p.at);
      dots.forEach((d, k) => { d.setAttribute("r", k === i ? 9 : 5); });
      guide.setAttribute("x1", x(i)); guide.setAttribute("x2", x(i)); guide.setAttribute("visibility", "visible");
      const diff = prev ? Math.round((p.avg - prev.avg) * 100) / 100 : null;
      const synced = (notesHistory || []).some((h) => h.at === p.at);
      const kind = p.now ? "moyenne actuelle" : synced ? "enregistré lors d'une synchronisation" : "reconstitué d'après la date où les notes sont apparues";
      detail.textContent = "";
      const line = (text, strong) => { const n = npEl("div", "", text); if (strong) n.style.fontWeight = "800"; detail.appendChild(n); return n; };
      line(`Point ${i + 1} sur ${pts.length} · ${full(p.at)} · ${kind}`, true);
      line(`Moyenne générale : ${fmtNote(p.avg)} / 20` + (diff === null ? "" : ` (${diff > 0 ? "+" : ""}${fmtNote(diff)} depuis le point précédent)`));
      const uc = ueCountFor(p), ucPrev = prev ? ueCountFor(prev) : null;
      if (uc.total) {
        const dUe = ucPrev && ucPrev.total ? uc.ok - ucPrev.ok : 0;
        const n = line("UE validées : ", true);
        n.append(ueBadge(uc.ok, uc.total, `${uc.ok} sur ${uc.total}`), (uc.ko ? ` (${uc.ko} non validée${uc.ko > 1 ? "s" : ""})` : " (toutes)") + (dUe ? ` · ${dUe > 0 ? "+" : "−"}${Math.abs(dUe)} depuis le point précédent` : ""));
      }
      if (added.length) { line(`${added.length} note${added.length > 1 ? "s" : ""} apparue${added.length > 1 ? "s" : ""} à ce moment :`); added.slice(0, 8).forEach((n) => line(`• ${n.matiere} — ${n.label} : ${fmtNote(n.note)}`)); if (added.length > 8) line(`… et ${added.length - 8} autre(s)`); }
      else line("Aucune note datée de ce moment (note déjà là au premier relevé, modifiée, ou validation d'une note Moodle).");
      tip.textContent = `${new Date(p.at).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "short" })} · ${fmtNote(p.avg)} / 20` + (uc.total ? " · " : "");
      if (uc.total) tip.appendChild(ueBadge(uc.ok, uc.total, `${uc.ok}/${uc.total} UE validées`));
      tip.hidden = false;
      const r = svg.getBoundingClientRect(), s = stage.getBoundingClientRect(), pt = svg.createSVGPoint(); pt.x = x(i); pt.y = y(p.avg);
      const m = svg.getScreenCTM(), at = m ? pt.matrixTransform(m) : { x: r.left, y: r.top };
      const half = tip.offsetWidth / 2;
      tip.style.left = Math.max(0, Math.min(s.width - tip.offsetWidth, at.x - s.left - half)) + "px";
      tip.style.top = Math.max(0, at.y - s.top - tip.offsetHeight - 14) + "px";
    };
    pts.forEach((p, i) => {
      const dot = svgEl("circle", { cx: x(i), cy: y(p.avg), r: 5, fill: p === high ? MDL_GREEN : p === low ? MDL_RED : "var(--accent)" });
      dots.push(dot); svg.appendChild(dot);
    });
    const colW = (W - L - Rr) / (pts.length - 1);
    pts.forEach((p, i) => {
      const hit = svgEl("rect", { x: x(i) - colW / 2, y: T - 10, width: colW, height: H - T - B + 20, fill: "transparent", class: "chart-hit", tabindex: "0", role: "button", "aria-label": `${full(p.at)} : moyenne ${fmtNote(p.avg)} sur 20` });
      hit.style.cursor = "pointer"; hit.style.outline = "none";
      ["pointerenter", "pointermove", "focus", "click"].forEach((ev) => hit.addEventListener(ev, () => show(i)));
      svg.appendChild(hit);
    });
    stage.append(svg, tip); bodyContainer.append(stage, detail);
    const ueBlock = chartUeStats(syncAt, day); if (ueBlock) bodyContainer.appendChild(ueBlock);
  }

  selType.addEventListener("change", () => { populatePeriods(); renderChartBody(); });
  selPeriod.addEventListener("change", renderChartBody);

  renderChartBody();

  o.appendChild(box);
  o.addEventListener("click", (e) => { e.stopPropagation(); if (e.target === o) closeChartOverlay(); });
  o.addEventListener("pointerdown", (e) => e.stopPropagation());
  document.body.appendChild(o);
  document.addEventListener("keydown", chartOverlayKeys, true);
  close.focus();
}
/* Sous le grand graphique : pour chaque UE, la moyenne la plus basse, la plus haute et l'actuelle, avec leurs dates. */
function chartUeStats(syncAt, day) {
  const ues = UCA_GRADES.competences(releveNotes).items;
  const list = ues.length ? ues.map((u) => ({ label: u.label, name: `${u.short} · ${u.title || u.label}` }))
    : ((releveNotes && releveNotes.ue) || []).map((u) => ({ label: u.label, name: u.label }));
  const now = Date.now();
  const rows = list.map((u) => ({ u, pts: UCA_GRADES.ueHistory(releveNotes, notesSeen, u.label, now) })).filter((r) => r.pts.length);
  if (!rows.length) return null;
  const sec = npEl("section", "chart-ues"); sec.id = "chartUes"; sec.style.cssText = "margin-top:16px;";
  const h = npEl("h3", "", "Par UE : la plus basse, la plus haute, l'actuelle"); h.style.cssText = "margin:0 0 4px;font-size:1.05em;";
  const note = npEl("p", "", "Odin ne date pas les notes : ces valeurs sont reconstituées d'après la date où l'extension a vu chaque note pour la première fois."); note.style.cssText = "margin:0 0 10px;font-size:.82em;opacity:.85;";
  const grid = npEl("div"); grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:10px;";
  rows.forEach(({ u, pts }) => {
    const low = pts.reduce((a, p) => (p.avg < a.avg ? p : a), pts[0]), high = pts.reduce((a, p) => (p.avg > a.avg ? p : a), pts[0]), cur = pts[pts.length - 1];
    const card = npEl("div", "chart-ue"); card.dataset.ue = u.label; card.style.cssText = "border:1px solid rgba(127,127,127,.55);border-radius:12px;padding:10px 12px;";
    const name = npEl("div", "chart-ue-name"); name.style.cssText = "display:flex;gap:8px;align-items:center;font-weight:800;min-height:32px;";
    const text = npEl("span", "", u.name); text.style.cssText = "flex:1;min-width:0;";
    const go = npEl("span", "", "›"); go.setAttribute("aria-hidden", "true"); go.style.cssText = "font-size:1.5em;line-height:1;color:var(--accent);";
    name.append(text, go);
    const cols = npEl("div"); cols.style.cssText = "display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:6px;";
    const col = (cls, title, p, color) => {
      const c = npEl("div", cls); c.style.cssText = `border-top:3px solid ${color};padding-top:4px;`;
      const t = npEl("div", "", title); t.style.cssText = "font-size:.75em;font-weight:700;opacity:.85;";
      const v = npEl("div", "", fmtNote(p.avg)); v.style.cssText = "font-size:1.3em;font-weight:800;";
      const when = p.now ? day(syncAt || p.at) : (p.before ? "avant le " : "") + day(p.at);
      const d = npEl("div", "", when); d.style.cssText = "font-size:.75em;";
      c.append(t, v, d); return c;
    };
    cols.append(col("ue-low", "Plus basse", low, MDL_RED), col("ue-high", "Plus haute", high, MDL_GREEN), col("ue-cur", "Actuelle", cur, "var(--accent)"));
    card.append(name, cols); grid.appendChild(ueLink(card, u.label, u.name));
  });
  sec.append(h, note, grid);
  return sec;
}
function matiereChart(label) {
  const series = UCA_GRADES.matiereSeries(releveNotes, label), wrap = npEl("div", "np-chart-body");
  if (!series.length) { wrap.appendChild(npEl("div", "fp-empty", "Aucune note dans cette matière pour l'instant.")); return wrap; }
  const W = Math.max(360, 40 + series.length * 70), H = 150, L = 24, T = 10, B = 30, gw = (W - L - 8) / series.length, bw = Math.min(22, gw / 2.6);
  const y = (v) => T + (H - T - B) * (1 - v / 20);
  const svg = chartSvg(W, H); svg.setAttribute("aria-label", `Notes de ${label}, comparées à la moyenne de la classe`);
  [0, 10, 20].forEach((v) => {
    svg.appendChild(svgEl("line", { x1: L, x2: W - 8, y1: y(v), y2: y(v), stroke: "currentColor", "stroke-opacity": v === 10 ? ".4" : ".15", "stroke-dasharray": v === 10 ? "3 3" : "" }));
    svg.appendChild(svgText(L - 4, y(v) + 3, v, "end"));
  });
  const gAvg = generalAverage();
  if (gAvg != null) {
    svg.appendChild(svgEl("line", { x1: L, x2: W - 8, y1: y(gAvg), y2: y(gAvg), stroke: "var(--accent)", "stroke-width": 1.4, "stroke-dasharray": "5 4" }));
    svg.appendChild(svgText(W - 8, 8, `- - moy. générale ${fmtNote(gAvg)}`, "end"));
  }
  series.forEach((e, i) => {
    const cx = L + gw * (i + .5);
    const bars = [[cx - bw - 1, e.note, gradeColor(e.note), 1, "Ta note"], [cx + 1, e.moy, "currentColor", .35, "Moyenne de la classe"]];
    bars.forEach(([bx, v, fill, op, what]) => {
      if (v == null) return;
      const r = svgEl("rect", { x: bx, y: y(v), width: bw, height: Math.max(1, y(0) - y(v)), fill, "fill-opacity": op, rx: 2, class: "np-bar" });
      const tt = svgEl("title"); tt.textContent = `${e.label} — ${what} : ${fmtNote(v)} / 20. Toucher pour le détail`; r.appendChild(tt);
      r.addEventListener("click", () => openGradeDetailModal(e.label, e, label + "|" + e.key));
      svg.appendChild(r);
    });
    const t1 = svgText(cx, H - 16, e.label.length > 12 ? e.label.slice(0, 11) + "…" : e.label), t2 = svgText(cx, H - 5, fmtNote(e.note));
    [t1, t2].forEach((tx) => { tx.setAttribute("class", "np-lab"); tx.setAttribute("role", "button"); tx.setAttribute("tabindex", "0"); tx.setAttribute("aria-label", `${e.label} : détail de la note`);
      tx.addEventListener("click", () => openGradeDetailModal(e.label, e, label + "|" + e.key));
      tx.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openGradeDetailModal(e.label, e, label + "|" + e.key); } }); svg.appendChild(tx); });
  });
  wrap.appendChild(chartScroll(svg));
  wrap.appendChild(gradeLegend());
  const legend = npEl("div", "fp-empty", "Barre pleine : ta note · barre claire : moyenne de la classe · trait pointillé : moyenne générale");
  wrap.appendChild(legend);
  return wrap;
}
/* Moyenne de la classe sur toutes les matières : moyenne pondérée (coefficients du relevé) des moyennes de classe. */
function classGeneralAvg() {
  const seen = new Set(), items = [];
  ((releveNotes && releveNotes.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
    if (seen.has(m.label)) return; seen.add(m.label);
    if (m.moy != null) items.push({ note: m.moy, coeff: m.coeff });
  }));
  return UCA_GRADES.weightedAvg(items);
}
const NBSP = "\u00a0";
/* Va à la matière cliquée sous le graphique : défilement doux, flèche animée devant son titre, léger clignotement. */
function goToMatiere(i) {
  const box = document.getElementById("np-mat-" + i);
  if (!box) return;
  document.querySelectorAll("#npContent .np-arrow").forEach((a) => a.remove());
  document.querySelectorAll("#npContent .np-flash").forEach((a) => a.classList.remove("np-flash"));
  box.scrollIntoView({ behavior: "smooth", block: "start" });
  const arrow = npEl("span", "np-arrow", "➜"); arrow.setAttribute("aria-hidden", "true");
  const head = box.querySelector(".np-mat-head");
  if (head) head.insertBefore(arrow, head.firstChild);
  box.classList.add("np-flash");
  setTimeout(() => { arrow.remove(); box.classList.remove("np-flash"); }, 6000);
}
/* Moyenne générale : une barre par matière (ta note + moyenne de la classe en plus clair), le trait pointillé horizontal
   de ta moyenne générale, un trait transparent pour celle de la classe ; les matières du bas sont cliquables. */
function overviewChart() {
  const wrap = npEl("div", "np-chart-body"), seen = new Set(), mats = [];
  ((releveNotes && releveNotes.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
    if (seen.has(m.label)) return; seen.add(m.label);
    const note = UCA_GRADES.matiereNote(m);
    if (note != null) mats.push({ label: m.label, note, moy: m.moy, evals: (m.evals || []).filter((e) => e.note != null) });
  }));
  if (!mats.length) { wrap.appendChild(npEl("div", "fp-empty", "Aucune note pour l'instant.")); return wrap; }
  const gAvg = generalAverage(), cAvg = classGeneralAvg();
  const narrow = window.innerWidth <= 700;
  const W = Math.max(narrow ? 260 : 360, 40 + mats.length * (narrow ? 44 : 64)), H = 200, L = 24, T = 30, B = 58, gw = (W - L - 8) / mats.length, bw = Math.min(20, gw * .38);
  const y = (v) => T + (H - T - B) * (1 - v / 20);
  const svg = chartSvg(W, H);
  svg.setAttribute("aria-label", `Moyenne générale ${gAvg != null ? fmtNote(gAvg) : ""} sur 20, moyenne de la classe et moyenne de chaque matière`);
  [0, 5, 10, 15, 20].forEach((v) => {
    svg.appendChild(svgEl("line", { x1: L, x2: W - 8, y1: y(v), y2: y(v), stroke: "currentColor", "stroke-opacity": ".15" }));
    svg.appendChild(svgText(L - 4, y(v) + 3, v, "end"));
  });
  mats.forEach((m, i) => {
    const cx = L + gw * (i + .5);
    const go = () => goToMatiere(i);
    [[cx - bw - 1, m.note, gradeColor(m.note), 1, "Ta note"], [cx + 1, m.moy, "currentColor", .3, "Moyenne de la classe"]].forEach(([bx, v, fill, op, what]) => {
      if (v == null) return;
      const r = svgEl("rect", { x: bx, y: y(v), width: bw, height: Math.max(1, y(0) - y(v)), fill, "fill-opacity": op, rx: 3, class: "np-bar" });
      const tt = svgEl("title"); tt.textContent = `${m.label} — ${what} : ${fmtNote(v)} / 20`; r.appendChild(tt);
      r.addEventListener("click", go); svg.appendChild(r);
    });
    svg.appendChild(svgText(cx - bw / 2, y(m.note) - 3, fmtNote(m.note)));
    const code = (m.label.match(/^(R|SAE)\d+(\.\d+)*/i) || [m.label.slice(0, 8)])[0];
    const lab = svgText(cx, H - 22, code); lab.setAttribute("transform", `rotate(-40 ${cx} ${H - 22})`); lab.setAttribute("text-anchor", "end");
    lab.setAttribute("class", "np-lab"); lab.setAttribute("role", "button"); lab.setAttribute("tabindex", "0"); lab.setAttribute("aria-label", `Aller à ${m.label}`);
    lab.setAttribute("opacity", "1");
    lab.addEventListener("click", go); lab.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    svg.appendChild(lab);
  });
  if (cAvg != null) {
    svg.appendChild(svgEl("line", { x1: L, x2: W - 8, y1: y(cAvg), y2: y(cAvg), stroke: "currentColor", "stroke-opacity": ".4", "stroke-width": 2, "stroke-dasharray": "2 4" }));
    svg.appendChild(svgText(L, 20, `··· moyenne de la classe ${fmtNote(cAvg)}`, "start"));
  }
  if (gAvg != null) {
    svg.appendChild(svgEl("line", { x1: L, x2: W - 8, y1: y(gAvg), y2: y(gAvg), stroke: "var(--accent)", "stroke-width": 1.6, "stroke-dasharray": "5 4" }));
    svg.appendChild(svgText(L, 8, `- - ta moyenne générale ${fmtNote(gAvg)}`, "start"));
  }
  wrap.appendChild(chartScroll(svg));
  wrap.appendChild(gradeLegend());
  wrap.appendChild(npEl("div", "fp-empty", "Barre pleine : ta note · barre claire : moyenne de la classe · trait pointillé : ta moyenne générale · trait transparent : moyenne générale de la classe. Touche une matière sous le graphique pour y aller."));
  // Les notes de chaque matière, sous le graphique, chacune avec le repère de ta moyenne générale.
  mats.forEach((m, i) => {
    const box = npEl("div", "np-mat"); box.id = "np-mat-" + i; box.style.cssText = "margin-top:12px;";
    const head = npEl("div", "np-mat-head");
    head.append(npEl("span", "np-mat-name", m.label), npEl("span", "np-mat-val", `${fmtNote(m.note)}${NBSP}/${NBSP}20`));
    head.lastChild.style.color = gradeColor(m.note);
    box.appendChild(head);
    m.evals.forEach((e) => {
      const row = npEl("div", ""); row.style.cssText = "display:grid;grid-template-columns:1fr 42px;gap:8px;align-items:center;font-size:12px;margin-top:5px;";
      const left = npEl("div", "");
      const bare = e.label.replace(/\s*\(\s*sur\s*\d+(?:[.,]\d+)?\s*\)/i, "");
      const sc = scaleBlock(m.label + "|" + (e.key || e.label), e, bare, false);
      const titleLine = npEl("div", ""); titleLine.append(sc ? sc[0] : document.createTextNode(bare), document.createTextNode(`${e.coeff != null ? ` · coeff ${fmtNote(e.coeff)}` : ""}${e.moy != null ? ` · classe ${fmtNote(e.moy)}` : ""}`));
      left.append(titleLine); if (sc && sc[1]) left.append(sc[1]);
      const track = npEl("div", ""); track.style.cssText = "position:relative;height:8px;border-radius:4px;background:rgba(127,127,127,.18);margin-top:3px;";
      const fill = npEl("div", ""); fill.style.cssText = `height:100%;width:${Math.max(2, Math.min(100, e.note / 20 * 100))}%;border-radius:4px;background:${gradeColor(e.note)};`;
      track.appendChild(fill);
      if (gAvg != null) { const mark = npEl("div", ""); mark.style.cssText = `position:absolute;top:-3px;bottom:-3px;left:${gAvg / 20 * 100}%;border-left:2px dotted var(--accent);`; mark.title = `Ta moyenne générale ${fmtNote(gAvg)}`; track.appendChild(mark); }
      left.appendChild(track);
      if (e.moy != null) { const ct = npEl("div", ""); ct.style.cssText = `height:5px;border-radius:3px;margin-top:3px;width:${Math.max(2, Math.min(100, e.moy / 20 * 100))}%;background:currentColor;opacity:.3;`; ct.title = `Moyenne de la classe : ${fmtNote(e.moy)}`; left.appendChild(ct); }
      const val = npEl("div", "", fmtNote(e.note)); val.style.cssText = `text-align:right;font-weight:700;color:${gradeColor(e.note)};`;
      // Note à barème (sur 12, sur 25…) : le chiffre est violet tant que le barème n'est pas confirmé, rose ensuite ; la barre garde la couleur de la note.
      if (sc) { val.classList.add(e.choice == null ? "sc-note-ask" : "sc-note-done"); val.title = e.choice == null ? "Barème à confirmer" : "Barème choisi (⇄ pour le changer)"; }
      row.append(left, val); box.appendChild(row);
      // Toute la ligne (titre, barre de progression, note) ouvre le détail : meilleure note, moins bonne, moyenne de la classe…
      row.classList.add("np-eval-row"); row.tabIndex = 0; row.setAttribute("role", "button");
      row.title = "Voir le détail : meilleure note, moins bonne note, moyenne de la classe";
      row.setAttribute("aria-label", `${bare} : ${fmtNote(e.note)} sur 20. Voir le détail`);
      const noteKey = m.label + "|" + (e.key || e.label);
      const mark = gradeNoteMark(noteKey, bare, e);
      if (mark) { mark.style.marginLeft = "8px"; mark.style.verticalAlign = "middle"; titleLine.appendChild(mark); }
      const showDetail = () => openGradeDetailModal(bare, e, noteKey);
      row.addEventListener("click", showDetail);
      row.addEventListener("keydown", (ev) => { if (ev.target === row && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); showDetail(); } });
    });
    wrap.appendChild(box);
  });
  return wrap;
}
/* ---- Compétences (UE) : moyenne de chaque UE, seuil de validation à 10, par semestre et par année ---- */
let compView = false, ueDropdownOpen = false, rankingView = false;
function compBarColor(v) { return v == null ? "currentColor" : v >= 10 ? "#2fd68f" : "#ff8c1a"; }
function yearChart(yr) {
  const ues = yr.ues, n = ues.length, W = Math.max(300, 44 + n * 70), H = 220, L = 28, T = 30, B = 62;
  const gw = (W - L - 10) / n, bw = Math.min(30, gw * .55), y = (v) => T + (H - T - B) * (1 - v / 20);
  const svg = chartSvg(W, H);
  svg.setAttribute("aria-label", `Année ${yr.year} : moyenne de chaque UE sur 20, seuil de validation à 10`);
  [0, 5, 15, 20].forEach((v) => {
    svg.appendChild(svgEl("line", { x1: L, x2: W - 6, y1: y(v), y2: y(v), stroke: "currentColor", opacity: ".15" }));
    svg.appendChild(svgText(L - 4, y(v) + 3, String(v), "end"));
  });
  // Semestres : fond alterné et nom du semestre sous les barres.
  let at = 0;
  yr.sems.forEach((sm, k) => {
    const x0 = L + at * gw, w = sm.ues.length * gw; at += sm.ues.length;
    if (k % 2 === 0) svg.appendChild(svgEl("rect", { x: x0, y: T - 14, width: w, height: H - T - B + 14, fill: "currentColor", opacity: ".06", rx: 6 }));
    svg.appendChild(svgText(x0 + w / 2, H - 8, (w >= 150 ? "Semestre " : "S") + sm.sem + (sm.avg != null ? " · moy. " + fmtNote(sm.avg) : ""), "middle"));
  });
  ues.forEach((u, i) => {
    const cx = L + gw * i + gw / 2, v = u.note;
    if (v != null) {
      const bar = svgEl("rect", { x: cx - bw / 2, y: y(v), width: bw, height: Math.max(2, y(0) - y(v)), rx: 4, fill: compBarColor(v), class: "np-bar" });
      const tt = svgEl("title", {}); tt.textContent = `${u.label} : ${fmtNote(v)} / 20 — ${v >= 10 ? "validée" : "sous 10"}`; bar.appendChild(tt);
      bar.addEventListener("click", (e) => { e.stopPropagation(); goToUe(u.label); });
      svg.appendChild(bar);
      svg.appendChild(svgText(cx, y(v) - 5, fmtNote(v), "middle"));
    } else svg.appendChild(svgText(cx, y(0) - 6, "—", "middle"));
    svg.appendChild(svgText(cx, y(0) + 14, "UE " + u.short.replace(/^\S+\s/, ""), "middle"));
  });
  // Seuil de validation : trait pointillé à 10, par-dessus les barres.
  svg.appendChild(svgEl("line", { x1: L, x2: W - 6, y1: y(10), y2: y(10), stroke: "#18b7b0", "stroke-width": 2, "stroke-dasharray": "6 4" }));
  svg.appendChild(svgText(L - 4, y(10) + 3, "10", "end"));
  const lab = svgText(W - 8, y(10) - 4, "seuil 10", "end"); lab.setAttribute("fill", "#18b7b0"); lab.setAttribute("opacity", "1"); svg.appendChild(lab);
  return chartScroll(svg);
}
/* Depuis « Mes compétences » ou le grand graphique : revient au tableau « Détail des notes », sur la ligne de l'UE. */
function goToUe(label) {
  closeChartOverlay();
  compView = false;
  renderNotesPanel(true);
  const show = () => {
    const row = [...$("npContent").querySelectorAll("tr.ue-row")].find((r) => r.dataset.ue === label);
    if (!row) return;
    if (!row.querySelector(".ue-arrow")) {
      const arrow = npEl("span", "ue-arrow", "➤ "); arrow.setAttribute("aria-hidden", "true"); arrow.style.cssText = "color:var(--accent);font-size:1.15em;";
      row.firstElementChild.prepend(arrow);
    }
    row.classList.add("ue-target"); row.style.outline = "3px solid var(--accent)"; row.style.outlineOffset = "-3px";
    row.scrollIntoView({ block: "center", inline: "nearest" });
  };
  show(); setTimeout(show, 120);
}
/* Rend un élément « lien vers une UE » : cliquable, utilisable au clavier. */
function ueLink(node, label, name) {
  node.setAttribute("role", "button"); node.setAttribute("tabindex", "0");
  node.setAttribute("aria-label", `${name} : voir cette UE dans le tableau des notes`);
  node.style.cursor = "pointer";
  node.addEventListener("click", (e) => { e.stopPropagation(); goToUe(label); });
  node.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goToUe(label); } });
  return node;
}
function competencesView() {
  const wrap = npEl("div", "np-comp");
  const { years } = UCA_GRADES.competences(releveNotes);
  if (!years.length) { wrap.appendChild(npEl("div", "fp-empty", "Aucune UE reconnue (titres de la forme « UE RT 1.1 - … ») dans ton relevé.")); return wrap; }
  wrap.appendChild(npEl("div", "fp-empty", "Chaque UE doit atteindre 10 / 20 de moyenne : le trait pointillé marque ce seuil. Vert : validée · orange : sous 10."));
  years.forEach((yr) => {
    const sec = npEl("section", "np-year"); sec.style.cssText = "margin:12px 0 18px;";
    sec.appendChild(npEl("div", "fp-h", `Année ${yr.year} (BUT ${yr.year})${yr.avg != null ? " — moyenne des UE : " + fmtNote(yr.avg) + " / 20" : ""}`));
    sec.appendChild(yearChart(yr));
    sec.appendChild(npEl("div", "fp-empty", "Moyenne par compétence sur l'année : " + yr.comps.map((c) => `UE ${c.idx} ${c.avg != null ? fmtNote(c.avg) + (c.avg >= 10 ? " ✓" : " ✗") : "—"}`).join(" · ")));
    const ul = npEl("ul", "np-ue-list"); ul.style.cssText = "list-style:none;margin:6px 0 0;padding:0 16px;display:flex;flex-direction:column;gap:2px;font-size:13px;";
    yr.ues.forEach((u) => {
      const li = npEl("li", "");
      const link = npEl("div", "np-ue-link"); link.style.cssText = "display:flex;gap:8px;align-items:center;min-height:36px;";
      const t = npEl("span", "", `${u.short} · ${u.title || u.label}`); t.style.cssText = "flex:1 1 auto;min-width:0;";
      const v = npEl("b", "", u.note == null ? "—" : `${fmtNote(u.note)} ${u.note >= 10 ? "✓ validée" : "✗ sous 10"}`); v.style.cssText = `white-space:nowrap;color:${compBarColor(u.note)};`;
      const arrow = npEl("span", "np-ue-go", "›"); arrow.setAttribute("aria-hidden", "true"); arrow.style.cssText = "flex:none;font-size:1.5em;font-weight:800;line-height:1;color:var(--accent);";
      link.append(t, v, arrow); li.appendChild(ueLink(link, u.label, `${u.short} ${u.title || ""}`.trim())); ul.appendChild(li);
    });
    sec.appendChild(ul);
    wrap.appendChild(sec);
  });
  return wrap;
}
/* Graphique déroulant des UE validées (seuil à 10/20), affiché sous la barre « UE validées ». */
function ueFallbackChart(ues) {
  const n = ues.length, W = Math.max(300, 44 + n * 70), H = 200, L = 28, T = 30, B = 52;
  const gw = (W - L - 10) / n, bw = Math.min(30, gw * .55), y = (v) => T + (H - T - B) * (1 - v / 20);
  const svg = chartSvg(W, H);
  svg.setAttribute("aria-label", "Moyenne de chaque UE sur 20, seuil de validation à 10");
  [0, 5, 15, 20].forEach((v) => {
    svg.appendChild(svgEl("line", { x1: L, x2: W - 6, y1: y(v), y2: y(v), stroke: "currentColor", opacity: ".15" }));
    svg.appendChild(svgText(L - 4, y(v) + 3, String(v), "end"));
  });
  ues.forEach((u, i) => {
    const cx = L + gw * i + gw / 2, v = u.note;
    if (v != null) {
      const bar = svgEl("rect", { x: cx - bw / 2, y: y(v), width: bw, height: Math.max(2, y(0) - y(v)), rx: 4, fill: compBarColor(v), class: "np-bar" });
      const tt = svgEl("title", {}); tt.textContent = `${u.label} : ${fmtNote(v)} / 20 — ${v >= 10 ? "validée" : "sous 10"}`; bar.appendChild(tt);
      bar.addEventListener("click", (e) => { e.stopPropagation(); goToUe(u.label); });
      svg.appendChild(bar);
      svg.appendChild(svgText(cx, y(v) - 5, fmtNote(v), "middle"));
    } else svg.appendChild(svgText(cx, y(0) - 6, "—", "middle"));
    const short = (u.label || "").replace(/\s*[-–—:].*$/, "").trim().slice(0, 10) || `UE ${i + 1}`;
    const lab = svgText(cx, y(0) + 16, short, "middle");
    lab.setAttribute("class", "np-lab"); lab.setAttribute("role", "button"); lab.setAttribute("tabindex", "0");
    lab.addEventListener("click", (e) => { e.stopPropagation(); goToUe(u.label); });
    lab.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goToUe(u.label); } });
    svg.appendChild(lab);
  });
  svg.appendChild(svgEl("line", { x1: L, x2: W - 6, y1: y(10), y2: y(10), stroke: "#18b7b0", "stroke-width": 2, "stroke-dasharray": "6 4" }));
  svg.appendChild(svgText(L - 4, y(10) + 3, "10", "end"));
  const lab = svgText(W - 8, y(10) - 4, "seuil 10", "end"); lab.setAttribute("fill", "#18b7b0"); lab.setAttribute("opacity", "1"); svg.appendChild(lab);
  return chartScroll(svg);
}
function ueValidationChart() {
  const box = npEl("div", "np-ue-dropdown"); box.id = "ueDropdownBody";
  box.appendChild(npEl("div", "np-ue-hint", "Seuil de validation : 10 / 20 (trait pointillé). Vert : validée · orange : sous 10."));
  const { years } = UCA_GRADES.competences(releveNotes);
  const appendUeRows = (ues, labelFn) => {
    const ul = npEl("ul", "np-ue-list");
    ues.forEach((u) => {
      const li = npEl("li", "");
      const link = npEl("div", "np-ue-link");
      const t = npEl("span", "", labelFn(u)); t.style.cssText = "flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
      const v = npEl("b", "", u.note == null ? "—" : `${fmtNote(u.note)} ${u.note >= 10 ? "✓" : "✗"}`);
      v.style.cssText = `white-space:nowrap;color:${compBarColor(u.note)};`;
      const arrow = npEl("span", "np-ue-go", "›"); arrow.setAttribute("aria-hidden", "true");
      arrow.style.cssText = "flex:none;font-size:1.35em;font-weight:800;line-height:1;color:var(--accent);";
      link.append(t, v, arrow);
      li.appendChild(ueLink(link, u.label, labelFn(u)));
      ul.appendChild(li);
    });
    box.appendChild(ul);
  };
  if (years.length) {
    years.forEach((yr) => {
      if (years.length > 1 || yr.avg != null) {
        box.appendChild(npEl("div", "np-ue-sub", `Année ${yr.year} (BUT ${yr.year})${yr.avg != null ? " — moy. " + fmtNote(yr.avg) + " / 20" : ""}`));
      }
      box.appendChild(yearChart(yr));
      appendUeRows(yr.ues, (u) => `${u.short} · ${u.title || u.label}`);
    });
  } else {
    const ues = ((releveNotes && releveNotes.ue) || []).map((u) => ({ label: u.label, note: UCA_GRADES.ueNote(u) }));
    if (!ues.length) { box.appendChild(npEl("div", "fp-empty", "Aucune UE disponible.")); return box; }
    box.appendChild(ueFallbackChart(ues));
    appendUeRows(ues, (u) => u.label);
  }
  return box;
}
/* Classement des matières de la plus faible à la meilleure. */
function rankingViewBlock() {
  const wrap = npEl("div", "np-ranking"); wrap.style.cssText = "padding:4px 16px 12px;";
  const seen = new Set(), items = [];
  ((releveNotes && releveNotes.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
    if (seen.has(m.label)) return; seen.add(m.label);
    const note = UCA_GRADES.matiereNote(m);
    if (note != null && isFinite(note)) items.push({ label: m.label, note, idx: items.length });
  }));
  items.sort((a, b) => a.note - b.note);
  if (!items.length) { wrap.appendChild(npEl("div", "fp-empty", "Aucune matière notée pour l'instant.")); return wrap; }
  const ul = npEl("ul", "np-rank-list"); ul.style.cssText = "list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:4px;font-size:13px;";
  items.forEach((it, pos) => {
    const li = npEl("li", "np-rank-row");
    li.style.cssText = "display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--border,rgba(128,128,128,.28));border-radius:9px;cursor:pointer;";
    const rk = npEl("span", "", `#${pos + 1}`); rk.style.cssText = "font-weight:800;opacity:.7;min-width:26px;";
    const nm = npEl("span", "", it.label); nm.style.cssText = "flex:1 1 auto;min-width:0;";
    const val = npEl("b", "", `${fmtNote(it.note)} / 20`); val.style.cssText = `white-space:nowrap;color:${gradeColor(it.note)};`;
    li.append(rk, nm, val);
    li.tabIndex = 0; li.setAttribute("role", "button");
    const go = () => { rankingView = false; renderNotesPanel(true); goToMatiere(it.idx); };
    li.addEventListener("click", go);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    ul.appendChild(li);
  });
  wrap.appendChild(ul);
  return wrap;
}
/* Comparaison Semestre 1 / Semestre 2 : masquée si le relevé ne permet pas de distinguer deux semestres. */
function semesterCompareBlock() {
  if (!UCA_GRADES.semesterComparison) return null;
  const cmp = UCA_GRADES.semesterComparison(releveNotes);
  if (!cmp) return null;
  const box = npEl("div", "np-sem-cmp"); box.style.cssText = "padding:8px 16px 4px;";
  box.appendChild(npEl("div", "fp-h", `Comparaison Semestre ${cmp.s1.sem} / Semestre ${cmp.s2.sem}`));
  const grid = npEl("div", ""); grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;";
  [cmp.s1, cmp.s2].forEach((s) => {
    const c = npEl("div", "np-sem-card");
    c.style.cssText = "border:1px solid var(--border,rgba(128,128,128,.35));border-radius:10px;padding:8px 10px;";
    c.appendChild(npEl("div", "", `Semestre ${s.sem}`)).style.cssText = "font-size:12px;font-weight:700;opacity:.8;";
    const v = npEl("div", "", `${fmtNote(s.avg)} / 20`); v.style.cssText = `font-size:18px;font-weight:800;color:${gradeColor(s.avg)};`;
    const u = npEl("div", "", `${s.ok}/${s.total} UE validées`); u.style.cssText = "font-size:11.5px;opacity:.85;";
    c.append(v, u);
    grid.appendChild(c);
  });
  const diffTxt = cmp.diff === 0 ? "Moyenne identique entre les deux semestres" : `${cmp.diff > 0 ? "+" : ""}${fmtNote(cmp.diff)} pt${Math.abs(cmp.diff) >= 2 ? "s" : ""} au Semestre ${cmp.s2.sem}`;
  const diffEl = npEl("div", "np-sem-diff", diffTxt); diffEl.style.cssText = "margin-top:6px;font-size:12.5px;font-weight:700;";
  box.append(grid, diffEl);
  return box;
}
function chartBlock() {
  const box = npEl("div", "np-chart");
  box.appendChild(npEl("div", "fp-h", "Évolution des notes"));
  const sel = npEl("select", "fp-search"); sel.id = "chartScope"; sel.setAttribute("aria-label", "Graphique à afficher");
  const ov = npEl("option", "", "Moyenne générale — toutes les matières"); ov.value = "overview"; sel.appendChild(ov);
  const g = npEl("option", "", "Moyenne générale (historique)"); g.value = "general"; sel.appendChild(g);
  UCA_GRADES.gradedMatieres(releveNotes).forEach((m) => { const o = npEl("option", "", m); o.value = "mat:" + m; sel.appendChild(o); });
  if (![...sel.options].some((o) => o.value === chartScope)) chartScope = "overview";
  sel.value = chartScope;
  const body = npEl("div"); body.style.cssText = "padding:4px 16px 0;";
  const draw = () => { chartScope = sel.value; body.innerHTML = ""; body.appendChild(chartScope === "overview" ? overviewChart() : chartScope === "general" ? historyChart() : matiereChart(chartScope.slice(4))); inkify(body); };
  sel.addEventListener("change", draw);
  box.append(sel, body); draw();
  return box;
}
/* Notes détectées sur Moodle : l'utilisateur valide (la note rejoint le tableau et les moyennes) ou refuse
   (ignorée : des contrôles fictifs existent). Rien n'entre dans les calculs sans validation. */
function saveMoodleDecision(id, status, opts) {
  chrome.storage.local.get("uca_moodle", (d) => {
    const next = UCA_MOODLE.decide(d.uca_moodle, id, status, opts, Date.now());
    if (next && next !== d.uca_moodle) chrome.storage.local.set({ uca_moodle: next });
  });
}
let moodleProgressState = null;    // uca_moodle_progress : recherche en cours (barre de progression)
function moodleProgressActive() { return !!(moodleProgressState && moodleProgressState.active && Date.now() - (moodleProgressState.at || 0) < 120000); }
/* Barre de progression de la recherche Moodle : cours lus / cours à lire, avec le cours en cours. Mise à jour sur
   place (sans refaire tout le panneau, pour ne pas faire perdre la saisie d'une carte en cours de modification). */
function moodleProgressNode() {
  const p = moodleProgressState;
  const box = npEl("div", "np-moodle-progress"); box.id = "moodleProgress";
  box.style.cssText = "margin:0 0 8px;padding:8px 10px;border:2px solid " + MDL_BLUE + ";background:rgba(31,111,235,.08);border-radius:10px;";
  box.setAttribute("role", "status");
  const top = npEl("div", "np-mp-top"); top.style.cssText = "display:flex;align-items:baseline;gap:12px;margin-bottom:6px;";
  const label = npEl("div", "np-mp-label"); label.style.cssText = "flex:1 1 auto;min-width:0;font-size:.9em;";
  const pctEl = npEl("div", "np-mp-pct"); pctEl.style.cssText = "flex:none;font-size:1.35em;font-weight:800;font-variant-numeric:tabular-nums;color:" + MDL_BLUE + ";";
  top.append(label, pctEl);
  const track = npEl("div", "np-mp-track"); track.setAttribute("role", "progressbar"); track.setAttribute("aria-valuemin", "0"); track.setAttribute("aria-valuemax", "100");
  track.style.cssText = "height:10px;border-radius:6px;border:1px solid currentColor;overflow:hidden;";
  const fill = npEl("div", "np-mp-fill"); fill.style.cssText = "height:100%;width:0;background:" + MDL_BLUE + ";transition:width .25s;";
  track.appendChild(fill); box.append(top, track);
  paintMoodleProgress(box, p);
  return box;
}
function paintMoodleProgress(box, p) {
  const label = box.querySelector(".np-mp-label"), pctEl = box.querySelector(".np-mp-pct"), track = box.querySelector(".np-mp-track"), fill = box.querySelector(".np-mp-fill");
  if (!label || !p) return;
  // Pourcentage de cours lus (8 cours terminés sur 24 : 33 %) ; « Analyse » = 100 %, connexion et ouverture = 0 %.
  const known = p.total > 0 && p.phase === "cours";
  const pct = known ? Math.min(100, Math.round(p.done / p.total * 100)) : p.phase === "analyse" ? 100 : 0;
  label.textContent = known ? `Lecture de Moodle — cours ${Math.min(p.done + 1, p.total)} / ${p.total}${p.label ? " — " + p.label : ""}` : (p.label || "Recherche en cours…");
  if (pctEl) pctEl.textContent = pct + " %";
  track.setAttribute("aria-valuenow", String(pct)); track.setAttribute("aria-valuetext", pct + " %"); track.setAttribute("aria-label", label.textContent);
  fill.style.width = pct + "%";
}
/* Autorisation d'accès à Moodle : demandée ici, au clic de l'utilisateur (Chrome n'accepte la demande que sur un geste),
   si le navigateur ne l'a pas encore accordée. Sans effet si elle l'est déjà. */
function moodleCandidateOrigin() {
  const d = new Date(), y = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1;
  return `https://moodle${y}.uca.fr/*`;
}
/* Promesse « accès accordé ou sans objet ». Appelée directement dans le clic (geste de l'utilisateur) : si l'accès est déjà
   accordé, Chrome répond tout de suite sans rien afficher. */
function ensureMoodleAccess() {
  return new Promise((resolve) => {
    try {
      if (!chrome.permissions || !chrome.permissions.request) return resolve(true);
      chrome.permissions.request({ origins: [moodleCandidateOrigin()] }, (granted) => {
        void chrome.runtime.lastError;
        if (granted === false) { toast("Accès à Moodle refusé : la recherche ne pourra pas lire tes notes", "err"); return resolve(false); }
        resolve(true);
      });
    } catch (e) { resolve(true); }
  });
}
/* Lance la recherche des notes sur Moodle (bouton « Chercher sur Moodle » ou boutons du message d'erreur) : demande d'abord
   l'accès au navigateur (geste de l'utilisateur), affiche la progression, puis le résultat. */
function runMoodleSearch() {
  moodleProgressState = { active: true, phase: "connexion", done: 0, total: 0, label: "Connexion à Moodle…", at: Date.now() }; renderNotesPanel();
  ensureMoodleAccess().then((ok) => {
    if (!ok) { chrome.storage.local.set({ uca_moodle_progress: { active: false, at: Date.now() } }); moodleProgressState = null; renderNotesPanel(); return; }
    try {
      chrome.runtime.sendMessage({ type: "UCA_MOODLE_SYNC" }, (res) => {
        void chrome.runtime.lastError;
        if (res && res.ok && !res.issue) toast(`${res.read} note${res.read > 1 ? "s" : ""} lue${res.read > 1 ? "s" : ""} sur Moodle · ${res.pending} à confirmer`, "ok");
        else if (res && res.issue) toast(res.issue === "session" && moodleInApp() ? "Moodle : connecte-toi avec « Me connecter à Moodle » dans la fenêtre Notes" : "Moodle : " + (MOODLE_ISSUE_TEXT[res.issue] || "lecture impossible"), "err");
      });
    } catch (e) { moodleProgressState = null; renderNotesPanel(); }
  });
}
/* « Dernière recherche : il y a 3 minutes » (mise à jour chaque seconde, d'après la date de la dernière lecture réussie). */
function relTimeFr(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 5) return "à l'instant";
  if (sec < 60) return `il y a ${sec} seconde${sec > 1 ? "s" : ""}`;
  const m = Math.floor(sec / 60); if (m < 60) return `il y a ${m} minute${m > 1 ? "s" : ""}`;
  const h = Math.floor(m / 60); if (h < 24) return `il y a ${h} heure${h > 1 ? "s" : ""}`;
  const d = Math.floor(h / 24); return `il y a ${d} jour${d > 1 ? "s" : ""}`;
}
window.UCA_relTimeFr = relTimeFr;   // exposé pour les tests
function paintMoodleAgo(el) {
  if (!el) return;
  const t = moodleStore && moodleStore.sync ? Date.parse(moodleStore.sync) : NaN;
  el.textContent = Number.isFinite(t) ? "Dernière recherche : " + relTimeFr(Date.now() - t) : "Jamais lancée";
  el.title = Number.isFinite(t) ? new Date(t).toLocaleString("fr-FR") : "";
}
setInterval(() => paintMoodleAgo($("moodleAgo")), 1000);

/* ---- Panneau Notes : déplaçable et redimensionnable (ordinateur) ----
   Position et taille sont mémorisées (localStorage, sans conséquence si indisponible). Par défaut, le panneau s'ouvre à 10 px
   sous la barre « Semaine du … au … » : rien ne le colle aux pointillés du haut et le calendrier reste visible. */
const NOTES_GEOM_KEY = "uca_notes_geom_v1";
let notesProgrammaticAt = 0;
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function loadNotesGeom() { try { const g = JSON.parse(localStorage.getItem(NOTES_GEOM_KEY) || "null"); return g && typeof g === "object" ? g : null; } catch (e) { return null; } }
function saveNotesGeom(g) { try { localStorage.setItem(NOTES_GEOM_KEY, JSON.stringify(g)); } catch (e) { /* mémorisation facultative */ } }
function notesTopDefault() { const sub = $("weekSubLabel"); return Math.round((sub ? sub.getBoundingClientRect().bottom : 110) + 10); }
function notesManaged(panel) { return !!panel && !isMobileUI() && !panel.classList.contains("as-sheet"); }
function saveNotesGeomFromPanel(panel) {
  saveNotesGeom({ x: Math.round(parseFloat(panel.style.left) || 0), y: Math.round(parseFloat(panel.style.top) || 0), w: panel.offsetWidth, h: panel.style.height ? panel.offsetHeight : null });
}
function applyNotesGeometry(panel, reset) {
  const bar = panel.querySelector(".np-dragbar"), barGap = panel.querySelector(".np-bar-gap");
  if (barGap) barGap.style.display = notesManaged(panel) ? "block" : "none";
  if (!notesManaged(panel)) {
    if (bar) bar.style.display = "none";
    ["position", "top", "left", "right", "bottom", "height", "resize", "min-width", "min-height", "max-height", "padding-top"].forEach((p) => panel.style.removeProperty(p));
    return;
  }
  if (bar) {
    bar.style.display = "flex";
    let bg = getComputedStyle(panel).backgroundColor; if (!bg || /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) bg = getComputedStyle(document.body).backgroundColor;
    bar.style.backgroundColor = bg; bar.style.color = panelInk();     // fond opaque et encre du panneau : contraste garanti
  }
  notesProgrammaticAt = performance.now();
  const vw = window.innerWidth, vh = window.innerHeight, g = reset ? null : loadNotesGeom(), st = panel.style;
  const top = g && Number.isFinite(g.y) ? clampN(g.y, 0, vh - 140) : notesTopDefault();
  panel.dataset.userSized = g && g.w ? "1" : "0";
  st.position = "fixed"; st.right = "auto"; st.bottom = "auto"; st.top = top + "px";
  st.minWidth = "340px"; st.minHeight = "200px"; st.resize = "both"; st.overflow = "auto";
  st.paddingTop = "0px";                       // la barre de titre est collée en haut : le contenu qui défile ne passe jamais au-dessus
  st.maxHeight = Math.max(220, vh - top - 12) + "px";
  if (g && g.w) { st.setProperty("width", clampN(g.w, 340, vw - 16) + "px", "important"); st.setProperty("max-width", "none", "important"); }
  else { st.removeProperty("width"); st.removeProperty("max-width"); }
  st.height = g && g.h ? clampN(g.h, 200, Math.max(220, vh - top - 12)) + "px" : "";
  const width = panel.offsetWidth;   // pas getBoundingClientRect : une animation d'ouverture (échelle) la fausserait
  const wrapLeft = $("notesWrap") ? $("notesWrap").getBoundingClientRect().left : 16;
  st.left = clampN(g && Number.isFinite(g.x) ? g.x : wrapLeft, 8, Math.max(8, vw - width - 8)) + "px";
  panel._lastW = panel.offsetWidth; panel._lastH = panel.offsetHeight;
}
function initNotesPanelChrome() {
  const panel = $("notesPanel");
  if (!panel || panel.querySelector(".np-dragbar")) return;
  const bar = npEl("div", "np-dragbar"); bar.tabIndex = 0; bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Déplacer la fenêtre Notes : glisser, ou flèches du clavier ; double-clic pour la remettre à sa place ; coin bas droit pour la redimensionner");
  // Barre de titre : poignée à six points, titre, rappel des gestes ; opaque, bordée, avec 14 px d'air avant le contenu.
  bar.style.cssText = "position:sticky;top:0;z-index:5;display:none;align-items:center;gap:12px;min-height:38px;box-sizing:border-box;margin:0;padding:6px 16px;cursor:grab;user-select:none;touch-action:none;border-bottom:2px solid rgba(127,127,127,.55);border-radius:6px 6px 0 0;";
  const grip = npEl("span", "np-grip"); grip.setAttribute("aria-hidden", "true");
  grip.style.cssText = "flex:none;display:inline-grid;grid-template-columns:repeat(2,4px);gap:3px;padding:2px 0;";
  for (let i = 0; i < 6; i++) { const dot = npEl("i", ""); dot.style.cssText = "display:block;width:4px;height:4px;border-radius:50%;background:currentColor;"; grip.appendChild(dot); }
  const ttl = npEl("span", "np-bar-title", "Notes"); ttl.style.cssText = "flex:none;font-weight:800;font-size:14px;letter-spacing:.04em;";
  const hint = npEl("span", "np-bar-hint", "Glisse pour déplacer · coin ↘ pour agrandir"); hint.style.cssText = "flex:1 1 auto;min-width:0;text-align:right;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
  const actions = npEl("span", "np-bar-actions");
  const resetBtn = npEl("button", "np-bar-btn np-bar-reset", "↺ Position");
  resetBtn.type = "button"; resetBtn.id = "notesResetPosBtn";
  resetBtn.title = "Remettre la fenêtre Notes à sa position et taille d'origine";
  resetBtn.setAttribute("aria-label", "Remettre la fenêtre Notes à sa position d'origine");
  const closeBtn = npEl("button", "np-bar-btn np-bar-close", "✕");
  closeBtn.type = "button"; closeBtn.id = "notesCloseBtn";
  closeBtn.title = "Fermer la fenêtre Notes";
  closeBtn.setAttribute("aria-label", "Fermer la fenêtre Notes");
  actions.append(resetBtn, closeBtn);
  bar.append(grip, ttl, hint, actions);
  panel.insertBefore(bar, panel.firstChild);
  // 14 px d'espace sous la barre (un élément à part : la marge négative du haut absorbait la marge du bas).
  const barGap = npEl("div", "np-bar-gap"); barGap.style.cssText = "height:14px;flex:none;display:none;"; barGap.setAttribute("aria-hidden", "true");
  panel.insertBefore(barGap, bar.nextSibling);
  bar.title = "Glisse pour déplacer la fenêtre. Double-clic : position d'origine.";
  const place = (x, y) => {
    notesProgrammaticAt = performance.now();
    const left = clampN(x, 0, window.innerWidth - Math.min(panel.offsetWidth, window.innerWidth)), top = clampN(y, 0, window.innerHeight - 60);
    panel.style.left = left + "px"; panel.style.top = top + "px"; panel.style.maxHeight = Math.max(220, window.innerHeight - top - 12) + "px";
  };
  bar.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !notesManaged(panel) || e.target.closest("button")) return;
    e.preventDefault();
    // Départ = position posée (left/top), pas le rectangle affiché : une animation d'ouverture (échelle, décalage) le fausserait.
    const l0 = parseFloat(panel.style.left) || 0, t0 = parseFloat(panel.style.top) || 0, dx = e.clientX - l0, dy = e.clientY - t0;
    try { bar.setPointerCapture(e.pointerId); } catch (_) { /* sans capture : suivi par le document */ }
    bar.style.cursor = "grabbing";
    const move = (ev) => { place(ev.clientX - dx, ev.clientY - dy); fitMoodleSide(); };
    const up = () => {
      bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", up); bar.removeEventListener("pointercancel", up);
      bar.style.cursor = "grab"; panel.dataset.userSized = "1"; saveNotesGeomFromPanel(panel); fitMoodleSide();
    };
    bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", up); bar.addEventListener("pointercancel", up);
  });
  bar.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key];
    if (!d || !notesManaged(panel)) return;
    e.preventDefault(); place((parseFloat(panel.style.left) || 0) + d[0], (parseFloat(panel.style.top) || 0) + d[1]); panel.dataset.userSized = "1"; saveNotesGeomFromPanel(panel); fitMoodleSide();
  });
  const resetGeom = () => { try { localStorage.removeItem(NOTES_GEOM_KEY); } catch (e) { /* rien */ } applyNotesGeometry(panel, true); fitNotesPanel(); fitMoodleSide(); };
  bar.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) resetGeom(); });
  resetBtn.addEventListener("click", (e) => { e.stopPropagation(); resetGeom(); });
  closeBtn.addEventListener("click", (e) => { e.stopPropagation(); panel.classList.remove("open"); });
  // Redimensionnement par le coin (resize: both) : appui dans les 22 px du coin bas droit, taille mémorisée au relâchement.
  panel.addEventListener("pointerdown", (e) => {
    const r = panel.getBoundingClientRect();
    panel._resizeStart = notesManaged(panel) && e.clientX > r.right - 22 && e.clientY > r.bottom - 22;
  }, true);
  const endResize = () => {
    if (!panel._resizeStart) return;
    panel._resizeStart = false;
    setTimeout(() => { if (!panel.classList.contains("open")) return; panel.dataset.userSized = "1"; panel._lastW = panel.offsetWidth; panel._lastH = panel.offsetHeight; saveNotesGeomFromPanel(panel); fitMoodleSide(); }, 30);
  };
  window.addEventListener("pointerup", endResize, true); window.addEventListener("mouseup", endResize, true);
  // Secours : un changement de taille hors des changements faits par le code (poignée tactile, autre méthode).
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => {
      if (!panel.classList.contains("open") || !notesManaged(panel)) return;
      const w = panel.offsetWidth, h = panel.offsetHeight;
      // Taille de référence = dernière taille posée par le code ou mémorisée (et non celle de l'image précédente :
      // pendant un glissement, chaque image ne change que de quelques pixels).
      if (performance.now() - notesProgrammaticAt < 250) { panel._lastW = w; panel._lastH = h; return; }
      const changed = Math.abs(w - (panel._lastW || w)) > 2 || (panel.style.height && Math.abs(h - (panel._lastH || h)) > 2);
      if (!changed) return;
      panel._lastW = w; panel._lastH = h;
      panel.dataset.userSized = "1"; saveNotesGeomFromPanel(panel);
    }).observe(panel);
  }
  window.addEventListener("resize", () => { if (panel.classList.contains("open")) { applyNotesGeometry(panel); renderMoodleSide(); } });
}

/* ---- Notes Moodle déjà traitées : petite fenêtre à droite de l'écran (le graphique des notes reste visible à gauche) ---- */
let moodleSideOpen = false;
let moodleSideData = { validated: [], trash: [], matieres: [] };
let moodleSideView = "done";          // "done" = notes validées (modifiables) ; "trash" = corbeille (notes refusées ou supprimées)
function closeMoodleSide() { moodleSideOpen = false; moodleSideView = "done"; renderMoodleSide(); const t = $("moodleDoneToggle"); if (t) t.focus(); }
/* Décision sur plusieurs notes d'un coup (vider la corbeille). */
function saveMoodleDecisionsBulk(ids, status) {
  chrome.storage.local.get("uca_moodle", (d) => {
    let st = d.uca_moodle; ids.forEach((id) => { st = UCA_MOODLE.decide(st, id, status, {}, Date.now()); });
    if (st && st !== d.uca_moodle) chrome.storage.local.set({ uca_moodle: st });
  });
}
/* Ligne de la corbeille : compacte (la note, sa matière), avec Restaurer (elle retourne en attente, modifiable et validable
   dans la fenêtre Notes) et Supprimer (définitif : elle ne sera plus jamais redemandée). */
function moodleTrashRow(it) {
  const d = UCA_MOODLE.describe(it);
  const row = npEl("div", "np-moodle-trash-row"); row.dataset.moodleId = it.id; row.dataset.status = it.status;
  row.setAttribute("role", "group"); row.setAttribute("aria-label", "Corbeille : " + d.line);
  row.style.cssText = `border:2px solid ${MDL_RED};background:rgba(209,52,58,.10);border-radius:12px;padding:8px 12px;margin-bottom:8px;box-sizing:border-box;overflow-wrap:anywhere;`;
  const head = npEl("div", ""); head.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;";
  head.appendChild(mdlPill("🗑 Corbeille", MDL_RED));
  const line = npEl("span", "", d.line); line.style.cssText = "flex:1 1 200px;min-width:0;";
  head.appendChild(line); row.appendChild(head);
  const acts = npEl("div", ""); acts.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;";
  const back = npEl("button", "", "↩ Restaurer"); back.type = "button"; back.style.cssText = mdlSolid(MDL_GREEN); back.setAttribute("aria-label", "Restaurer la note : elle repasse en attente");
  back.addEventListener("click", () => { saveMoodleDecision(it.id, "pending", {}); toast("Note restaurée : elle attend ta validation dans la fenêtre Notes", "ok"); });
  const del = npEl("button", "", "Supprimer"); del.type = "button"; del.style.cssText = mdlSolid(MDL_RED); del.setAttribute("aria-label", "Supprimer définitivement cette note");
  del.addEventListener("click", () => saveMoodleDecision(it.id, "deleted", {}));
  acts.append(back, del); row.appendChild(acts);
  return row;
}
function syncMoodleToggle() {
  const head = $("moodleDoneToggle"); if (!head) return;
  head.setAttribute("aria-expanded", String(moodleSideOpen));
  head.style.fontWeight = moodleSideOpen ? "800" : "";
  const arrow = head.querySelector(".np-moodle-arrow"); if (arrow) arrow.textContent = moodleSideOpen ? "◂" : "▸";   // flèche seule, sans texte
}
function renderMoodleSide() {
  const old = $("moodleSide"), keepScroll = old && old.querySelector(".mdl-side-body") ? old.querySelector(".mdl-side-body").scrollTop : 0;
  if (old) old.remove();
  syncMoodleToggle();
  const { validated, trash, matieres } = moodleSideData, panel = $("notesPanel");
  const view = moodleSideView === "trash" ? "trash" : "done";
  if (!moodleSideOpen || (!validated.length && !trash.length) || !panel || !panel.classList.contains("open")) {
    if (moodleSideWasOpen && panel && panel.classList.contains("open") && notesManaged(panel)) { moodleSideWasOpen = false; applyNotesGeometry(panel); }
    moodleSideWasOpen = false;
    return;
  }
  let bg = getComputedStyle(panel).backgroundColor; if (!bg || /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) bg = getComputedStyle(document.body).backgroundColor;
  const phone = isMobileUI(), top = notesTopDefault();
  const savedW = loadMoodleSideW(), place = moodleSidePlacement(panel), sideW = savedW || place.width;
  const side = npEl("aside", "mdl-side"); side.id = "moodleSide"; side.setAttribute("aria-label", "Notes Moodle déjà traitées, modifiables");
  side.style.cssText = `position:fixed;z-index:${phone ? 150 : 125};box-sizing:border-box;display:flex;flex-direction:column;overflow:hidden;border:2px solid currentColor;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.35);background:${bg};color:${panelInk()};`
    + (phone ? "left:8px;right:8px;bottom:8px;max-height:60vh;" : `top:${top}px;right:12px;width:${sideW}px;max-width:calc(100vw - 24px);max-height:calc(100vh - ${top + 12}px);`);
  const head = npEl("div", "mdl-side-head"); head.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:10px 12px;border-bottom:1px solid rgba(127,127,127,.45);flex:none;";
  const nv = validated.length, nr = trash.length;
  const title = npEl("div", ""); title.style.cssText = "flex:1 1 180px;min-width:0;";
  const t1 = npEl("div", "", view === "trash" ? "🗑 Corbeille" : "Notes Moodle déjà traitées"); t1.style.cssText = "font-weight:800;";
  const t2 = npEl("div", "", view === "trash" ? `${nr} note${nr > 1 ? "s" : ""} refusée${nr > 1 ? "s" : ""} ou supprimée${nr > 1 ? "s" : ""} — restaurables` : `${nv} validée${nv > 1 ? "s" : ""} — modifiables`); t2.style.cssText = "font-size:.8em;opacity:.8;";
  title.append(t1, t2);
  const reset = npEl("button", "", "↔ Taille par défaut"); reset.type = "button"; reset.id = "moodleSideReset"; reset.style.cssText = MOODLE_BTN_CSS + "flex:none;min-height:28px;padding:2px 8px;font-size:.8em;";
  reset.style.display = savedW ? "" : "none"; reset.setAttribute("aria-label", "Remettre la fenêtre à sa taille par défaut");
  const doReset = () => { saveMoodleSideW(null); side.dataset.userSized = "0"; reset.style.display = "none"; applyMoodleSidePlacement(side, moodleSidePlacement($("notesPanel"))); if (!isMobileUI()) avoidMoodleSide($("notesPanel"), side); };
  reset.addEventListener("click", doReset);
  const close = npEl("button", "", "✕ Fermer"); close.type = "button"; close.id = "moodleSideClose"; close.style.cssText = MOODLE_BTN_CSS + "flex:none;";
  close.setAttribute("aria-label", "Fermer les notes Moodle traitées");
  close.addEventListener("click", closeMoodleSide);
  // Corbeille : juste à côté de « Fermer » ; ouvre la corbeille (notes refusées ou supprimées), le même bouton revient aux notes validées.
  const trashBtn = npEl("button", "", view === "trash" ? "← Notes validées" : `🗑 Corbeille (${nr})`); trashBtn.type = "button"; trashBtn.id = "moodleTrashBtn";
  trashBtn.style.cssText = MOODLE_BTN_CSS + "flex:none;" + (view === "trash" ? `border-color:${MDL_RED};` : "");
  trashBtn.setAttribute("aria-pressed", String(view === "trash"));
  trashBtn.setAttribute("aria-label", view === "trash" ? "Revenir aux notes validées" : `Ouvrir la corbeille : ${nr} note${nr > 1 ? "s" : ""}`);
  trashBtn.addEventListener("click", () => { moodleSideView = view === "trash" ? "done" : "trash"; renderMoodleSide(); const b = $("moodleTrashBtn"); if (b) b.focus(); });
  // Fenêtre étroite ou police large : les boutons passent sous le titre au lieu de l'écraser mot par mot.
  // « Corbeille » et « Fermer » restent ensemble ; « Taille par défaut » descend en dessous si la ligne est pleine.
  const pair = npEl("div", ""); pair.style.cssText = "display:flex;gap:8px;flex:none;";
  pair.append(trashBtn, close);
  const actions = npEl("div", ""); actions.style.cssText = "display:flex;flex-wrap:wrap-reverse;justify-content:flex-end;gap:6px 8px;margin-left:auto;";
  actions.append(reset, pair);
  head.append(title, actions);
  side.dataset.userSized = savedW ? "1" : "0";
  // Poignée sur le bord gauche : on tire pour changer la largeur (la fenêtre reste collée au bord droit de l'écran).
  const grip = npEl("div", "mdl-side-grip"); grip.tabIndex = 0; grip.setAttribute("role", "separator"); grip.setAttribute("aria-orientation", "vertical");
  grip.setAttribute("aria-label", "Largeur de la fenêtre : glisser ou flèches gauche et droite ; double-clic : taille par défaut");
  grip.title = "Glisse pour changer la largeur · double-clic : taille par défaut (15 px après le panneau Notes)";
  grip.style.cssText = "position:absolute;left:0;top:0;bottom:0;width:10px;cursor:ew-resize;touch-action:none;z-index:3;background:linear-gradient(90deg,rgba(127,127,127,.35),transparent);";
  const setW = (w, persist) => {
    const nw = Math.round(clampN(w, 300, window.innerWidth - 24));
    side.style.width = nw + "px"; side.dataset.userSized = "1"; reset.style.display = "";
    grip.setAttribute("aria-valuenow", String(nw));
    if (persist) saveMoodleSideW(nw);
  };
  grip.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || phone) return;
    e.preventDefault();
    try { grip.setPointerCapture(e.pointerId); } catch (_) { /* sans capture */ }
    const right = side.getBoundingClientRect().right;
    const move = (ev) => setW(right - ev.clientX, false);
    const up = () => { grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); grip.removeEventListener("pointercancel", up); setW(side.offsetWidth, true); };
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up); grip.addEventListener("pointercancel", up);
  });
  grip.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault(); setW(side.offsetWidth + (e.key === "ArrowLeft" ? 20 : -20), true);
  });
  grip.addEventListener("dblclick", doReset);
  side.appendChild(grip);
  const body = npEl("div", "mdl-side-body"); body.id = "moodleDoneList"; body.style.cssText = "overflow:auto;padding:10px 12px;flex:1 1 auto;min-height:0;";
  body.dataset.view = view;
  const note = (txt) => { const p = npEl("div", "", txt); p.style.cssText = "opacity:.8;padding:18px 6px;text-align:center;"; return p; };
  if (view === "trash") {
    if (!nr) body.appendChild(note("La corbeille est vide."));
    else {
      const bar = npEl("div", ""); bar.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;";
      const hint = npEl("span", "", "Restaurer remet la note en attente ; Supprimer est définitif."); hint.style.cssText = "flex:1 1 180px;font-size:.85em;opacity:.85;";
      const empty = npEl("button", "", "Vider la corbeille"); empty.type = "button"; empty.id = "moodleTrashEmpty"; empty.style.cssText = MOODLE_BTN_CSS + `border-color:${MDL_RED};min-height:30px;`;
      let armed = 0;
      empty.addEventListener("click", () => {
        if (!armed) { armed = setTimeout(() => { armed = 0; empty.textContent = "Vider la corbeille"; empty.style.cssText = MOODLE_BTN_CSS + `border-color:${MDL_RED};min-height:30px;`; }, 5000); empty.textContent = "Confirmer : tout supprimer"; empty.style.cssText = mdlSolid(MDL_RED) + "min-height:30px;"; return; }
        clearTimeout(armed); saveMoodleDecisionsBulk(trash.map((x) => x.id), "deleted");
      });
      bar.append(hint, empty); body.appendChild(bar);
      trash.slice(0, 80).forEach((it) => body.appendChild(moodleTrashRow(it)));
    }
  } else {
    if (!nv) body.appendChild(note("Aucune note validée pour l'instant. Les notes refusées sont dans la corbeille (🗑)."));
    validated.slice(0, 60).forEach((it) => body.appendChild(moodleCard(it, matieres)));
  }
  side.addEventListener("keydown", (e) => { if (e.key === "Escape" && !document.querySelector(".mdl-pop")) closeMoodleSide(); });
  side.append(head, body); document.body.appendChild(side);
  if (!phone && !savedW) applyMoodleSidePlacement(side, place);
  body.scrollTop = keepScroll;
  moodleSideWasOpen = true;
  if (!phone && !savedW) avoidMoodleSide(panel, side);
}
let moodleSideWasOpen = false;
const MOODLE_SIDE_GAP = 15, MOODLE_SIDE_MIN = 360, MOODLE_SIDE_MAX = 900;
const MOODLE_SIDE_W_KEY = "uca_moodle_side_w_v1";
function loadMoodleSideW() { try { const w = Number(localStorage.getItem(MOODLE_SIDE_W_KEY)); return Number.isFinite(w) && w >= 300 ? Math.min(w, window.innerWidth - 24) : null; } catch (e) { return null; } }
function saveMoodleSideW(w) { try { if (w == null) localStorage.removeItem(MOODLE_SIDE_W_KEY); else localStorage.setItem(MOODLE_SIDE_W_KEY, String(Math.round(w))); } catch (e) { /* mémorisation facultative */ } }
/* Taille PAR DÉFAUT de la fenêtre de droite : elle commence à 15 px du panneau Notes (aucun « trou ») et va jusqu'à 12 px du
   bord de l'écran, entre 360 et 900 px. Sur un écran très large (au-delà de 900 px de place), elle garde 900 px et reste
   à 15 px du panneau. Une largeur choisie à la main est mémorisée ; « Taille par défaut » revient à ce calcul. */
function moodleSidePlacement(panel) {
  const pr = panel && panel.classList.contains("open") ? panel.getBoundingClientRect() : null;
  if (!pr) return { width: MOODLE_SIDE_MIN, left: null };
  const room = window.innerWidth - 12 - (pr.right + MOODLE_SIDE_GAP);
  if (room <= MOODLE_SIDE_MAX) return { width: Math.round(Math.max(MOODLE_SIDE_MIN, room)), left: null };
  return { width: MOODLE_SIDE_MAX, left: Math.round(pr.right + MOODLE_SIDE_GAP) };
}
function applyMoodleSidePlacement(side, pl) {
  side.style.width = pl.width + "px";
  if (pl.left == null) { side.style.left = "auto"; side.style.right = "12px"; } else { side.style.right = "auto"; side.style.left = pl.left + "px"; }
}
/* Réajuste (sans refaire les cartes) quand le panneau Notes est déplacé ou redimensionné. */
function fitMoodleSide() {
  const side = $("moodleSide"), panel = $("notesPanel");
  if (!side || !panel || isMobileUI() || side.dataset.userSized === "1") return;   // taille choisie : on n'y touche pas
  applyMoodleSidePlacement(side, moodleSidePlacement(panel));
}
function avoidMoodleSide(panel, side) {
  if (!notesManaged(panel)) return;
  const p = panel.getBoundingClientRect(), sl = side.getBoundingClientRect().left;
  if (p.right <= sl - MOODLE_SIDE_GAP) return;
  notesProgrammaticAt = performance.now();
  const w = Math.max(340, Math.floor(sl - MOODLE_SIDE_GAP - p.left));
  panel.style.setProperty("width", w + "px", "important"); panel.style.setProperty("max-width", w + "px", "important");
  if (p.left + 340 > sl - MOODLE_SIDE_GAP) panel.style.left = Math.max(8, Math.floor(sl - MOODLE_SIDE_GAP - Math.max(340, w))) + "px";
  panel._lastW = panel.offsetWidth; panel._lastH = panel.offsetHeight;
}
/* Saisie du coefficient : − / + (de 1 en 1), coefficients préenregistrés en un clic, et leur éditeur sur place. */
const coeffDraft = {};             // saisie en cours, gardée quand la fenêtre se redessine (recherche Moodle en cours…)
function moodleCoeffControl(it, coeff) {
  const wrap = npEl("span", "np-coeff-ctl"); wrap.style.cssText = "display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:100%;";
  const small = "color:inherit;background:transparent;border:1px solid currentColor;border-radius:9px;font:inherit;font-weight:800;cursor:pointer;min-width:36px;min-height:36px;padding:2px 9px;";
  const chips = npEl("span", "np-coeff-presets"); chips.style.cssText = "display:inline-flex;flex-wrap:wrap;gap:4px;align-items:center;"; chips.setAttribute("role", "group"); chips.setAttribute("aria-label", "Coefficients préenregistrés");
  const paint = () => chips.querySelectorAll("button[data-coeff]").forEach((b) => {
    const on = coeff.value !== "" && Number(b.dataset.coeff) === Number(coeff.value);
    b.setAttribute("aria-pressed", String(on)); b.style.cssText = on ? mdlSolid(MDL_BLUE) + "min-width:36px;min-height:36px;padding:2px 9px;" : small;
  });
  const set = (v) => { coeff.value = v === "" ? "" : String(Math.round(v * 100) / 100); coeffDraft[it.id] = coeff.value; paint(); };
  const step = (delta) => {
    const cur = Number(coeff.value);
    if (coeff.value === "" || !Number.isFinite(cur)) { if (delta > 0) set(1); return; }
    const next = cur + delta;
    if (next > 0 && next <= 100) set(next);
  };
  const stepButton = (label, aria, delta) => { const b = npEl("button", "np-coeff-step", label); b.type = "button"; b.style.cssText = small; b.setAttribute("aria-label", aria); b.title = aria; b.addEventListener("click", (e) => { e.stopPropagation(); step(delta); }); return b; };
  coeff.addEventListener("input", () => { coeffDraft[it.id] = coeff.value; paint(); });
  UCA_coeffList(settings.coeffPresets === undefined ? UCA_SETTINGS_DEFAULTS.coeffPresets : settings.coeffPresets).forEach((n) => {
    const b = npEl("button", "np-coeff-chip", UCA_coeffText(n)); b.type = "button"; b.dataset.coeff = String(n); b.title = "Coefficient " + UCA_coeffText(n);
    b.setAttribute("aria-label", "Choisir le coefficient " + UCA_coeffText(n));
    b.addEventListener("click", (e) => { e.stopPropagation(); set(n); });
    chips.appendChild(b);
  });
  const edit = npEl("button", "np-coeff-edit", "✎"); edit.type = "button"; edit.style.cssText = small; edit.title = "Modifier mes coefficients préenregistrés"; edit.setAttribute("aria-label", edit.title); edit.setAttribute("aria-expanded", String(coeffEditorOpen === it.id));
  edit.addEventListener("click", (e) => { e.stopPropagation(); coeffEditorOpen = coeffEditorOpen === it.id ? null : it.id; renderNotesPanel(); renderMoodleSide(); });
  chips.appendChild(edit);
  wrap.append(stepButton("−", "Coefficient moins 1", -1), coeff, stepButton("+", "Coefficient plus 1", 1), chips);
  paint();
  return wrap;
}
let coeffEditorOpen = null;
function moodleCoeffEditorBlock() {
  const box = npEl("div", "np-coeff-editor"); box.style.cssText = "margin-top:8px;padding:10px;border:1px dashed currentColor;border-radius:10px;";
  box.appendChild(npEl("div", "", window.UCA_APP ? "Mes coefficients souvent utilisés" : "Mes coefficients souvent utilisés (aussi dans Paramètres)"));
  box.addEventListener("click", (e) => e.stopPropagation());
  box.appendChild(UCA_coeffEditor(settings.coeffPresets === undefined ? UCA_SETTINGS_DEFAULTS.coeffPresets : settings.coeffPresets, (list) => {
    settings = Object.assign({}, settings, { coeffPresets: list });
    UCA_saveSettings({ coeffPresets: list });
    renderNotesPanel(); renderMoodleSide();
  }));
  return box;
}
const MOODLE_HOW = {
  memoire: "Matière que tu as déjà choisie pour ce cours",
  code: "Matière proposée d'après le code du cours",
  proche: "Matière la plus proche du cours Moodle : vérifie-la",
  nouvelle: "Ce cours ne ressemble à aucune matière du relevé : créer une nouvelle matière est recommandé",
};
/* Couleurs d'état (texte blanc dessus, contraste ≥ 4,5) : bleu = recherche / en attente, vert = validée, rouge = refusée. */
const MDL_BLUE = "#1f6feb", MDL_GREEN = "#168a55", MDL_RED = "#d1343a", MDL_AMBER = "#b25e00";
const MOODLE_BTN_CSS = "color:inherit;background:transparent;border:1px solid currentColor;padding:6px 12px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;min-height:32px;";
const mdlSolid = (bg) => `color:#fff;background:${bg};border:1px solid ${bg};padding:6px 12px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;min-height:32px;`;
const mdlPill = (text, bg) => { const p = npEl("span", "mdl-pill", text); p.style.cssText = `display:inline-block;flex:none;background:${bg};color:#fff;border-radius:999px;padding:1px 9px;font-size:.78em;font-weight:700;letter-spacing:.02em;white-space:nowrap;`; return p; };

/* Choix de la matière : menu à couleurs, recherche, « Créer une nouvelle matière » toujours en tête (et recommandé
   quand le cours ne ressemble à aucune matière), la matière recommandée repérée, les autres rangées par UE. */
function moodlePicker(it, matieres, suggestion, onChange) {
  const customs = UCA_MOODLE.customMatieres(moodleStore).filter((l) => !matieres.some((m) => m.label === l));
  const state = { matiere: it.matiere || "", isNew: !!it.isNew };
  const wrap = npEl("div", "mdl-picker"); wrap.style.cssText = "position:relative;flex:1 1 100%;min-width:0;max-width:100%;";
  const trigger = npEl("button", "mdl-pick"); trigger.type = "button"; trigger.id = "mdlPick-" + it.id.replace(/[^a-z0-9]+/gi, "-");
  trigger.setAttribute("aria-haspopup", "listbox"); trigger.setAttribute("aria-expanded", "false"); trigger.setAttribute("aria-label", "Matière de cette note");
  trigger.style.cssText = "display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;min-height:38px;padding:6px 10px;border:1px solid currentColor;border-radius:10px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;";
  const nameRow = npEl("div", ""); nameRow.style.cssText = "display:none;align-items:center;gap:6px;margin-top:6px;";
  const nameLbl = npEl("label", "", "Nom"); nameLbl.style.cssText = "font-size:.85em;font-weight:700;flex:none;";
  const nameIn = npEl("input", "mdl-newname"); nameIn.type = "text"; nameIn.maxLength = 120; nameIn.id = trigger.id + "-name"; nameLbl.htmlFor = nameIn.id;
  nameIn.placeholder = "Nom de la nouvelle matière"; nameIn.setAttribute("aria-label", "Nom de la nouvelle matière");
  nameIn.style.cssText = "flex:1 1 auto;min-width:0;box-sizing:border-box;font:inherit;color:inherit;background:rgba(178,94,0,.14);min-height:34px;border:2px solid " + MDL_AMBER + ";border-radius:8px;padding:2px 8px;";
  nameIn.value = state.isNew ? state.matiere : (suggestion.isNew ? suggestion.label : "");
  nameIn.addEventListener("input", () => { if (state.isNew) { state.matiere = nameIn.value; trigger.dataset.value = state.matiere; paintTrigger(); } });
  nameRow.append(nameLbl, nameIn);

  const dot = (c) => { const d = npEl("span", ""); d.style.cssText = `flex:none;width:12px;height:12px;border-radius:4px;background:${c};`; d.setAttribute("aria-hidden", "true"); return d; };
  function paintTrigger() {
    trigger.textContent = "";
    trigger.dataset.value = state.matiere; trigger.dataset.new = state.isNew ? "1" : "0";
    if (state.isNew) { trigger.append(dot(MDL_AMBER), (() => { const t = npEl("span", "", "＋ Nouvelle matière : " + (state.matiere || "…")); t.style.cssText = "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;"; return t; })()); }
    else if (state.matiere) { trigger.append(dot(colorOf(state.matiere)), (() => { const t = npEl("span", "", state.matiere); t.style.cssText = "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"; return t; })()); }
    else { const t = npEl("span", "", "Choisir la matière…"); t.style.cssText = "flex:1;opacity:.7;"; trigger.appendChild(t); }
    const isRec = state.isNew ? suggestion.isNew : (!suggestion.isNew && suggestion.label === state.matiere);
    if (isRec) trigger.appendChild(mdlPill("Recommandée", MDL_GREEN));
    const chev = npEl("span", "", "▾"); chev.setAttribute("aria-hidden", "true"); chev.style.cssText = "flex:none;opacity:.7;"; trigger.appendChild(chev);
    nameRow.style.display = state.isNew ? "flex" : "none";
  }
  const choose = (label, isNew) => {
    state.isNew = isNew; state.matiere = isNew ? (nameIn.value || suggestion.label || "") : label;
    if (isNew && !nameIn.value) nameIn.value = state.matiere;
    paintTrigger(); close(true);
    if (onChange) onChange(state.matiere);
    if (isNew) { nameIn.focus(); nameIn.select(); }
  };

  let pop = null, opts = [], activeIdx = -1;
  function close(refocus) {
    if (!pop) return;
    pop.remove(); pop = null; opts = []; activeIdx = -1; trigger.setAttribute("aria-expanded", "false");
    document.removeEventListener("mousedown", onOutside, true); window.removeEventListener("resize", onGone); document.removeEventListener("scroll", onGone, true);
    if (refocus) trigger.focus();
  }
  function onOutside(e) { if (pop && !pop.contains(e.target) && !trigger.contains(e.target)) close(false); }
  // « resize » a pour cible window (pas un Node) : contains() lèverait une TypeError.
  // « scroll » peut arriver en retard, pour un défilement fait AVANT l'ouverture (vu sous Linux, design lumen) :
  // on ne ferme que si le bouton du menu a réellement bougé depuis l'ouverture.
  let openedAt = null;
  const moved = () => { const q = trigger.getBoundingClientRect(); return !openedAt || Math.abs(q.top - openedAt.top) > 4 || Math.abs(q.left - openedAt.left) > 4; };
  function onGone(e) {
    if (!pop || (e && e.target instanceof Node && pop.contains(e.target))) return;
    if (e && e.type === "scroll" && !moved()) return;
    close(false);
  }
  function setActive(i) {
    opts.forEach((o, n) => { o.style.outline = n === i ? "2px solid " + MDL_BLUE : ""; o.style.outlineOffset = "-2px"; });
    activeIdx = i;
    // Défilement de la liste seulement (jamais scrollIntoView : il ferait défiler le panneau Notes et fermerait le menu).
    const o = opts[i], l = pop && pop.querySelector(".mdl-list");
    if (o && l && pop.isConnected) {
      const rr = o.getBoundingClientRect(), lr = l.getBoundingClientRect();
      if (rr.top < lr.top) l.scrollTop -= lr.top - rr.top + 8; else if (rr.bottom > lr.bottom) l.scrollTop += rr.bottom - lr.bottom + 8;
    }
  }
  function open() {
    if (pop) return;
    const panel = $("notesPanel") || document.body, cs = getComputedStyle(panel), card = trigger.closest(".np-moodle-card, .np-moodle-edit") || trigger;
    let bg = cs.backgroundColor; if (!bg || /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) bg = getComputedStyle(document.body).backgroundColor;
    if (!bg || /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) bg = "#fff";
    pop = npEl("div", "mdl-pop"); pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Choisir la matière");
    pop.style.cssText = `position:fixed;z-index:10000;box-sizing:border-box;background:${bg};color:${getComputedStyle(card).color};border:1px solid currentColor;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.35);display:flex;flex-direction:column;overflow:hidden;`;
    const search = npEl("input", "mdl-search"); search.type = "search"; search.placeholder = "Rechercher une matière…"; search.setAttribute("aria-label", "Rechercher une matière");
    search.style.cssText = "margin:8px;box-sizing:border-box;width:calc(100% - 16px);font:inherit;color:inherit;background:rgba(127,127,127,.16);min-height:34px;border:1px solid currentColor;border-radius:8px;padding:2px 10px;";
    const list = npEl("div", "mdl-list"); list.setAttribute("role", "listbox"); list.style.cssText = "overflow:auto;padding:0 8px 8px;flex:1 1 auto;";
    const heading = (text, color) => { const h = npEl("div", "", text); h.style.cssText = `font-size:.72em;font-weight:800;letter-spacing:.08em;text-transform:uppercase;margin:10px 4px 4px;color:${color || "inherit"};opacity:${color ? 1 : .7};`; h.setAttribute("aria-hidden", "true"); return h; };
    const row = (o) => {
      const r = npEl("div", "mdl-opt"); r.setAttribute("role", "option"); r.tabIndex = -1; r.dataset.search = (o.label + " " + (o.search || "")).toLowerCase();
      const sel = o.isNew ? state.isNew : (!state.isNew && state.matiere === o.label);
      r.setAttribute("aria-selected", String(!!sel));
      r.style.cssText = `display:flex;align-items:center;gap:10px;padding:8px 10px;margin:3px 0;border-radius:10px;cursor:pointer;border-left:6px solid ${o.color};background:${o.tint || "rgba(127,127,127,.10)"};`;
      const code = UCA_MOODLE.codeOf(o.label), rest = code ? o.label.replace(/^[^:]*:\s*/, "") : o.label;
      const txt = npEl("span", ""); txt.style.cssText = "flex:1;min-width:0;overflow-wrap:anywhere;";
      if (o.isNew) { const b = npEl("b", "", "＋ Créer une nouvelle matière"); txt.appendChild(b); if (o.hint) { const h = npEl("div", "", o.hint); h.style.cssText = "font-size:.85em;opacity:.85;"; txt.appendChild(h); } }
      // Code de matière : couleur de la matière conservée, contour noir pour rester lisible sur fond clair comme sombre.
      else { if (code) { const b = npEl("b", "", code); b.style.cssText = `color:${o.color};margin-right:6px;letter-spacing:.05em;-webkit-text-stroke:2.5px #000;paint-order:stroke fill;`; txt.appendChild(b); } txt.appendChild(document.createTextNode(rest)); }
      r.appendChild(txt);
      if (o.rec) r.appendChild(mdlPill("Recommandée", MDL_GREEN));
      if (sel) r.appendChild(mdlPill("Choisie", MDL_BLUE));
      r.addEventListener("click", () => choose(o.label, !!o.isNew));
      r.addEventListener("mousemove", () => setActive(opts.indexOf(r)));
      list.appendChild(r); opts.push(r);
      return r;
    };
    const build = () => {
      list.textContent = ""; opts = [];
      row({ isNew: true, label: suggestion.isNew ? suggestion.label : "", search: "créer nouvelle matière", color: MDL_AMBER, tint: "rgba(178,94,0,.16)", rec: suggestion.isNew, hint: suggestion.isNew ? "Nom proposé : " + suggestion.label : "Pour un cours qui n'est pas dans ton relevé" });
      if (!suggestion.isNew && suggestion.label) { list.appendChild(heading("Recommandée", MDL_GREEN)); row({ label: suggestion.label, color: colorOf(suggestion.label), rec: true, tint: "rgba(22,138,85,.14)" }); }
      if (customs.length) { list.appendChild(heading("Matières créées (Moodle)", MDL_AMBER)); customs.forEach((l) => { if (!(suggestion.label === l && !suggestion.isNew)) row({ label: l, color: MDL_AMBER }); }); }
      const byUe = new Map(); matieres.forEach((m) => { if (!byUe.has(m.ue)) byUe.set(m.ue, []); byUe.get(m.ue).push(m); });
      byUe.forEach((ms, ue) => {
        const rows = ms.filter((m) => !(suggestion.label === m.label && !suggestion.isNew));
        if (!rows.length) return;
        list.appendChild(heading(ue || "Matières", null));
        rows.forEach((m) => row({ label: m.label, color: colorOf(m.label), search: ue }));
      });
      setActive(Math.max(0, opts.findIndex((o) => o.getAttribute("aria-selected") === "true")));
    };
    build();
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      list.querySelectorAll(".mdl-opt").forEach((o) => { o.style.display = !q || o.dataset.search.includes(q) ? "flex" : "none"; });
      list.querySelectorAll("div[aria-hidden=true]").forEach((h) => { h.style.display = q ? "none" : ""; });
      opts = [...list.querySelectorAll(".mdl-opt")].filter((o) => o.style.display !== "none"); setActive(opts.length ? 0 : -1);
    });
    pop.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key === "ArrowDown") { e.preventDefault(); if (opts.length) setActive((activeIdx + 1) % opts.length); }
      else if (e.key === "ArrowUp") { e.preventDefault(); if (opts.length) setActive((activeIdx - 1 + opts.length) % opts.length); }
      else if (e.key === "Enter") { e.preventDefault(); if (opts[activeIdx]) opts[activeIdx].click(); }
    });
    pop.append(search, list); document.body.appendChild(pop);
    openedAt = trigger.getBoundingClientRect();
    const r = openedAt, vh = window.innerHeight, below = vh - r.bottom - 12, above = r.top - 12;
    const up = below < 220 && above > below, maxH = Math.max(160, Math.min(380, up ? above : below));
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - Math.min(r.width, window.innerWidth - 16) - 8)) + "px";
    pop.style.width = Math.min(Math.max(r.width, 260), window.innerWidth - 16) + "px"; pop.style.maxHeight = maxH + "px";
    if (up) pop.style.bottom = (vh - r.top + 6) + "px"; else pop.style.top = (r.bottom + 6) + "px";
    trigger.setAttribute("aria-expanded", "true");
    document.addEventListener("mousedown", onOutside, true); window.addEventListener("resize", onGone);
    search.focus({ preventScroll: true }); setActive(activeIdx);
    // Le panneau sous le menu qui défile (molette) ferme le menu ; les défilements internes au menu, non.
    setTimeout(() => { if (pop) document.addEventListener("scroll", onGone, true); }, 0);
  }
  trigger.addEventListener("click", () => (pop ? close(true) : open()));
  trigger.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(); } });
  paintTrigger();
  wrap.append(trigger, nameRow);
  return { el: wrap, trigger, get: () => ({ matiere: String(state.matiere || "").trim(), isNew: state.isNew }), focus: () => (state.isNew ? nameIn.focus() : trigger.focus()) };
}

/* Carte d'une note Moodle : matière et coefficient se choisissent (ou se rechoisissent) avant d'enregistrer.
   Une note en attente propose Valider / Refuser ; une note déjà validée ou refusée reste modifiable à tout moment :
   changer la matière ou le coefficient, la valider (à nouveau), l'ignorer, ou la remettre en attente.
   Couleurs : en attente = bleu, validée = vert, refusée / ignorée = rouge. */
/* Informations qu'on ne doit pas cacher : valeur modifiée, note disparue, doublon probable, pondération et coefficient. */
function moodleNote(textContent, strong, cls) {
  const n = npEl("div", cls || "np-moodle-note", textContent);
  n.style.cssText = strong ? "margin-top:6px;padding:6px 8px;border:1px solid #b25e00;border-radius:8px;background:rgba(178,94,0,.14);font-size:.85em;font-weight:700;" : "opacity:.85;font-size:.85em;margin-top:4px;";
  return n;
}
function moodleCardNotes(it) {
  const out = [], f = UCA_MOODLE.fmt;
  if (it.change) {
    const box = moodleNote(`Moodle affiche maintenant ${f(it.change.raw)} / ${f(it.change.max)} (avant : ${f(it.raw)} / ${f(it.max)}). Ta moyenne garde l'ancienne valeur tant que tu n'as pas choisi.`, true, "np-moodle-change");
    const row = npEl("div"); row.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;";
    const mk = (label, css, accept) => { const b = npEl("button", "", label); b.type = "button"; b.style.cssText = css; b.addEventListener("click", () => resolveMoodleChange(it.id, accept)); return b; };
    row.append(mk("Prendre la nouvelle note", mdlSolid(MDL_GREEN), true), mk("Garder l'ancienne", MOODLE_BTN_CSS, false));
    box.appendChild(row); out.push(box);
  }
  if (it.missingSince) out.push(moodleNote(`⚠ Depuis le ${new Date(it.missingSince).toLocaleDateString("fr-FR")}, ${it.missingWhy || "cette note n'est plus sur Moodle"}. Elle est conservée ici : à toi de décider.`, true, "np-moodle-missing"));
  const twin = it.dupOf && it.status === "pending" && moodleStore && moodleStore.items && moodleStore.items[it.dupOf];
  if (twin && twin.status === "validated") out.push(moodleNote(`⚠ Doublon possible : « ${twin.title} », même note, est déjà validée. Si c'est le même contrôle, refuse celle-ci.`, true, "np-moodle-twin"));
  if (it.computed) out.push(moodleNote("Note calculée par Moodle : vérifie qu'elle ne reprend pas des notes déjà comptées.", true, "np-moodle-computed"));
  if (typeof it.weight === "number") out.push(moodleNote(`Pondération affichée par Moodle dans ce cours : ${f(it.weight)} %. Ce n'est pas forcément le coefficient de ta matière.`, false, "np-moodle-weight"));
  if (Array.isArray(it.history) && it.history.length) out.push(moodleHistory(it));
  if (!it.coeffConfirmed && it.status === "pending") out.push(moodleNote("Coefficient prérempli à 1 (non fourni par Moodle) : ajuste-le si besoin avant de valider la note.", false, "np-moodle-coeff"));
  return out;
}
/* Ce qui est arrivé à cette note sur Moodle (les 20 derniers événements). */
function moodleHistory(it) {
  const box = npEl("details", "np-moodle-history"); box.style.cssText = "margin-top:4px;font-size:.85em;";
  const sum = npEl("summary", "", `Historique (${it.history.length})`); sum.style.cssText = "cursor:pointer;min-height:28px;"; box.appendChild(sum);
  const f = UCA_MOODLE.fmt, grade = (v) => v && typeof v === "object" ? `${f(v.raw)} / ${f(v.max)}` : String(v === null || v === undefined ? "aucune" : v);
  it.history.slice().reverse().forEach((h) => {
    let what = String(h.kind || "");
    if (h.kind === "note") what = `Note : ${grade(h.from)} devient ${grade(h.to)}`;
    else if (h.kind === "renommée") what = `Renommée : « ${h.from} » devient « ${h.to} »`;
    else if (h.kind === "pondération") what = `Pondération : ${h.from === null ? "aucune" : h.from + " %"} devient ${h.to === null ? "aucune" : h.to + " %"}`;
    else if (h.kind === "disparue") what = `Signalée disparue : ${h.why || ""}`;
    box.appendChild(npEl("div", "", `${new Date(h.at).toLocaleString("fr-FR")} · ${what}`));
  });
  return box;
}
function resolveMoodleChange(id, accept) {
  chrome.storage.local.get("uca_moodle", (d) => {
    const next = UCA_MOODLE.resolveChange(d.uca_moodle, id, accept, Date.now());
    if (next && next !== d.uca_moodle) chrome.storage.local.set({ uca_moodle: next });
  });
}
/* Rapport de la dernière recherche : ce qui a été lu, ce qui ne l'a pas été, et à quel point on peut s'y fier. */
function moodleReportNode() {
  const r = moodleReport;
  if (!r || !Array.isArray(r.courses)) return null;
  const box = npEl("details", "np-moodle-report"); box.id = "moodleReport"; box.dataset.level = r.level;
  const tone = r.complete ? MDL_GREEN : r.level === "échec" ? MDL_RED : MDL_AMBER;
  box.style.cssText = `margin-top:8px;border:1px solid ${tone};border-radius:10px;padding:8px 10px;font-size:.88em;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;`;
  const dismissed = scrapeIssues.moodle && scrapeIssues.moodle.ignored;
  if (!r.complete && !dismissed) box.open = true;
  const sum = npEl("summary", "", `${r.complete ? "✓ Recherche complète" : "⚠ Recherche incomplète"} : ${r.read} cours lus sur ${r.total}`); sum.style.cssText = "cursor:pointer;font-weight:800;min-height:28px;";
  box.appendChild(sum);
  const line = (t) => { const n = npEl("div", "", t); n.style.marginTop = "3px"; box.appendChild(n); };
  line(`${r.notes} note${r.notes > 1 ? "s" : ""} chiffrée${r.notes > 1 ? "s" : ""} lue${r.notes > 1 ? "s" : ""} · ${r.failed} cours en échec · ${r.notRead} non lu${r.notRead > 1 ? "s" : ""}${r.resumed ? ` · ${r.resumed} repris de la recherche interrompue` : ""}`);
  line(`Le ${new Date(r.at).toLocaleString("fr-FR")}. « Complète » veut dire : chaque page a été reconnue et lue en entier. Cela ne remplace pas la vérification sur Moodle.`);
  const expected = moodleCandidateOrigin().replace("https://", "").replace("/*", "");
  if (r.host && r.host !== expected) line(`⚠ Notes lues sur ${r.host}, alors que l'adresse de cette année universitaire est ${expected} : vérifie qu'il s'agit de la bonne année.`);
  if (r.fallback) line("⚠ La page « Notes » de Moodle a changé : la liste des cours vient d'un moyen de secours. Vérifie sur Moodle.");
  r.courses.filter((c) => c.status !== "lu").slice(0, 60).forEach((c) => line(`✗ ${c.name} : ${c.status}${c.reason ? " (" + c.reason + ")" : ""}`));
  r.courses.forEach((c) => (c.anomalies || []).slice(0, 10).forEach((a) => line(`✗ ${c.name} — « ${a.title} » : ${a.reason}`)));
  const ignored = r.courses.flatMap((c) => (c.ignored || []).map((a) => `${c.name} — « ${a.title} » : ${a.reason}`));
  if (ignored.length) { line(`${ignored.length} note${ignored.length > 1 ? "s" : ""} sans valeur chiffrée, non reprise${ignored.length > 1 ? "s" : ""} :`); ignored.slice(0, 20).forEach((t) => line("• " + t)); }
  r.courses.filter((c) => c.warning).slice(0, 5).forEach((c) => line(`⚠ ${c.name} : ${c.warning}`));
  if (r.truncated) line(`✗ ${r.truncated} cours au-delà de la limite n'ont pas été lus.`);
  return box;
}
function moodleCard(it, matieres) {
  const d = UCA_MOODLE.describe(it), done = it.status !== "pending";
  const tone = it.status === "validated" ? MDL_GREEN : it.status === "refused" ? MDL_RED : MDL_BLUE;
  const tint = it.status === "validated" ? "rgba(22,138,85,.12)" : it.status === "refused" ? "rgba(209,52,58,.10)" : "rgba(31,111,235,.08)";
  const card = npEl("div", done ? "np-moodle-edit" : "np-moodle-card");
  card.style.cssText = `border:2px solid ${tone};background:${tint};border-radius:12px;padding:10px 12px;margin-bottom:8px;box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;`;
  card.setAttribute("role", "group"); card.setAttribute("aria-label", d.title + " : " + d.line); card.dataset.moodleId = it.id; card.dataset.status = it.status;
  const head = npEl("div", "fp-h"); head.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;";
  head.appendChild(mdlPill(it.status === "validated" ? "✓ Validée" : it.status === "refused" ? "✗ Refusée" : "Nouvelle", tone));
  head.appendChild(npEl("span", "", done ? "Note Moodle — modifiable" : d.title));
  card.appendChild(head);
  const line = npEl("div", "", d.line); line.style.marginTop = "6px"; card.appendChild(line);
  if (d.feedback) { const f = npEl("div", "", d.feedback); f.style.cssText = "opacity:.8;font-size:.9em;margin-top:2px;"; card.appendChild(f); }
  const odinReleve = UCA_GRADES.applyScales(releveRaw, scales);
  const dup = npEl("div", "np-moodle-dup"); dup.setAttribute("role", "note");
  dup.style.cssText = "margin-top:6px;padding:6px 8px;border:1px solid #b25e00;border-radius:8px;background:rgba(178,94,0,.14);font-size:.85em;font-weight:700;";
  const paintDup = (matiere) => {
    const twin = it.status !== "refused" && UCA_MOODLE.sameAsOdin(odinReleve, Object.assign({}, it, { matiere }));
    dup.hidden = !twin;
    dup.textContent = twin ? "⚠ La même note est déjà dans cette matière (Odin : « " + twin.label + " »). Si c'est le même contrôle, " + (it.status === "validated" ? "ignore" : "refuse") + " celle-ci : sinon elle compterait deux fois." : "";
  };
  paintDup(it.matiere); card.appendChild(dup);
  moodleCardNotes(it).forEach((n) => card.appendChild(n));
  const suggestion = UCA_MOODLE.suggestMatiere(releveRaw, it.course, it.title, moodleStore, it.courseId);
  const howKey = it.how && MOODLE_HOW[it.how] ? it.how : suggestion.how;
  if (!done && MOODLE_HOW[howKey]) { const h = npEl("div", "", MOODLE_HOW[howKey]); h.style.cssText = "opacity:.85;font-size:.85em;margin-top:6px;"; card.appendChild(h); }
  const row = npEl("div", ""); row.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px;";
  const picker = moodlePicker(it, matieres, suggestion, (matiere) => paintDup(matiere));
  const coeffLbl = npEl("label", "", "Coeff"); coeffLbl.style.cssText = "font-size:.85em;font-weight:700;flex:none;white-space:nowrap;";
  const coeff = npEl("input"); coeff.id = picker.trigger.id + "-c"; coeffLbl.htmlFor = coeff.id; coeff.type = "number"; coeff.min = "0.5"; coeff.max = "100"; coeff.step = "0.5";
  // Moodle ne donne pas le coefficient : prérempli à 1 par défaut, modifiable avant validation.
  coeff.value = coeffDraft[it.id] !== undefined ? coeffDraft[it.id] : String(it.coeff != null ? it.coeff : 1); coeff.placeholder = "1";
  coeff.step = "any"; coeff.min = "0.1";
  coeff.setAttribute("aria-label", "Coefficient de cette note dans la matière"); coeff.title = "Coefficient"; coeff.style.cssText = "width:64px;font:inherit;min-height:34px;";
  const btn = (label, css, fn) => { const b = npEl("button", "", label); b.type = "button"; b.style.cssText = css; b.addEventListener("click", fn); return b; };
  const opts = () => { const v = picker.get(); return { matiere: v.matiere || null, isNew: v.isNew, coeff: coeff.value }; };
  const validate = () => {
    const v = picker.get();
    if (!v.matiere) { picker.focus(); toast(v.isNew ? "Donne un nom à la nouvelle matière" : "Choisis d'abord la matière de cette note", "err"); return; }
    if (!(Number(coeff.value) > 0 && Number(coeff.value) <= 100)) { coeff.focus(); toast("Saisis le coefficient de cette note : Moodle ne le donne pas", "err"); return; }
    const chosen = opts();
    delete coeffDraft[it.id];
    saveMoodleDecision(it.id, "validated", chosen);
  };
  const refuse = () => { saveMoodleDecision(it.id, "refused", opts()); toast("Note mise à la corbeille (🗑 dans la fenêtre de droite) : tu peux la restaurer", "ok"); };
  const later = () => saveMoodleDecision(it.id, "pending", opts());
  const actions = it.status === "pending" ? [btn("Valider la note", mdlSolid(MDL_GREEN), validate), btn("Refuser la note", mdlSolid(MDL_RED), refuse)]
    : it.status === "validated" ? [btn("Enregistrer les changements", mdlSolid(MDL_GREEN), validate), btn("🗑 Ignorer la note", mdlSolid(MDL_RED), refuse), btn("Remettre en attente", MOODLE_BTN_CSS, later)]
    : [btn("Valider la note", mdlSolid(MDL_GREEN), validate), btn("Remettre en attente", MOODLE_BTN_CSS, later)];
  const cg = npEl("span", ""); cg.style.cssText = "display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:100%;"; cg.append(coeffLbl, moodleCoeffControl(it, coeff));
  row.appendChild(picker.el);
  const row2 = npEl("div", ""); row2.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:center;width:100%;";
  [cg].concat(actions).forEach((x) => row2.appendChild(x)); row.appendChild(row2);
  card.appendChild(row);
  if (coeffEditorOpen === it.id) card.appendChild(moodleCoeffEditorBlock());
  return card;
}
function moodleBlock() {
  const pending = UCA_MOODLE.list(moodleStore, "pending"), validated = UCA_MOODLE.list(moodleStore, "validated"), trash = UCA_MOODLE.list(moodleStore, "refused"), done = validated.concat(trash);
  // Extension, ou application Android assez récente pour lire Moodle. Pas l'app web : un navigateur isole les cookies de Moodle.
  const canSync = settings.moodleNotes && chrome.runtime && chrome.runtime.sendMessage && (!window.UCA_APP || moodleInApp());
  const changed = validated.filter((x) => x.change);
  // Bêta : réglage « Notes Moodle » coupé, la fenêtre Notes propose de l'activer au lieu de ne rien montrer.
  if (!settings.moodleNotes && !window.UCA_APP && chrome.runtime && chrome.runtime.sendMessage && !pending.length && !done.length) {
    moodleSideData = { validated: [], trash: [], matieres: [] }; renderMoodleSide();
    const off = npEl("div", "np-moodle"); off.style.cssText = "margin:8px 16px;max-width:100%;box-sizing:border-box;";
    const on = npEl("button", "", "📚 Activer les notes Moodle"); on.type = "button"; on.id = "moodleEnableBtn"; on.style.cssText = mdlSolid(MDL_BLUE);
    on.addEventListener("click", () => { on.disabled = true; settings = Object.assign({}, settings, { moodleNotes: true }); UCA_saveSettings({ moodleNotes: true }); renderNotesPanel(); });
    off.append(on, npEl("div", "", "Notes Moodle est désactivé : active-le pour récupérer tes notes depuis Moodle."));
    return off;
  }
  if (!pending.length && !done.length && !canSync) { moodleSideData = { validated: [], trash: [], matieres: [] }; renderMoodleSide(); return null; }
  const box = npEl("div", "np-moodle"); box.style.cssText = "margin:8px 16px;max-width:100%;box-sizing:border-box;";
  const mIssue = !moodleProgressActive() && scrapeIssueNode("moodle"); if (mIssue) box.appendChild(mIssue);
  if (moodleProgressActive()) box.appendChild(moodleProgressNode());
  const matieres = UCA_MOODLE.matieres(releveRaw);
  changed.slice(0, 20).forEach((it) => { const c = moodleCard(it, matieres); c.classList.add("np-moodle-changed-card"); box.appendChild(c); });
  pending.slice(0, 20).forEach((it) => box.appendChild(moodleCard(it, matieres)));
  if (pending.length > 20) box.appendChild(npEl("div", "", `… et ${pending.length - 20} autre(s) en attente`));
  const acts = npEl("div", "np-moodle-actions"); acts.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-top:8px;";
  if (canSync) {
    const sync = npEl("button", "", moodleProgressActive() ? "Recherche en cours…" : "Chercher sur Moodle"); sync.type = "button"; sync.id = "moodleSyncBtn";
    sync.style.cssText = mdlSolid(MDL_BLUE); sync.disabled = moodleProgressActive();
    sync.addEventListener("click", () => { sync.disabled = true; sync.textContent = "Recherche en cours…"; runMoodleSearch(); });
    const ago = npEl("span", "np-moodle-ago"); ago.id = "moodleAgo"; ago.style.cssText = "font-size:.85em;opacity:.85;";
    paintMoodleAgo(ago);
    acts.append(sync, ago);
  }
  if (acts.childNodes.length) box.appendChild(acts);
  const reportNode = !moodleProgressActive() && moodleReportNode(); if (reportNode) box.appendChild(reportNode);
  if (done.length) {
    const nv = validated.length, nr = trash.length;
    const head = npEl("button", "np-moodle-toggle"); head.type = "button"; head.id = "moodleDoneToggle";
    // Une seule ligne : libellé court (le détail et « modifiables » sont dans l'infobulle et dans la fenêtre de droite).
    head.style.cssText = MOODLE_BTN_CSS + "display:flex;width:100%;max-width:100%;align-items:center;gap:8px;text-align:left;margin-top:8px;box-sizing:border-box;white-space:nowrap;overflow:hidden;";
    const lbl = npEl("span", "", `Notes Moodle déjà traitées (${nv} ✓ · 🗑 ${nr})`); lbl.style.cssText = "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;";
    head.title = `${nv} note${nv > 1 ? "s" : ""} validée${nv > 1 ? "s" : ""} (modifiables dans la fenêtre de droite), ${nr} dans la corbeille`;
    head.setAttribute("aria-label", head.title);
    const arrow = npEl("span", "np-moodle-arrow", moodleSideOpen ? "◂" : "▸"); arrow.setAttribute("aria-hidden", "true");
    arrow.style.cssText = "flex:none;margin-left:auto;font-size:1.05em;font-weight:800;";
    head.append(lbl, arrow);
    head.setAttribute("aria-controls", "moodleSide"); head.setAttribute("aria-expanded", String(moodleSideOpen));
    head.addEventListener("click", () => { moodleSideOpen = !moodleSideOpen; renderMoodleSide(); });
    box.appendChild(head);
  }
  // Une note dont la valeur a changé est montrée en tête de la fenêtre Notes seulement (jamais deux cartes pour la même note).
  moodleSideData = { validated: validated.filter((x) => !x.change), trash, matieres };
  renderMoodleSide();
  return box;
}
/* Rafraîchit la fenêtre Notes SANS la ramener en haut : choisir un barème (« sur 20 / sur 22 »), valider une note, relancer la
   recherche… reconstruisent tout le contenu ; la position de défilement est remise là où l'utilisateur était. */
function renderNotesPanel(resetScroll) {
  const panel = $("notesPanel"), content = $("npContent");
  const top = panel ? panel.scrollTop : 0, inner = content ? content.scrollTop : 0;
  renderNotesPanelNow();
  if (resetScroll === true) { if (panel) panel.scrollTop = 0; if (content) content.scrollTop = 0; return; }
  const restore = () => { if (panel) panel.scrollTop = top; if (content) content.scrollTop = inner; };
  restore(); requestAnimationFrame(restore);      // une seconde fois après la mise en page (graphiques)
}
function renderNotesPanelNow() {
  paintNotesLegend();
  const content = $("npContent");
  content.innerHTML = "";
  npNeed = 0;
  const issueNode = scrapeIssueNode("notes"); if (issueNode) content.appendChild(issueNode);
  const moodleNode = moodleBlock(); if (moodleNode) content.appendChild(inkify(moodleNode));
  const ueV = UCA_GRADES.ueValidation(releveNotes);
  if (!releveNotes || !releveNotes.ue || !releveNotes.ue.length) {
    const empty = document.createElement("div");
    empty.className = "notes-empty";
    empty.innerHTML = D.emptyHtml("notes") + escapeHtml("Aucun relevé — synchronise pour voir tes notes");
    content.appendChild(empty);
    const exams = examsButtonBlock(); if (exams) content.appendChild(inkify(exams));
    fitNotesPanel();
  } else {
    if (ueV.total) {
      const avgBar = document.createElement("div"); avgBar.className = "notes-avg";
      avgBar.classList.toggle("is-open", ueDropdownOpen);
      avgBar.innerHTML = `<span class="na-lbl">UE validées <span class="na-arrow" aria-hidden="true">${ueDropdownOpen ? "▾" : "▸"}</span></span><span class="na-val">${ueCountHtml(ueV)}</span>`;
      if (generalAverage() != null) avgBar.dataset.avg = fmtNote(generalAverage()); /* non affichée : sert aux tests */
      avgBar.setAttribute("role", "button"); avgBar.tabIndex = 0; avgBar.style.cursor = "pointer";
      avgBar.setAttribute("aria-expanded", String(ueDropdownOpen));
      avgBar.setAttribute("aria-controls", "ueDropdownBody");
      avgBar.setAttribute("aria-label", `${ueCountLabel(ueV)} : ${ueDropdownOpen ? "masquer" : "afficher"} le graphique des UE validées`);
      const toggleUeDropdown = () => { ueDropdownOpen = !ueDropdownOpen; renderNotesPanel(); };
      avgBar.addEventListener("click", toggleUeDropdown);
      avgBar.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleUeDropdown(); } });
      content.appendChild(avgBar);
      if (ueDropdownOpen) content.appendChild(inkify(ueValidationChart()));
    }
    const hasComp = UCA_GRADES.competences(releveNotes).years.length > 0;
    const hasGraded = UCA_GRADES.gradedMatieres(releveNotes).length > 0;
    if (rankingView && hasGraded) {
      const back = npEl("button", "np-comp-btn", "← Retour aux notes"); back.type = "button"; back.id = "rankingBack";
      back.style.cssText = "margin:8px 16px;color:inherit;background:transparent;border:1px solid currentColor;padding:6px 12px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;min-height:32px;";
      back.addEventListener("click", () => { rankingView = false; renderNotesPanel(true); });
      content.appendChild(inkify(Object.assign(npEl("div", ""), {}))); content.lastChild.appendChild(back);
      content.appendChild(inkify(npEl("div", "fp-h", "Classement (de la plus faible à la meilleure)")));
      content.appendChild(inkify(rankingViewBlock()));
      fitNotesPanel();
      const badge0 = $("notesAvg"); if (badge0) { badge0.innerHTML = ueV.total ? ueCountHtml(ueV) : ""; badge0.setAttribute("aria-label", ueV.total ? ueCountLabel(ueV) : ""); badge0.classList.toggle("hidden", !ueV.total); }
      return;
    }
    if (compView && hasComp) {
      const back = npEl("button", "np-comp-btn", "← Retour aux notes"); back.type = "button"; back.id = "compBack";
      back.style.cssText = "margin:8px 16px;color:inherit;background:transparent;border:1px solid currentColor;padding:6px 12px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;min-height:32px;";
      back.addEventListener("click", () => { compView = false; renderNotesPanel(true); });
      content.appendChild(inkify(Object.assign(npEl("div", ""), {}))); content.lastChild.appendChild(back);
      content.appendChild(inkify(npEl("div", "fp-h", "Mes compétences (UE)")));
      content.appendChild(inkify(competencesView()));
      fitNotesPanel();
      const badge0 = $("notesAvg"); if (badge0) { badge0.innerHTML = ueV.total ? ueCountHtml(ueV) : ""; badge0.setAttribute("aria-label", ueV.total ? ueCountLabel(ueV) : ""); badge0.classList.toggle("hidden", !ueV.total); }
      return;
    }
    if (hasComp || hasGraded) {
      const btnRow = npEl("div", ""); btnRow.style.cssText = "padding:8px 16px 0;display:flex;flex-wrap:wrap;gap:8px;";
      if (hasComp) {
        const eye = npEl("button", "np-comp-btn", "👁 Voir mes compétences"); eye.type = "button"; eye.id = "compBtn";
        eye.setAttribute("aria-label", "Voir mes compétences : moyenne de chaque UE, seuil de validation à 10");
        eye.style.cssText = "margin:0;color:inherit;background:transparent;border:1px solid currentColor;padding:6px 12px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;min-height:32px;";
        eye.addEventListener("click", () => {
          compView = true; rankingView = false; renderNotesPanel(true);
          const top = $("compBack");
          if (top && $("npContent").querySelector(".np-moodle-card")) { top.parentNode.style.scrollMarginTop = "96px"; top.parentNode.scrollIntoView({ block: "start" }); }
        });
        btnRow.appendChild(eye);
      }
      if (hasGraded) {
        const rk = npEl("button", "np-comp-btn", "🏆 Classement"); rk.type = "button"; rk.id = "rankingBtn";
        rk.setAttribute("aria-label", "Classement des matières de la plus faible à la meilleure");
        rk.style.cssText = "margin:0;color:inherit;background:transparent;border:1px solid currentColor;padding:6px 12px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;min-height:32px;";
        rk.addEventListener("click", () => { rankingView = true; compView = false; renderNotesPanel(true); });
        btnRow.appendChild(rk);
      }
      content.appendChild(inkify(btnRow));
    }
    // Évolution de la moyenne générale : un point à chaque synchro qui apporte une nouvelle note ; le graphique se construit tout seul.
    const evoBlock = () => { const box = npEl("div", "np-evo"); box.appendChild(npEl("div", "fp-h", "Évolution de la moyenne générale")); const body = npEl("div"); body.style.cssText = "padding:4px 16px 0;"; body.appendChild(historyChart()); box.appendChild(body); return box; };
    [examsButtonBlock(), simulatorBlock(), semesterCompareBlock(), chartBlock(), evoBlock(), npEl("div", "fp-h", "Détail des notes")].forEach((b) => { if (b) content.appendChild(inkify(b)); });
    fitNotesPanel();
    const hintPill = document.createElement("div");
    hintPill.className = "notes-hint-pill";
    hintPill.textContent = "💡 Touche une ligne du tableau pour afficher le détail officiel (coeff, promo, min/max)";
    content.appendChild(hintPill);
    const table = document.createElement("table");
    table.className = "notes-table";
    const thead = document.createElement("thead");
    thead.innerHTML = `<tr><th>Matière</th><th class="num">Coeff</th><th class="num">Note</th><th class="num">Moy</th><th class="num">Maxi</th><th class="num">Mini</th></tr>`;
    table.appendChild(thead);
    const tbody = document.createElement("tbody");
    // Une matière déjà affichée (même titre exact, présente sous plusieurs UE) ne se réaffiche pas.
    const seenMatieres = new Set();
    releveNotes.ue.forEach((ue) => {
      const matieres = (ue.matieres || []).filter((m) => {
        if (seenMatieres.has(m.label)) return false;
        seenMatieres.add(m.label);
        return true;
      });
      if (!matieres.length) return;
      const ueRow = ntRow("ue-row", ue.label, ue, "UE|" + ue.label); ueRow.dataset.ue = ue.label; tbody.appendChild(ueRow);
      const ueAvg = ueEffectiveNote(ue);
      if (ueAvg != null && ueAvg < 10) {
        const miss = Math.max(0.01, Math.round((10 - ueAvg) * 100) / 100), hint = npEl("div", "ue-missing", `Il te manque ${fmtNote(miss)} point${miss >= 2 ? "s" : ""} pour valider`);
        hint.style.cssText = "display:inline-block;margin-top:3px;border-radius:6px;padding:0 7px;font-size:.82em;font-weight:700;background:#c1121f;color:#fff;";
        const cell = ueRow.querySelector("td.lbl"); cell.append(document.createElement("br"), hint);
      }
      matieres.forEach((m) => {
        tbody.appendChild(ntRow("matiere-row" + (m.note == null ? " no-grade" : ""), m.label, m, m.label + "|"));
        const seenEvals = new Set();
        (m.evals || []).forEach((ev) => {
          const key = ev.key || ev.label;
          if (seenEvals.has(key)) return;
          seenEvals.add(key);
          tbody.appendChild(ntRow("eval-row", ev.label, ev, m.label + "|" + key));
        });
      });
    });
    table.appendChild(tbody);
    const tableWrap = document.createElement("div"); tableWrap.className = "notes-table-wrap"; tableWrap.style.cssText = "overflow-x:auto;";
    tableWrap.appendChild(table);
    content.appendChild(tableWrap);
  }
  const badge = $("notesAvg");
  if (badge) {
    badge.innerHTML = ueV.total ? ueCountHtml(ueV) : "";
    badge.setAttribute("aria-label", ueV.total ? ueCountLabel(ueV) : "");
    badge.classList.toggle("hidden", !ueV.total);
    $("notesBtn").innerHTML = D.icon("book") + '<span class="btn-label">Notes</span>';
  } else {
    $("notesBtn").innerHTML = D.icon("book") + '<span class="btn-label">Notes</span>' + (ueV.total ? ` <span class="notes-avg-inline" aria-label="${ueCountLabel(ueV)}">${ueCountHtml(ueV)}</span>` : "");
  }
}
$("notesBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  $("absencesPanel").classList.remove("open");
  togglePanel($("notesPanel"));
  if ($("notesPanel").classList.contains("open")) applyNotesGeometry($("notesPanel"));
});
closeOnOutsideClick("notesPanel", "notesWrap");
if ($("notesPanel")) {
  new MutationObserver(() => { reinkNotes(); setTimeout(reinkNotes, 120); setTimeout(reinkNotes, 450); }).observe($("notesPanel"), { attributes: true, attributeFilter: ["class", "style"] });
}
initNotesPanelChrome();
if ($("notesPanel")) {
  new MutationObserver(() => { if (!$("notesPanel").classList.contains("open") && moodleSideOpen) { moodleSideOpen = false; moodleSideView = "done"; renderMoodleSide(); } })
    .observe($("notesPanel"), { attributes: true, attributeFilter: ["class"] });
}
if (/[?&]openNotes=1/.test(location.search)) {
  setTimeout(() => { if ($("notesBtn")) $("notesBtn").click(); }, 300);
}
if (/[?&]openAbsences=1/.test(location.search)) {
  setTimeout(() => { if ($("absencesBtn")) $("absencesBtn").click(); }, 300);
}

/* ============================= Filtres / export =============================
   Panneau déroulant sur ordinateur ; sur téléphone, feuille en bas d'écran. */
function displayedDays() {
  const start = startOfWeek(refDate);
  if (currentView === "month") { const n = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0).getDate(); return Array.from({ length: n }, (_, i) => new Date(refDate.getFullYear(), refDate.getMonth(), i + 1)); }
  if (currentView === "5day") return getFiveDayDays();
  if (currentView === "6day") return getSixDayDays();
  if (currentView === "3day") return [0, 1, 2].map(i => addDays(refDate, i));
  if (currentView === "day" || currentView === "list") return [new Date(refDate)];
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}
/* Devoirs : bouton et panneau ajoutés ici (même place et même ordre dans les 4 designs), juste après Notes. */
(function setupTasksUI() {
  const after = $("notesWrap"), tpl = $("linksWrap");
  if (!after || !tpl || $("tasksWrap")) return;
  if (!document.getElementById("i-tasks")) {
    const sprite = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    sprite.setAttribute("style", "display:none"); sprite.setAttribute("aria-hidden", "true");
    sprite.innerHTML = '<symbol id="i-tasks" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 6h11M9 12h11M9 18h11M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M3.5 18l1.5 1.5L7.5 17"/></symbol>';
    document.body.appendChild(sprite);
  }
  const wrap = tpl.cloneNode(false); wrap.id = "tasksWrap";
  const btn = document.createElement("button"); btn.id = "tasksBtn"; btn.type = "button"; btn.title = "Devoirs à rendre et examens à venir";
  const panel = document.createElement("div"); panel.className = "absences-panel tool-panel"; panel.id = "tasksPanel";
  wrap.append(btn, panel);
  after.after(wrap);
  const st = document.createElement("style");
  st.textContent = "@media (min-width:821px) and (max-width:1180px){ #tasksBtn .li-txt{display:none;} #tasksBtn{padding:0 10px;} header{column-gap:5px;} }";
  document.head.appendChild(st);
})();
/* Cloche : journal de ce qui s'est passé à chaque synchro (cours modifiés, nouvelles notes, absences), même place
   dans les 4 designs (juste avant « Synchroniser »). Les changements sur des cours déjà passés y sont lisibles
   mais ne comptent pas comme non lus. */
(function setupBellUI() {
  const before = $("syncBtn"), tpl = $("linksWrap");
  if (!before || !tpl || $("bellWrap")) return;
  const wrap = tpl.cloneNode(false); wrap.id = "bellWrap";
  const btn = document.createElement("button"); btn.id = "bellBtn"; btn.type = "button"; btn.title = "Ce qui s'est passé à chaque synchronisation";
  const panel = document.createElement("div"); panel.className = "absences-panel tool-panel"; panel.id = "bellPanel";
  wrap.append(btn, panel);
  before.before(wrap);
  const st = document.createElement("style");
  st.textContent = "@media (min-width:821px){ #bellBtn{padding:0 9px;min-width:0;} #bellBtn .filter-count{margin-left:2px;} } @media (min-width:821px) and (max-width:1180px){ header:not([data-icons=\"on\"]) :is(#filterBtn,#exportBtn,#designBtn)>:is(.ic,.gi){display:none;} }";
  document.head.appendChild(st);
})();
/* Multi-sessions et connexion d'amis : sélecteur rapide de session (changement en 1 clic). */
(function setupSessionSwitcherUI() {
  const before = $("bellWrap") || $("syncBtn"), tpl = $("linksWrap");
  if (!before || !tpl || $("sessionSwitcherWrap")) return;
  const wrap = tpl.cloneNode(false); wrap.id = "sessionSwitcherWrap";
  wrap.className = "absences-wrap mobile-hide-zoom";
  const btn = document.createElement("button");
  btn.id = "sessionSwitcherBtn"; btn.type = "button";
  btn.title = "Changer de session ou connecter un ami";
  // Ni hauteur, ni marge, ni graisse imposées : le bouton reprend le style des autres boutons du design (comme « Design »).
  btn.style.cssText = "display:inline-flex;align-items:center;gap:6px;";
  btn.innerHTML = `<span style="font-size:16px;line-height:1;flex:none;">👥</span><span id="sessionSwitcherLabel" style="min-width:0;max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Session</span><span style="font-size:10px;opacity:.7;flex:none;">▾</span>`;
  
  const panel = document.createElement("div");
  panel.className = "absences-panel tool-panel";
  panel.id = "sessionSwitcherPanel";
  wrap.append(btn, panel);
  before.before(wrap);

  const updateLabel = async () => {
    if (typeof UCA_SESSIONS === "undefined") return;
    try {
      const active = await UCA_SESSIONS.getActive();
      const lbl = $("sessionSwitcherLabel");
      if (lbl && active) {
        const n = active.name || "Session";
        lbl.textContent = n; // la coupe se fait en CSS (ellipsis), selon la place réelle
        btn.title = "Session : " + n + " (changer de session ou connecter un ami)";
      }
    } catch (_) {}
  };
  updateLabel();
  window.addEventListener("uca_session_switched", updateLabel);

  const st = document.createElement("style");
  st.textContent = `
    #sessionSwitcherPanel{width:460px;max-width:94vw;box-sizing:border-box;padding:12px;overflow-x:hidden;}
    #sessionSwitcherPanel *{box-sizing:border-box;}
    .ss-panel-box{display:flex;flex-direction:column;gap:10px;}
    .ss-head{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);padding-bottom:8px;}
    .ss-head h4{margin:0;font-size:14px;font-weight:800;color:var(--text);display:flex;align-items:center;gap:6px;}
    .ss-list{display:flex;flex-direction:column;gap:8px;max-height:260px;overflow-y:auto;}
    .ss-item{display:flex;align-items:center;justify-content:space-between;padding:10px;border-radius:10px;border:1px solid var(--border);background:var(--surface);gap:10px;cursor:pointer;transition:background .15s,border-color .15s;}
    .ss-item:hover{border-color:var(--accent);background:var(--accent-tint, rgba(0,191,165,0.08));}
    .ss-item.active{border-color:var(--accent);background:var(--accent-tint, rgba(0,191,165,0.14));font-weight:700;}
    .ss-info{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1;}
    .ss-name{font-size:13px;color:var(--text);display:flex;align-items:center;gap:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    .ss-badge{font-size:10px;font-weight:700;color:var(--accent);background:rgba(0,191,165,0.15);padding:1px 6px;border-radius:999px;}
    .ss-meta{font-size:11px;color:var(--text-dim);}
    .ss-switch-btn{font:inherit;font-size:11px;font-weight:700;padding:5px 9px;border-radius:8px;border:0;background:var(--accent,#00bfa5);color:#fff;cursor:pointer;}
    .ss-foot{display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--border);padding-top:10px;}
    .ss-btn-row{display:flex;flex-wrap:wrap;gap:8px;}
    .ss-action-btn{flex:1 1 auto;white-space:nowrap;font:inherit;font-size:12px;font-weight:700;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:var(--text);cursor:pointer;text-align:center;display:flex;align-items:center;justify-content:center;gap:4px;}
    .ss-action-btn.primary{background:var(--accent,#00bfa5);color:#fff;border-color:transparent;}
    .ss-action-btn:hover{filter:brightness(1.08);}
  `;
  document.head.appendChild(st);
})();

async function buildSessionSwitcherPanel(panel) {
  panel.innerHTML = "";
  if (typeof UCA_SESSIONS === "undefined") {
    panel.innerHTML = '<div style="padding:14px;font-size:13px;color:var(--text-dim);">Module de sessions non chargé.</div>';
    return;
  }
  const [sessions, active] = await Promise.all([
    UCA_SESSIONS.getAll(),
    UCA_SESSIONS.getActive()
  ]);

  const box = document.createElement("div");
  box.className = "ss-panel-box";

  const head = document.createElement("div");
  head.className = "ss-head";
  head.innerHTML = `<h4>👥 Sessions & Amis</h4><button type="button" class="close-x" style="background:none;border:0;cursor:pointer;font-size:16px;color:var(--text-dim);">✕</button>`;
  head.querySelector("button").onclick = () => {
    panel.classList.remove("open");
    const bd = $("ucaSheetBackdrop"); if (bd) bd.hidden = true;
  };
  box.appendChild(head);

  const list = document.createElement("div");
  list.className = "ss-list";

  sessions.forEach((s) => {
    const item = document.createElement("div");
    item.className = "ss-item" + (s.isCurrent ? " active" : "");
    const info = document.createElement("div");
    info.className = "ss-info";

    const nameRow = document.createElement("div");
    nameRow.className = "ss-name";
    nameRow.innerHTML = `<span>👤 ${escapeHtml(s.name || "Session")}</span>${s.isCurrent ? '<span class="ss-badge">Active</span>' : ''}`;
    info.appendChild(nameRow);

    const meta = document.createElement("div");
    meta.className = "ss-meta";
    const parts = [];
    if (s.eventCount != null) parts.push(`${s.eventCount} cours`);
    meta.textContent = parts.join(" · ") || "Session locale";
    info.appendChild(meta);

    item.appendChild(info);

    if (s.isCurrent) {
      const check = document.createElement("span");
      check.style.cssText = "font-weight:800;color:var(--accent);font-size:14px;";
      check.textContent = "✓";
      item.appendChild(check);
    } else {
      const swBtn = document.createElement("button");
      swBtn.type = "button";
      swBtn.className = "ss-switch-btn";
      swBtn.textContent = "Basculer";
      swBtn.onclick = async (e) => {
        e.stopPropagation();
        swBtn.disabled = true;
        swBtn.textContent = "…";
        await UCA_SESSIONS.switchSession(s.id);
        location.reload();
      };
      item.appendChild(swBtn);
    }

    item.onclick = async () => {
      if (s.isCurrent) return;
      await UCA_SESSIONS.switchSession(s.id);
      location.reload();
    };

    list.appendChild(item);
  });
  box.appendChild(list);

  const foot = document.createElement("div");
  foot.className = "ss-foot";

  const row = document.createElement("div");
  row.className = "ss-btn-row";

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "ss-action-btn primary";
  addBtn.textContent = "+ Ajouter une session";
  addBtn.title = "Crée un espace séparé sur cet appareil (par exemple un second compte). Rien n'est envoyé ni partagé.";
  addBtn.onclick = async (e) => {
    e.stopPropagation();
    const name = prompt("Nom de la session (ex: Thomas, Second compte) :", "Ami");
    if (!name || !name.trim()) return;
    await UCA_SESSIONS.createSession(name.trim());
    location.reload();
  };

  row.append(addBtn);
  foot.appendChild(row);

  const manageBtn = document.createElement("button");
  manageBtn.type = "button";
  manageBtn.className = "ss-action-btn";
  manageBtn.style.cssText = "font-size:11px;opacity:.9;";
  manageBtn.textContent = "⚙️ Gérer les sessions dans les Paramètres";
  manageBtn.onclick = (e) => {
    e.stopPropagation();
    UCA_CORE.openSettings();
  };
  foot.appendChild(manageBtn);

  const logoutBtn = document.createElement("button");
  logoutBtn.type = "button"; logoutBtn.id = "sessionLogoutBtn"; logoutBtn.className = "ss-action-btn";
  logoutBtn.style.cssText = "font-size:12px;font-weight:700;color:var(--danger,#e5534b);";
  logoutBtn.textContent = "⏏ Déconnexion";
  logoutBtn.onclick = (e) => { e.stopPropagation(); UCA_CORE.openSettings("#deconnexion"); };   // la fenêtre « garder / supprimer » s'ouvre dans les Paramètres
  foot.appendChild(logoutBtn);

  box.appendChild(foot);
  panel.appendChild(box);
}
function renderBellButton() {
  const btn = $("bellBtn"); if (!btn) return;
  const n = UCA_ACTIVITY.unread(activity, activitySeenAt).length;
  btn.textContent = "🔔";
  if (n) { const c = document.createElement("span"); c.className = "filter-count"; c.textContent = n > 99 ? "99+" : String(n); btn.append(" ", c); }
  btn.setAttribute("aria-label", n ? `Activité, ${n} nouveau${n > 1 ? "x" : ""}` : "Activité");
}
function buildBellPanel(p) {
  UCA_ACTIVITY.buildPanel(p, { log: activity, seenAt: activitySeenAt,
    onOpenDay: (day) => { const [y, m, d] = day.split("-").map(Number); p.classList.remove("open"); if ($("ucaSheetBackdrop")) $("ucaSheetBackdrop").hidden = true; goToDate(new Date(y, m - 1, d)); },
    onChange: (next, removed) => {
      activity = next;
      chrome.storage.local.get("uca_activity_dismissed", (d) => {
        const gone = Array.from(new Set((Array.isArray(d.uca_activity_dismissed) ? d.uca_activity_dismissed : []).concat(removed))).slice(-500);
        chrome.storage.local.set({ uca_activity: next, uca_activity_dismissed: gone });
      });
      renderBellButton();
    } });
  // Lu : les pastilles « nouveau » restent affichées dans ce panneau, le compteur repart à zéro.
  if (UCA_ACTIVITY.unread(activity, activitySeenAt).length) chrome.storage.local.set({ uca_activity_seen: Date.now() });
}
function renderTasksButton() {
  const btn = $("tasksBtn"); if (!btn) return;
  const n = UCA_TASKS.openCount(tasks);
  btn.innerHTML = D.icon("tasks") + '<span class="li-txt">Devoirs</span>' + (n ? ` <span class="filter-count">${n}</span>` : "");
  btn.setAttribute("aria-label", n ? `Devoirs et examens, ${n} à faire` : "Devoirs et examens");
}
function saveTasks(list) {
  tasks = list; renderTasksButton();
  chrome.storage.local.set({ uca_tasks: list }, () => { if ($("tasksPanel") && $("tasksPanel").classList.contains("open")) TOOL_PANELS.tasksPanel.build($("tasksPanel")); });
}
/* Cours Moodle de la matière d'un devoir (d'après les notes Moodle déjà lues : cours et adresse du serveur). Rien n'est deviné : sans correspondance, pas de lien. */
function moodleLinkFor(task) {
  const code = String((task && task.subject) || "").trim().toLowerCase();
  if (!code || !moodleStore || !moodleStore.items) return "";
  const it = Object.values(moodleStore.items).find((x) => x && x.courseId && /^[0-9]+$/.test(String(x.courseId)) && (String(x.matiere || "") + " " + String(x.course || "")).toLowerCase().includes(code));
  if (!it) return "";
  const host = /^https:\/\/moodle[0-9]{4}\.uca\.fr$/.test(String(it.host || "")) ? it.host : "";
  return host ? host + "/course/view.php?id=" + it.courseId : "";
}
const TOOL_PANELS = {
  tasksPanel: { wrap: "tasksWrap", build: (p) => UCA_TASKS.buildPanel(p, { events, tasks, save: saveTasks, openEvent: goToEvent, openTask: goToTask, linkFor: moodleLinkFor, releveNotes, examPeriodActive: examArrowsMode, onToggleExamPeriod: toggleExamPeriod,
    noteItems: events.filter((ev) => notes[eventKey(ev)]).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40).map((ev) => ({ ev, text: String(notes[eventKey(ev)]) })) }) },
  bellPanel: { wrap: "bellWrap", build: (p) => buildBellPanel(p) },
  notesPanel: { wrap: "notesWrap", build: () => {} },
  absencesPanel: { wrap: "absencesWrap", build: () => {} },
  filterPanel: { wrap: "filterWrap", build: (p) => UCA_TOOLS.buildFilterPanel(p, personalEvents, { classCount: classEvents.length, classGroups, classBusy, classError, onConnect: connectClass }) },
  exportPanel: { wrap: "exportWrap", build: (p) => UCA_TOOLS.buildExportPanel(p, { tasks, shareImage: { day: () => ({ date: new Date(refDate), events: events.filter(UCA_TOOLS.passes) }), week: () => ({ days: Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(refDate), i)), events: events.filter(UCA_TOOLS.passes) }) }, allEvents: events, weekDays: displayedDays, eventKey, reminderMinutes: settings.reminderMinutes, reminderLeads: UCA_reminderLeads(settings), onPhone: window.UCA_APP ? null : openPhoneModal, shareLink: window.UCA_APP ? null : () => UCA_TRANSFER.makeShareLink(), canShare: window.UCA_APP ? null : UCA_TRANSFER.canShare, sendLink: UCA_TRANSFER.shareLink }) },
  linksPanel: { wrap: "linksWrap", build: (p) => UCA_TOOLS.buildLinksPanel(p) },
  sessionSwitcherPanel: { wrap: "sessionSwitcherWrap", build: (p) => buildSessionSwitcherPanel(p) },
};
function ensurePanelHeader(panel, id) {
  if (panel.querySelector(".panel-modal-topbar")) return;
  const titles = {
    notesPanel: "📊 Relevé de Notes",
    absencesPanel: "⚠️ Mes Absences",
    tasksPanel: "📝 Devoirs & Examens",
    bellPanel: "🔔 Activité",
    sessionSwitcherPanel: "👥 Sessions & Amis",
    filterPanel: "🔍 Filtres de Cours",
    exportPanel: "📅 Exporter l'Agenda",
    linksPanel: "🔗 Liens Universitaires"
  };
  const top = document.createElement("div");
  top.className = "panel-modal-topbar";
  top.innerHTML = `<button type="button" class="panel-back-btn" title="Retour">← Retour</button><span class="panel-modal-title">${titles[id] || "Détails"}</span><button type="button" class="panel-close-x" title="Fermer">✕</button>`;
  const close = () => { panel.classList.remove("open"); const bd = $("ucaSheetBackdrop"); if (bd) bd.hidden = true; };
  top.querySelector(".panel-back-btn").onclick = close;
  top.querySelector(".panel-close-x").onclick = close;
  panel.insertBefore(top, panel.firstChild);
}
let tasksBack = false;       // panneau Devoirs / examens ouvert depuis le bouton des examens de la fenêtre Notes : un bouton « Retour » s'ajoute
function ensureTasksBack() {
  const panel = $("tasksPanel"); if (!panel) return;
  let box = panel.querySelector("#tasksBack");
  if (!panel.classList.contains("open")) { tasksBack = false; if (box) box.remove(); return; }
  if (!tasksBack) { if (box) box.remove(); return; }
  if (box && box === panel.firstElementChild) return;
  if (box) box.remove();
  let bg = getComputedStyle(panel).backgroundColor; if (!bg || /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) bg = getComputedStyle(document.body).backgroundColor;
  box = npEl("div", "tp-back"); box.id = "tasksBack";
  box.style.cssText = `position:sticky;top:0;z-index:4;padding:10px 16px 8px;background:${bg};border-bottom:1px solid rgba(127,127,127,.35);`;
  const b = npEl("button", "", "← Retour aux notes"); b.type = "button"; b.id = "tasksBackBtn";
  b.style.cssText = MOODLE_BTN_CSS + "min-height:34px;";
  b.addEventListener("click", (e) => {
    e.stopPropagation(); tasksBack = false;
    const notes = $("notesPanel");
    if (notes && notes.classList.contains("open")) panel.classList.remove("open");   // les notes sont à côté : elles restent
    else openToolPanel("notesPanel", isMobileUI());
  });
  box.appendChild(b); panel.insertBefore(box, panel.firstChild);
}
if ($("tasksPanel")) new MutationObserver(ensureTasksBack).observe($("tasksPanel"), { childList: true, attributes: true, attributeFilter: ["class"] });
/* ---- Devoirs / examens ET Notes ouverts ensemble (ordinateur) : jamais l'une sur l'autre. La liste des devoirs reste sous
   son bouton et la fenêtre Notes se range à sa droite ; à la fermeture, les Notes reprennent leur place mémorisée. */
const SIDE_GAP = 12, NOTES_MIN_W = 340;
const SIDE_PROPS = ["left", "width", "max-width", "min-width"];
function layoutTasksAndNotes() {
  const tasksEl = $("tasksPanel"), notes = $("notesPanel");
  if (!tasksEl || !notes) return;
  const both = tasksEl.classList.contains("open") && notes.classList.contains("open") && !tasksEl.classList.contains("as-sheet") && notesManaged(notes);
  if (!both) {
    if (notes.dataset.besideTasks) {
      delete notes.dataset.besideTasks;
      tasksEl.style.left = ""; tasksEl.style.right = "";
      // Les Notes retrouvent exactement la place et la taille qu'elles avaient avant.
      notesProgrammaticAt = performance.now();
      (notes._beforeTasks || []).forEach(([name, value, priority]) => { if (value) notes.style.setProperty(name, value, priority); else notes.style.removeProperty(name); });
      notes._beforeTasks = null;
      notes._lastW = notes.offsetWidth; notes._lastH = notes.offsetHeight;
    }
    return;
  }
  if (!notes.dataset.besideTasks) {
    notes.dataset.besideTasks = "1";
    notes._beforeTasks = SIDE_PROPS.map((n) => [n, notes.style.getPropertyValue(n), notes.style.getPropertyPriority(n)]);
  }
  const vw = window.innerWidth;
  // Positions « posées » (offsetLeft / offsetWidth) : une animation d'ouverture ne les fausse pas.
  const place = () => { const host = tasksEl.offsetParent ? tasksEl.offsetParent.getBoundingClientRect().left : 0; return { left: host + tasksEl.offsetLeft, width: tasksEl.offsetWidth, host }; };
  let t = place();
  // Pas assez de place à droite : la liste des devoirs vient se coller au bord gauche.
  if (vw - (t.left + t.width + SIDE_GAP) - 8 < NOTES_MIN_W || t.left < 8) {
    tasksEl.style.right = "auto"; tasksEl.style.left = Math.round(8 - t.host) + "px";
    t = place();
  }
  const left = Math.round(t.left + t.width + SIDE_GAP), room = vw - left - 8;
  if (room < NOTES_MIN_W) return;                       // écran trop étroit : on laisse la liste au-dessus
  const width = Math.min(room, Math.max(NOTES_MIN_W, Math.max(notes.offsetWidth, 560)));
  notesProgrammaticAt = performance.now();               // déplacement fait par le code : rien n'est mémorisé
  notes.style.left = left + "px";
  notes.style.setProperty("width", width + "px", "important"); notes.style.setProperty("max-width", width + "px", "important");
  notes.style.setProperty("min-width", NOTES_MIN_W + "px", "important");
  notes._lastW = notes.offsetWidth; notes._lastH = notes.offsetHeight;
}
function scheduleTasksLayout() { requestAnimationFrame(layoutTasksAndNotes); setTimeout(layoutTasksAndNotes, 260); }
["tasksPanel", "notesPanel"].forEach((id) => {
  const el = $(id);
  if (el) new MutationObserver((list) => { if (list.some((m) => (m.oldValue || "").split(/\s+/).includes("open") !== el.classList.contains("open"))) scheduleTasksLayout(); })
    .observe(el, { attributes: true, attributeFilter: ["class"], attributeOldValue: true });
});
window.addEventListener("resize", scheduleTasksLayout);
function openToolPanel(id, asSheet, opts) {
  const panel = $(id), conf = TOOL_PANELS[id];
  if (!panel) return;
  if (id === "tasksPanel") tasksBack = !!(opts && opts.back);
  // Ordinateur : ouvrir les devoirs / examens ne ferme pas les Notes, les deux s'affichent côte à côte (layoutTasksAndNotes).
  const keepNotes = id === "tasksPanel" && !asSheet && $("notesPanel") && $("notesPanel").classList.contains("open") && notesManaged($("notesPanel")) && window.innerWidth >= 700;
  Object.keys(TOOL_PANELS).forEach(o => { if (o !== id && !(keepNotes && o === "notesPanel") && $(o)) $(o).classList.remove("open"); });
  if (asSheet) {
    document.body.appendChild(panel);
    panel.classList.add("as-sheet");
    ensurePanelHeader(panel, id);
    showSheetBackdrop(panel);
  }
  else if (panel.parentNode !== $(conf.wrap)) { $(conf.wrap).appendChild(panel); panel.classList.remove("as-sheet"); }
  if (!panel.classList.contains("open")) conf.build(panel);
  if (asSheet) panel.classList.add("open"); else togglePanel(panel);
  if (id === "notesPanel" && panel.classList.contains("open")) applyNotesGeometry(panel);
}
// Fond assombri derrière une feuille (téléphone) : un appui dessus ferme la feuille.
function showSheetBackdrop(panel) {
  let bd = $("ucaSheetBackdrop");
  if (!bd) {
    bd = document.createElement("div"); bd.id = "ucaSheetBackdrop";
    bd.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:139;";
    document.body.appendChild(bd);
  }
  bd.hidden = false;
  bd.onclick = () => { panel.classList.remove("open"); bd.hidden = true; };
}
function renderFilterButton() {
  if (!$("filterBtn")) return;
  const n = UCA_TOOLS.activeCount();
  $("filterBtn").innerHTML = D.icon("filter") + '<span class="btn-label">Filtres</span>' + (n ? ` <span class="filter-count">${n}</span>` : "");
  $("filterBtn").classList.toggle("active", n > 0);
}
["filterPanel", "exportPanel", "linksPanel", "tasksPanel", "bellPanel", "sessionSwitcherPanel"].forEach(id => {
  const btn = $(id.replace("Panel", "Btn"));
  if (!btn) return;
  btn.addEventListener("click", (e) => { e.stopPropagation(); openToolPanel(id, false); });
  closeOnOutsideClick(id, TOOL_PANELS[id].wrap);
});
UCA_TOOLS.onChange(() => { applyScope(); renderFilterButton(); render(); });

/* Menu "plus" optionnel (#moreBtn / #morePanel) fourni par certains designs. */
if ($("moreBtn")) {
  $("moreBtn").addEventListener("click", (e) => { e.stopPropagation(); togglePanel($("morePanel")); });
  document.addEventListener("click", (e) => { if (!$("moreWrap").contains(e.target)) $("morePanel").classList.remove("open"); });
}

/* ============================= Envoi vers le téléphone (extension) =============================
   Fenêtre construite avec les classes de modale du design (.modal-overlay / .modal). */
let phoneTimer = 0;
function closePhoneModal() { clearInterval(phoneTimer); const o = $("phoneOverlay"); if (o) o.remove(); }
async function openPhoneModal() {
  closePhoneModal();
  // Ferme les panneaux Notes/Absences/Filtres/Exporter encore ouverts : sinon la modale
  // téléphone se superpose au panneau qui l'a ouverte (chevauchement visuel).
  Object.keys(TOOL_PANELS).forEach((id) => { if ($(id)) $(id).classList.remove("open"); });
  if ($("ucaSheetBackdrop")) $("ucaSheetBackdrop").hidden = true;
  const T_ = UCA_TRANSFER;
  const overlay = document.createElement("div"); overlay.className = "modal-overlay open"; overlay.id = "phoneOverlay";
  overlay.innerHTML = `<div class="modal phone-modal">
    <div class="modal-head"><h3>${D.icon("phone")}Envoyer vers mon téléphone</h3><button class="close-x" id="phoneClose" aria-label="Fermer">${D.icon("close") || "✕"}</button></div>
    <div class="modal-body">
      <p class="phone-step"><b>1.</b> Sur ton téléphone, scanne ce code pour ouvrir l'app (puis « Ajouter à l'écran d'accueil »). Déjà installée ? Passe à l'étape 2.</p>
      <div class="phone-qr"><canvas id="phoneQrApp"></canvas></div>
      <p class="phone-url"><a href="${escapeHtml(T_.DOWNLOAD_URL)}" target="_blank" rel="noopener">${escapeHtml(T_.DOWNLOAD_URL)}</a></p>
      <p class="phone-step"><b>2.</b> Dans l'app : « Importer » puis « Scanner », et vise le code animé. Ou, plus simple, envoie-toi le lien ci-dessous (SMS, mail, messagerie...) et ouvre-le sur ton téléphone. Le lien contient tes données chiffrées (illisibles sans ton code de partage), jamais gardées par GitHub ni aucun serveur, et il expire au bout du délai choisi dans Paramètres.</p>
      <div class="phone-actions"><button class="primary" id="phoneStart">Afficher le code animé</button><button id="phoneLink">Copier un lien</button>${T_.canShare() ? '<button id="phoneShare">Partager le lien…</button>' : ""}<button id="phoneFile">Fichier de secours (.ucasync)</button></div>
    </div></div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) closePhoneModal(); });
  $("phoneClose").addEventListener("click", closePhoneModal);
  T_.drawQr($("phoneQrApp"), T_.DOWNLOAD_URL, 220);
  const snap = await T_.snapshot();
  $("phoneFile").addEventListener("click", () => T_.exportFile(snap));
  $("phoneLink").addEventListener("click", async () => {
    const share = await T_.makeShareLink(snap);
    const link = share.link;
    let info = $("phoneShareInfo");
    if (!info) { info = document.createElement("p"); info.id = "phoneShareInfo"; info.className = "phone-step"; overlay.querySelector(".phone-actions").after(info); }
    info.textContent = share.message;
    try {
      await navigator.clipboard.writeText(link);
      const btn = $("phoneLink"), original = btn.textContent;
      btn.textContent = "Le lien est bien copié"; btn.disabled = true;
      setTimeout(() => { btn.textContent = original; btn.disabled = false; }, 2500);
      toast("Lien copié — " + share.message, "ok");
    } catch {
      // Presse-papiers inaccessible (permission refusée, contexte non sécurisé...) : champ à copier à la main.
      let box = $("phoneLinkFallback");
      if (!box) {
        box = document.createElement("input"); box.id = "phoneLinkFallback"; box.readOnly = true;
        box.className = "phone-link-fallback";
        overlay.querySelector(".phone-actions").after(box);
      }
      box.value = link;
      box.hidden = false;
      box.focus(); box.select();
    }
  });
  if ($("phoneShare")) $("phoneShare").addEventListener("click", async () => {
    const share = await T_.makeShareLink(snap);
    let info = $("phoneShareInfo");
    if (!info) { info = document.createElement("p"); info.id = "phoneShareInfo"; info.className = "phone-step"; overlay.querySelector(".phone-actions").after(info); }
    info.textContent = share.message;
    try { if (await T_.shareLink(share)) toast("Lien partagé — " + share.message, "ok"); }
    catch (e) { info.textContent = "Partage impossible : utilise « Copier un lien ». " + share.message; }
  });
  $("phoneStart").addEventListener("click", async () => {
    const frames = await T_.encodeFrames(snap);
    const box = overlay.querySelector(".phone-qr");
    box.innerHTML = `<canvas id="phoneQrData"></canvas><div class="phone-counter" id="phoneCounter"></div>`;
    overlay.querySelectorAll(".phone-step, .phone-url").forEach((e, i) => { if (i < 2) e.remove(); });
    $("phoneStart").textContent = "Le code tourne en boucle : garde le téléphone pointé dessus";
    $("phoneStart").disabled = true;
    let i = 0;
    const show = () => { T_.drawQr($("phoneQrData"), frames[i], 300); $("phoneCounter").textContent = `Trame ${i + 1} / ${frames.length}`; i = (i + 1) % frames.length; };
    show();
    phoneTimer = setInterval(show, 280);
  });
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePhoneModal(); });

/* Raccourcis clavier : ← → période précédente / suivante, T aujourd'hui, F filtres, M mois, S semaine, J jour.
   Ignorés dans un champ de saisie, avec Ctrl/Alt/Méta ou quand une fenêtre de détail est ouverte. */
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
  const t = e.target, tag = t && t.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
  if ($("detailOverlay").classList.contains("open") || ($("ucaSheetBackdrop") && !$("ucaSheetBackdrop").hidden)) return;
  const k = e.key.toLowerCase();
  if (k === "arrowleft") navigate(-1);
  else if (k === "arrowright") navigate(1);
  else if (k === "t") { refDate = todayDate(); render(); }
  else if (k === "f" && $("filterBtn")) { e.preventDefault(); $("filterBtn").click(); }
  else if (k === "m" && availableViews().includes("month")) switchView("month");
  else if (k === "s" && availableViews().includes("week")) switchView("week");
  else if (k === "j" && availableViews().includes("day")) switchView("day");
  else if (k === "l" && availableViews().includes("list")) switchView("list");
  else return;
  e.preventDefault();
});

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
const syncBtn = $("syncBtn");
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
    chrome.storage.local.get(["uca_usage"], (d) => {
      if (d && d.uca_usage && d.uca_usage.v) { resolve(); return; }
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
  });
  usageAsking = p;
  p.then(() => { usageAsking = null; });
  return p;
}
function doSync() {
  syncBtn.disabled = true;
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
  } else if (msg.type === "UCA_CLASS_RESULT") {
    classBusy = false;
    if (msg.ok) { classError = ""; toast("Emploi du temps de la classe récupéré (" + msg.count + " cours).", "ok"); }
    else { classError = msg.cancelled ? "Connexion annulée." : (msg.error || "Échec"); toast("Emploi du temps de la classe : " + classError, "warn"); }
    if ($("filterPanel") && $("filterPanel").classList.contains("open")) TOOL_PANELS.filterPanel.build($("filterPanel"));
  } else if (msg.type === "UCA_SYNC_RESULT") {
    UCA_CORE.loginHelp(false);
    if (!msg.ok) {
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

/* ============================= Lot F : téléphone (4 onglets Agenda, tirer pour synchro) ============================= */
(function initMobileTabsAndPull() {
  if (/[?&]apercu=1/.test(location.search)) return;
  const st = document.createElement("style");
  st.textContent = `#ucaMobileTabs{display:none}
#ucaPullIndicator{position:fixed;top:-54px;left:50%;transform:translateX(-50%);z-index:2147483100;padding:8px 16px;border-radius:999px;background:var(--surface,#fff);color:var(--text,#16181d);border:1px solid var(--border,#ccc);box-shadow:0 4px 16px rgba(0,0,0,.18);font:700 13px/1.2 system-ui,sans-serif;transition:top .15s,opacity .15s;opacity:0;pointer-events:none;white-space:nowrap}
@media (max-width:820px){
  body.uca-has-mtabs main{padding-bottom:68px!important}
  body.uca-has-mtabs header .view-tabs{bottom:calc(64px + env(safe-area-inset-bottom,0px))!important}
  body.uca-has-mtabs .tool-panel.as-sheet,body.uca-has-mtabs .notes-panel.as-sheet{bottom:calc(56px + env(safe-area-inset-bottom,0px))!important;max-height:calc(100dvh - 104px)!important}
  body.uca-has-mtabs .ux-back{padding-bottom:calc(68px + env(safe-area-inset-bottom,0px))!important}
  body.uca-has-mtabs .ux-back .ux-box{max-height:calc(100dvh - 84px)!important}
  #ucaMobileTabs{display:block;position:fixed;left:0;right:0;bottom:0;z-index:2147483001;padding:4px 6px calc(4px + env(safe-area-inset-bottom,0px));height:calc(56px + env(safe-area-inset-bottom,0px));box-sizing:border-box;background:var(--surface,#fff);border-top:1px solid var(--border,#ddd);box-shadow:0 -2px 10px rgba(0,0,0,.08)}
  #ucaMobileTabs .uca-mtabs-row{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;height:100%}
  #ucaMobileTabs .uca-mtab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;border:0;border-radius:10px;background:transparent;color:var(--text,#16181d);font:600 11.5px/1.1 system-ui,sans-serif;padding:4px 2px;cursor:pointer;min-width:0}
  #ucaMobileTabs .uca-mtab span.ic{font-size:16px;line-height:1}
  #ucaMobileTabs .uca-mtab.active{background:var(--accent,#0b57d0);color:var(--on-accent,#fff);font-weight:700}
}`;
  document.head.appendChild(st);

  const nav = document.createElement("nav");
  nav.id = "ucaMobileTabs";
  nav.setAttribute("aria-label", "Navigation Agenda");
  const list = document.createElement("div");
  list.className = "uca-mtabs-row";
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", "Onglets Agenda");
  const tabs = [
    ["agenda", "📅", "Agenda"],
    ["notes", "🎓", "Notes"],
    ["tasks", "📝", "Devoirs"],
    ["cahier", "📓", "Cahier"],
  ];
  tabs.forEach(([id, ic, label]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "uca-mtab" + (id === "agenda" ? " active" : "");
    b.dataset.mtab = id;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", id === "agenda" ? "true" : "false");
    b.innerHTML = `<span class="ic" aria-hidden="true">${ic}</span><span>${label}</span>`;
    list.appendChild(b);
  });
  nav.appendChild(list);
  document.body.appendChild(nav);
  document.body.classList.add("uca-has-mtabs");

  const closeNotebookIfOpen = () => {
    const nb = $("uxNotebook");
    if (!nb) return;
    const cls = nb.querySelector(".ux-head button:last-child");
    if (cls) cls.click();
    else nb.remove();
  };

  const syncMobileTabs = () => {
    let active = "agenda";
    if ($("uxNotebook")) active = "cahier";
    else if ($("notesPanel") && $("notesPanel").classList.contains("open")) active = "notes";
    else if ($("tasksPanel") && $("tasksPanel").classList.contains("open")) active = "tasks";
    nav.querySelectorAll(".uca-mtab").forEach((b) => {
      const on = b.dataset.mtab === active;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
  };

  nav.addEventListener("click", (e) => {
    const btn = e.target.closest(".uca-mtab");
    if (!btn) return;
    e.stopPropagation();
    const id = btn.dataset.mtab;
    clearCalArrow();
    if (id === "agenda") {
      closeNotebookIfOpen();
      closeAllSheets();
    } else if (id === "notes") {
      closeNotebookIfOpen();
      if ($("notesPanel") && !$("notesPanel").classList.contains("open")) openToolPanel("notesPanel", true);
    } else if (id === "tasks") {
      closeNotebookIfOpen();
      if ($("tasksPanel") && !$("tasksPanel").classList.contains("open")) openToolPanel("tasksPanel", true);
    } else if (id === "cahier") {
      closeAllSheets();
      if (!$("uxNotebook") && window.UCA_EXTRAS && UCA_EXTRAS.openNotebook) UCA_EXTRAS.openNotebook();
    }
    setTimeout(syncMobileTabs, 20);
  });

  ["notesPanel", "tasksPanel"].forEach((id) => {
    const p = $(id);
    if (p) new MutationObserver(syncMobileTabs).observe(p, { attributes: true, attributeFilter: ["class"] });
  });
  new MutationObserver(syncMobileTabs).observe(document.body, { childList: true });
  syncMobileTabs();

  // Tirer vers le bas pour synchroniser (téléphone, hors démo / simulation)
  if ((window.UCA_APP && (window.UCA_APP.demo || window.UCA_APP.simulation)) || /[?&]demo=1/.test(location.search)) return;
  const pill = document.createElement("div");
  pill.id = "ucaPullIndicator";
  pill.setAttribute("role", "status");
  pill.textContent = "↓ Tirer pour synchroniser";
  document.body.appendChild(pill);

  let pullStart = null;
  let pullReady = false;
  const atTop = (target) => {
    if ((document.scrollingElement && document.scrollingElement.scrollTop > 2) || window.scrollY > 2) return false;
    for (let n = target; n && n !== document.body && n.nodeType === 1; n = n.parentElement) {
      if (n.scrollTop > 2) return false;
    }
    return true;
  };
  const anyOverlayOpen = () => !!(
    ($("notesPanel") && $("notesPanel").classList.contains("open")) ||
    ($("tasksPanel") && $("tasksPanel").classList.contains("open")) ||
    ($("absencesPanel") && $("absencesPanel").classList.contains("open")) ||
    ($("detailOverlay") && $("detailOverlay").classList.contains("open")) ||
    ($("mobileMenu") && $("mobileMenu").classList.contains("open")) ||
    $("uxNotebook") || $("roomBigOverlay") || $("verrouOverlay")
  );
  const resetPill = () => { pill.style.top = "-54px"; pill.style.opacity = "0"; pullStart = null; pullReady = false; };

  document.addEventListener("touchstart", (e) => {
    if (!isMobileUI() || e.touches.length !== 1 || anyOverlayOpen()) { pullStart = null; return; }
    if (!atTop(e.target)) { pullStart = null; return; }
    pullStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    pullReady = false;
  }, { passive: true });

  document.addEventListener("touchmove", (e) => {
    if (!pullStart || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - pullStart.x;
    const dy = e.touches[0].clientY - pullStart.y;
    if (dy <= 14 || dy <= Math.abs(dx) * 1.4) {
      if (dy < -10) resetPill();
      return;
    }
    pullReady = dy >= 72;
    pill.textContent = pullReady ? "🔄 Relâcher pour synchroniser" : "↓ Tirer pour synchroniser";
    pill.style.top = Math.min(20, Math.round(-36 + dy * 0.65)) + "px";
    pill.style.opacity = "1";
  }, { passive: true });

  document.addEventListener("touchend", () => {
    if (!pullStart) return;
    const doPullSync = pullReady;
    if (doPullSync) {
      pill.textContent = "🔄 Synchronisation…";
      pill.style.top = "16px";
      pill.style.opacity = "1";
      pullStart = null; pullReady = false;
      triggerSync();
      setTimeout(resetPill, 900);
    } else {
      resetPill();
    }
  }, { passive: true });
  document.addEventListener("touchcancel", resetPill, { passive: true });
})();
})();
