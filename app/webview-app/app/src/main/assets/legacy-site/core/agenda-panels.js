/* Panneaux Devoirs, Cloche, Sessions, Filtres, Export, Modale téléphone et raccourcis. */
(function () {
"use strict";
window.UCA_AG_PARTS = window.UCA_AG_PARTS || {};
window.UCA_AG_PARTS.panels = function (ag) {
  const { D, T, $, pad, dateKey, addDays, startOfWeek, todayDate, escapeHtml, eventKey, isMobileUI, availableViews, toast, getFiveDayDays, getSixDayDays, togglePanel, navigate, switchView, goToDate, goToEvent, goToTask, render, applyScope, connectClass, syncClassQuick, setClassManual, toggleExamPeriod, npEl, syncBtn, closeOnOutsideClick, applyNotesGeometry, notesManaged, upcomingExams, MOODLE_BTN_CSS, renderNotesPanel } = ag;

/* ============================= Filtres / export =============================
   Panneau déroulant sur ordinateur ; sur téléphone, feuille en bas d'écran. */
function displayedDays() {
  const start = startOfWeek(ag.refDate);
  if (ag.currentView === "month") { const n = new Date(ag.refDate.getFullYear(), ag.refDate.getMonth() + 1, 0).getDate(); return Array.from({ length: n }, (_, i) => new Date(ag.refDate.getFullYear(), ag.refDate.getMonth(), i + 1)); }
  if (ag.currentView === "5day") return getFiveDayDays();
  if (ag.currentView === "6day") return getSixDayDays();
  if (ag.currentView === "3day") return [0, 1, 2].map(i => addDays(ag.refDate, i));
  if (ag.currentView === "day" || ag.currentView === "list") return [new Date(ag.refDate)];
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
  const [sessions, active, states] = await Promise.all([
    UCA_SESSIONS.getAll(),
    UCA_SESSIONS.getActive(),
    UCA_SESSIONS.status()
  ]);

  const box = document.createElement("div");
  box.className = "ss-panel-box";

  const head = document.createElement("div");
  head.className = "ss-head";
  head.innerHTML = `<h4>👥 Sessions & Amis</h4><div style="display:flex;align-items:center;gap:6px;"><button type="button" class="ss-sync-all" title="Synchroniser toutes les sessions connectées" style="display:none;background:none;border:1px solid var(--border);border-radius:8px;padding:2px 8px;cursor:pointer;font-size:12px;font-weight:700;color:var(--text);">↻ Tout</button><button type="button" class="close-x" style="background:none;border:0;cursor:pointer;font-size:16px;color:var(--text-dim);">✕</button></div>`;
  const syncAllBtn = head.querySelector(".ss-sync-all");
  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id && sessions.length > 1) {
    syncAllBtn.style.display = "";
    syncAllBtn.onclick = async () => {
      syncAllBtn.disabled = true; syncAllBtn.textContent = "…";
      try {
        const r = await chrome.runtime.sendMessage({ type: "UCA_SYNC_ALL_SESSIONS" });
        syncAllBtn.textContent = r && r.ok ? `✓ (${r.synced || 0})` : "Échec";
        if (r && !r.ok && r.error) { alert(r.error); }
        setTimeout(() => buildSessionSwitcherPanel(panel), 700);
      } catch (_) { syncAllBtn.textContent = "Échec"; setTimeout(() => { syncAllBtn.disabled = false; syncAllBtn.textContent = "↻ Tout"; }, 1200); }
    };
  }
  head.querySelector(".close-x").onclick = () => {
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
    const state = states && states[s.id];
    if (state) parts.push({ connected: "Connectée", expired: "Connexion expirée", never: "Jamais connectée" }[state]);
    meta.textContent = parts.join(" · ") || "Session locale";
    if (state === "expired" || state === "never") meta.style.color = "var(--warn,#b45309)";
    info.appendChild(meta);
    if (state === "expired" || state === "never") {
      const re = document.createElement("button");
      re.type = "button"; re.className = "ss-switch-btn"; re.style.marginTop = "6px"; re.textContent = "Se reconnecter";
      re.title = "Ouvre la connexion UCA de cette session";
      re.onclick = async (e) => { e.stopPropagation(); re.disabled = true; re.textContent = "Ouverture…"; await UCA_SESSIONS.reconnect(s.id); setTimeout(() => location.reload(), 800); };
      info.appendChild(re);
    }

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
    if (!(await UCA_SESSIONS.askAccess())) { alert("Sans l'accès aux sites uca.fr, les connexions ne peuvent pas être séparées."); return; }
    const name = prompt("Nom de la session (ex: Thomas, Second compte) :", "Ami");
    if (!name || !name.trim()) return;
    try { await UCA_SESSIONS.createSession(name.trim()); } catch (err) { alert((err && err.message) || "Erreur lors de la création de la session."); return; }
    location.reload();
  };

  row.append(addBtn);
  const others = sessions.filter((s) => !s.isCurrent);
  if (others.length && window.UCA_COMMON_FREE) {
    const free = document.createElement("button");
    free.type = "button"; free.className = "ss-action-btn"; free.id = "ssCommonFree"; free.textContent = "🕓 Créneaux libres communs";
    free.onclick = (e) => { e.stopPropagation(); window.UCA_COMMON_FREE.open({ events: ag.personalEvents, sessions: others }); };
    row.append(free);
  }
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
  const n = UCA_ACTIVITY.unread(ag.activity, ag.activitySeenAt).length;
  btn.textContent = "🔔";
  if (n) { const c = document.createElement("span"); c.className = "filter-count"; c.textContent = n > 99 ? "99+" : String(n); btn.append(" ", c); }
  btn.setAttribute("aria-label", n ? `Activité, ${n} nouveau${n > 1 ? "x" : ""}` : "Activité");
}
/* Note citée par une entrée ancienne (sans « focus ») : retrouvée dans le relevé d'après son texte « libellé : valeur ». */
function gradeKeyFromText(text) {
  const label = String(text || "").slice(0, String(text || "").lastIndexOf(" : "));
  if (!label) return "";
  const cut = label.lastIndexOf(" — "), name = cut < 0 ? "" : label.slice(0, cut), subject = cut < 0 ? label : label.slice(cut + 3);
  for (const ue of (ag.releveNotes && ag.releveNotes.ue) || []) {
    if (!name && ue.label === subject) return "UE|" + ue.label;
    for (const m of ue.matieres || []) {
      if (m.label !== subject) continue;
      if (!name) return m.label + "|";
      const ev = (m.evals || []).find((x) => x.label.replace(/\s*\(sur[^)]*\)/i, "") === name);
      if (ev) return m.label + "|" + (ev.key || ev.label);
    }
  }
  return "";
}
/* Toucher une entrée de la cloche : droit sur la note, les absences ou le cours cité, désigné par une flèche. */
function openActivity(p, e) {
  p.classList.remove("open"); if ($("ucaSheetBackdrop")) $("ucaSheetBackdrop").hidden = true;
  const panel = (kind, run) => setTimeout(() => ag.withLock(kind, () => {
    if (!$(kind + "Panel").classList.contains("open")) openToolPanel(kind + "Panel", isMobileUI());
    setTimeout(run, 150);
  }), 0);
  if (e.kind === "grade") panel("notes", () => {
    if (e.id.startsWith("moodle|")) ag.focusNodes(".np-moodle-card");
    else ag.setFocusGrades([e.focus || gradeKeyFromText(e.text)]);
  });
  else if (e.kind === "absence") panel("absences", () => ag.focusAbsences());
  else {
    const key = e.id.split("|").slice(3).join("|");
    if (/^\d{4}-\d{2}-\d{2}_/.test(key)) setTimeout(() => ag.focusCourses([key]), 0);
    else if (e.day) { const [y, m, d] = e.day.split("-").map(Number); goToDate(new Date(y, m - 1, d)); }
  }
}
/* Notes verrouillées : la cloche signale la nouvelle note sans la montrer. */
function maskedActivity() {
  const V = window.UCA_VERROU;
  if (!V || !V.locked("notes")) return ag.activity;
  return (ag.activity || []).map((e) => (e && e.kind === "grade" ? Object.assign({}, e, { title: "Nouvelle note", text: "🔒 Notes verrouillées", focus: undefined }) : e));
}
document.addEventListener("uca-verrou-state", () => { const p = $("bellPanel"); if (p && p.classList.contains("open")) { p._actLog = null; buildBellPanel(p); } });
function buildBellPanel(p) {
  UCA_ACTIVITY.buildPanel(p, { log: maskedActivity(), seenAt: ag.activitySeenAt,
    onOpen: (e) => openActivity(p, (ag.activity || []).find((x) => x.id === e.id) || e),
    onChange: (shown, removed) => {
      const real = new Map((ag.activity || []).map((e) => [e.id, e]));
      const next = shown.map((e) => (real.has(e.id) ? Object.assign({}, real.get(e.id), { kept: e.kept }) : e));   // le texte réel n'est jamais remplacé
      ag.activity = next;
      chrome.storage.local.get("uca_activity_dismissed", (d) => {
        const gone = Array.from(new Set((Array.isArray(d.uca_activity_dismissed) ? d.uca_activity_dismissed : []).concat(removed))).slice(-500);
        chrome.storage.local.set({ uca_activity: next, uca_activity_dismissed: gone });
      });
      renderBellButton();
    } });
  // Lu : les pastilles « nouveau » restent affichées dans ce panneau, le compteur repart à zéro.
  if (UCA_ACTIVITY.unread(ag.activity, ag.activitySeenAt).length) chrome.storage.local.set({ uca_activity_seen: Date.now() });
}
function renderTasksButton() {
  const btn = $("tasksBtn"); if (!btn) return;
  const n = UCA_TASKS.openCount(ag.tasks);
  btn.innerHTML = D.icon("tasks") + '<span class="li-txt">Devoirs</span>' + (n ? ` <span class="filter-count">${n}</span>` : "");
  btn.setAttribute("aria-label", n ? `Devoirs et examens, ${n} à faire` : "Devoirs et examens");
}
function saveTasks(list) {
  ag.tasks = list; renderTasksButton();
  chrome.storage.local.set({ uca_tasks: list }, () => { if ($("tasksPanel") && $("tasksPanel").classList.contains("open")) TOOL_PANELS.tasksPanel.build($("tasksPanel")); });
}
/* Cours Moodle de la matière d'un devoir (d'après les notes Moodle déjà lues : cours et adresse du serveur). Rien n'est deviné : sans correspondance, pas de lien. */
function moodleLinkFor(task) {
  const code = String((task && task.subject) || "").trim().toLowerCase();
  if (!code || !ag.moodleStore || !ag.moodleStore.items) return "";
  const it = Object.values(ag.moodleStore.items).find((x) => x && x.courseId && /^[0-9]+$/.test(String(x.courseId)) && (String(x.matiere || "") + " " + String(x.course || "")).toLowerCase().includes(code));
  if (!it) return "";
  const host = /^https:\/\/moodle[0-9]{4}\.uca\.fr$/.test(String(it.host || "")) ? it.host : "";
  return host ? host + "/course/view.php?id=" + it.courseId : "";
}
const TOOL_PANELS = {
  tasksPanel: { wrap: "tasksWrap", build: (p) => UCA_TASKS.buildPanel(p, { events: ag.events, tasks: ag.tasks, save: saveTasks, openEvent: goToEvent, openTask: goToTask, linkFor: moodleLinkFor, releveNotes: ag.releveNotes, examPeriodActive: ag.examArrowsMode, onToggleExamPeriod: toggleExamPeriod,
    noteItems: ag.events.filter((ev) => ag.notes[eventKey(ev)]).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40).map((ev) => ({ ev, text: String(ag.notes[eventKey(ev)]) })) }) },
  bellPanel: { wrap: "bellWrap", build: (p) => buildBellPanel(p) },
  notesPanel: { wrap: "notesWrap", build: () => {} },
  absencesPanel: { wrap: "absencesWrap", build: () => {} },
  filterPanel: { wrap: "filterWrap", build: (p) => UCA_TOOLS.buildFilterPanel(p, ag.personalEvents, { classCount: ag.classEvents.length, classEvents: ag.classEvents, classGroups: ag.classGroups, classBusy: ag.classBusy, classProgress: ag.classProgress, classDiff: ag.classDiff, classError: ag.classError, onConnect: connectClass, onSync: syncClassQuick, onManual: setClassManual }) },
  exportPanel: { wrap: "exportWrap", build: (p) => UCA_TOOLS.buildExportPanel(p, { tasks: ag.tasks, shareImage: { day: () => ({ date: new Date(ag.refDate), events: ag.events.filter(UCA_TOOLS.passes) }), week: () => ({ days: Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(ag.refDate), i)), events: ag.events.filter(UCA_TOOLS.passes) }) }, allEvents: ag.events, weekDays: displayedDays, eventKey, reminderMinutes: ag.settings.reminderMinutes, reminderLeads: UCA_reminderLeads(ag.settings), onPhone: window.UCA_APP ? null : openPhoneModal, shareLink: window.UCA_APP ? null : () => UCA_TRANSFER.makeShareLink(), canShare: window.UCA_APP ? null : UCA_TRANSFER.canShare, sendLink: UCA_TRANSFER.shareLink }) },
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
    const notesEl = $("notesPanel");
    if (notesEl && notesEl.classList.contains("open")) panel.classList.remove("open");   // les notes sont à côté : elles restent
    else openToolPanel("notesPanel", isMobileUI());
  });
  box.appendChild(b); panel.insertBefore(box, panel.firstChild);
}
if ($("tasksPanel")) new MutationObserver(ensureTasksBack).observe($("tasksPanel"), { childList: true, attributes: true, attributeFilter: ["class"] });
/* ---- Devoirs / examens ET Notes ouverts ensemble (ordinateur) : jamais l'une sur l'autre. Les Notes gardent leur place et
   les devoirs se rangent à leur droite ; si la fenêtre est trop étroite, les Notes rétrécissent le temps de l'affichage (rien n'est
   mémorisé) et reprennent leur taille à la fermeture. */
const SIDE_GAP = 12, NOTES_MIN_W = 340;
function layoutTasksAndNotes() {
  const tasksEl = $("tasksPanel"), notesEl = $("notesPanel");
  if (!tasksEl || !notesEl) return;
  const both = tasksEl.classList.contains("open") && notesEl.classList.contains("open") && !tasksEl.classList.contains("as-sheet") && notesManaged(notesEl);
  if (!both) {
    if (tasksEl.dataset.besideNotes) {
      delete tasksEl.dataset.besideNotes;
      tasksEl.style.left = ""; tasksEl.style.right = "";
      if (notesEl.dataset.squeezed) { delete notesEl.dataset.squeezed; if (notesEl.classList.contains("open") && notesManaged(notesEl)) { applyNotesGeometry(notesEl); } }
    }
    return;
  }
  tasksEl.dataset.besideNotes = "1";
  let nr = notesEl.getBoundingClientRect();
  const room = window.innerWidth - 8 - tasksEl.offsetWidth - SIDE_GAP - nr.left;   // largeur laissée aux Notes
  if (nr.width > room && room >= NOTES_MIN_W) {
    ag.notesProgrammaticAt = performance.now(); notesEl.dataset.squeezed = "1";
    notesEl.style.setProperty("max-width", "none", "important"); notesEl.style.setProperty("width", Math.floor(room) + "px", "important");
    nr = notesEl.getBoundingClientRect();
  }
  const host = tasksEl.offsetParent ? tasksEl.offsetParent.getBoundingClientRect().left : 0;
  const targetLeft = Math.min(window.innerWidth - tasksEl.offsetWidth - 8, Math.round(nr.right + SIDE_GAP));
  tasksEl.style.right = "auto";
  tasksEl.style.left = Math.round(Math.max(8, targetLeft) - host) + "px";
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
  if (window.UCA_VERROU) { try { await window.UCA_VERROU.requireUnlock(["notes", "absences", "tasks"]); } catch (e) { return; } }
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
  else if (k === "t") { ag.refDate = todayDate(); render(); }
  else if (k === "f" && $("filterBtn")) { e.preventDefault(); $("filterBtn").click(); }
  else if (k === "m" && availableViews().includes("month")) switchView("month");
  else if (k === "s" && availableViews().includes("week")) switchView("week");
  else if (k === "j" && availableViews().includes("day")) switchView("day");
  else if (k === "l" && availableViews().includes("list")) switchView("list");
  else return;
  e.preventDefault();
});

  return { TOOL_PANELS, openToolPanel, renderFilterButton, renderBellButton, renderTasksButton, openPhoneModal, closePhoneModal, showSheetBackdrop };
};
})();
