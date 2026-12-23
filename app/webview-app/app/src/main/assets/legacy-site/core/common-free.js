/* Créneaux libres communs : compare l'emploi du temps affiché à celui d'une autre session de l'appareil. Rien n'est envoyé.
   Un jour que l'un des deux emplois du temps ne couvre pas n'est jamais annoncé « libre ». */
(function (root) {
"use strict";
const MIN = 60000, pad = (n) => String(n).padStart(2, "0");
const at = (d, h, m) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m || 0).getTime();
const hm = (ms) => { const d = new Date(ms); return pad(d.getHours()) + " h " + pad(d.getMinutes()); };
const dayOf = (e) => new Date(e.year, e.month, e.day);
const valid = (l) => (Array.isArray(l) ? l : []).filter((e) => e && [e.year, e.month, e.day, e.startH, e.endH].every(Number.isFinite));

/* Jours connus d'un emploi du temps : du premier au dernier cours. */
function range(events) {
  let a = Infinity, b = -Infinity;
  events.forEach((e) => { const t = dayOf(e).getTime(); a = Math.min(a, t); b = Math.max(b, t); });
  return [a, b];
}
/* Renvoie [{ day, known, slots: [[début, fin]] }] pour `count` jours ouvrés à partir d'aujourd'hui. */
function find(mine, theirs, o, now) {
  const A = valid(mine), B = valid(theirs), from = o.from || 8, to = o.to || 19, min = (o.minutes || 60) * MIN;
  const [a1, a2] = range(A), [b1, b2] = range(B), out = [], today = new Date(now); today.setHours(0, 0, 0, 0);
  for (let i = 0; out.length < (o.days || 5) && i < 40; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const t = d.getTime(), end = at(d, to);
    if (end - Math.max(now, at(d, from)) < min) continue;   // journée déjà finie
    const known = t >= a1 && t <= a2 && t >= b1 && t <= b2, slots = [];
    if (known) {
      const busy = A.concat(B).filter((e) => !e.cancelled && dayOf(e).getTime() === t).map((e) => [at(d, e.startH, e.startM), at(d, e.endH, e.endM)]).sort((x, y) => x[0] - y[0]);
      let cur = Math.max(at(d, from), Math.ceil(now / (5 * MIN)) * 5 * MIN);
      busy.concat([[end, end]]).forEach(([s, e]) => { const stop = Math.min(s, end); if (stop - cur >= min) slots.push([cur, stop]); cur = Math.max(cur, e); });
    }
    out.push({ day: t, known, slots });
  }
  return out;
}
function text(name, days) {
  const lines = days.filter((x) => x.slots.length).map((x) => `${new Date(x.day).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })} : ${x.slots.map(([a, b]) => `${hm(a)} à ${hm(b)}`).join(", ")}`);
  return lines.length ? `Créneaux libres communs avec ${name} :\n${lines.join("\n")}` : "";
}

async function open(ctx) {   // ctx : { events, sessions } ; sessions : autres sessions { id, name }
  const el = (tag, t) => { const e = document.createElement(tag); if (t !== undefined) e.textContent = t; return e; };
  if (!document.getElementById("cfStyle")) {
    const s = el("style"); s.id = "cfStyle";
    s.textContent = `.cf-form{display:flex;flex-wrap:wrap;gap:10px 14px;margin:12px 0}.cf-form label{display:flex;flex-direction:column;gap:4px;font-size:13.5px;flex:1 1 160px}
.cf-form select{font:inherit;font-size:16px;height:40px;padding:0 8px;border-radius:8px;border:1px solid var(--border,#8a8f98);background:var(--surface,#fff);color:inherit;min-width:0}
.cf-day{font-weight:700;font-size:14px;margin:12px 0 2px}.cf-row{font-size:14px;line-height:1.5}#cfCopy[hidden]{display:none!important}`;
    document.head.appendChild(s);
  }
  const keys = ctx.sessions.map((s) => "uca_session_data_" + s.id), data = await chrome.storage.local.get(keys);
  const dlg = root.UCA_EXTRAS.dialog("ucaCommonFree", "Créneaux libres communs");
  const head = el("div"); head.className = "ux-head"; const close = el("button", "✕ Fermer"); close.type = "button"; close.addEventListener("click", () => dlg.close());
  head.append(el("h2", "Créneaux libres communs"), close);
  const form = el("div"); form.className = "cf-form";
  const field = (label, id, opts) => { const l = el("label", label), s = el("select"); s.id = id; opts.forEach(([v, t]) => s.add(new Option(t, v))); s.addEventListener("change", draw); l.appendChild(s); form.appendChild(l); return s; };
  const who = field("Avec", "cfWho", ctx.sessions.map((s) => [s.id, s.name || "Session"]));
  const len = field("Au moins", "cfLen", [["60", "1 heure"], ["30", "30 minutes"], ["120", "2 heures"], ["180", "3 heures"]]);
  const span = field("Sur", "cfDays", [["5", "5 jours de cours"], ["10", "10 jours de cours"]]);
  const info = el("p"); info.setAttribute("role", "status"); info.style.margin = "6px 0";
  const out = el("div"), copy = el("button", "Copier"); copy.type = "button"; copy.id = "cfCopy"; copy.style.marginTop = "14px";
  let message = "";
  function draw() {
    const s = ctx.sessions.find((x) => x.id === who.value) || ctx.sessions[0], d = data["uca_session_data_" + s.id] || {}, name = s.name || "cette session";
    out.textContent = ""; message = ""; copy.hidden = true;
    if (!valid(d.uca_events).length) { info.textContent = `Aucun emploi du temps enregistré pour ${name}. Bascule sur cette session, synchronise-la, puis reviens ici.`; return; }
    const days = find(ctx.events, d.uca_events, { minutes: Number(len.value), days: Number(span.value) }, Date.now());
    const sync = Date.parse(d.uca_last_sync || ""), age = Number.isFinite(sync) ? Math.floor((Date.now() - sync) / 86400000) : null;
    info.textContent = "Entre 8 h et 19 h, du lundi au vendredi." + (age === null ? "" : age < 1 ? ` Emploi du temps de ${name} synchronisé aujourd'hui.` : ` Emploi du temps de ${name} synchronisé il y a ${age} jour${age > 1 ? "s" : ""}.`);
    days.forEach((x) => {
      const h = el("div", new Date(x.day).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })); h.className = "cf-day"; out.appendChild(h);
      const r = el("div", !x.known ? "Emploi du temps inconnu ce jour-là." : x.slots.length ? x.slots.map(([a, b]) => `${hm(a)} à ${hm(b)}`).join(", ") : "Aucun créneau commun."); r.className = "cf-row"; out.appendChild(r);
    });
    message = text(name, days); copy.hidden = !message;
  }
  copy.addEventListener("click", async () => { try { await navigator.clipboard.writeText(message); copy.textContent = "Copié"; } catch (e) { copy.textContent = "Copie impossible"; } setTimeout(() => { copy.textContent = "Copier"; }, 1800); });
  dlg.box.append(head, form, info, out, copy); draw(); who.focus();
}
root.UCA_COMMON_FREE = { find, text, open };
})(self);
