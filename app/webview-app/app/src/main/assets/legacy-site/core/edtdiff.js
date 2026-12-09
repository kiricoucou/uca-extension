/* Changements d'emploi du temps entre deux synchros, partagé par l'extension (background.js) et l'application
   Android (env.js). Appariement ancien → nouveau, du plus sûr au moins sûr :
     1. même jour + même début + même intitulé : compare fin, salle, enseignant, infos ;
     2. même intitulé, même jour, autre heure : déplacé ;
     3. même jour + même créneau, autre intitulé : intitulé modifié (TD → TP, autre matière...) ;
     4. même intitulé, autre jour (≤ 7 jours d'écart, le plus proche) : déplacé à un autre jour ;
     5. le reste : ajouté / annulé.
   Seule la période commune aux deux listes, à partir d'aujourd'hui, est comparée. */
(function (root) {
"use strict";

function pad(n) { return String(n).padStart(2, "0"); }
function dateKey(y, mo, d) { return y + "-" + pad(mo + 1) + "-" + pad(d); }
function eventKey(ev) { return ev.date + "_" + pad(ev.startH) + ":" + pad(ev.startM) + "_" + ev.title; }
function eventEnd(ev) { return new Date(ev.year, ev.month, ev.day, ev.endH, ev.endM).getTime(); }
function fmtEvShort(ev) {
  const d = new Date(ev.year, ev.month, ev.day);
  return `${d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })} ${pad(ev.startH)}:${pad(ev.startM)}`;
}

const CHANGE_LABELS_BG = { added: "Ajouté", moved: "Déplacé", room: "Salle changée", teacher: "Enseignant changé", time: "Horaire modifié", title: "Intitulé modifié", info: "Infos modifiées", cancelled: "Annulé" };

function fmtRange(e) { return `${pad(e.startH)}:${pad(e.startM)}–${pad(e.endH)}:${pad(e.endM)}`; }
function fmtDayShort(e) { return new Date(e.year, e.month, e.day).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }); }
function dayGap(a, b) { return Math.abs(Date.UTC(a.year, a.month, a.day) - Date.UTC(b.year, b.month, b.day)) / 86400000; }
function norm(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
// Texte brut d'Odin sans l'intitulé, l'enseignant ni la salle : ce qui reste (groupe, remarque,
// « annulé », « reporté »...) — un changement là-dedans est signalé comme « infos modifiées ».
function extraInfo(e) {
  let r = norm(e.raw);
  [e.title, e.teacher, e.room].forEach((part) => { if (part) r = r.split(norm(part)).join(" "); });
  return norm(r.replace(/enseignants?\s*:|salle\s*:/gi, " "));
}
function eventSnapshot(e) { return { date: e.date, year: e.year, month: e.month, day: e.day, startH: e.startH, startM: e.startM, endH: e.endH, endM: e.endM, title: e.title, room: e.room, teacher: e.teacher }; }

function compareEvents(o, e) {
  const details = [], kinds = new Set();
  if (o.date !== e.date) { kinds.add("moved"); details.push(`Jour : ${fmtDayShort(o)} → ${fmtDayShort(e)}`); }
  if (o.startH !== e.startH || o.startM !== e.startM) { kinds.add("moved"); details.push(`Horaire : ${fmtRange(o)} → ${fmtRange(e)}`); }
  else if (o.endH !== e.endH || o.endM !== e.endM) { kinds.add("time"); details.push(`Horaire : ${fmtRange(o)} → ${fmtRange(e)}`); }
  if (norm(o.title) !== norm(e.title)) { kinds.add("title"); details.push(`Intitulé : ${o.title} → ${e.title}`); }
  if (norm(o.room) !== norm(e.room)) { kinds.add("room"); details.push(`Salle : ${o.room || "—"} → ${e.room || "—"}`); }
  if (norm(o.teacher) !== norm(e.teacher)) { kinds.add("teacher"); details.push(`Enseignant : ${o.teacher || "—"} → ${e.teacher || "—"}`); }
  if (o.raw !== undefined && e.raw !== undefined && extraInfo(o) !== extraInfo(e) && (extraInfo(o) || extraInfo(e))) {
    kinds.add("info"); details.push(`Infos : ${extraInfo(o) || "—"} → ${extraInfo(e) || "—"}`);
  }
  if (!kinds.size) return null;
  // Badge principal : ce qui compte le plus pour l'étudiant (où et quand aller).
  const type = ["moved", "room", "time", "title", "teacher", "info"].find((k) => kinds.has(k));
  return { type, kinds: [...kinds], details, before: eventSnapshot(o) };
}

function diffEvents(prev, next, opts) {
  if (!prev.length || !next.length) return [];
  const t = new Date();
  const today = dateKey(t.getFullYear(), t.getMonth(), t.getDate());
  const span = (evs) => evs.reduce((r, e) => [e.date < r[0] ? e.date : r[0], e.date > r[1] ? e.date : r[1]], [evs[0].date, evs[0].date]);
  const [p0, p1] = span(prev), [n0, n1] = span(next);
  // opts.all : toute la période commune (emploi du temps de la classe : passé compris) ; sinon seulement à partir d'aujourd'hui.
  const lo = opts && opts.all ? [p0, n0].sort()[1] : [p0, n0, today].sort()[2], hi = [p1, n1].sort()[0];
  if (lo > hi) return [];
  const inRange = (e) => e.date >= lo && e.date <= hi;
  const P = prev.filter(inRange), N = next.filter(inRange);
  const usedP = new Set(), usedN = new Set(), out = [];
  const pair = (test, score) => {
    N.forEach((e, ni) => {
      if (usedN.has(ni)) return;
      let best = -1, bestScore = Infinity;
      P.forEach((o, pi) => {
        if (usedP.has(pi) || !test(o, e)) return;
        const s = score ? score(o, e) : 0;
        if (s < bestScore) { best = pi; bestScore = s; }
      });
      if (best < 0) return;
      usedP.add(best); usedN.add(ni);
      const c = compareEvents(P[best], e);
      if (c) out.push({ ...c, key: eventKey(e), ev: e });
    });
  };
  const startMin = (e) => e.startH * 60 + e.startM;
  pair((o, e) => o.date === e.date && startMin(o) === startMin(e) && norm(o.title) === norm(e.title));
  pair((o, e) => o.date === e.date && norm(o.title) === norm(e.title), (o, e) => Math.abs(startMin(o) - startMin(e)));
  pair((o, e) => o.date === e.date && startMin(o) === startMin(e) && o.endH === e.endH && o.endM === e.endM);
  pair((o, e) => norm(o.title) === norm(e.title) && dayGap(o, e) <= 7, (o, e) => dayGap(o, e) * 1440 + Math.abs(startMin(o) - startMin(e)));
  N.forEach((e, ni) => { if (!usedN.has(ni)) out.push({ type: "added", key: eventKey(e), ev: e, details: [`${fmtDayShort(e)} ${fmtRange(e)}${e.room ? ", salle " + e.room : ""}`] }); });
  P.forEach((o, pi) => { if (!usedP.has(pi)) out.push({ type: "cancelled", key: eventKey(o), ev: o, details: [`${fmtDayShort(o)} ${fmtRange(o)}${o.room ? ", salle " + o.room : ""}`] }); });
  return out;
}

/* Changements de l'emploi du temps de la CLASSE entre deux synchros, prêts à être gardés et affichés : tous les changements sont
   listés (aucun n'est omis), triés par date. Le premier relevé n'en a pas (rien à comparer). */
const CLASS_ORDER = { moved: 0, room: 1, time: 2, title: 3, teacher: 4, info: 5, added: 6, cancelled: 7 };
function classSnap(e) { return e ? { date: e.date, year: e.year, month: e.month, day: e.day, startH: e.startH, startM: e.startM, endH: e.endH, endM: e.endM, title: e.title, room: e.room || "", teacher: e.teacher || "", group: e.group || "" } : null; }
function classRecord(prev, next, now) {
  const first = !prev || !prev.length;
  const found = first ? [] : diffEvents(prev, next, { all: true });
  const changes = found.map((c) => ({ type: c.type, kinds: c.kinds || [c.type], details: c.details || [], ev: classSnap(c.ev), before: c.before ? classSnap(c.before) : null }))
    .sort((a, b) => (a.ev.date + String(a.ev.startH).padStart(2, "0") + String(a.ev.startM).padStart(2, "0")).localeCompare(b.ev.date + String(b.ev.startH).padStart(2, "0") + String(b.ev.startM).padStart(2, "0")) || CLASS_ORDER[a.type] - CLASS_ORDER[b.type]);
  return { at: now, first, total: next.length, previousTotal: prev ? prev.length : 0, changes };
}

/* Entrées du journal d'activité (la cloche) pour une liste de changements. */
function activityEntries(found, now) {
  return found.filter((c) => c.ev).map((c, i) => ({
    id: `edt|${now}|${i}|${c.key}`, at: now, kind: "edt", type: c.type, day: c.ev.date, past: eventEnd(c.ev) <= now,
    title: `${CHANGE_LABELS_BG[c.type]} : ${c.ev.title}`,
    text: [fmtEvShort(c.ev)].concat(c.type !== "added" && c.type !== "cancelled" && c.details ? c.details : []).join(" — "),
  }));
}

root.UCA_EDTDIFF = { diffEvents, classRecord, activityEntries, eventKey, LABELS: CHANGE_LABELS_BG };
})(typeof self !== "undefined" ? self : globalThis);
