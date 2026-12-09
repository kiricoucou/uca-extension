/* Panneau Absences de l'agenda (séparé de core/agenda.js pour la lisibilité). */
(function () {
"use strict";
window.UCA_AG_PARTS = window.UCA_AG_PARTS || {};
window.UCA_AG_PARTS.absences = function (ag) {
  const { D, $, pad, sameDay, capitalize, togglePanel, scrapeIssueNode, toast } = ag;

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
  const list = ag.absences && ag.absences.declarations;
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
  if (!ag.absences) return;
  const label = document.createElement("label"); label.textContent = "Délai de ta formation pour justifier : ";
  const sel = document.createElement("select"); sel.id = "justifDays"; sel.style.cssText = "font:inherit;";
  [[0, "non réglé"], [1, "1 jour"], [2, "2 jours"], [3, "3 jours"], [5, "5 jours"], [7, "7 jours"], [15, "15 jours"]].forEach(([v, t]) => sel.add(new Option(t, v, false, Number(ag.settings.justifDays) === v)));
  sel.addEventListener("click", (e) => e.stopPropagation());
  sel.addEventListener("change", () => { ag.settings = Object.assign({}, ag.settings, { justifDays: Number(sel.value) }); UCA_saveSettings({ justifDays: Number(sel.value) }); renderJustify(); });
  label.appendChild(sel); box.appendChild(label);
  const days = Number(ag.settings.justifDays) || 0; if (!days) return;
  const list = UCA_ABSTRACK.deadlines(ag.absenceTrack, ag.absences, days, Date.now());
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
  // Aperçu du graphique, juste au-dessus du bouton « Voir le graphique » ; tous deux placés avant l'historique.
  const oldGraph = panel.querySelector(".ap-graph"); if (oldGraph) oldGraph.remove();
  if (typeof UCA_ABSCHART !== "undefined") panel.insertBefore(UCA_ABSCHART.block(ag.absenceTrack), box);
  const t = ag.absenceTrack, entries = t && Array.isArray(t.entries) ? t.entries : [];
  box.appendChild(ahLine("ah-head", `Historique des absences${entries.length ? " (" + entries.length + ")" : ""}`));
  if (!t || !t.last) { box.appendChild(ahLine("ah-empty", "Le suivi commence à la prochaine synchronisation : chaque différence d'absences sera notée ici, avec la date et l'heure.")); return; }
  const tabs = document.createElement("div"); tabs.className = "ah-tabs"; tabs.setAttribute("role", "group"); tabs.setAttribute("aria-label", "Regroupement de l'historique");
  [["changes", "Changements"], ["week", "Semaines"], ["month", "Mois"], ["year", "Année scolaire"]].forEach(([mode, label]) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "ah-tab"; b.textContent = label; b.dataset.mode = mode; b.setAttribute("aria-pressed", String(ag.absHistMode === mode));
    b.addEventListener("click", (e) => { e.stopPropagation(); ag.absHistMode = mode; ag.absHistShown = 20; renderAbsenceHistory(); });
    tabs.appendChild(b);
  });
  box.appendChild(tabs);
  const s = t.start, sc = (s && s.counts) || {};
  box.appendChild(ahLine("ah-start", `Suivi commencé le ${UCA_ABSTRACK.fmtDate(s ? s.at : t.last.at)}${sc.declarees != null ? " : " + sc.declarees + " déclarée(s), " + (sc.nonJustifiees != null ? sc.nonJustifiees : "?") + " non justifiée(s)" : ""}. Dernière synchro vérifiée le ${UCA_ABSTRACK.fmtDate(t.last.at)}.`));
  if (!entries.length) { box.appendChild(ahLine("ah-empty", "Aucun changement détecté depuis le début du suivi.")); return; }
  if (ag.absHistMode === "changes") {
    entries.slice().reverse().slice(0, ag.absHistShown).forEach((e) => {
      const it = document.createElement("div"); it.className = "ah-item";
      it.appendChild(ahLine("ah-when", UCA_ABSTRACK.fmtRange(e.from, e.to)));
      it.appendChild(ahChips(e.delta, e.before, e.after));
      (e.notes || []).forEach((n) => it.appendChild(ahLine("ah-note", n)));
      (e.added || []).forEach((d) => it.appendChild(ahLine("ah-decl", "Apparue : " + fmtDeclWhen(d) + (d.motif ? " · " + d.motif : "") + " · " + (DECL_STATUS[d.statut] || d.statutLibelle || "statut inconnu"))));
      (e.removed || []).forEach((d) => it.appendChild(ahLine("ah-decl", "Disparue : " + fmtDeclWhen(d) + (d.motif ? " · " + d.motif : ""))));
      (e.changed || []).forEach((d) => it.appendChild(ahLine("ah-decl", "Statut : " + fmtDeclWhen(d) + " · " + (DECL_STATUS[d.from] || d.from || "?") + " → " + (DECL_STATUS[d.to] || d.to || "?"))));
      box.appendChild(it);
    });
    if (entries.length > ag.absHistShown) {
      const more = document.createElement("button"); more.type = "button"; more.className = "ah-more"; more.textContent = `Voir plus (${entries.length - ag.absHistShown} de plus)`;
      more.addEventListener("click", (e) => { e.stopPropagation(); ag.absHistShown += 20; renderAbsenceHistory(); });
      box.appendChild(more);
    }
  } else {
    UCA_ABSTRACK.group(entries, ag.absHistMode).forEach((g) => {
      const it = document.createElement("div"); it.className = "ah-item";
      it.appendChild(ahLine("ah-when", g.label + " · " + g.count + " changement" + (g.count > 1 ? "s" : "")));
      it.appendChild(ahChips(g.delta));
      box.appendChild(it);
    });
  }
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
  const th = Number(ag.settings.absenceAlert) || 0, n = ag.absences && ag.absences.nonJustifiees;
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
  const set = (id, key) => { document.querySelector(`#${id} .ap-val`).textContent = ag.absences ? fmt(ag.absences[key]) : "—"; };
  set("apDeclarees", "declarees"); set("apJustifiees", "justifiees"); set("apNonJustifiees", "nonJustifiees");
  set("apMotifs", "avecMotifs"); set("apJourneesNJ", "journeesNonJustifiees");
  renderDeclarations();
  renderJustify();
  renderAbsenceHistory();
  $("absencesBtn").innerHTML = D.icon("chart") + '<span class="btn-label">Absences</span>' + (ag.absences && Number(ag.absences.nonJustifiees) > 0 ? ` (${Number(ag.absences.nonJustifiees) | 0})` : "");
  renderAbsenceDot();
}
/* Pastille d'alerte sur le bouton Absences (réglage absenceAlert) : orange à un pas du seuil, rouge une fois atteint. */
function renderAbsenceDot() {
  const btn = $("absencesBtn"), th = Number(ag.settings.absenceAlert) || 0, n = (ag.absences && ag.absences.nonJustifiees) || 0;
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

  return { plural, declarationNode, renderAbsenceHistory, renderAbsencesPanel, renderAbsenceDot, closeOnOutsideClick };
};
})();
