/* Devoirs et examens : liste de tâches locale liée aux matières, avec compte à rebours. Les examens viennent
   tout seuls de l'emploi du temps (cours « Examen », DS, Partiel) ; les devoirs sont saisis à la main
   (chrome.storage.local.uca_tasks, jamais envoyé nulle part). Construit avec des nœuds DOM et textContent
   uniquement (aucun innerHTML sur du texte saisi). Commun aux 4 designs ; chargé après tools.js. */
(function (root) {
"use strict";

const KEY = "uca_tasks";
const MAX_TASKS = 200;
const DAY = 86400000;

function pad(n) { return String(n).padStart(2, "0"); }
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function dayStart(t) { const d = new Date(t === undefined ? Date.now() : t); d.setHours(0, 0, 0, 0); return d.getTime(); }
function parseDue(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
}
/* Lien d'un devoir (Moodle, dépôt, application…) : seulement http(s), jamais un autre schéma (javascript:, data:…). */
function safeUrl(u) {
  if (typeof u !== "string" || !u.trim() || u.length > 500) return "";
  try { const x = new URL(u.trim()); return x.protocol === "https:" || x.protocol === "http:" ? x.href : ""; } catch (e) { return ""; }
}
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

/* Garde seulement ce qui a la bonne forme (données venues d'un lien de partage ou d'un ancien état). */
function sanitize(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((t) => t && typeof t.title === "string" && t.title.trim()).slice(0, MAX_TASKS).map((t) => ({
    id: typeof t.id === "string" && t.id ? t.id.slice(0, 40) : newId(),
    title: t.title.trim().slice(0, 160),
    subject: typeof t.subject === "string" ? t.subject.slice(0, 60) : "",
    due: parseDue(t.due) !== null ? t.due : "",
    done: !!t.done,
    url: safeUrl(t.url),
    created: Number(t.created) || Date.now(),
  }));
}

/* « Demain », « Dans 3 jours », « En retard de 2 jours » ; level sert à la couleur. */
function dueInfo(dueMs, now) {
  if (dueMs === null) return { text: "Sans date", level: "none" };
  const days = Math.round((dueMs - dayStart(now)) / DAY);
  if (days < 0) return { text: `En retard de ${-days} jour${days < -1 ? "s" : ""}`, level: "late" };
  if (days === 0) return { text: "Aujourd'hui", level: "today" };
  if (days === 1) return { text: "Demain", level: "soon" };
  return { text: `Dans ${days} jours`, level: days <= 3 ? "soon" : "later" };
}

/* Examens à venir (ou du jour) tirés de l'emploi du temps. */
function examsFrom(events, now) {
  const t = now === undefined ? Date.now() : now;
  return (events || []).filter((e) => !e.cancelled && root.UCA_TOOLS.typeOf(e.title) === "Examen"
    && new Date(e.year, e.month, e.day, e.endH, e.endM).getTime() > t)
    .map((e) => ({ kind: "exam", title: e.title, subject: root.UCA_TOOLS.subjectOf(e.title), dueMs: new Date(e.year, e.month, e.day).getTime(),
      time: `${pad(e.startH)}h${pad(e.startM)}`, room: e.room || "", ev: e }))
    .sort((a, b) => a.dueMs - b.dueMs || a.time.localeCompare(b.time));
}

function sortTasks(list) {
  return list.slice().sort((a, b) => {
    const da = parseDue(a.due), db = parseDue(b.due);
    if (da === null && db === null) return a.created - b.created;
    if (da === null) return 1;
    if (db === null) return -1;
    return da - db;
  });
}
function openCount(list) { return (list || []).filter((t) => !t.done).length; }

const STYLE = `
.uca-tasks{padding:4px 0 8px;min-width:320px;}
.uca-tasks .tk-h{font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--text-dim);padding:10px 16px 6px;}
.uca-tasks .tk-form{display:flex;flex-wrap:wrap;gap:6px;padding:4px 16px 8px;}
.uca-tasks .tk-form input,.uca-tasks .tk-form select{height:36px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font:inherit;font-size:13.5px;padding:0 10px;min-width:0;}
.uca-tasks .tk-title{flex:1 1 100%;}
.uca-tasks .tk-subject{flex:1 1 120px;}
.uca-tasks .tk-date{flex:1 1 130px;}
.uca-tasks .tk-add{height:36px;padding:0 16px;border-radius:8px;border:none;background:var(--accent);color:var(--on-accent,#fff);font:inherit;font-weight:600;cursor:pointer;}
.uca-tasks ul{list-style:none;margin:0;padding:0;max-height:300px;overflow-y:auto;}
.uca-tasks li{display:flex;align-items:flex-start;gap:10px;padding:7px 16px;font-size:14px;}
.uca-tasks li:hover{background:var(--accent-light,rgba(127,127,127,.12));}
.uca-tasks .tk-main{flex:1;min-width:0;}
.uca-tasks .tk-name{font-weight:600;overflow-wrap:anywhere;}
.uca-tasks .tk-note{font-size:12.5px;line-height:1.4;color:var(--text-dim);margin:8px 16px 0;}
.uca-tasks .tk-meta{font-size:12.5px;color:var(--text-dim);margin-top:1px;}
.uca-tasks .tk-due.late{color:var(--danger,#b3261e);font-weight:700;}
.uca-tasks .tk-due.today,.uca-tasks .tk-due.soon{color:#b06000;font-weight:700;}
.uca-tasks .tk-tag{display:inline-block;font-size:11.5px;font-weight:700;padding:1px 7px;border-radius:9px;border:1px solid var(--border);margin-right:6px;}
.uca-tasks .tk-done .tk-name{text-decoration:line-through;color:var(--text-dim);font-weight:500;}
.uca-tasks li input[type=checkbox]{width:20px;height:20px;margin:2px 0 0;flex:none;accent-color:var(--accent);}
.uca-tasks .tk-linkbtn{margin-top:4px;border:1px solid var(--border);background:var(--surface);color:var(--accent);font:inherit;font-size:12.5px;font-weight:600;padding:3px 10px;border-radius:999px;cursor:pointer;}
.uca-tasks .tk-linkbtn:hover{border-color:var(--accent);}
.uca-tasks .tk-linkform{display:flex;gap:6px;margin-top:5px;}
.uca-tasks .tk-linkform input{flex:1;min-width:0;height:32px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font:inherit;font-size:13px;padding:0 8px;}
.uca-tasks .tk-linkform button{height:32px;border:none;border-radius:8px;background:var(--accent);color:var(--on-accent,#fff);font:inherit;font-size:13px;font-weight:600;padding:0 12px;cursor:pointer;}
.uca-tasks .tk-del{flex:none;width:32px;height:32px;border:none;background:none;color:var(--text-dim);font-size:18px;cursor:pointer;border-radius:8px;}
.uca-tasks .tk-del:hover{color:var(--danger,#b3261e);}
.uca-tasks li.tk-click{cursor:pointer;}
.uca-tasks .tk-go:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:4px;}
.uca-tasks .tk-go{flex:none;align-self:center;color:var(--accent);font-size:18px;font-weight:700;}
.uca-tasks .tk-empty{font-size:13px;color:var(--text-dim);padding:6px 16px 10px;}
.uca-tasks .tk-foot{display:flex;justify-content:flex-end;padding:4px 16px 0;}
.uca-tasks .tk-clear{border:none;background:none;color:var(--accent);font:inherit;font-size:13px;font-weight:600;cursor:pointer;height:32px;}
`;
function ensureStyle() {
  if (document.getElementById("ucaTasksStyle")) return;
  const s = document.createElement("style"); s.id = "ucaTasksStyle"; s.textContent = STYLE; document.head.appendChild(s);
}

/* Toute la ligne est cliquable à la souris ou au doigt ; au clavier et pour les lecteurs d'écran, c'est le vrai bouton « › » de la ligne
   (la ligne reste un simple élément de liste). */
function makeClickable(li, fn, label) {
  li.classList.add("tk-click"); li.title = label;
  const go = el("button", "tk-go", "›"); go.type = "button"; go.setAttribute("aria-label", label + " : " + ((li.querySelector(".tk-name") || {}).textContent || ""));
  go.style.cssText = "border:none;background:none;cursor:pointer;padding:0 4px;";
  li.appendChild(go);
  li.addEventListener("click", fn);
}

/* Construit le panneau. ctx : { events, tasks, save(list) } ; save() enregistre et déclenche le rendu. */
function buildPanel(panel, ctx) {
  ensureStyle();
  panel.textContent = "";
  panel.classList.add("uca-tasks");
  const tasks = sortTasks(ctx.tasks || []);
  const subjects = [...new Set((ctx.events || []).map((e) => root.UCA_TOOLS.subjectOf(e.title)))].sort((a, b) => a.localeCompare(b, "fr"));

  if (root.UCA_EXTRAS) {
    const book = el("button", "tk-book", "📓 Mon cahier de cours"); book.type = "button"; book.id = "tkNotebook";
    book.style.cssText = "font:inherit;font-weight:700;display:block;margin:10px 16px 2px;padding:8px 14px;border-radius:8px;border:1px solid var(--border,#bbb);background:transparent;color:inherit;cursor:pointer;";
    book.addEventListener("click", () => root.UCA_EXTRAS.openNotebook());
    panel.appendChild(book);
  }
  panel.appendChild(el("div", "tk-h", "Nouveau devoir"));
  const form = el("form", "tk-form");
  const title = el("input", "tk-title"); title.type = "text"; title.maxLength = 160; title.placeholder = "Ex. : rendre le TP 3"; title.setAttribute("aria-label", "Intitulé du devoir");
  const subj = el("select", "tk-subject"); subj.setAttribute("aria-label", "Matière");
  subj.appendChild(Object.assign(el("option", "", "Sans matière"), { value: "" }));
  subjects.forEach((s) => subj.appendChild(Object.assign(el("option", "", s), { value: s })));
  const date = el("input", "tk-date"); date.type = "date"; date.setAttribute("aria-label", "Date de rendu");
  const link = el("input", "tk-title"); link.type = "url"; link.maxLength = 500; link.placeholder = "Lien du devoir (Moodle, dépôt…) : facultatif"; link.setAttribute("aria-label", "Lien du devoir (facultatif)");
  const add = el("button", "tk-add", "Ajouter"); add.type = "submit";
  form.append(title, subj, date, link, add);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const t = title.value.trim();
    if (!t) { title.focus(); return; }
    ctx.save(sanitize(tasks.concat({ id: newId(), title: t, subject: subj.value, due: date.value, url: link.value, done: false, created: Date.now() })));
  });
  panel.appendChild(form);
  panel.appendChild(el("p", "tk-note", "Les devoirs à rendre et les quiz de Moodle s'ajoutent tout seuls quand tes notes Moodle sont lues. Ceux que tu écris restent sur cet appareil."));

  const dateLabel = (ms) => new Date(ms).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  const now = Date.now();
  const exams = examsFrom(ctx.events, now);
  const open = tasks.filter((t) => !t.done), done = tasks.filter((t) => t.done);
  const items = open.map((t) => ({ kind: "task", t, dueMs: parseDue(t.due) })).concat(exams.map((x) => ({ kind: "exam", x, dueMs: x.dueMs })))
    .sort((a, b) => (a.dueMs === null) - (b.dueMs === null) || (a.dueMs || 0) - (b.dueMs || 0));

  panel.appendChild(el("div", "tk-h", "À faire et examens"));
  if (exams.length && ctx.onToggleExamPeriod) {
    const ep = el("button", "tk-linkbtn", ctx.examPeriodActive ? "🎯 Masquer les flèches d'examens" : "🎯 Période d'examens");
    ep.type = "button"; ep.id = "tkExamPeriodBtn";
    ep.style.marginBottom = "8px";
    ep.addEventListener("click", (e) => { e.stopPropagation(); ctx.onToggleExamPeriod(); });
    panel.appendChild(ep);
  }
  if (exams.length && root.UCA_REVISION && root.UCA_EXTRAS) {
    const rv = el("button", "tk-linkbtn", "📆 Planning de révision"); rv.type = "button"; rv.id = "tkRevisionBtn";
    rv.style.cssText = "margin:0 0 8px 6px";
    rv.addEventListener("click", (e) => { e.stopPropagation(); root.UCA_REVISION.open({ events: ctx.events, tasks, save: ctx.save }); });
    panel.appendChild(rv);
  }
  const ul = el("ul"); ul.setAttribute("aria-label", "Devoirs et examens à venir");
  items.forEach((it) => {
    const li = el("li");
    const info = dueInfo(it.dueMs, now);
    const main = el("div", "tk-main");
    if (it.kind === "exam") {
      li.appendChild(el("span", "tk-tag", "Examen"));
      main.appendChild(el("div", "tk-name", it.x.title));
      const meta = el("div", "tk-meta");
      const coeff = root.UCA_GRADES && root.UCA_GRADES.examCoeff && ctx.releveNotes ? root.UCA_GRADES.examCoeff(it.x.title, ctx.releveNotes) : null;
      const coeffStr = coeff != null ? ` · coeff ${String(coeff).replace(".", ",")}` : "";
      meta.append(el("span", "tk-due " + info.level, info.text), document.createTextNode(` · ${dateLabel(it.dueMs)} · ${it.x.time}${it.x.room ? " · " + it.x.room : ""}${coeffStr}`));
      main.appendChild(meta);
      li.appendChild(main);
      makeClickable(li, () => ctx.openEvent && ctx.openEvent(it.x.ev), "Voir ce cours dans l'agenda");
    } else {
      const cb = el("input"); cb.type = "checkbox"; cb.setAttribute("aria-label", "Terminé : " + it.t.title);
      cb.addEventListener("change", () => ctx.save(tasks.map((x) => (x.id === it.t.id ? Object.assign({}, x, { done: true }) : x))));
      li.dataset.taskId = String(it.t.id);
      li.appendChild(cb);
      main.appendChild(el("div", "tk-name", it.t.title));
      const meta = el("div", "tk-meta");
      if (it.t.subject) meta.appendChild(el("span", "tk-tag", it.t.subject));
      meta.appendChild(el("span", "tk-due " + info.level, info.text));
      if (it.dueMs !== null) meta.appendChild(document.createTextNode(" · " + dateLabel(it.dueMs)));
      main.appendChild(meta);
      // « Voir le lien » : où se trouve le devoir (cours Moodle, dépôt, application). Lien saisi, sinon le cours Moodle de la matière s'il est connu.
      const known = it.t.url || (ctx.linkFor ? safeUrl(ctx.linkFor(it.t)) : "");
      if (known) {
        const open = el("button", "tk-linkbtn", it.t.url ? "🔗 Voir le lien" : "🔗 Voir sur Moodle"); open.type = "button";
        open.title = known; open.setAttribute("aria-label", "Voir le lien du devoir : " + it.t.title);
        open.addEventListener("click", (e) => { e.stopPropagation(); window.open(known, "_blank", "noopener"); });
        main.appendChild(open);
      }
      const addLink = el("button", "tk-linkbtn", it.t.url ? "✏️ Changer le lien" : "＋ Ajouter un lien"); addLink.type = "button";
      addLink.style.marginLeft = known ? "6px" : "0";
      addLink.addEventListener("click", (e) => {
        e.stopPropagation();
        if (main.querySelector(".tk-linkform")) return;
        const f = el("form", "tk-linkform"), inp = el("input"); inp.type = "url"; inp.maxLength = 500; inp.placeholder = "https://…"; inp.value = it.t.url || ""; inp.setAttribute("aria-label", "Lien du devoir");
        const ok = el("button", "", "Enregistrer"); ok.type = "submit";
        f.append(inp, ok);
        f.addEventListener("click", (ev) => ev.stopPropagation());
        f.addEventListener("submit", (ev) => { ev.preventDefault(); ctx.save(tasks.map((x) => (x.id === it.t.id ? Object.assign({}, x, { url: safeUrl(inp.value) }) : x))); });
        main.appendChild(f); inp.focus();
      });
      main.appendChild(addLink);
      li.appendChild(main);
      if (it.dueMs !== null) makeClickable(li, (e) => { if (!e.target.closest("input,button,form")) ctx.openTask && ctx.openTask(it.t); }, "Voir ce jour dans l'agenda");
      const del = el("button", "tk-del", "×"); del.type = "button"; del.setAttribute("aria-label", "Supprimer : " + it.t.title); del.title = "Supprimer";
      del.addEventListener("click", () => ctx.save(tasks.filter((x) => x.id !== it.t.id)));
      li.appendChild(del);
    }
    ul.appendChild(li);
  });
  if (items.length) panel.appendChild(ul);
  else panel.appendChild(el("div", "tk-empty", "Rien à faire pour le moment. Ajoute un devoir ci-dessus ; les examens de ton emploi du temps apparaissent ici tout seuls."));

  // Les notes écrites sur les cours : un clic ouvre le cours dans l'agenda.
  const noteItems = Array.isArray(ctx.noteItems) ? ctx.noteItems : [];
  if (noteItems.length) {
    panel.appendChild(el("div", "tk-h", "Mes notes de cours"));
    const nl = el("ul"); nl.setAttribute("aria-label", "Notes écrites sur des cours");
    noteItems.forEach(({ ev, text }) => {
      const li = el("li"); li.appendChild(el("span", "tk-tag", "Note"));
      const main = el("div", "tk-main"); main.appendChild(el("div", "tk-name", ev.title));
      const d = new Date(ev.year, ev.month, ev.day).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
      main.appendChild(el("div", "tk-meta", `${d} ${pad(ev.startH)}h${pad(ev.startM)} · ${text.length > 70 ? text.slice(0, 69) + "…" : text}`));
      li.appendChild(main);
      makeClickable(li, () => ctx.openEvent && ctx.openEvent(ev), "Voir ce cours dans l'agenda");
      nl.appendChild(li);
    });
    panel.appendChild(nl);
  }

  if (done.length) {
    panel.appendChild(el("div", "tk-h", `Terminés (${done.length})`));
    const dl = el("ul"); dl.setAttribute("aria-label", "Devoirs terminés");
    done.forEach((t) => {
      const li = el("li", "tk-done");
      const cb = el("input"); cb.type = "checkbox"; cb.checked = true; cb.setAttribute("aria-label", "Terminé : " + t.title + " (décocher pour le remettre à faire)");
      cb.addEventListener("change", () => ctx.save(tasks.map((x) => (x.id === t.id ? Object.assign({}, x, { done: false }) : x))));
      const main = el("div", "tk-main"); main.appendChild(el("div", "tk-name", t.title));
      li.append(cb, main);
      dl.appendChild(li);
    });
    panel.appendChild(dl);
    const foot = el("div", "tk-foot");
    const clear = el("button", "tk-clear", "Effacer les terminés"); clear.type = "button";
    clear.addEventListener("click", () => ctx.save(tasks.filter((t) => !t.done)));
    foot.appendChild(clear); panel.appendChild(foot);
  }
}

root.UCA_TASKS = { KEY, safeUrl, sanitize, dueInfo, examsFrom, sortTasks, openCount, parseDue, buildPanel };
})(self);
