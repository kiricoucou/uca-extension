/* Suivi des absences : à chaque synchronisation, les compteurs d'Odin (et la liste des déclarations) sont comparés à ceux
   de la synchronisation précédente. S'il y a une différence, une ligne d'historique est ajoutée : « entre telle date et heure
   et telle date et heure », avec la variation de chaque compteur et les absences qui sont apparues ou ont disparu.
   Fonctionne même avec une synchronisation par heure : l'intervalle est celui entre deux synchros, à la minute près.
   Le premier relevé est un point de départ : il ne crée aucune ligne. Aucune donnée n'est envoyée : tout reste dans
   chrome.storage.local (clé uca_absence_track, propre à chaque compte), sans limite de durée. */
(function (root) {
"use strict";

const COUNTERS = [
  { key: "declarees", label: "Déclarées" },
  { key: "justifiees", label: "Justifiées" },
  { key: "nonJustifiees", label: "Non justifiées" },
  { key: "avecMotifs", label: "Motif présenté" },
  { key: "journeesNonJustifiees", label: "Journées non justifiées" },
];
const KEY = "uca_absence_track";

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const pad = (n) => String(n).padStart(2, "0");

/* État utile d'un relevé d'absences : compteurs et déclarations (version allégée). */
function snapshot(abs) {
  const counts = {};
  COUNTERS.forEach((c) => { counts[c.key] = abs && isNum(abs[c.key]) ? abs[c.key] : null; });
  const decl = abs && Array.isArray(abs.declarations)
    ? abs.declarations.filter((d) => d && isNum(d.debut)).map((d) => ({ debut: d.debut, fin: isNum(d.fin) ? d.fin : d.debut, motif: d.motif ? String(d.motif).slice(0, 160) : "", statut: d.statut || "", statutLibelle: d.statutLibelle ? String(d.statutLibelle).slice(0, 60) : "" }))
    : null;
  return { counts, decl };
}

const declKey = (d) => d.debut + "|" + d.fin;
const plural = (n, one, many) => n + " " + (n > 1 ? many : one);

/* Phrase qui explique la variation (en plus des chiffres). */
function explain(delta, added, removed, changed) {
  const out = [];
  const nj = delta.nonJustifiees || 0, j = delta.justifiees || 0, dec = delta.declarees || 0, mot = delta.avecMotifs || 0;
  if (nj < 0 && j > 0) { const k = Math.min(-nj, j); out.push(k === 1 ? "Une absence non justifiée est devenue justifiée." : k + " absences non justifiées sont devenues justifiées."); }
  else if (nj > 0 && j < 0) { const k = Math.min(nj, -j); out.push(k === 1 ? "Une absence justifiée est redevenue non justifiée." : k + " absences justifiées sont redevenues non justifiées."); }
  else {
    if (nj > 0) out.push(plural(nj, "absence non justifiée en plus.", "absences non justifiées en plus."));
    if (nj < 0) out.push(plural(-nj, "absence non justifiée en moins.", "absences non justifiées en moins."));
    if (j > 0) out.push(plural(j, "absence justifiée en plus.", "absences justifiées en plus."));
    if (j < 0) out.push(plural(-j, "absence justifiée en moins.", "absences justifiées en moins."));
  }
  if (dec > 0) out.push(plural(dec, "absence déclarée en plus.", "absences déclarées en plus."));
  if (dec < 0) out.push(plural(-dec, "absence déclarée en moins.", "absences déclarées en moins."));
  if (mot > 0) out.push(plural(mot, "motif présenté en plus.", "motifs présentés en plus."));
  if (mot < 0) out.push(plural(-mot, "motif présenté en moins.", "motifs présentés en moins."));
  if (added.length) out.push(plural(added.length, "déclaration apparue.", "déclarations apparues."));
  if (removed.length) out.push(plural(removed.length, "déclaration disparue.", "déclarations disparues."));
  if (changed.length) out.push(plural(changed.length, "déclaration dont le statut a changé.", "déclarations dont le statut a changé."));
  return out;
}

/* Différence entre deux états (renvoie null s'il n'y en a pas). from/to : heures des deux synchronisations (ms). */
function diff(prev, next, from, to) {
  const delta = {}, before = {}, after = {};
  COUNTERS.forEach((c) => {
    const a = prev.counts[c.key], b = next.counts[c.key];
    before[c.key] = a; after[c.key] = b;
    if (isNum(a) && isNum(b) && a !== b) delta[c.key] = b - a;
  });
  const added = [], removed = [], changed = [];
  if (prev.decl && next.decl) {
    const pm = new Map(prev.decl.map((d) => [declKey(d), d])), nm = new Map(next.decl.map((d) => [declKey(d), d]));
    next.decl.forEach((d) => { const o = pm.get(declKey(d)); if (!o) added.push(d); else if (o.statut !== d.statut || o.motif !== d.motif) changed.push({ debut: d.debut, fin: d.fin, motif: d.motif, from: o.statut || o.statutLibelle, to: d.statut || d.statutLibelle, statut: d.statut, statutLibelle: d.statutLibelle }); });
    prev.decl.forEach((d) => { if (!nm.has(declKey(d))) removed.push(d); });
  }
  if (!Object.keys(delta).length && !added.length && !removed.length && !changed.length) return null;
  return { id: "abs|" + to, from, to, delta, before, after, added, removed, changed, notes: explain(delta, added, removed, changed) };
}

/* Nouvel historique après une synchronisation à l'heure `now`. `track` : valeur enregistrée (ou null). Ne modifie pas `track`. */
function update(track, abs, now) {
  if (!abs) return track || null;
  const snap = snapshot(abs);
  const known = COUNTERS.some((c) => snap.counts[c.key] !== null);
  if (!known) return track || null;
  if (!track || !track.last || !track.last.counts) {
    return { v: 1, start: { at: now, counts: snap.counts, decl: snap.decl ? snap.decl.length : null }, last: { at: now, counts: snap.counts, decl: snap.decl }, entries: [] };
  }
  const at = Math.max(now, track.last.at);   // jamais d'intervalle à l'envers (horloge changée)
  const entry = diff(track.last, snap, track.last.at, at);
  const entries = Array.isArray(track.entries) ? track.entries.slice() : [];
  if (entry) entries.push(entry);
  return { v: 1, start: track.start || { at: track.last.at, counts: track.last.counts, decl: null }, last: { at, counts: snap.counts, decl: snap.decl }, entries };
}

/* ------------------------------ affichage ------------------------------ */
function fmtDate(ms) {
  const d = new Date(ms);
  return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}
function fmtRange(from, to) { return "Entre le " + fmtDate(from) + " et le " + fmtDate(to); }
function signed(n) { return n > 0 ? "+" + n : n < 0 ? "−" + Math.abs(n) : "0"; }

function weekStart(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/* Totaux par période (« week » | « month » | « year » = année scolaire de septembre à août), de la plus récente à la plus ancienne. */
function group(entries, mode) {
  const map = new Map();
  (entries || []).forEach((e) => {
    const d = new Date(e.to);
    let key, label, sort;
    if (mode === "week") { const w = weekStart(d); sort = w.getTime(); key = "w" + sort; label = "Semaine du " + w.getDate() + " " + SHORT[w.getMonth()] + " " + w.getFullYear(); }
    else if (mode === "year") { const y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1; sort = y; key = "y" + y; label = "Année " + y + "-" + (y + 1); }
    else { sort = d.getFullYear() * 12 + d.getMonth(); key = "m" + sort; label = MONTHS[d.getMonth()].charAt(0).toUpperCase() + MONTHS[d.getMonth()].slice(1) + " " + d.getFullYear(); }
    let g = map.get(key);
    if (!g) { g = { key, label, sort, delta: {}, count: 0 }; map.set(key, g); }
    g.count++;
    COUNTERS.forEach((c) => { if (e.delta && e.delta[c.key]) g.delta[c.key] = (g.delta[c.key] || 0) + e.delta[c.key]; });
  });
  return Array.from(map.values()).sort((a, b) => b.sort - a.sort);
}

root.UCA_ABSTRACK = { KEY, COUNTERS, snapshot, diff, update, group, fmtDate, fmtRange, signed };
})(typeof self !== "undefined" ? self : window);
