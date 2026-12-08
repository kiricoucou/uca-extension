/* App Android : alertes calculées sur le téléphone, sans réseau (page invisible notif-bg.html) : veille au soir, examen à
   J-7 et J-1, devoir à rendre demain, absence à justifier. Chacune n'est envoyée qu'une fois (uca_digest_sent). */
(function (root) {
"use strict";
const DAY = 86400000;
const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const hm = (h, m) => pad(h) + ":" + pad(m);

function compute(data, now) {
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const inDays = (date) => Math.round((new Date(date + "T00:00:00").getTime() - today.getTime()) / DAY);
  const events = (data.uca_events || []).filter((e) => !e.cancelled);
  const keyOf = root.UCA_EDTDIFF.eventKey;
  const out = [];

  const next = events.filter((e) => e.date === dayKey(tomorrow)).sort((a, b) => a.startH * 60 + a.startM - (b.startH * 60 + b.startM));
  if (next.length) {
    const first = next[0];
    out.push({ id: "digest|" + first.date, type: "digest", key: keyOf(first),
      title: "Demain : " + next.length + " cours",
      text: "Début à " + hm(first.startH, first.startM) + (first.room ? ", salle " + first.room : "") + " · " + first.title });
  }
  events.filter((e) => root.UCA_TOOLS.typeOf(e.title) === "Examen").forEach((e) => {
    const left = inDays(e.date);
    if (left !== 7 && left !== 1) return;
    out.push({ id: "exam|" + keyOf(e) + "|" + left, type: "exam", key: keyOf(e),
      title: left === 1 ? "Examen demain" : "Examen dans 7 jours", text: e.title + " · " + hm(e.startH, e.startM) + (e.room ? " · salle " + e.room : "") });
  });
  const verrou = data.uca_verrou || {};
  const hidden = !!(verrou.enabled && verrou.locks && verrou.locks.tasks);
  (data.uca_tasks || []).filter((t) => !t.done && t.due === dayKey(tomorrow)).forEach((t) => {
    out.push({ id: "task|" + t.id + "|" + t.due, type: "task", key: String(t.id), title: "Devoir à rendre demain",
      text: hidden ? "Ouvre les Devoirs pour le voir" : (t.subject ? t.subject + " : " : "") + t.title });
  });
  const days = Number((data.uca_settings || {}).justifDays) || 0;
  root.UCA_ABSTRACK.deadlines(data.uca_absence_track, data.uca_absences, days, now).filter((d) => d.left >= 0 && d.left <= 2).forEach((d) => {
    out.push({ id: "justif|" + d.since, type: "absence", key: "absences",
      title: d.left <= 0 ? "Justificatif à rendre aujourd'hui" : "Justificatif à rendre sous " + d.left + " jour" + (d.left > 1 ? "s" : ""), text: d.label });
  });
  return out;
}

function run(now) {
  chrome.storage.local.get(["uca_events", "uca_tasks", "uca_absences", "uca_absence_track", "uca_settings", "uca_verrou", "uca_digest_sent"], (data) => {
    const sent = Object.assign({}, data.uca_digest_sent);
    const fresh = compute(data, now).filter((a) => !sent[a.id]);
    Object.keys(sent).forEach((k) => { if (now - sent[k] > 30 * DAY) delete sent[k]; });
    if (!fresh.length) return;
    fresh.forEach((a) => { sent[a.id] = now; });
    chrome.storage.local.set({ uca_digest_sent: sent });
    if (window.AndroidUCA && window.AndroidUCA.notifyChanges) window.AndroidUCA.notifyChanges(JSON.stringify(fresh.map((a) => ({ type: a.type, title: a.title, text: a.text, key: a.key }))));
  });
}

window.addEventListener("message", (ev) => {
  if (ev.source !== window || !ev.data || ev.data.source !== "uca-extension" || ev.data.type !== "UCA_DIGEST") return;
  run(Number(ev.data.now) || Date.now());
});
root.UCA_DIGEST = { compute, run };
})(window);
