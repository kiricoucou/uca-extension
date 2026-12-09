/* Filtres et export .ics, communs à tous les designs. Chargé après shared.js, avant agenda.js.
   Expose UCA_TOOLS : état des filtres, test d'un cours, construction des panneaux, export. */
(function () {
"use strict";

const TYPES = ["CM", "TD", "TP", "Examen", "Autre"];
let filters = { q: "", types: [], hidden: [], classe: false, cTypes: [], cGroups: [] };   // classe : vue « toute la classe » (filtre personnel décoché)
let onChange = () => {};

function pad(n) { return String(n).padStart(2, "0"); }
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

function typeOf(title) {
  const m = title.match(/\b(CM|TDA?|TPA?|Examen|DS|Partiel)\b/i);
  if (!m) return "Autre";
  const t = m[1].toUpperCase();
  return t.startsWith("TD") ? "TD" : t.startsWith("TP") ? "TP" : t === "CM" ? "CM" : "Examen";
}
function subjectOf(title) {
  const code = title.match(/^(SAE|R)\s?\d+(?:\.\d+)*/i);
  if (code) return code[0].replace(/\s/g, "").toUpperCase();
  return title.replace(/\b(CM|TDA?|TPA?|Examen)\b/gi, "").replace(/[:\-–]\s*$/, "").replace(/\s+/g, " ").trim() || title;
}
/* Réglages à la main de l'emploi du temps de la classe : utiles si la récupération automatique échoue, sans se connecter à ADE.
   - Numéro de projet ADE : celui de l'année universitaire (2026-2027 = 4).
   - Lien iCalendar : à copier depuis ADE (« Exporter » > « Générer URL ») ou depuis le planning d'un camarade. */
function manualClassSection(opts) {
  const box = el("details", "fp-manual");
  box.appendChild(el("summary", "", "Renseigner à la main (sans connexion à ADE)"));
  const field = (label, hint, input) => { const w = el("label", "fp-manual-field"); w.append(el("b", "", label), input, el("small", "", hint)); return w; };
  const project = el("input"); project.type = "number"; project.min = "1"; project.max = "999"; project.id = "adeProject"; project.value = "4";
  chrome.storage.local.get("uca_ade_project").then((d) => { if (d && Number.isInteger(d.uca_ade_project)) project.value = String(d.uca_ade_project); }).catch(() => {});
  const link = el("input"); link.type = "url"; link.id = "adeLink"; link.placeholder = "https://edt.uca.fr/jsp/custom/modules/plannings/anonymous_cal.jsp?resources=…"; link.autocomplete = "off"; link.spellcheck = false;
  const msg = el("div", "fp-empty"); msg.setAttribute("role", "status");
  const apply = el("button", "fp-reset", "Appliquer"); apply.type = "button"; apply.id = "adeApply";
  apply.addEventListener("click", () => {
    const res = opts.onManual ? opts.onManual({ project: Number(project.value), link: link.value.trim() }) : { ok: false, error: "Indisponible" };
    msg.textContent = res.ok ? res.message : res.error;
  });
  box.append(
    field("Numéro de projet ADE", "L'année en cours : 2026-2027 = 4. À changer à la rentrée suivante.", project),
    field("Lien iCalendar de la classe (facultatif)", "Seul un lien edt.uca.fr d'ADE est accepté ; il ne contient aucun mot de passe.", link),
    apply, msg);
  return box;
}

/* Ce qui a changé à la dernière synchronisation de la classe : TOUS les changements sont listés (rien n'est omis), par groupe. */
const CLASS_GROUPS = [
  { id: "added", label: "Cours nouveaux", test: (c) => c.type === "added" },
  { id: "moved", label: "Cours déplacés", test: (c) => c.type === "moved" },
  { id: "cancelled", label: "Cours supprimés", test: (c) => c.type === "cancelled" },
  { id: "changed", label: "Cours modifiés (salle, enseignant, horaire…)", test: (c) => !["added", "moved", "cancelled"].includes(c.type) },
];
function whenText(ms) { const d = new Date(ms); return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) + " à " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
function evText(e) {
  const day = new Date(e.year, e.month, e.day).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  return day + " " + pad(e.startH) + ":" + pad(e.startM) + "–" + pad(e.endH) + ":" + pad(e.endM) + (e.room ? " · salle " + e.room : "") + (e.teacher ? " · " + e.teacher : "");
}
function classChangesNode(rec) {
  const box = el("div", "fp-changes"); box.id = "classChanges"; box.setAttribute("aria-live", "polite");
  if (!rec || !Array.isArray(rec.changes)) { box.appendChild(el("div", "fp-changes-none", "Pas encore de comparaison : la prochaine synchronisation indiquera ce qui a changé.")); return box; }
  if (rec.first) { box.appendChild(el("div", "fp-changes-none", "Première synchronisation (" + whenText(rec.at) + ") : " + rec.total + " cours chargés. Les changements seront listés dès la prochaine.")); return box; }
  if (!rec.changes.length) { box.appendChild(el("div", "fp-changes-none ok", "Rien n'a changé depuis la synchronisation précédente. Vérifié le " + whenText(rec.at) + " : " + rec.total + " cours.")); return box; }
  box.appendChild(el("div", "fp-changes-head", rec.changes.length + " changement" + (rec.changes.length > 1 ? "s" : "") + " détecté" + (rec.changes.length > 1 ? "s" : "") + " le " + whenText(rec.at)));
  CLASS_GROUPS.forEach((g) => {
    const list = rec.changes.filter(g.test); if (!list.length) return;
    const sec = el("div", "fp-ch-sec fp-ch-" + g.id); sec.appendChild(el("div", "fp-ch-title", g.label + " (" + list.length + ")"));
    list.forEach((c) => {
      const it = el("div", "fp-ch-item");
      it.appendChild(el("div", "fp-ch-name", c.ev.title + (c.ev.group ? " · " + c.ev.group : "")));
      if (c.type === "added" || c.type === "cancelled") it.appendChild(el("div", "fp-ch-line", evText(c.ev)));
      else { it.appendChild(el("div", "fp-ch-line", "Maintenant : " + evText(c.ev))); (c.details || []).forEach((d) => it.appendChild(el("div", "fp-ch-det", d))); }
      sec.appendChild(it);
    });
    box.appendChild(sec);
  });
  return box;
}

/* Barre de progression de la récupération de la classe : 0 à 100 %, avec l'étape en cours. */
function progressNode(pr) {
  const pct = Math.max(0, Math.min(100, Math.round((pr && pr.pct) || 0)));
  const box = el("div", "fp-progress"); box.id = "classProgress";
  box.appendChild(el("div", "fp-progress-label", (pr && pr.label) || "Récupération en cours…"));
  const track = el("div", "fp-progress-track"); track.setAttribute("role", "progressbar"); track.setAttribute("aria-valuemin", "0"); track.setAttribute("aria-valuemax", "100"); track.setAttribute("aria-valuenow", String(pct)); track.setAttribute("aria-label", "Progression de la récupération de la classe");
  const fill = el("div", "fp-progress-fill"); fill.style.width = pct + "%"; track.appendChild(fill);
  box.append(track, el("div", "fp-progress-num", pct + " %"), el("div", "fp-progress-hint", "Durée habituelle : 10 à 30 secondes. Ne touche pas à la fenêtre ADE."));
  return box;
}

function activeCount() { return (filters.classe ? 1 : 0) + (filters.q ? 1 : 0) + (filters.types.length ? 1 : 0) + (filters.hidden.length ? 1 : 0) + (filters.classe && (filters.cTypes.length || filters.cGroups.length) ? 1 : 0); }
/* Type d'un cours de la classe : d'abord le groupe (« 1ATP3 » = TP, « 1ATDB » = TD), puis le titre ; un groupe de promotion seul
   (« 1A ») ou le mot « cours » = CM. */
function classTypeOf(ev) {
  const g = String(ev.group || ""), t = String(ev.title || "");
  if (/TP/i.test(g)) return "TP";
  if (/TD/i.test(g)) return "TD";
  if (/\bTP[A-Z0-9]*\b/i.test(t)) return "TP";
  if (/\bTD[A-Z0-9]*\b/i.test(t)) return "TD";
  if (/\b(CM|cours)\b/i.test(t)) return "CM";
  if (/\b(examen|DS|partiel)\b/i.test(t)) return "Examen";
  return g ? "CM" : "Autre";
}
function passes(ev) {
  // Vue classe : tout est affiché par défaut ; les choix multiples (type, groupe) et la recherche restreignent. Les filtres personnels ne s'appliquent pas.
  if (filters.classe) {
    if (filters.cTypes.length && !filters.cTypes.includes(classTypeOf(ev))) return false;
    if (filters.cGroups.length && !filters.cGroups.includes(String(ev.group || ""))) return false;
  }
  if (!filters.classe && filters.types.length && !filters.types.includes(typeOf(ev.title))) return false;
  if (!filters.classe && filters.hidden.includes(subjectOf(ev.title))) return false;
  if (filters.q) {
    const hay = `${ev.title} ${ev.teacher || ""} ${ev.room || ""}`.toLowerCase();
    if (!filters.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}
function save() { chrome.storage.local.set({ uca_filters: filters }); onChange(); }


function injectFilterStyle() {
  if (document.getElementById("ucaFilterStyle")) return;
  const st = document.createElement("style"); st.id = "ucaFilterStyle";
  st.textContent = `.fp-item{min-height:46px;display:flex;align-items:center;gap:12px;padding:8px 10px;border-radius:10px;cursor:pointer}
.fp-item input[type=checkbox]{width:24px;height:24px;flex:0 0 24px;margin:0;accent-color:var(--accent,#00bfa5)}
.fp-scope{display:flex;flex-direction:column;gap:6px;margin-bottom:8px}
.fp-scope-row{border:1.5px solid var(--border,rgba(128,128,128,.35))}
.fp-scope-row.on{border-color:var(--accent,#00bfa5);background:var(--accent-tint,rgba(0,191,165,.12))}
.fp-scope-txt{display:flex;flex-direction:column;gap:2px;min-width:0}
.fp-class-btn{display:block;width:100%;margin-top:6px}.fp-changes{margin:10px 0;font-size:13px}.fp-changes-head{font-weight:800;margin-bottom:6px}.fp-changes-none{padding:8px 10px;border-radius:8px;border:1px dashed var(--border,rgba(128,128,128,.4));opacity:.85}.fp-changes-none.ok{border-style:solid;border-color:#188038;color:#188038;opacity:1;font-weight:600}.fp-ch-sec{margin:8px 0}.fp-ch-title{font-weight:800;padding:3px 8px;border-radius:6px;background:rgba(128,128,128,.15)}.fp-ch-added .fp-ch-title{background:rgba(24,128,56,.2)}.fp-ch-cancelled .fp-ch-title{background:rgba(217,48,37,.2)}.fp-ch-moved .fp-ch-title{background:rgba(242,153,0,.25)}.fp-ch-item{padding:6px 8px;border-bottom:1px solid var(--border,rgba(128,128,128,.25))}.fp-ch-name{font-weight:700}.fp-ch-line{opacity:.9}.fp-ch-det{opacity:.85;padding-left:10px;border-left:3px solid var(--accent,#00bfa5);margin-top:2px}
.fp-progress{margin:8px 0;padding:10px 12px;border-radius:10px;border:1px solid var(--border,rgba(128,128,128,.35))}.fp-progress-label{font-size:13px;font-weight:700;margin-bottom:6px}.fp-progress-track{height:12px;border-radius:999px;background:rgba(128,128,128,.25);overflow:hidden}.fp-progress-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#1a73e8,#26a69a);transition:width .35s ease}.fp-progress-num{margin-top:4px;font-size:18px;font-weight:800}.fp-progress-hint{font-size:11.5px;opacity:.7}
.fp-manual{margin-top:8px;font-size:13px}.fp-manual summary{cursor:pointer;font-weight:700;padding:6px 2px}.fp-manual-field{display:flex;flex-direction:column;gap:3px;margin:8px 0}.fp-manual-field input{padding:8px 10px;border-radius:8px;border:1px solid var(--border,rgba(128,128,128,.4));background:transparent;color:inherit;font:inherit}.fp-manual-field small{opacity:.7}
.fp-scope-txt small{opacity:.75;font-size:12px;line-height:1.25}
.fp-chip{min-height:40px;padding:0 16px}
.fp-empty.fp-class-missing{color:#fff!important;background:#c62828;border-radius:10px;padding:10px 12px;margin:8px 0;text-align:center;font-weight:700;opacity:1!important}`;
  document.head.appendChild(st);
}

/* ============================= Panneau Filtres ============================= */
function buildFilterPanel(panel, allEvents, opts) {
  opts = opts || {};
  panel.innerHTML = "";
  // Emploi du temps personnel (Odin, avec ton groupe) ou de toute la classe (ADE, tous les groupes).
  injectFilterStyle();
  const scope = el("div", "fp-scope");
  const choice = (id, checked, title, sub, setClasse) => {
    const row = el("label", "fp-item fp-scope-row" + (checked ? " on" : ""));
    const cb = el("input"); cb.type = "checkbox"; cb.id = id; cb.checked = checked;
    cb.addEventListener("change", () => { filters.classe = setClasse ? cb.checked : !cb.checked; save(); buildFilterPanel(panel, allEvents, opts); });
    const txt = el("span", "fp-scope-txt"); txt.append(el("b", "", title), el("small", "", sub));
    row.append(cb, txt);
    return row;
  };
  scope.appendChild(choice("scopePersonal", !filters.classe, "Emploi du temps personnel", "Le tien, d'Odin, avec les filtres de ton groupe (par défaut).", false));
  scope.appendChild(choice("scopeClass", !!filters.classe, "Emploi du temps de la classe", "Tous les groupes de ta formation, via ADE.", true));
  if (filters.classe && !opts.classCount) {
    const hint = el("div", "fp-empty" + (opts.classBusy ? "" : " fp-class-missing"), opts.classBusy ? "Connexion à l'emploi du temps de la classe…" : "Emploi du temps de la classe non chargé" + (opts.classError ? " : " + opts.classError : "."));
    if (!opts.classBusy) hint.setAttribute("role", "alert");
    const go = el("button", "fp-reset", "Récupérer l'emploi du temps de la classe"); go.type = "button"; go.id = "classConnect"; go.disabled = !!opts.classBusy;
    go.addEventListener("click", () => opts.onConnect && opts.onConnect());
    scope.append(hint, go);
  } else if (filters.classe && opts.classGroups && opts.classGroups.length) {
    scope.appendChild(el("div", "fp-empty", "Tes groupes (trouvés via Odin) : " + opts.classGroups.join(", ")));
  }
  if (filters.classe && opts.classCount) {
    // Deux boutons l'un sous l'autre : « Synchroniser » (lien ICS déjà gardé, sans connexion ; compare et montre les changements)
    // puis « Forcer la resynchronisation via ADE » (connexion ADE, nouveau lien).
    const sync = el("button", "fp-reset fp-class-btn", "Synchroniser"); sync.type = "button"; sync.id = "classSync"; sync.disabled = !!opts.classBusy;
    sync.title = "Demande directement le lien ICS déjà enregistré, sans connexion à ADE, et affiche ce qui a changé.";
    sync.addEventListener("click", () => opts.onSync && opts.onSync());
    const force = el("button", "fp-reset fp-class-btn", "Forcer la resynchronisation via ADE"); force.type = "button"; force.id = "classForce"; force.disabled = !!opts.classBusy;
    force.title = "Ouvre ADE (connexion si besoin), récupère un nouveau lien ICS et le remplace, puis importe.";
    force.addEventListener("click", () => opts.onConnect && opts.onConnect());
    scope.append(sync, force);
  }
  if (filters.classe && opts.classBusy) scope.appendChild(progressNode(opts.classProgress));
  if (filters.classe && opts.classCount) scope.appendChild(classChangesNode(opts.classDiff));
  if (filters.classe) scope.appendChild(manualClassSection(opts));
  panel.appendChild(scope);
  if (filters.classe) {                 // vue classe : choix multiples par type et par groupe (rien de coché = tout est affiché)
    const search0 = el("input", "fp-search"); search0.type = "search"; search0.placeholder = "Rechercher une matière, un prof, une salle…"; search0.value = filters.q;
    search0.addEventListener("input", () => { filters.q = search0.value.trim(); save(); });
    panel.appendChild(search0);
    const cls = opts.classEvents || [];
    if (cls.length) {
      const chipRow = (title, values, key, label) => {
        panel.appendChild(el("div", "fp-h", title));
        const row = el("div", "fp-chips");
        values.forEach((v) => {
          const c = el("button", "fp-chip" + (filters[key].includes(v) ? " on" : ""), label ? label(v) : v); c.type = "button"; c.dataset.value = v;
          c.addEventListener("click", () => { filters[key] = filters[key].includes(v) ? filters[key].filter((x) => x !== v) : filters[key].concat(v); c.classList.toggle("on"); save(); });
          row.appendChild(c);
        });
        panel.appendChild(row);
      };
      const typesPresent = TYPES.filter((t) => cls.some((e) => classTypeOf(e) === t));
      const groups = [...new Set(cls.map((e) => String(e.group || "")).filter(Boolean))]
        .sort((a, b) => (/TP/i.test(a) - /TP/i.test(b)) || (/TD/i.test(a) - /TD/i.test(b)) || a.localeCompare(b, "fr", { numeric: true }));
      chipRow("Type de cours", typesPresent, "cTypes");
      if (groups.length) chipRow("Groupes (TD, TP…)", groups, "cGroups");
      panel.appendChild(el("div", "fp-empty", "Rien de coché = tout est affiché. Coche plusieurs choix pour les combiner."));
      const foot0 = el("div", "fp-foot");
      const reset0 = el("button", "fp-reset", "Tout afficher"); reset0.type = "button"; reset0.id = "classFilterReset";
      reset0.addEventListener("click", () => { filters.cTypes = []; filters.cGroups = []; filters.q = ""; save(); buildFilterPanel(panel, allEvents, opts); });
      foot0.appendChild(reset0); panel.appendChild(foot0);
    }
    return;
  }
  const search = el("input", "fp-search"); search.type = "search"; search.placeholder = "Rechercher une matière, un prof, une salle…";
  search.value = filters.q;
  search.addEventListener("input", () => { filters.q = search.value.trim(); save(); });
  panel.appendChild(search);
  panel.appendChild(el("div", "fp-h", "Type de cours"));
  const chips = el("div", "fp-chips");
  TYPES.forEach((t) => {
    const c = el("button", "fp-chip" + (filters.types.includes(t) ? " on" : ""), t); c.type = "button";
    c.addEventListener("click", () => {
      filters.types = filters.types.includes(t) ? filters.types.filter((x) => x !== t) : filters.types.concat(t);
      c.classList.toggle("on"); save();
    });
    chips.appendChild(c);
  });
  panel.appendChild(chips);
  panel.appendChild(el("div", "fp-h", "Matières affichées"));
  const list = el("div", "fp-list");
  const subjects = [...new Set(allEvents.map((e) => subjectOf(e.title)))].sort((a, b) => a.localeCompare(b, "fr"));
  subjects.forEach((sub) => {
    const row = el("label", "fp-item");
    const cb = el("input"); cb.type = "checkbox"; cb.checked = !filters.hidden.includes(sub);
    cb.addEventListener("change", () => {
      filters.hidden = cb.checked ? filters.hidden.filter((x) => x !== sub) : filters.hidden.concat(sub);
      save();
    });
    row.append(cb, el("span", "", sub));
    list.appendChild(row);
  });
  if (!subjects.length) list.appendChild(el("div", "fp-empty", "Synchronise pour voir tes matières."));
  panel.appendChild(list);
  const foot = el("div", "fp-foot");
  const reset = el("button", "fp-reset", "Tout afficher"); reset.type = "button";
  reset.addEventListener("click", () => { filters = { q: "", types: [], hidden: [], classe: false, cTypes: [], cGroups: [] }; save(); buildFilterPanel(panel, allEvents, opts); });
  foot.appendChild(reset);
  panel.appendChild(foot);
}

/* ============================= Export .ics ============================= */
const VTIMEZONE = [
  "BEGIN:VTIMEZONE", "TZID:Europe/Paris",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE",
];
function icsEscape(s) { return String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
function fold(line) {
  const out = []; let cur = line;
  while (cur.length > 73) { out.push(cur.slice(0, 73)); cur = " " + cur.slice(73); }
  out.push(cur);
  return out.join("\r\n");
}
function localStamp(ev, h, m) { return `${ev.year}${pad(ev.month + 1)}${pad(ev.day)}T${pad(h)}${pad(m)}00`; }
function hash(str) { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0; return h.toString(36); }

function buildIcs(evs, { alarmMinutes, eventKey, tasks }) {
  const alarmList = (Array.isArray(alarmMinutes) ? alarmMinutes : [alarmMinutes]).filter((m) => m > 0);   // un ou plusieurs rappels par cours
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//EDT UCA (non officiel)//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Emploi du temps UCA", "X-WR-TIMEZONE:Europe/Paris", ...VTIMEZONE];
  evs.forEach((ev) => {
    lines.push("BEGIN:VEVENT", `UID:${hash(eventKey(ev))}-${ev.date}@edt-uca`, `DTSTAMP:${stamp}`,
      `DTSTART;TZID=Europe/Paris:${localStamp(ev, ev.startH, ev.startM)}`, `DTEND;TZID=Europe/Paris:${localStamp(ev, ev.endH, ev.endM)}`,
      `SUMMARY:${icsEscape(ev.title)}`);
    if (ev.room) lines.push(`LOCATION:${icsEscape(ev.room)}`);
    if (ev.teacher) lines.push(`DESCRIPTION:${icsEscape("Enseignant : " + ev.teacher)}`);
    alarmList.forEach((m) => lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(ev.title)}`, `TRIGGER:-PT${m}M`, "END:VALARM"));
    lines.push("END:VEVENT");
  });
  // Devoirs à rendre : événements « journée entière » avec rappel la veille à 18 h (6 h avant minuit).
  (tasks || []).forEach((t) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.due || "");
    if (!m) return;
    const next = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1);
    const nextStamp = `${next.getFullYear()}${pad(next.getMonth() + 1)}${pad(next.getDate())}`;
    lines.push("BEGIN:VEVENT", `UID:${hash("task|" + t.id)}-${t.due}@edt-uca`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${m[1]}${m[2]}${m[3]}`, `DTEND;VALUE=DATE:${nextStamp}`, `SUMMARY:${icsEscape("Devoir : " + t.title)}`);
    if (t.subject) lines.push(`DESCRIPTION:${icsEscape("Matière : " + t.subject)}`);
    if (alarmList.length) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape("Devoir : " + t.title)}`, "TRIGGER:-PT6H", "END:VALARM");
    lines.push("END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  const a = el("a"); a.href = url; a.download = name;
  // Clic sans propagation : sinon il passe pour un clic hors du panneau ouvert, qui se fermerait.
  document.body.appendChild(a); a.dispatchEvent(new MouseEvent("click", { bubbles: false })); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* opts : { allEvents, weekDays(), eventKey, reminderMinutes } */
function buildExportPanel(panel, opts) {
  panel.innerHTML = "";
  panel.appendChild(el("div", "fp-h", "Exporter vers Google Agenda, Outlook, téléphone…"));
  const ranges = [["week", "Semaine affichée"], ["4w", "4 prochaines semaines"], ["all", "Tout l'emploi du temps synchronisé"]];
  const group = el("div", "xp-group");
  ranges.forEach(([v, l], i) => {
    const row = el("label", "fp-item");
    const r = el("input"); r.type = "radio"; r.name = "xpRange"; r.value = v; r.checked = i === 1;
    row.append(r, el("span", "", l));
    group.appendChild(row);
  });
  panel.appendChild(group);
  const mkCheck = (label, checked) => { const row = el("label", "fp-item"); const cb = el("input"); cb.type = "checkbox"; cb.checked = checked; row.append(cb, el("span", "", label)); panel.appendChild(row); return cb; };
  const useFilters = mkCheck("Appliquer mes filtres", activeCount() > 0);
  const leads = Array.isArray(opts.reminderLeads) && opts.reminderLeads.length ? opts.reminderLeads : [opts.reminderMinutes];
  const leadText = leads.map((m) => m >= 1440 && m % 1440 === 0 ? m / 1440 + " j" : m >= 60 && m % 60 === 0 ? m / 60 + " h" : m + " min").join(", ");
  const alarm = mkCheck(`Ajouter ${leads.length > 1 ? "des rappels (" + leadText + ")" : "un rappel " + leadText} avant chaque cours`, true);
  const openTasks = (opts.tasks || []).filter((t) => !t.done && t.due);
  const withTasks = openTasks.length ? mkCheck(`Ajouter mes devoirs à rendre (${openTasks.length})`, true) : null;
  const btn = el("button", "xp-go", "Télécharger le fichier .ics"); btn.type = "button";
  const info = el("div", "fp-empty");
  btn.addEventListener("click", () => {
    const range = panel.querySelector("input[name=xpRange]:checked").value;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    let evs = opts.allEvents.slice();
    if (range === "week") { const keys = new Set(opts.weekDays().map((d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)); evs = evs.filter((e) => keys.has(e.date)); }
    else if (range === "4w") { const lim = new Date(today.getTime() + 28 * 86400000); evs = evs.filter((e) => { const d = new Date(e.year, e.month, e.day); return d >= today && d < lim; }); }
    if (useFilters.checked) evs = evs.filter(passes);
    evs.sort((a, b) => a.date.localeCompare(b.date) || (a.startH * 60 + a.startM) - (b.startH * 60 + b.startM));
    const tk = withTasks && withTasks.checked ? openTasks : [];
    if (!evs.length && !tk.length) { info.textContent = "Aucun cours dans cette période."; return; }
    download("emploi-du-temps-uca.ics", buildIcs(evs, { alarmMinutes: alarm.checked ? leads : 0, eventKey: opts.eventKey, tasks: tk }));
    info.textContent = `${evs.length} cours${tk.length ? ` et ${tk.length} devoir${tk.length > 1 ? "s" : ""}` : ""} exportés. Ouvre le fichier pour l'ajouter à ton agenda. Il reflète ta dernière synchro : réexporte-le après une synchro.`;
  });
  panel.append(btn, info);
  const copyWeekBtn = el("button", "xp-phone", "📋 Copier la semaine en texte");
  copyWeekBtn.type = "button"; copyWeekBtn.id = "xpCopyWeekText";
  const copyInfo = el("div", "fp-empty"); copyInfo.setAttribute("role", "status");
  copyWeekBtn.addEventListener("click", async () => {
    const days = opts.weekDays ? opts.weekDays() : [];
    const keys = new Set(days.map((d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`));
    let evs = opts.allEvents.filter((e) => !e.cancelled && keys.has(e.date));
    if (useFilters.checked) evs = evs.filter(passes);
    evs.sort((a, b) => a.date.localeCompare(b.date) || (a.startH * 60 + a.startM) - (b.startH * 60 + b.startM));
    if (!evs.length) { copyInfo.textContent = "Aucun cours cette semaine."; return; }
    const lines = [];
    days.forEach((d) => {
      const dk = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const dayEvs = evs.filter((e) => e.date === dk);
      if (!dayEvs.length) return;
      lines.push(d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }) + " :");
      dayEvs.forEach((e) => {
        const extra = [e.room, e.teacher].filter(Boolean).join(", ");
        lines.push(`  • ${pad(e.startH)}:${pad(e.startM)}–${pad(e.endH)}:${pad(e.endM)}  ${e.title}${extra ? " (" + extra + ")" : ""}`);
      });
    });
    const text = lines.join("\n");
    try {
      await navigator.clipboard.writeText(text);
      copyInfo.textContent = "Semaine copiée en texte ✓";
    } catch {
      let ta = panel.querySelector(".xp-text-fallback");
      if (!ta) { ta = el("textarea", "xp-text-fallback"); ta.readOnly = true; ta.style.cssText = "width:100%;min-height:90px;margin-top:6px;font:12px monospace;"; panel.insertBefore(ta, copyInfo); }
      ta.value = text; ta.hidden = false; ta.focus(); ta.select();
      copyInfo.textContent = "Presse-papiers indisponible : copie le texte ci-dessus.";
    }
  });
  panel.append(copyWeekBtn, copyInfo);
  // Image à envoyer à un camarade : feuille de partage du téléphone si possible, sinon fichier PNG.
  if (opts.shareImage && window.UCA_SHARE_IMAGE) {
    panel.appendChild(el("div", "fp-h", "Partager une image"));
    const imgInfo = el("div", "fp-empty"); imgInfo.setAttribute("role", "status");
    [["day", "Le jour affiché"], ["week", "La semaine affichée"]].forEach(([kind, label]) => {
      const b = el("button", "xp-phone xp-image", label); b.type = "button"; b.dataset.kind = kind;
      b.addEventListener("click", async () => {
        b.disabled = true; imgInfo.textContent = "Création de l'image…";
        try {
          const r = await window.UCA_SHARE_IMAGE.render(kind, opts.shareImage[kind]());
          const res = await window.UCA_SHARE_IMAGE.share(r);
          imgInfo.textContent = res === "shared" ? "Image partagée." : res === "cancelled" ? "" : `Image enregistrée (${r.name}).`;
        } catch (e) { imgInfo.textContent = "Impossible de créer l'image."; }
        b.disabled = false;
      });
      panel.appendChild(b);
    });
    panel.appendChild(imgInfo);
  }
  // Lien direct : seulement en dehors de l'app (l'app n'a pas besoin de s'envoyer un lien à elle-même).
  if (opts.shareLink) {
    panel.appendChild(el("div", "fp-h", "Sur ton téléphone"));
    const linkInfo = el("div", "fp-empty");
    const link = el("button", "xp-phone", "Copier un lien pour l'app"); link.type = "button";
    link.addEventListener("click", async () => {
      // Le lien transporte tout l'emploi du temps synchronisé (comme le QR/fichier), pas seulement
      // la période choisie ci-dessus : l'app applique ensuite ses propres filtres et vues.
      const share = await opts.shareLink();
      try {
        await navigator.clipboard.writeText(share.link);
        const original = link.textContent;
        link.textContent = "Le lien est bien copié"; link.disabled = true;
        setTimeout(() => { link.textContent = original; link.disabled = false; }, 2500);
        linkInfo.textContent = `${share.message}. Lien chiffré, jamais gardé par GitHub ni aucun serveur.`;
      } catch {
        let box = panel.querySelector(".xp-link-fallback");
        if (!box) { box = el("input", "xp-link-fallback"); box.readOnly = true; panel.insertBefore(box, linkInfo); }
        box.value = share.link; box.hidden = false; box.focus(); box.select();
        linkInfo.textContent = `Presse-papiers indisponible : copie le lien ci-dessus à la main. ${share.message}.`;
      }
    });
    panel.append(link, linkInfo);
    if (opts.canShare && opts.canShare()) {
      const share = el("button", "xp-phone", "Partager le lien…"); share.type = "button";
      share.addEventListener("click", async () => {
        const s = await opts.shareLink();
        try { await opts.sendLink(s); linkInfo.textContent = `${s.message}. Envoie le code séparément si besoin.`; }
        catch (e) { linkInfo.textContent = "Partage impossible : utilise « Copier un lien »."; }
      });
      panel.insertBefore(share, linkInfo);
    }
  }
  if (opts.onPhone) {
    const qr = el("button", "xp-phone", "Afficher le QR code (première installation)"); qr.type = "button";
    qr.addEventListener("click", () => opts.onPhone());
    panel.appendChild(qr);
  }
}

/* ============================= Pages publiques (GitHub Pages) =============================
   Les pages réellement servies à la racine du dépôt (hors pages internes par design — aide.html
   et confidentialite.html existent aussi dans chaque designs/<id>/, ce ne sont pas celles-ci). */
const SITE_ROOT = "https://kiricoucou.github.io/uca-extension/";
const REQUIRED_LINKS = [
  { label: "🏠 Accueil", hint: "Page d'accueil de l'application My UCA", url: "index.html" },
  { label: "❓ Aide", hint: "Guide d'aide et questions fréquentes", url: "aide.html" },
  { label: "📱 Installer l'app", hint: "Application Android et Progressive Web App", url: "app/install.html" },
  { label: "🔄 Mettre à jour", hint: "Page de mise à jour de l'extension : mise à jour en un clic, pilotes pour Windows, macOS et Linux", url: "mise-a-jour.html" },
  { label: "📥 Importer mes données", hint: "Scanner un QR, coller un lien ou choisir un fichier", url: "app/import.html" },
  { label: "🔒 Politique de confidentialité", hint: "Protection des données et engagement respect de la vie privée", url: "confidentialite.html" }
];
function buildLinksPanel(panel) {
  panel.innerHTML = "";
  panel.appendChild(el("div", "fp-h", "Liens officiels & installation"));
  REQUIRED_LINKS.forEach((p) => {
    if (p.url === "app/import.html" && window.UCA_APP && window.UCA_APP.simulation) return;   // simulation : jamais d'import
    const btn = el("button", "xp-phone", p.label); btn.type = "button"; btn.title = p.hint;
    btn.addEventListener("click", () => {
      // Ces pages ne sont pas dans le paquet de l'extension : elle ouvre le site publié.
      if (window.UCA_APP) location.href = chrome.runtime.getURL(p.url);
      else window.open(SITE_ROOT + p.url, "_blank", "noopener");
    });
    panel.appendChild(btn);
  });
  // App ouverte dans un navigateur (pas encore installée) : rappel du guide d'installation, à tout moment.
  if (window.UCA_APP && !window.AndroidUCA && !(matchMedia("(display-mode: standalone)").matches || navigator.standalone === true)) {
    const inst = el("button", "xp-phone", "Installer l'app sur l'écran d'accueil"); inst.type = "button"; inst.id = "installLink";
    inst.title = "Guide d'installation (Android, iPhone)";
    inst.addEventListener("click", () => { location.href = chrome.runtime.getURL("app/install.html?force=1"); });
    panel.appendChild(inst);
  }
}


/* ============================= Prochain cours / jours fériés ============================= */
function startMs(ev) { return new Date(ev.year, ev.month, ev.day, ev.startH, ev.startM).getTime(); }
function endMs(ev) { return new Date(ev.year, ev.month, ev.day, ev.endH, ev.endM).getTime(); }

/* Cours en cours, sinon prochain cours (n'importe quel jour), en respectant les filtres actifs.
   -> { ev, ongoing, minutes } : minutes avant la fin (en cours) ou avant le début. */
function nextCourse(evs, now) {
  const t = now === undefined ? Date.now() : now;
  const list = evs.filter((e) => passes(e) && endMs(e) > t).sort((a, b) => startMs(a) - startMs(b));
  const cur = list.find((e) => startMs(e) <= t);
  // Prochain examen (autre que le cours en tête), pour l'annoncer même quand un cours passe avant.
  const examAfter = (head) => list.find((e) => e !== head && startMs(e) > t && typeOf(e.title) === "Examen");
  const calDays = (e) => { const a = new Date(startMs(e)), b = new Date(t); a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0); return Math.round((a - b) / 86400000); };
  const wrap = (ev, ongoing, minutes) => {
    const r = { ev, ongoing, minutes: Math.max(1, Math.ceil(minutes)), isExam: typeOf(ev.title) === "Examen", days: calDays(ev) };
    const ex = r.isExam ? null : examAfter(ev);
    if (ex) r.exam = { ev: ex, minutes: Math.max(1, Math.ceil((startMs(ex) - t) / 60000)), days: calDays(ex) };
    return r;
  };
  if (cur) return wrap(cur, true, (endMs(cur) - t) / 60000);
  const next = list[0];
  return next ? wrap(next, false, (startMs(next) - t) / 60000) : null;
}
/* Prochain trou d'au moins 30 min entre deux cours d'aujourd'hui (cours annulés et filtrés ignorés).
   -> { start, end, ongoing } en millisecondes, ou null. */
function nextGap(evs, now) {
  const t = now === undefined ? Date.now() : now, day = new Date(t).toDateString();
  const list = evs.filter((e) => !e.cancelled && passes(e) && new Date(startMs(e)).toDateString() === day).sort((a, b) => startMs(a) - startMs(b));
  let busyUntil = list.length ? endMs(list[0]) : 0;
  for (let i = 1; i < list.length; i++) {
    const s = startMs(list[i]);
    if (s - busyUntil >= 30 * 60000 && s > t) return { start: busyUntil, end: s, ongoing: busyUntil <= t };
    busyUntil = Math.max(busyUntil, endMs(list[i]));
  }
  return null;
}
function nextGapText(gap, now) {
  if (!gap) return "";
  const t = now === undefined ? Date.now() : now, hm = (ms) => { const d = new Date(ms); return pad(d.getHours()) + " h " + pad(d.getMinutes()); };
  if (gap.ongoing) return `Trou en cours : encore ${durationText(Math.max(1, Math.ceil((gap.end - t) / 60000)))} (jusqu'à ${hm(gap.end)})`;
  return `Prochain trou : ${durationText(Math.round((gap.end - gap.start) / 60000))} à ${hm(gap.start)}`;
}
function durationText(min) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return h < 24 ? `${h} h${m ? " " + pad(m) : ""}` : "";
}
// « 3 h 15 », « 40 min », « 2 jours » (jours du calendrier, comme la liste des examens) pour les examens, qui peuvent être loin.
function untilText(min, days) {
  const d = durationText(min);
  if (d) return d;
  return `${days} jour${days > 1 ? "s" : ""}`;
}
function nextCourseText(res, now) {
  if (!res) return "";
  const ev = res.ev, place = ev.room ? " · " + ev.room : "";
  if (res.ongoing) return `En cours : ${res.isExam ? "Examen · " : ""}${ev.title}${place} (fin dans ${durationText(res.minutes)})`;
  const d = durationText(res.minutes);
  if (res.isExam) return `Examen dans ${untilText(res.minutes, res.days)} : ${ev.title}${place}`;
  const exam = res.exam ? ` · Examen dans ${untilText(res.exam.minutes, res.exam.days)}` : "";
  if (d) return `Prochain : ${ev.title}${place} · dans ${d}${exam}`;
  const when = new Date(ev.year, ev.month, ev.day).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "short" });
  return `Prochain : ${ev.title}${place} · ${when} ${pad(ev.startH)}h${pad(ev.startM)}${exam}`;
}

/* Jours fériés français (calculés, aucune donnée externe) : fixes + lundi de Pâques, Ascension, lundi de Pentecôte.
   Les vacances ne sont pas listées : le calendrier universitaire diffère de celui des écoles. */
const holidayCache = {};
function holidaysOf(year) {
  if (holidayCache[year]) return holidayCache[year];
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  const map = {};
  const put = (dt, name) => { map[`${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`] = name; };
  [[0, 1, "Jour de l'an"], [4, 1, "Fête du Travail"], [4, 8, "Victoire 1945"], [6, 14, "Fête nationale"], [7, 15, "Assomption"],
    [10, 1, "Toussaint"], [10, 11, "Armistice 1918"], [11, 25, "Noël"]].forEach(([mo, dd, n]) => put(new Date(year, mo, dd), n));
  [[1, "Lundi de Pâques"], [39, "Ascension"], [50, "Lundi de Pentecôte"]].forEach(([plus, n]) => put(new Date(year, month - 1, day + plus), n));
  holidayCache[year] = map;
  return map;
}
function holidayName(date) { return holidaysOf(date.getFullYear())[`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`] || ""; }

window.UCA_TOOLS = {
  nextCourse, nextCourseText, nextGap, nextGapText, holidayName,
  TYPES, typeOf, subjectOf, passes, activeCount, buildFilterPanel, buildExportPanel, buildIcs, buildLinksPanel,
  load(cb) {
    chrome.storage.local.get("uca_filters", (d) => { filters = Object.assign({ q: "", types: [], hidden: [], classe: false, cTypes: [], cGroups: [] }, d.uca_filters); cb(); });
  },
  onChange(fn) { onChange = fn; },
  isClassMode() { return !!filters.classe; },
};
})();
