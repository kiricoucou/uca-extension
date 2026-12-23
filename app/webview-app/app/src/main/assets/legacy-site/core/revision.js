/* Planning de révision : des séances réparties avant chaque examen, dans les trous réels de l'emploi du temps. Calculé sur
   l'appareil ; les séances acceptées deviennent des devoirs (identifiant « rev- »), remplacés si on refait le planning. */
(function (root) {
"use strict";
const MIN = 60000, DAY = 86400000, GAP = 15 * MIN;   // un quart d'heure de marge autour des cours et entre deux séances
const DEFAULTS = { hours: 4, minutes: 60, daysBefore: 10, from: 9, to: 20, perDay: 2, weekend: true };
const LIMITS = { hours: [1, 30], minutes: [30, 120], daysBefore: [2, 30], from: [7, 18], to: [12, 23], perDay: [1, 5] };
const pad = (n) => String(n).padStart(2, "0");
const at = (d, h, m) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m || 0).getTime();
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const hm = (ms) => { const d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };
const iso = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function options(o) {
  const out = Object.assign({}, DEFAULTS);
  Object.keys(LIMITS).forEach((k) => { const v = Math.round(Number(o && o[k])); if (Number.isFinite(v) && o[k] !== "") out[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v)); });
  if (o && typeof o.weekend === "boolean") out.weekend = o.weekend;
  if (out.to <= out.from) out.to = Math.min(23, out.from + 2);
  return out;
}
/* Premier créneau libre de `len` ms ce jour-là, ou null. busy : [début, fin] triés. */
function freeSlot(day, busy, o, len, now) {
  let t = Math.max(at(day, o.from), Math.ceil((now + GAP) / GAP) * GAP);
  const end = at(day, o.to);
  for (const [a, b] of busy) {
    if (b + GAP <= t) continue;
    if (t + len + GAP <= a) break;
    t = b + GAP;
  }
  return t + len <= end ? t : null;
}
/* exams : cours « Examen » à venir ; events : tout l'emploi du temps. Renvoie { sessions: [{ start, end, exam }], short: [{ exam, missing }] }. */
function plan(events, exams, opts, now) {
  const o = options(opts), len = o.minutes * MIN, days = new Map(), sessions = [], short = [];
  const dayInfo = (d) => {
    const k = iso(d.getTime());
    if (!days.has(k)) {
      const busy = (events || []).filter((e) => !e.cancelled && e.year === d.getFullYear() && e.month === d.getMonth() && e.day === d.getDate())
        .map((e) => [at(d, e.startH, e.startM), at(d, e.endH, e.endM)]).sort((x, y) => x[0] - y[0]);
      days.set(k, { busy, n: 0 });
    }
    return days.get(k);
  };
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  (exams || []).slice().sort((a, b) => a.start - b.start).forEach((exam) => {
    const examDay = new Date(exam.start); examDay.setHours(0, 0, 0, 0);
    const list = [];
    for (let i = o.daysBefore; i >= 1; i--) { const d = addDays(examDay, -i); if (d >= today && (o.weekend || (d.getDay() !== 0 && d.getDay() !== 6))) list.push(d); }
    const need = Math.ceil((o.hours * 60) / o.minutes);
    let placed = 0;
    for (let s = 0; s < need && list.length; s++) {
      // Séances étalées sur la période, la dernière la veille ; à défaut, le jour possible le moins chargé puis le plus proche.
      const target = need === 1 ? list.length - 1 : Math.round((s * (list.length - 1)) / (need - 1));
      const found = list.map((d, i) => ({ d, i, info: dayInfo(d) })).filter((x) => x.info.n < o.perDay)
        .map((x) => Object.assign(x, { slot: freeSlot(x.d, x.info.busy, o, len, now) })).filter((x) => x.slot !== null)
        .sort((a, b) => Math.abs(a.i - target) + a.info.n * 2 - (Math.abs(b.i - target) + b.info.n * 2) || b.i - a.i)[0];
      if (!found) break;
      found.info.n++; found.info.busy.push([found.slot, found.slot + len]); found.info.busy.sort((x, y) => x[0] - y[0]);
      sessions.push({ start: found.slot, end: found.slot + len, exam }); placed++;
    }
    if (placed < need) short.push({ exam, missing: need - placed });
  });
  return { sessions: sessions.sort((a, b) => a.start - b.start), short };
}
/* Devoirs correspondants ; les anciennes séances non faites sont remplacées, tout le reste est gardé. */
function toTasks(tasks, sessions, now) {
  const kept = (tasks || []).filter((t) => t.done || !/^rev-/.test(String(t.id)));
  return kept.concat(sessions.map((s, i) => ({ id: `rev-${s.start.toString(36)}-${i}`, title: `Réviser ${s.exam.title} (${hm(s.start)} à ${hm(s.end)})`.slice(0, 160), subject: s.exam.subject || "", due: iso(s.start), url: "", done: false, created: now })));
}

function open(ctx) {   // ctx : { events, tasks, save(list) }
  const T = root.UCA_TOOLS, now = Date.now();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const exams = root.UCA_TASKS.examsFrom(ctx.events, now).filter((x) => x.dueMs > now && x.dueMs - now < 120 * DAY).map((x) => ({ title: x.title, subject: T.subjectOf(x.title), start: new Date(x.ev.year, x.ev.month, x.ev.day, x.ev.startH, x.ev.startM).getTime() }));
  if (!document.getElementById("rvStyle")) {
    const s = el("style"); s.id = "rvStyle";
    s.textContent = `.rv-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px 14px;margin:12px 0}
.rv-form label{display:flex;flex-direction:column;gap:4px;font-size:13.5px}.rv-form label.rv-check{flex-direction:row;align-items:center;gap:8px}
.rv-form input[type=number]{font:inherit;font-size:16px;height:40px;padding:0 10px;border-radius:8px;border:1px solid var(--border,#8a8f98);background:transparent;color:inherit;min-width:0}
.ux-box .rv-form input[type=checkbox],.ux-box .rv-exams input[type=checkbox]{width:20px;height:20px;flex:none;margin:0}
.rv-exams{display:flex;flex-direction:column;gap:6px;border:0;padding:0;margin:0}.rv-exams legend{font-weight:700;padding:0 0 4px}.rv-exams label{display:flex;gap:8px;align-items:center;font-size:14px}
.rv-day{font-weight:700;font-size:13.5px;margin:10px 0 2px}.rv-row{font-size:14px;line-height:1.45;overflow-wrap:anywhere}.rv-short{margin:10px 0 0;font-size:14px;font-weight:600}#rvAdd[hidden]{display:none!important}`;
    document.head.appendChild(s);
  }
  const dlg = root.UCA_EXTRAS.dialog("ucaRevision", "Planning de révision");
  const head = el("div", "ux-head"), close = el("button", "", "✕ Fermer"); close.type = "button"; close.addEventListener("click", () => dlg.close());
  head.append(el("h2", "", "Planning de révision"), close); dlg.box.appendChild(head);
  if (!exams.length) { dlg.box.appendChild(el("p", "", "Aucun examen à venir dans ton emploi du temps. Reviens quand le premier y apparaît.")); close.focus(); return; }
  const set = el("fieldset", "rv-exams"); set.appendChild(el("legend", "", "Examens à préparer"));
  const boxes = exams.map((x) => {
    const l = el("label"), c = el("input"); c.type = "checkbox"; c.checked = true; c.addEventListener("change", draw);
    l.append(c, document.createTextNode(`${x.title}, ${new Date(x.start).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}`)); set.appendChild(l); return c;
  });
  const form = el("div", "rv-form"), inputs = {};
  [["hours", "Heures par examen"], ["minutes", "Durée d'une séance (minutes)"], ["daysBefore", "Commencer combien de jours avant"], ["perDay", "Séances par jour au plus"], ["from", "Pas avant (heure)"], ["to", "Pas après (heure)"]].forEach(([k, text]) => {
    const l = el("label", "", text), i = el("input"); i.type = "number"; i.inputMode = "numeric"; i.min = LIMITS[k][0]; i.max = LIMITS[k][1]; i.value = DEFAULTS[k]; i.dataset.k = k; i.addEventListener("input", draw); inputs[k] = i; l.appendChild(i); form.appendChild(l);
  });
  const wl = el("label", "rv-check"), we = el("input"); we.type = "checkbox"; we.checked = true; we.addEventListener("change", draw); wl.append(we, document.createTextNode("Réviser aussi le week-end")); form.appendChild(wl);
  const out = el("div"), status = el("p"); status.setAttribute("role", "status"); status.style.margin = "6px 0";
  const add = el("button", "", ""); add.type = "button"; add.id = "rvAdd";
  let current = { sessions: [], short: [] };
  function draw() {
    const o = { weekend: we.checked }; Object.keys(inputs).forEach((k) => { o[k] = inputs[k].value; });
    current = plan(ctx.events, exams.filter((x, i) => boxes[i].checked), o, Date.now());
    out.textContent = "";
    let last = "";
    current.sessions.forEach((s) => {
      const d = new Date(s.start).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
      if (d !== last) { out.appendChild(el("div", "rv-day", d)); last = d; }
      out.appendChild(el("div", "rv-row", `${hm(s.start)} à ${hm(s.end)} : ${s.exam.title}`));
    });
    current.short.forEach((x) => out.appendChild(el("p", "rv-short", `Pas assez de place pour ${x.exam.title} : il manque ${x.missing} séance${x.missing > 1 ? "s" : ""}. Commence plus tôt, ou élargis les horaires.`)));
    const n = current.sessions.length;
    status.textContent = n ? `${n} séance${n > 1 ? "s" : ""} proposée${n > 1 ? "s" : ""}, en dehors de tes cours :` : "Aucune séance à proposer avec ces réglages.";
    add.textContent = `Ajouter ${n > 1 ? "ces " + n + " séances" : "cette séance"} à mes devoirs`; add.hidden = !n;
  }
  add.addEventListener("click", () => {
    ctx.save(root.UCA_TASKS.sanitize(toTasks(ctx.tasks, current.sessions, Date.now())));
    dlg.close();
  });
  dlg.box.append(set, form, status, out, add);
  add.style.marginTop = "14px";
  draw(); boxes[0].focus();
}
root.UCA_REVISION = { DEFAULTS, options, plan, toTasks, open };
})(self);
