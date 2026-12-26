// © 2026 kiricoucou — tous droits réservés. Copie, réutilisation et entraînement d'IA interdits sans accord écrit : voir NOTICE.md.
/* Panneau Relevé de notes, graphiques, simulateur et Moodle de l'agenda. */
(function () {
"use strict";
window.UCA_AG_PARTS = window.UCA_AG_PARTS || {};
window.UCA_AG_PARTS.notes = function (ag) {
  const { D, T, $, pad, escapeHtml, colorOf, npEl, togglePanel, closeAllSheets, closeDetailAndSaveNote, closeMobileMenu, closeRoomBig, goToEvent, toggleExamPeriod, setReleve, scrapeIssueNode, toast, isMobileUI, closeOnOutsideClick } = ag;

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
  const r = ag.moodleReport;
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
function buildMoodleIssueNode(i) {
  if (i && i.ignored && i.issue === "partial") return null;
  if (i && MOODLE_ISSUE_TEXT[i.issue]) {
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
  return undefined;
}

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
function noteDays() { return Math.max(1, Number(ag.settings.noteNewDays) || 2); }
// Échelle : nouvelle (< N j, orange), récente (< 2N j, jaune), cette semaine (< 7 j, bleu), il y a quinze jours (< 15 j, violet),
// plus ancienne (rouge). Une note sans date connue (relevé d'avant le suivi) compte comme ancienne.
function noteAgeClass(seenKey, note) {
  if (note == null) return "";
  const seen = seenKey && ag.notesSeen[seenKey];
  if (!seen || !seen.at || Number(seen.note) !== Number(note)) return " note-old";
  const day = 86400000, n = noteDays(), days = (Date.now() - seen.at) / day;
  return days < n ? " note-new" : days < 2 * n ? " note-recent" : days < 7 ? " note-week" : days < 15 ? " note-fortnight" : " note-old";
}
(function injectNoteScale() {
  const st = document.createElement("style");
  st.textContent = ".notes-table td.note.note-week{color:#4d9fff!important;font-weight:800}.notes-table td.note.note-fortnight{color:#14b8a6!important;font-weight:800}.notes-table td.note.note-old{color:#f87171!important}.notes-table td.note.note-val.note-low.note-low.note-low{color:#f87171!important;font-weight:800}.event-card .ev-note{bottom:7px!important;right:8px!important;line-height:1.15!important;font-size:calc(15px * var(--s,1))!important;overflow:visible!important;z-index:2}.event-card:has(.ev-note){padding-bottom:max(var(--pb,0px),4px)}.day-note{line-height:1.2;padding:2px 3px;overflow:visible}@media (max-width:640px){.notes-table th:nth-child(n+5),.notes-table td:nth-child(n+5){display:none}.notes-table th.num,.notes-table td.num{width:34px;padding:4px 3px}}";
  document.head.appendChild(st);
})();
/* Date précise à laquelle l'extension a vu la note apparaître (infobulle au survol) ; vide si la note était déjà là au premier relevé. */
function noteDateTitle(seenKey) {
  const s = seenKey && ag.notesSeen[seenKey];
  if (!s || !s.at) return "";
  const d = new Date(s.at);
  return "Note qui date du " + UCA_when(d);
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
  ages.push(["note-old", "Rouge", "plus ancienne, date inconnue, ou note sous 5/20"]);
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
  if ($("phoneOverlay")) { ag.closePhoneModal(); return true; }
  if ($("importLinkOverlay")) { $("importLinkOverlay").remove(); return true; }
  if ($("mobileMenu") && $("mobileMenu").classList.contains("open")) { closeMobileMenu(); return true; }
  if ($("detailOverlay") && $("detailOverlay").classList.contains("open")) { closeDetailAndSaveNote(); return true; }
  if ($("moodleSide")) { closeMoodleSide(); return true; }
  const opened = Object.keys(ag.TOOL_PANELS).filter((id) => $(id) && $(id).classList.contains("open"));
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
  if (seenKey) addGradeDates($("gdmBody"), seenKey, row);
  if (seenKey) addGradeNoteEditor($("gdmBody"), seenKey, label, !!(opts && opts.editNote));
  if (seenKey) markGradesViewed([seenKey]);
  fitGradeTitle(); requestAnimationFrame(fitGradeTitle);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitGradeTitle);
}
/* « Ajoutée à la synchronisation du lundi 8 décembre 2026 à 9 h 12 » : l'instant où l'appareil a vu la note apparaître
   (Odin ne donne pas la date de saisie), puis la dernière synchronisation du relevé. */
function frWhen(ms) {
  const d = new Date(ms);
  return UCA_when(d);
}
function addGradeDates(body, key, row) {
  const note = row.rawNote !== undefined ? row.rawNote : row.note;
  const box = npEl("div", "gdm-dates");
  box.style.cssText = "margin:0 0 12px;border:1px solid var(--border);border-radius:12px;padding:9px 12px;font-size:12.5px;line-height:1.5;";
  if (note != null) {
    const seen = ag.notesSeen[key];
    const known = seen && seen.at && Number(seen.note) === Number(note);
    box.appendChild(npEl("div", "gdm-added", known ? "🕒 Ajoutée à la synchronisation du " + frWhen(seen.at)
      : "🕒 Déjà présente à la première synchronisation : date d'ajout inconnue"));
  }
  // Juste sous la note, sans avoir à défiler.
  const grid = [...body.children].find((n) => n.style && n.style.display === "grid");
  body.insertBefore(box, grid || null);
  chrome.storage.local.get(["uca_releve_notes_sync", "uca_last_sync"], (d) => {
    const raw = (d && (d.uca_releve_notes_sync || d.uca_last_sync)) || "";
    const at = typeof raw === "number" ? raw : Date.parse(raw);
    if (Number.isFinite(at)) { const line = npEl("div", "gdm-sync", "Dernière synchronisation : " + frWhen(at)); line.style.cssText = "color:var(--text-dim);"; box.appendChild(line); }
    if (!box.childElementCount) box.remove();
  });
}
function addGradeNoteEditor(body, key, label, focus) {
  const box = npEl("div", "gdm-note"); box.style.cssText = "margin-top:12px;border:1px solid var(--border);border-radius:12px;padding:10px 12px;";
  const head = npEl("label", "", "📝 Mon commentaire sur cette note"); head.htmlFor = "gdmNote"; head.style.cssText = "display:block;font-weight:700;font-size:13px;margin-bottom:6px;";
  const area = npEl("textarea"); area.id = "gdmNote"; area.rows = 3; area.maxLength = GRADE_NOTE_MAX;
  area.placeholder = "Ex. : contrôle de binaire, première année — pourquoi cette note ?";
  area.style.cssText = "display:block;width:100%;box-sizing:border-box;resize:vertical;min-height:76px;font:inherit;font-size:16px;line-height:1.4;color:var(--text);background:var(--surface);border:1px solid var(--border-strong, var(--border));border-radius:8px;padding:8px 10px;";
  const stored = ag.gradeNotes[key];
  area.value = stored ? stored.text : "";
  const foot = npEl("div"); foot.style.cssText = "display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-top:6px;";
  const status = npEl("span", "gdm-note-status", stored && stored.at ? "Enregistré le " + UCA_when(stored.at) + " · sur cet appareil" : "Enregistrement automatique, sur cet appareil seulement");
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
  const rec = ag.gradeNotes[key];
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
  const next = Object.assign({}, ag.scales, { [key]: value });
  const panel = $("notesPanel"), top = panel ? panel.scrollTop : 0;
  ag.scales = next; setReleve(ag.releveRaw); renderNotesPanel();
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
.notes-avg .na-lbl,.notes-avg .na-val{white-space:nowrap!important}
.notes-avg .na-lbl{display:inline}
.notes-avg .na-arrow{display:inline;margin-left:4px;font-size:inherit}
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

/* Notes désignées par une notification « Nouvelle note » (lien ?open=notes&focus=…) : une flèche par note,
   gardées tant que le panneau Notes reste ouvert (le relevé peut être redessiné par la synchro). */
let focusGrades = new Set();
(function injectFocusStyle() {
  const st = document.createElement("style");
  st.textContent = ".notes-table tr.grade-focus>td{background:transparent}"
    + ".notes-table tr.grade-focus>td.lbl{box-shadow:inset 4px 0 0 #f59e0b}"
    + "@keyframes ucaFocusRow{0%,100%{filter:none}50%{filter:brightness(1.28) saturate(1.3)}}"
    + ".grade-focus-arrow{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;margin-right:7px;vertical-align:middle;border-radius:50%;"
    + "background:linear-gradient(135deg,#ffb020,#f2650a);color:#fff;box-shadow:0 2px 6px rgba(242,101,10,.45);animation:ucaFocusIn .55s cubic-bezier(.2,1.6,.4,1) both,ucaFocusArrow 1.1s ease-in-out .55s infinite,ucaFocusHalo 1.8s ease-out .55s infinite}"
    + ".grade-focus-arrow svg{width:13px;height:13px;display:block}"
    + "@keyframes ucaFocusIn{from{opacity:0;transform:translateX(-18px) scale(.4)}to{opacity:1;transform:translateX(0) scale(1)}}"
    + "@keyframes ucaFocusArrow{0%,100%{transform:translateX(0)}50%{transform:translateX(5px)}}"
    + "@keyframes ucaFocusHalo{0%{box-shadow:0 0 0 0 rgba(245,158,11,.65)}70%,100%{box-shadow:0 0 0 11px rgba(245,158,11,0)}}"
    + ".uca-new-badge{display:inline-flex;align-items:center;justify-content:center;min-width:19px;height:19px;padding:0 5px;box-sizing:border-box;border-radius:999px;background:#d92d20;color:#fff;"
    + "font:800 11.5px/1 system-ui,sans-serif;box-shadow:0 0 0 2px var(--surface,#fff);margin-left:6px;vertical-align:middle;cursor:pointer;animation:ucaBadgeIn .45s cubic-bezier(.2,1.7,.4,1) both,ucaBadgeHalo 2s ease-out .5s 4}"
    + "#menuBtn,#tbBurger,#ucaMobileTabs .uca-mtab{position:relative}"
    + "#menuBtn>.uca-new-badge,#tbBurger>.uca-new-badge{position:absolute;top:-5px;right:-5px;margin:0}"
  + "#tbMenu li button{position:relative}"
  + "#tbMenu li button>.uca-new-badge{position:absolute;right:10px;top:50%;transform:translateY(-50%);margin:0}"
    // Zone de toucher élargie vers l'extérieur seulement : le centre du bouton doit rester le bouton.
    + "#menuBtn>.uca-new-badge::after,#tbBurger>.uca-new-badge::after{content:'';position:absolute;top:-10px;right:-10px;bottom:-1px;left:-1px}"
    + "#ucaMobileTabs .uca-new-badge::after{content:'';position:absolute;inset:-4px}"
    + "#ucaMobileTabs .uca-mtab>.uca-new-badge{position:absolute;top:2px;left:calc(50% + 6px);margin:0}"
    + "@keyframes ucaBadgeIn{from{transform:scale(0)}to{transform:scale(1)}}"
    + "@keyframes ucaBadgeHalo{0%{box-shadow:0 0 0 0 rgba(217,45,32,.7)}70%,100%{box-shadow:0 0 0 9px rgba(217,45,32,0)}}"
    + "@media (prefers-reduced-motion:reduce){.grade-focus-arrow,.uca-new-badge,.notes-table tr.grade-focus>td{animation:none}}";
  document.head.appendChild(st);
})();
function isFocusGrade(seenKey, label) {
  if (!focusGrades.size || !seenKey) return false;
  const mat = seenKey.slice(0, seenKey.indexOf("|"));
  return focusGrades.has(seenKey) || focusGrades.has(mat + "|" + label);
}
/* Nouvelles notes pas encore regardées : pastille rouge avec leur nombre sur le menu et sur « Notes ». La toucher (ou ouvrir
   les Notes) mène à la nouvelle note, désignée par la flèche ; la pastille disparaît ensuite. */
const VIEWED = "uca_notes_viewed", NEW_DAYS = 14;
let viewedGrades = null;   // null tant que le stockage n'est pas lu : jamais de pastille à tort
chrome.storage.local.get(VIEWED, (d) => { viewedGrades = (d && d[VIEWED]) || {}; paintNewBadge(); });
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c[VIEWED]) { viewedGrades = c[VIEWED].newValue || {}; paintNewBadge(); } });
function unreadGrades() {
  if (!viewedGrades) return [];
  const out = [], limit = Date.now() - NEW_DAYS * 86400000;
  ((ag.releveNotes && ag.releveNotes.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => (m.evals || []).forEach((ev) => {
    const key = m.label + "|" + (ev.key || ev.label), seen = ag.notesSeen[key], note = ev.rawNote !== undefined ? ev.rawNote : ev.note;
    if (note == null || !seen || !seen.at || seen.at < limit || Number(seen.note) !== Number(note)) return;
    if (viewedGrades[key] !== seen.at && !out.includes(key)) out.push(key);
  })));
  return out;
}
function markGradesViewed(keys) {
  if (!viewedGrades || !keys.length) return;
  const next = Object.assign({}, viewedGrades);
  keys.forEach((k) => { if (ag.notesSeen[k]) next[k] = ag.notesSeen[k].at; });
  viewedGrades = next;
  chrome.storage.local.set({ [VIEWED]: next });
  paintNewBadge();
}
function paintNewBadge() {
  const n = unreadGrades().length;
  const items = [...document.querySelectorAll("#mobileMenu .mi, #tbMenu li button")].filter((b) => /\b(?:notes|grades|notas)\b|оцінки/i.test(b.textContent));
  [$("notesBtn"), $("menuBtn"), document.getElementById("tbBurger"), document.querySelector('#ucaMobileTabs [data-mtab="notes"]'), ...items].forEach((host) => {
    if (!host) return;
    let badge = host.querySelector(":scope > .uca-new-badge");
    if (!n) { if (badge) badge.remove(); return; }
    const text = n > 99 ? "99+" : String(n), label = n > 1 ? n + " nouvelles notes" : "1 nouvelle note";
    if (!badge) {
      badge = npEl("span", "uca-new-badge"); badge.setAttribute("role", "status");
      // Écouteur propre à la pastille : sans lui, un téléphone reporte le doigt sur le bouton qui la porte.
      badge.addEventListener("click", () => {});
      host.appendChild(badge);
    }
    if (badge.textContent !== text) { badge.textContent = text; badge.title = label; badge.setAttribute("aria-label", label); }
  });
}
// Les menus et la barre sont reconstruits à la volée : la pastille est remise régulièrement (sans effet si elle y est déjà).
setInterval(paintNewBadge, 700);
function showUnreadGrades() {
  const keys = unreadGrades();
  if (!keys.length) return;
  setFocusGrades(keys);
  setTimeout(() => markGradesViewed(keys), 600);
}
// Toucher la pastille : droit sur la nouvelle note (le code est demandé si les Notes sont verrouillées).
document.addEventListener("click", (e) => {
  if (!e.target || !e.target.closest || !e.target.closest(".uca-new-badge")) return;
  e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
  ag.withLock("notes", () => {
    closeMobileMenu();
    if (!$("notesPanel").classList.contains("open")) ag.openToolPanel("notesPanel", isMobileUI());
    setTimeout(showUnreadGrades, 120);
  });
}, true);
if ($("notesPanel")) {
  let wasOpen = false;
  new MutationObserver(() => {
    const open = $("notesPanel").classList.contains("open");
    if (open && !wasOpen) setTimeout(() => { if ($("notesPanel").classList.contains("open") && !focusGrades.size) showUnreadGrades(); }, 250);
    wasOpen = open;
  }).observe($("notesPanel"), { attributes: true, attributeFilter: ["class"] });
}
function setFocusGrades(list) {
  focusGrades = new Set((Array.isArray(list) ? list : []).map((k) => String(k)).filter((k) => k.includes("|")).slice(0, 50));
  if (!focusGrades.size || !$("notesPanel")) return 0;
  if (!$("notesPanel").classList.contains("open")) ag.openToolPanel("notesPanel", isMobileUI());
  renderNotesPanel();
  // Le panneau peut se remettre en haut pendant son ouverture (feuille sur téléphone) : on revient sur la note si besoin.
  [150, 600, 1200].forEach((ms) => setTimeout(() => {
    const first = document.querySelector("#npContent tr.grade-focus");
    if (!first) return;
    const b = first.getBoundingClientRect();
    if (b.top < 0 || b.bottom > innerHeight || ms === 150) first.scrollIntoView({ block: "center", behavior: ms === 150 ? "smooth" : "auto" });
  }, ms));
  return document.querySelectorAll("#npContent tr.grade-focus").length;
}
/* Mode simulation du tableau : notes retirées « pour voir », jamais enregistrées. */
let simDelete = false;
const simGone = new Set();
function gradeActions(key, label, row) {
  const box = npEl("span", "gm-actions");
  const button = (cls, text, aria, fn) => {
    const b = npEl("button", cls, text); b.type = "button"; b.setAttribute("aria-label", aria); b.title = aria;
    b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
    box.appendChild(b);
  };
  if (row.masked) box.appendChild(npEl("span", "gm-badge", "Masquée"));
  button("gm-btn gm-toggle", row.masked ? "Afficher" : "Masquer", row.masked ? "Si tu cliques, cette note sera de nouveau comptée dans la moyenne." : "Si tu cliques, cette note sera masquée et ne comptera plus dans la moyenne.",
    () => setScale("masque:" + key, !row.masked));
  if (simDelete) button("gm-btn gm-del", "✕ Supprimer", `${label} : supprimer dans la simulation`, () => { simGone.add(key); renderNotesPanel(); });
  return box;
}
(function injectMaskStyle() {
  const st = document.createElement("style");
  st.textContent = ".gm-actions{display:inline-flex;gap:6px;align-items:center;margin-left:10px;vertical-align:middle;white-space:nowrap}"
    + ".notes-table .gm-btn,.gm-btn{font:700 12px/1 system-ui,sans-serif;min-height:28px!important;height:28px;padding:0 10px!important;margin:0;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer}"
    + ".gm-del{border-color:#d92d20;background:#d92d20;color:#fff}"
    + ".gm-badge{font:800 11px/1 system-ui,sans-serif;padding:4px 8px;border-radius:999px;background:#6b7280;color:#fff}"
    + ".notes-table tr.gm-masked td.num{opacity:.5;text-decoration:line-through}"
    + ".gm-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 16px;font-weight:700}"
    // Téléphone : les boutons passent sous le nom de l'évaluation (ligne à part) au lieu de l'élargir : le tableau ne déborde plus à cause d'eux.
    + ".notes-table tr.has-gm>td{border-bottom:0!important}.notes-table tr.gm-row>td{padding:0 8px 8px 22px!important;text-align:left!important;white-space:normal}.notes-table tr.gm-row .gm-actions{margin:0}"
    // Moyenne d'UE calculée : bleu, distinct des notes d'Odin. Mélangé à la couleur du texte du panneau, il reste lisible sur fond clair comme sombre.
    + ".notes-table tr.ue-row td.num.ue-moyenne{color:color-mix(in srgb,#2f7df6 60%,currentColor)!important;-webkit-text-fill-color:currentColor!important;font-weight:800}"
    + ".notes-table tr.ue-row td.num.ue-moyenne *{color:inherit!important;-webkit-text-fill-color:currentColor!important}"
    + ".sem-bar{display:flex;gap:8px;flex-wrap:wrap;padding:6px 12px 10px}"
    + ".sem-bar .sem-btn{flex:1 1 90px;font:700 13px/1.2 system-ui,sans-serif;padding:9px 10px;border-radius:999px;border:1px solid var(--border,#888);background:transparent;color:inherit;cursor:pointer}"
    + ".sem-bar .sem-btn.on{background:var(--accent,#1f6feb);border-color:transparent;color:var(--on-accent,#fff)}"
    + ".year-table{width:100%;border-collapse:collapse;font-size:13px;color:var(--text,inherit);background:var(--surface,transparent)}.year-table th,.year-table td{padding:7px 10px;text-align:right;border-bottom:1px solid var(--border,#ddd)}.year-table th:first-child,.year-table td.lbl{text-align:left}"
    + ".notes-table tr.sem-row td{font-weight:800;padding-top:14px;border-bottom:2px solid var(--accent,#1f6feb)}"
    + ".year-block{overflow-x:auto;margin-top:14px}.year-table tr.year-total td{font-weight:800;border-top:2px solid var(--accent,#1f6feb)}"
    + ".year-table tr.year-ue td:last-child{font-weight:800}"
    + ".notes-table td.ue-moyenne small{display:block;font-size:10px;line-height:1.1;font-weight:700;font-family:system-ui,sans-serif}";
  document.head.appendChild(st);
})();
let notesSem = "an";   // filtre du tableau : numéro de semestre, ou "an" pour l'année entière
function semesterBar(summary, pick) {
  const bar = npEl("div", "sem-bar"); bar.setAttribute("role", "group"); bar.setAttribute("aria-label", "Période affichée");
  [[summary.sems[0], "Semestre " + summary.sems[0]], [summary.sems[1], "Semestre " + summary.sems[1]], ["an", "Annuel"]].forEach(([value, text]) => {
    const b = npEl("button", "sem-btn" + (value === pick ? " on" : ""), text); b.type = "button"; b.dataset.sem = String(value);
    b.setAttribute("aria-pressed", String(value === pick));
    b.addEventListener("click", (e) => { e.stopPropagation(); notesSem = value; renderNotesPanel(); });
    bar.appendChild(b);
  });
  return bar;
}
/* Sous le tableau annuel : chaque UE sur l'année (S1 et S2 pondérés par leur coefficient d'UE), puis la moyenne générale. */
function yearBlock(summary) {
  const box = npEl("div", "year-block"), table = npEl("table", "year-table");
  const f = (v) => (v == null ? "—" : fmtNote(Math.round(v * 100) / 100));
  const row = (cells, cls, tag) => { const tr = npEl("tr", cls); cells.forEach((c, i) => tr.appendChild(npEl(tag || "td", i ? "num" : "lbl", c))); return tr; };
  table.appendChild(row(["Sur l'année", "S" + summary.sems[0], "S" + summary.sems[1], "Année"], "", "th"));
  summary.comps.forEach((c) => {
    const parts = c.parts.map((p) => (p.note == null ? "—" : f(p.note) + (p.coeff != null ? ` (coef ${fmtNote(p.coeff)})` : "")));
    table.appendChild(row(["UE " + c.idx, parts[0], parts[1], f(c.avg)], "year-ue"));
  });
  table.appendChild(row(["Moyenne générale", f(summary.semAvg[0]), f(summary.semAvg[1]), f(summary.avg)], "year-total"));
  box.appendChild(table);
  return box;
}
function ntRow(cls, label, row, seenKey) {
  const tr = document.createElement("tr");
  tr.className = cls + " clickable-grade-row";
  tr.title = "Cliquer pour voir le détail de cette évaluation";
  // Note masquée : le tableau et le détail montrent toujours la vraie note.
  if (row.masked) row = Object.assign({}, row, { note: row.shownNote, coeff: row.shownCoeff });
  if (row.masked) tr.classList.add("gm-masked");
  tr.addEventListener("click", () => {
    openGradeDetailModal(label, row, seenKey);
  });
  const lblTd = ntCell(label, "lbl");
  let ask = null;
  if (cls.startsWith("eval-row")) { const sc = scaleBlock(seenKey, row, label, true); if (sc) { lblTd.textContent = ""; lblTd.append(sc[0]); ask = sc[1]; } }
  // Téléphone : « Masquer » dans une ligne à part sur toute la largeur (à côté du nom, il élargit la colonne et le tableau déborde).
  const phone = typeof matchMedia === "function" && matchMedia("(max-width:640px)").matches;
  let actionsRow = null;
  if (cls.startsWith("eval-row") && row.note != null) {
    if (phone) { actionsRow = npEl("tr", "gm-row"); const td = npEl("td"); td.colSpan = 6; td.appendChild(gradeActions(seenKey, label, row)); actionsRow.appendChild(td); }
    else lblTd.append(gradeActions(seenKey, label, row));
  }
  const mark = gradeNoteMark(seenKey, label, row);
  if (mark) {
    const line = npEl("div"); line.style.cssText = "display:flex;gap:8px;align-items:center;justify-content:space-between;";
    const text = npEl("div"); text.style.cssText = "min-width:0;"; text.append(...lblTd.childNodes);
    line.append(text, mark); lblTd.appendChild(line);
  }
  if (isFocusGrade(seenKey, label)) {
    tr.classList.add("grade-focus");
    const arrow = npEl("span", "grade-focus-arrow");
    arrow.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 5.5 19.5 12 13 18.5"/></svg>';
    arrow.setAttribute("aria-hidden", "true");
    lblTd.insertBefore(arrow, lblTd.firstChild);
    tr.setAttribute("aria-label", "Nouvelle note : " + label);
  }
  tr.appendChild(lblTd);
  tr.appendChild(ntCell(fmtNote(row.coeff), "num"));
  const ageCls = noteAgeClass(seenKey, row.rawNote !== undefined ? row.rawNote : row.note);
  // Sous 5/20 : rouge. Une note sur un autre barème encore à confirmer n'est pas jugée.
  const judged = row.note != null && (!row.max || row.max === 20 || row.scaled || row.choice === 20);
  const noteTd = ntCell(fmtNote(row.note), "num note note-val" + ageCls + (judged && Number(row.note) < 5 ? " note-low" : ""));
  if (ageCls) noteTd.title = noteDateTitle(seenKey) || noteAgeTitle(ageCls);
  // Note dont le barème peut changer (sur 20 ou sur N) : violette tant que l'étudiant n'a pas répondu, rose ensuite.
  if (cls.startsWith("eval-row") && row.max && row.max !== 20 && (row.note != null || row.rawNote != null)) {
    const asked = row.choice == null;
    noteTd.classList.add(asked ? "sc-note-ask" : "sc-note-done");
    noteTd.title = asked ? "Barème à confirmer : réponds « sur 20 » ou « sur " + String(row.max).replace(".", ",") + " »" : "Barème choisi (⇄ pour le changer)";
  }
  // Moyenne de l'UE : Odin ne la donne qu'au jury ; calculée ici avec les coefficients, dans une couleur à part.
  const computed = cls === "ue-row" && row.note == null ? ueEffectiveNote(row) : null;
  if (computed != null) {
    noteTd.textContent = fmtNote(Math.round(computed * 100) / 100);
    noteTd.classList.add("ue-moyenne");
    noteTd.title = "Moyenne de l'UE calculée à partir des notes disponibles (pas encore donnée par Odin)";
    const tag = npEl("small", "", "moyenne"); noteTd.append(tag);
  }
  tr.appendChild(noteTd);
  tr.appendChild(ntCell(fmtNote(row.moy), "num"));
  tr.appendChild(ntCell(fmtNote(row.maxi), "num"));
  tr.appendChild(ntCell(fmtNote(row.mini), "num"));
  if (!ask && !actionsRow) return tr;
  const parts = document.createDocumentFragment();
  parts.append(tr);
  if (ask) {
    tr.classList.add("has-ask");
    const askRow = npEl("tr", "sc-row"), askCell = npEl("td");
    askCell.colSpan = tr.children.length; askCell.appendChild(ask); askRow.appendChild(askCell);
    parts.append(askRow);
  }
  if (actionsRow) { tr.classList.add("has-gm"); parts.append(actionsRow); }
  return parts;
}
// Odin ne remplit souvent la note de matière/UE qu'au jury de semestre ("-" avant ça) :
// on la reconstruit depuis le niveau en dessous avec le Coeff de chaque ligne du tableau
// (éval -> matière -> UE), jamais avec un poids par défaut inventé.
const weightedAvg = UCA_GRADES.weightedAvg;
const matiereEffectiveNote = UCA_GRADES.matiereNote;
const ueEffectiveNote = UCA_GRADES.ueNote;
function generalAverage() { return UCA_GRADES.generalAvg(ag.releveNotes); }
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
  return ag.events.filter((ev) => UCA_TOOLS.typeOf(ev.title) === "Examen" && new Date(ev.year, ev.month, ev.day, ev.endH, ev.endM).getTime() > now)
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

/* Notes attendues : examens passés sans note reçue depuis (calcul : core/grades.js). */
function awaitedBlock() {
  const list = UCA_GRADES.awaitedGrades(ag.events.filter((ev) => UCA_TOOLS.typeOf(ev.title) === "Examen"), ag.releveNotes, ag.notesSeen, Date.now());
  if (!list.length) return null;
  const box = npEl("details", "np-awaited"); box.style.cssText = "margin:8px 16px 0;font-size:13px;";
  const head = npEl("summary", "", `Notes attendues (${list.length})`); head.style.cssText = "cursor:pointer;font-weight:700;padding:4px 0;";
  box.append(head);
  list.slice(0, 12).forEach((x) => {
    const row = npEl("div", "np-await"); row.style.cssText = "padding:4px 0;line-height:1.35;";
    row.append(npEl("b", "", x.ev.title), npEl("div", "", x.days < 1 ? "passé aujourd'hui" : `passé il y a ${x.days} jour${x.days > 1 ? "s" : ""}`));
    box.appendChild(row);
  });
  const note = npEl("div", "", "D'après ton emploi du temps et les notes déjà reçues."); note.style.cssText = "font-size:12px;padding:2px 0 4px;";
  box.appendChild(note);
  box.addEventListener("click", (e) => e.stopPropagation());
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
  b.addEventListener("click", (e) => { e.stopPropagation(); ag.openToolPanel("tasksPanel", isMobileUI(), { back: true }); });
  const row = npEl("div", "np-exam-sim-row");
  row.style.cssText = "display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px;width:100%;";
  const ep = npEl("button", "", ag.examArrowsMode ? "🎯 Masquer les flèches" : "🎯 Période d'examens"); ep.type = "button"; ep.id = "notesExamPeriodBtn";
  ep.style.cssText = MOODLE_BTN_CSS + "display:flex;width:100%;max-width:100%;min-width:0;align-items:center;justify-content:center;box-sizing:border-box;white-space:normal;text-align:center;line-height:1.25;";
  ep.addEventListener("click", (e) => { e.stopPropagation(); toggleExamPeriod(); });
  const sim = npEl("button", "", "🧮 Simuler ma moyenne"); sim.type = "button"; sim.id = "openSimulerBtn";
  sim.style.cssText = MOODLE_BTN_CSS + "display:flex;width:100%;max-width:100%;min-width:0;align-items:center;justify-content:center;box-sizing:border-box;white-space:normal;text-align:center;line-height:1.25;";
  sim.addEventListener("click", (e) => {
    e.stopPropagation();
    const u = (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL) ? chrome.runtime.getURL("simuler.html") : "../../simuler.html";
    window.location.href = u;
  });
  row.append(ep, sim);
  box.append(b, row);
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
  const pr = SIM_PRESETS.find((x) => x.id === ag.simPreset) || SIM_PRESETS[0];
  if (pr.evals) return pr.evals;
  const n = Math.max(1, Math.min(8, Math.round(ag.simCustomN) || 1)), c = Math.max(0.5, Math.min(10, Number(ag.simCustomCoeff) || 1));
  return Array.from({ length: n }, (_, i) => ["Éval " + (i + 1), c]);
}
/* Relevé sur lequel simuler : le vrai, ou le vrai + les évaluations fictives de la composition choisie. */
function simRel() {
  const add = simPresetEvals();
  if (!add.length || !ag.releveNotes || !ag.releveNotes.ue) return ag.releveNotes;
  return { ...ag.releveNotes, ue: ag.releveNotes.ue.map((ue) => (ue.note != null ? ue : { ...ue, matieres: (ue.matieres || []).map((m) => (m.note != null || !(m.coeff > 0) ? m : { ...m, evals: (m.evals || []).concat(add.map(([label, coeff], i) => ({ label: label + " (simulé)", key: "sim" + i, coeff, note: null, moy: null, maxi: null, mini: null }))) })) })) };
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
  comp.value = ag.simPreset;
  comp.addEventListener("change", () => { ag.simPreset = comp.value; renderNotesPanel(); });
  box.appendChild(comp);
  if (ag.simPreset === "custom") {
    const cr = npEl("div", "np-sim-row"); cr.style.cssText = NP_ROW + "align-items:center;";
    const nIn = npEl("input", "fp-search"); nIn.id = "simCustomN"; nIn.type = "number"; nIn.min = "1"; nIn.max = "8"; nIn.step = "1"; nIn.value = String(ag.simCustomN); nIn.style.cssText = "width:70px;margin:0;display:inline-block;"; nIn.setAttribute("aria-label", "Nombre d'évaluations");
    const cIn = npEl("input", "fp-search"); cIn.id = "simCustomCoeff"; cIn.type = "number"; cIn.min = "0.5"; cIn.max = "10"; cIn.step = "0.5"; cIn.value = String(ag.simCustomCoeff); cIn.style.cssText = "width:70px;margin:0;display:inline-block;"; cIn.setAttribute("aria-label", "Coefficient de chaque évaluation");
    const upd = () => { ag.simCustomN = parseFloat(nIn.value) || 1; ag.simCustomCoeff = parseFloat(cIn.value) || 1; renderNotesPanel(); };
    nIn.addEventListener("change", upd); cIn.addEventListener("change", upd);
    cr.append(npEl("label", "", "Évaluations"), nIn, npEl("label", "", "de coeff"), cIn);
    box.appendChild(cr);
  }
  if (ag.simPreset !== "none") box.appendChild(npEl("div", "fp-empty", "Simulation : évaluations fictives ajoutées à chaque matière sans note de jury. Rien n'est enregistré."));
  if (!list.length) { box.appendChild(npEl("div", "fp-empty", "Aucune évaluation à venir dans ton relevé : choisis une composition ci-dessus pour simuler.")); return box; }
  if (!list.some((x) => x.id === ag.simScope)) ag.simScope = list[0].id;
  const sel = npEl("select", "fp-search"); sel.id = "simScope"; sel.setAttribute("aria-label", "Matière, UE ou moyenne à viser");
  list.forEach((x) => { const o = npEl("option", "", x.label); o.value = x.id; sel.appendChild(o); });
  sel.value = ag.simScope;
  const row = npEl("div", "np-sim-row"); row.style.cssText = NP_ROW + "align-items:center;";
  const lbl = npEl("label", "", "Objectif (sur 20)"); lbl.htmlFor = "simTarget";
  const inp = npEl("input", "fp-search"); inp.id = "simTarget"; inp.type = "number"; inp.min = "0"; inp.max = "20"; inp.step = "0.5"; inp.value = String(ag.simTarget);
  inp.style.cssText = "width:96px;margin:0;display:inline-block;";
  row.append(lbl, inp);
  const out = npEl("div", "np-sim-out"); out.id = "simOut"; out.setAttribute("role", "status"); out.setAttribute("aria-live", "polite");
  out.style.cssText = "padding:6px 16px 4px;font-size:13px;line-height:1.45;";
  const update = () => {
    const t = Math.max(0, Math.min(20, parseFloat(String(inp.value).replace(",", "."))));
    if (Number.isNaN(t)) { out.textContent = "Entre un objectif entre 0 et 20."; return; }
    ag.simTarget = t; ag.simScope = sel.value;
    out.textContent = simResultText(UCA_GRADES.simulate(simRel(), ag.simScope, t), t, (list.find((x) => x.id === ag.simScope) || {}).label || "");
  };
  sel.addEventListener("change", update); inp.addEventListener("input", update);
  box.append(sel, row, out); update();
  box.appendChild(projectionBlock());
  const prio = prioritiesBlock(() => ag.simTarget);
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

/* Couleur d'une note sur 20 : vert ≥ 14, jaune de 10 à 14, orange de 5 à 10, rouge sous 5. */
function gradeColor(v) { return v >= 14 ? "#2fd68f" : v >= 10 ? "#ffd23f" : v >= 5 ? "#ff8c1a" : "#e5383b"; }
/* Légende des couleurs du graphique des notes : même seuils que gradeColor. */
function gradeLegend() {
  const box = npEl("div", "grade-legend"); box.setAttribute("role", "list");
  box.style.cssText = "display:flex;flex-wrap:wrap;gap:6px 14px;padding:8px 16px 2px;font-size:12.5px;line-height:1.3;";
  [[gradeColor(15), 1, "14 et plus : très bien"], [gradeColor(12), 1, "de 10 à 14 : correct"], [gradeColor(7), 1, "de 5 à 10 : à améliorer"], [gradeColor(4), 1, "moins de 5 : très faible"], ["currentColor", .35, "moyenne de la classe"], ["#a78bfa", 1, "violet : barème à choisir (sur 20 ou sur N)"], ["#ff4fd8", 1, "rose : barème choisi"]].forEach(([c, op, txt]) => {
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
  ag.notesProgrammaticAt = performance.now();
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
  const pts = UCA_GRADES.reconstructHistory(ag.releveNotes, ag.notesSeen, ag.notesHistory);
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
  const pts = UCA_GRADES.reconstructHistory(ag.releveNotes, ag.notesSeen, ag.notesHistory);
  const cur = generalAverage();
  if (cur != null) { const r = Math.round(cur * 100) / 100; if (!pts.length || pts[pts.length - 1].avg !== r) pts.push({ at: Date.now(), avg: r, now: true }); }
  return pts;
}
/* Notes apparues à ce moment-là (Odin ne les date pas : l'extension retient quand elle les a vues pour la première fois). */
function notesAppearedAt(at) {
  const out = [], seen = new Set();
  ((ag.releveNotes && ag.releveNotes.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => (m.evals || []).forEach((ev) => {
    const key = m.label + "|" + (ev.key || ev.label), rec = ag.notesSeen && ag.notesSeen[key];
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
  const full = (t) => UCA_when(t);

  // Référence d'année universitaire d'après les notes
  const chartRefDate = new Date((allPts[allPts.length - 1] && allPts[allPts.length - 1].at) || Date.now());
  const yearStart = chartRefDate.getMonth() >= 8 ? chartRefDate.getFullYear() : chartRefDate.getFullYear() - 1;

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
    const ueCountFor = (p) => (p.now ? UCA_GRADES.ueValidation(ag.releveNotes) : UCA_GRADES.ueCountAt(ag.releveNotes, ag.notesSeen, p.at));
    const show = (i) => {
      const p = pts[i], prev = i ? pts[i - 1] : null, added = notesAppearedAt(p.at);
      dots.forEach((d, k) => { d.setAttribute("r", k === i ? 9 : 5); });
      guide.setAttribute("x1", x(i)); guide.setAttribute("x2", x(i)); guide.setAttribute("visibility", "visible");
      const diff = prev ? Math.round((p.avg - prev.avg) * 100) / 100 : null;
      const synced = (ag.notesHistory || []).some((h) => h.at === p.at);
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
  const ues = UCA_GRADES.competences(ag.releveNotes).items;
  const list = ues.length ? ues.map((u) => ({ label: u.label, name: `${u.short} · ${u.title || u.label}` }))
    : ((ag.releveNotes && ag.releveNotes.ue) || []).map((u) => ({ label: u.label, name: u.label }));
  const now = Date.now();
  const rows = list.map((u) => ({ u, pts: UCA_GRADES.ueHistory(ag.releveNotes, ag.notesSeen, u.label, now) })).filter((r) => r.pts.length);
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
  const series = UCA_GRADES.matiereSeries(ag.releveNotes, label), wrap = npEl("div", "np-chart-body");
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
  ((ag.releveNotes && ag.releveNotes.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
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
  ((ag.releveNotes && ag.releveNotes.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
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
function compBarColor(v) { return v == null ? "currentColor" : v >= 10 ? "#2fd68f" : v >= 5 ? "#ff8c1a" : "#e5383b"; }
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
  const { years } = UCA_GRADES.competences(ag.releveNotes);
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
  const { years } = UCA_GRADES.competences(ag.releveNotes);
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
    const ues = ((ag.releveNotes && ag.releveNotes.ue) || []).map((u) => ({ label: u.label, note: UCA_GRADES.ueNote(u) }));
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
  ((ag.releveNotes && ag.releveNotes.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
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
  const cmp = UCA_GRADES.semesterComparison(ag.releveNotes);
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
  UCA_GRADES.gradedMatieres(ag.releveNotes).forEach((m) => { const o = npEl("option", "", m); o.value = "mat:" + m; sel.appendChild(o); });
  if (![...sel.options].some((o) => o.value === ag.chartScope)) ag.chartScope = "overview";
  sel.value = ag.chartScope;
  const body = npEl("div"); body.style.cssText = "padding:4px 16px 0;";
  const draw = () => { ag.chartScope = sel.value; body.innerHTML = ""; body.appendChild(ag.chartScope === "overview" ? overviewChart() : ag.chartScope === "general" ? historyChart() : matiereChart(ag.chartScope.slice(4))); inkify(body); };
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
function moodleProgressActive() { return !!(ag.moodleProgressState && ag.moodleProgressState.active && Date.now() - (ag.moodleProgressState.at || 0) < 120000); }
/* Barre de progression de la recherche Moodle : cours lus / cours à lire, avec le cours en cours. Mise à jour sur
   place (sans refaire tout le panneau, pour ne pas faire perdre la saisie d'une carte en cours de modification). */
function moodleProgressNode() {
  const p = ag.moodleProgressState;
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
  ag.moodleProgressState = { active: true, phase: "connexion", done: 0, total: 0, label: "Connexion à Moodle…", at: Date.now() }; renderNotesPanel();
  ensureMoodleAccess().then((ok) => {
    if (!ok) { chrome.storage.local.set({ uca_moodle_progress: { active: false, at: Date.now() } }); ag.moodleProgressState = null; renderNotesPanel(); return; }
    try {
      chrome.runtime.sendMessage({ type: "UCA_MOODLE_SYNC" }, (res) => {
        void chrome.runtime.lastError;
        if (res && res.ok && !res.issue) toast(`${res.read} note${res.read > 1 ? "s" : ""} lue${res.read > 1 ? "s" : ""} sur Moodle · ${res.pending} à confirmer`, "ok");
        else if (res && res.issue) toast(res.issue === "session" && moodleInApp() ? "Moodle : connecte-toi avec « Me connecter à Moodle » dans la fenêtre Notes" : "Moodle : " + (MOODLE_ISSUE_TEXT[res.issue] || "lecture impossible"), "err");
      });
    } catch (e) { ag.moodleProgressState = null; renderNotesPanel(); }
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
  const t = ag.moodleStore && ag.moodleStore.sync ? Date.parse(ag.moodleStore.sync) : NaN;
  el.textContent = Number.isFinite(t) ? "Dernière recherche : " + relTimeFr(Date.now() - t) : "Jamais lancée";
  el.title = Number.isFinite(t) ? UCA_when(t) : "";
}
setInterval(() => paintMoodleAgo($("moodleAgo")), 1000);

/* ---- Panneau Notes : déplaçable et redimensionnable (ordinateur) ----
   Position et taille sont mémorisées (localStorage, sans conséquence si indisponible). Par défaut, le panneau s'ouvre à 10 px
   sous la barre « Semaine du … au … » : rien ne le colle aux pointillés du haut et le calendrier reste visible. */
const NOTES_GEOM_KEY = "uca_notes_geom_v1";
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
  ag.notesProgrammaticAt = performance.now();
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
    ag.notesProgrammaticAt = performance.now();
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
      if (performance.now() - ag.notesProgrammaticAt < 250) { panel._lastW = w; panel._lastH = h; return; }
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
  ag.notesProgrammaticAt = performance.now();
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
  UCA_coeffList(ag.settings.coeffPresets === undefined ? UCA_SETTINGS_DEFAULTS.coeffPresets : ag.settings.coeffPresets).forEach((n) => {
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
  box.appendChild(UCA_coeffEditor(ag.settings.coeffPresets === undefined ? UCA_SETTINGS_DEFAULTS.coeffPresets : ag.settings.coeffPresets, (list) => {
    ag.settings = Object.assign({}, ag.settings, { coeffPresets: list });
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
  const customs = UCA_MOODLE.customMatieres(ag.moodleStore).filter((l) => !matieres.some((m) => m.label === l));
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
  if (it.missingSince) out.push(moodleNote(`⚠ Depuis le ${UCA_when(it.missingSince)}, ${it.missingWhy || "cette note n'est plus sur Moodle"}. Elle est conservée ici : à toi de décider.`, true, "np-moodle-missing"));
  const twin = it.dupOf && it.status === "pending" && ag.moodleStore && ag.moodleStore.items && ag.moodleStore.items[it.dupOf];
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
    box.appendChild(npEl("div", "", `${UCA_when(h.at)} · ${what}`));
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
  const r = ag.moodleReport;
  if (!r || !Array.isArray(r.courses)) return null;
  const box = npEl("details", "np-moodle-report"); box.id = "moodleReport"; box.dataset.level = r.level;
  const tone = r.complete ? MDL_GREEN : r.level === "échec" ? MDL_RED : MDL_AMBER;
  box.style.cssText = `margin-top:8px;border:1px solid ${tone};border-radius:10px;padding:8px 10px;font-size:.88em;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;`;
  const dismissed = ag.scrapeIssues.moodle && ag.scrapeIssues.moodle.ignored;
  if (!r.complete && !dismissed) box.open = true;
  const sum = npEl("summary", "", `${r.complete ? "✓ Recherche complète" : "⚠ Recherche incomplète"} : ${r.read} cours lus sur ${r.total}`); sum.style.cssText = "cursor:pointer;font-weight:800;min-height:28px;";
  box.appendChild(sum);
  const line = (t) => { const n = npEl("div", "", t); n.style.marginTop = "3px"; box.appendChild(n); };
  line(`${r.notes} note${r.notes > 1 ? "s" : ""} chiffrée${r.notes > 1 ? "s" : ""} lue${r.notes > 1 ? "s" : ""} · ${r.failed} cours en échec · ${r.notRead} non lu${r.notRead > 1 ? "s" : ""}${r.resumed ? ` · ${r.resumed} repris de la recherche interrompue` : ""}`);
  line(`Le ${UCA_when(r.at)}. « Complète » veut dire : chaque page a été reconnue et lue en entier. Cela ne remplace pas la vérification sur Moodle.`);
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
  const odinReleve = UCA_GRADES.applyScales(ag.releveRaw, ag.scales);
  const dup = npEl("div", "np-moodle-dup"); dup.setAttribute("role", "note");
  dup.style.cssText = "margin-top:6px;padding:6px 8px;border:1px solid #b25e00;border-radius:8px;background:rgba(178,94,0,.14);font-size:.85em;font-weight:700;";
  const paintDup = (matiere) => {
    const twin = it.status !== "refused" && UCA_MOODLE.sameAsOdin(odinReleve, Object.assign({}, it, { matiere }));
    dup.hidden = !twin;
    dup.textContent = twin ? "⚠ La même note est déjà dans cette matière (Odin : « " + twin.label + " »). Si c'est le même contrôle, " + (it.status === "validated" ? "ignore" : "refuse") + " celle-ci : sinon elle compterait deux fois." : "";
  };
  paintDup(it.matiere); card.appendChild(dup);
  moodleCardNotes(it).forEach((n) => card.appendChild(n));
  const suggestion = UCA_MOODLE.suggestMatiere(ag.releveRaw, it.course, it.title, ag.moodleStore, it.courseId);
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
  const pending = UCA_MOODLE.list(ag.moodleStore, "pending"), validated = UCA_MOODLE.list(ag.moodleStore, "validated"), trash = UCA_MOODLE.list(ag.moodleStore, "refused"), done = validated.concat(trash);
  // Extension, ou application Android assez récente pour lire Moodle. Pas l'app web : un navigateur isole les cookies de Moodle.
  const canSync = ag.settings.moodleNotes && chrome.runtime && chrome.runtime.sendMessage && (!window.UCA_APP || moodleInApp());
  const changed = validated.filter((x) => x.change);
  // Bêta : réglage « Notes Moodle » coupé, la fenêtre Notes propose de l'activer au lieu de ne rien montrer.
  if (!ag.settings.moodleNotes && !window.UCA_APP && chrome.runtime && chrome.runtime.sendMessage && !pending.length && !done.length) {
    moodleSideData = { validated: [], trash: [], matieres: [] }; renderMoodleSide();
    const off = npEl("div", "np-moodle"); off.style.cssText = "margin:8px 16px;max-width:100%;box-sizing:border-box;";
    const on = npEl("button", "", "📚 Activer les notes Moodle"); on.type = "button"; on.id = "moodleEnableBtn"; on.style.cssText = mdlSolid(MDL_BLUE);
    on.addEventListener("click", () => { on.disabled = true; ag.settings = Object.assign({}, ag.settings, { moodleNotes: true }); UCA_saveSettings({ moodleNotes: true }); renderNotesPanel(); });
    off.append(on, npEl("div", "", "Notes Moodle est désactivé : active-le pour récupérer tes notes depuis Moodle."));
    return off;
  }
  if (!pending.length && !done.length && !canSync) { moodleSideData = { validated: [], trash: [], matieres: [] }; renderMoodleSide(); return null; }
  const box = npEl("div", "np-moodle"); box.style.cssText = "margin:8px 16px;max-width:100%;box-sizing:border-box;";
  const mIssue = !moodleProgressActive() && scrapeIssueNode("moodle"); if (mIssue) box.appendChild(mIssue);
  if (moodleProgressActive()) box.appendChild(moodleProgressNode());
  const matieres = UCA_MOODLE.matieres(ag.releveRaw);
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
/* Moyenne d'UE calculée : bleu clair ou bleu foncé, celui qui contraste le mieux avec le fond RÉEL de la cellule (le fond change selon le
   design et le thème, y compris quand le thème est forcé à l'opposé de celui du design). Posé après l'affichage, quand le fond est connu. */
function paintUeAverages() {
  const cells = document.querySelectorAll("#npContent td.ue-moyenne");
  if (!cells.length) return;
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const g = cv.getContext("2d", { willReadFrequently: true });
  const rgba = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = (c) => { const [r, v, b] = c.map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); }); return .2126 * r + .7152 * v + .0722 * b; };
  const ratio = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  const base = [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.documentElement).backgroundColor].map(rgba).find((c) => c[3] > 0) || [255, 255, 255, 1];
  const back = (n) => {
    const layers = [];
    for (; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= .99) break; }
    let out = base.slice(0, 3);
    layers.reverse().forEach((c) => { out = out.map((x, i) => x * (1 - c[3]) + c[i] * c[3]); });
    return out;
  };
  const LIGHT = "#9cc7ff", DARK = "#0b4a9e", LIGHT_L = lum([156, 199, 255]), DARK_L = lum([11, 74, 158]);
  cells.forEach((td) => {
    const l = lum(back(td));
    const pick = ratio(l, LIGHT_L) >= ratio(l, DARK_L) ? LIGHT : DARK;
    td.style.setProperty("color", pick, "important");
    td.style.setProperty("-webkit-text-fill-color", pick, "important");
    td.querySelectorAll("*").forEach((c) => { c.style.setProperty("color", pick, "important"); c.style.setProperty("-webkit-text-fill-color", pick, "important"); });
  });
}
function renderNotesPanel(resetScroll) {
  const panel = $("notesPanel"), content = $("npContent");
  const top = panel ? panel.scrollTop : 0, inner = content ? content.scrollTop : 0;
  renderNotesPanelNow();
  try { paintUeAverages(); } catch (e) { /* couleur par défaut (feuille de style) */ }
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
  const ueV = UCA_GRADES.ueValidation(ag.releveNotes);
  if (!ag.releveNotes || !ag.releveNotes.ue || !ag.releveNotes.ue.length) {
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
    const hasComp = UCA_GRADES.competences(ag.releveNotes).years.length > 0;
    const hasGraded = UCA_GRADES.gradedMatieres(ag.releveNotes).length > 0;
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
      back.style.cssText = "margin:0;color:inherit;background:transparent;border:1px solid currentColor;padding:6px 12px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;min-height:32px;";
      back.addEventListener("click", () => { compView = false; renderNotesPanel(true); });
      const simC = npEl("button", "np-comp-btn", "🧮 Simuler mes compétences"); simC.type = "button"; simC.id = "simCompBtn";
      simC.style.cssText = "margin:0;color:inherit;background:transparent;border:1px solid currentColor;padding:6px 12px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;min-height:32px;";
      simC.addEventListener("click", () => {
        const u = (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL) ? chrome.runtime.getURL("simuler.html?vue=competences") : "../../simuler.html?vue=competences";
        window.location.href = u;
      });
      const cBar = npEl("div", ""); cBar.style.cssText = "margin:8px 16px;display:flex;flex-wrap:wrap;gap:8px;";
      cBar.append(back, simC);
      content.appendChild(inkify(cBar));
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
        const rk = npEl("button", "np-comp-btn", "🏆 Classement de mes matières"); rk.type = "button"; rk.id = "rankingBtn";
        rk.setAttribute("aria-label", "Classement des matières de la plus faible à la meilleure");
        rk.style.cssText = "margin:0;color:inherit;background:transparent;border:1px solid currentColor;padding:6px 12px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;min-height:32px;";
        rk.addEventListener("click", () => { rankingView = true; compView = false; renderNotesPanel(true); });
        btnRow.appendChild(rk);
      }
      content.appendChild(inkify(btnRow));
    }
    // Évolution de la moyenne générale : un point à chaque synchro qui apporte une nouvelle note ; le graphique se construit tout seul.
    const evoBlock = () => { const box = npEl("div", "np-evo"); box.appendChild(npEl("div", "fp-h", "Évolution de la moyenne générale")); const body = npEl("div"); body.style.cssText = "padding:4px 16px 0;"; body.appendChild(historyChart()); box.appendChild(body); return box; };
    [examsButtonBlock(), awaitedBlock(), simulatorBlock(), semesterCompareBlock(), chartBlock(), evoBlock(), npEl("div", "fp-h", "Détail des notes")].forEach((b) => { if (b) content.appendChild(inkify(b)); });
    fitNotesPanel();
    const hintPill = document.createElement("div");
    hintPill.className = "notes-hint-pill";
    hintPill.textContent = "💡 Touche une ligne du tableau pour afficher le détail officiel (coeff, promo, min/max)";
    content.appendChild(hintPill);
    // Simulation : le tableau (et lui seul) est calculé sans les notes supprimées ; rien n'est enregistré.
    const tableRel = simDelete && simGone.size ? UCA_GRADES.maskEvals(ag.releveNotes, (k) => simGone.has(k)) : ag.releveNotes;
    const simBar = npEl("div", "gm-bar");
    const simBtn = npEl("button", "gm-btn", simDelete ? "Quitter la simulation" : "Simuler sans certaines notes"); simBtn.type = "button"; simBtn.id = "gmSim";
    simBtn.setAttribute("aria-pressed", String(simDelete));
    simBtn.addEventListener("click", () => { simDelete = !simDelete; simGone.clear(); renderNotesPanel(); });
    simBar.appendChild(simBtn);
    if (simDelete) {
      const sim = UCA_GRADES.generalAvg(tableRel), vraie = UCA_GRADES.generalAvg(ag.releveNotes);
      const info = npEl("span", "gm-info", `Moyenne simulée : ${sim == null ? "—" : fmtNote(sim)} (réelle : ${vraie == null ? "—" : fmtNote(vraie)})`); info.setAttribute("role", "status");
      simBar.appendChild(info);
    }
    content.appendChild(inkify(simBar));
    const table = document.createElement("table");
    table.className = "notes-table";
    const thead = document.createElement("thead");
    thead.innerHTML = `<tr><th>Matière</th><th class="num">Coeff</th><th class="num">Note</th><th class="num">Moy</th><th class="num">Maxi</th><th class="num">Mini</th></tr>`;
    table.appendChild(thead);
    const tbody = document.createElement("tbody");
    // Une matière déjà affichée (même titre exact, présente sous plusieurs UE) ne se réaffiche pas.
    const seenMatieres = new Set();
    // Filtre Semestre 1 / Semestre 2 / Année (juste sous « Détail des notes »).
    const summary = UCA_GRADES.yearSummary(tableRel);
    const pick = summary && summary.sems.includes(notesSem) ? notesSem : "an";
    if (summary) content.appendChild(semesterBar(summary, pick));
    const shownUes = !summary || pick === "an"
      ? tableRel.ue.slice().sort((a, b) => (UCA_GRADES.semOf(a) || 0) - (UCA_GRADES.semOf(b) || 0))
      : tableRel.ue.filter((u) => UCA_GRADES.semOf(u) === pick);
    let lastSem = null;
    if (summary && pick !== "an" && !shownUes.length) {
      const empty = npEl("tr", "sem-empty"), td = npEl("td", "", `Semestre ${pick} : pas encore de notes sur Odin.`); td.colSpan = 6; empty.appendChild(td); tbody.appendChild(empty);
    }
    shownUes.forEach((ue) => {
      const sem = UCA_GRADES.semOf(ue);
      if (summary && pick === "an" && sem !== lastSem) {
        lastSem = sem;
        const avg = summary.semAvg[summary.sems.indexOf(sem)];
        const head = npEl("tr", "sem-row"), td = npEl("td", "", `Semestre ${sem}` + (avg == null ? "" : ` · moyenne ${fmtNote(Math.round(avg * 100) / 100)}`));
        td.colSpan = 6; head.appendChild(td); tbody.appendChild(head);
      }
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
          if (simDelete && simGone.has(m.label + "|" + key)) return;
          tbody.appendChild(ntRow("eval-row", ev.label, ev, m.label + "|" + key));
        });
      });
    });
    table.appendChild(tbody);
    const tableWrap = document.createElement("div"); tableWrap.className = "notes-table-wrap"; tableWrap.style.cssText = "overflow-x:auto;";
    tableWrap.appendChild(table);
    content.appendChild(tableWrap);
    if (summary && pick === "an") content.appendChild(yearBlock(summary));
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
  let reinkTimer = 0;
  new MutationObserver(() => {
    clearTimeout(reinkTimer);
    reinkTimer = setTimeout(reinkNotes, 40);
  }).observe($("notesPanel"), { attributes: true, attributeFilter: ["class"] });
}
initNotesPanelChrome();
if ($("notesPanel")) {
  new MutationObserver(() => { if (!$("notesPanel").classList.contains("open") && moodleSideOpen) { moodleSideOpen = false; moodleSideView = "done"; renderMoodleSide(); } })
    .observe($("notesPanel"), { attributes: true, attributeFilter: ["class"] });
}
if ($("notesPanel")) {
  // Panneau refermé : les flèches de la notification ont servi.
  new MutationObserver(() => { if (focusGrades.size && !$("notesPanel").classList.contains("open")) focusGrades = new Set(); })
    .observe($("notesPanel"), { attributes: true, attributeFilter: ["class"] });
}
window.UCA_FOCUS_GRADES = setFocusGrades;
if (/[?&]openNotes=1/.test(location.search)) {
  setTimeout(() => { if ($("notesBtn")) $("notesBtn").click(); }, 300);
}
if (/[?&]openAbsences=1/.test(location.search)) {
  setTimeout(() => { if ($("absencesBtn")) $("absencesBtn").click(); }, 300);
}

  return {
    upcomingExams, setFocusGrades, moodleProgressActive, paintMoodleProgress, renderNotesPanel, renderMoodleSide,
    applyNotesGeometry, notesManaged, moodleCandidateOrigin, runMoodleSearch, buildMoodleIssueNode,
    MOODLE_ISSUE_TEXT, MDL_BLUE, mdlSolid, MOODLE_BTN_CSS,
  };
};
})();
