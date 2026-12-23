/* Calculs sur le relevé de notes, sans aucun accès à la page : moyennes, simulateur d'objectif,
   historique de la moyenne, séries pour le graphique. Chargé par l'agenda et par le service worker
   (l'historique s'enregistre à chaque synchro, agenda ouvert ou non).
   Format du relevé (voir parseNotesText dans background.js) :
   { ue: [{ label, coeff, note, matieres: [{ label, coeff, note, evals: [{ label, key, coeff, note, moy, maxi, mini }] }] }] }
   Les notes sont prises sur 20 (le relevé Odin donne « (sur 20.0) »). Une évaluation « (sur 12.0) » ou « (sur 25) » est
   ambiguë (la note affichée est-elle déjà ramenée sur 20 ?) : l'utilisateur choisit, évaluation par évaluation,
   (uca_scales : { "matière|évaluation": 20 | barème }) et applyScales() renvoie le relevé avec les notes ramenées sur 20. */
(function (root) {
"use strict";

const HISTORY_MAX = 300;

/* Moyenne pondérée des éléments qui ont une note et un coefficient ; null si aucun. */
function weightedAvg(items) {
  let sw = 0, sc = 0;
  items.forEach(({ note, coeff }) => { if (note == null || coeff == null) return; sw += note * coeff; sc += coeff; });
  return sc ? sw / sc : null;
}
// Odin ne remplit souvent la note de matière/UE qu'au jury de semestre : on la reconstruit depuis le
// niveau en dessous avec les coefficients du tableau (éval -> matière -> UE).
function matiereNote(m) { return m.note != null ? m.note : weightedAvg(m.evals || []); }
function ueNote(ue) { return ue.note != null ? ue.note : weightedAvg((ue.matieres || []).map((m) => ({ note: matiereNote(m), coeff: m.coeff }))); }
/* UE validées (moyenne d'UE >= 10) et non validées (< 10). Une UE sans aucune note n'est comptée ni dans l'un ni dans l'autre. */
function ueValidation(releve) {
  const out = { ok: 0, ko: 0, total: 0 };
  ((releve && releve.ue) || []).forEach((ue) => {
    const n = ueNote(ue);
    if (n == null || !isFinite(n)) return;
    out.total++;
    if (n >= 10) out.ok++; else out.ko++;
  });
  return out;
}
function generalAvg(releve) {
  if (!releve || !releve.ue || !releve.ue.length) return null;
  return weightedAvg(releve.ue.map((ue) => ({ note: ueNote(ue), coeff: ue.coeff })));
}

/* Évaluations à venir (sans note, avec coefficient) qui comptent vraiment : pas celles d'une matière
   ou d'une UE dont la note est déjà fixée par le jury. */
function pendingEvals(releve, scopeId) {
  const out = [], seen = new Set();
  ((releve && releve.ue) || []).forEach((ue) => {
    if (scopeId.startsWith("ue:") && scopeId.slice(3) !== ue.label) return;
    if (ue.note != null) return;
    (ue.matieres || []).forEach((m) => {
      if (scopeId.startsWith("mat:") && scopeId.slice(4) !== m.label) return;
      if (seen.has(m.label)) return; seen.add(m.label);
      if (m.note != null) return;
      (m.evals || []).forEach((e) => { if (e.note == null && e.coeff > 0) out.push(e); });
    });
  });
  return out;
}

/* Choix proposés dans le simulateur : la moyenne générale, puis chaque UE et chaque matière qui a
   encore au moins une évaluation à venir. */
function scopes(releve) {
  const list = [];
  if (pendingEvals(releve, "general").length) list.push({ id: "general", label: "Moyenne générale" });
  const seenMat = new Set();
  ((releve && releve.ue) || []).forEach((ue) => {
    if (pendingEvals(releve, "ue:" + ue.label).length) list.push({ id: "ue:" + ue.label, label: ue.label });
    (ue.matieres || []).forEach((m) => {
      if (seenMat.has(m.label)) return; seenMat.add(m.label);
      if (pendingEvals(releve, "mat:" + m.label).length) list.push({ id: "mat:" + m.label, label: m.label });
    });
  });
  return list;
}

function scopeValue(releve, scopeId) {
  if (scopeId === "general") return generalAvg(releve);
  if (scopeId.startsWith("ue:")) { const ue = releve.ue.find((u) => u.label === scopeId.slice(3)); return ue ? ueNote(ue) : null; }
  const label = scopeId.slice(4);
  for (const ue of releve.ue) { const m = (ue.matieres || []).find((x) => x.label === label); if (m) return matiereNote(m); }
  return null;
}

/* Valeur de la cible si toutes les évaluations à venir du périmètre valaient `x`. */
function valueIfAll(releve, scopeId, x) {
  const pending = new Set(pendingEvals(releve, scopeId));
  const filled = { ue: releve.ue.map((ue) => ({ ...ue, matieres: (ue.matieres || []).map((m) => ({ ...m, evals: (m.evals || []).map((e) => (pending.has(e) ? { ...e, note: x } : e)) })) })) };
  return scopeValue(filled, scopeId);
}

/* Quelle note faut-il sur les évaluations à venir pour atteindre `target` ?
   -> { status: "nothing" | "reached" | "impossible" | "needed", needed, current, max, pending, coeff }
   La même note est supposée à chaque évaluation à venir ; la valeur est monotone, d'où la dichotomie. */
function simulate(releve, scopeId, target) {
  const pending = pendingEvals(releve, scopeId);
  const base = { current: scopeValue(releve, scopeId), pending: pending.length, coeff: pending.reduce((s, e) => s + e.coeff, 0) };
  if (!pending.length) return { ...base, status: "nothing" };
  const at0 = valueIfAll(releve, scopeId, 0), at20 = valueIfAll(releve, scopeId, 20);
  if (at0 != null && at0 >= target) return { ...base, status: "reached", needed: 0 };
  if (at20 == null || at20 < target) return { ...base, status: "impossible", max: at20 };
  let lo = 0, hi = 20;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (valueIfAll(releve, scopeId, mid) >= target) hi = mid; else lo = mid; }
  let needed = Math.ceil(hi * 100) / 100;
  while (valueIfAll(releve, scopeId, needed) < target && needed < 20) needed = Math.round((needed + 0.01) * 100) / 100;
  return { ...base, status: "needed", needed: Math.min(20, needed) };
}

/* Projection du semestre : moyenne générale si toutes les évaluations à venir valaient x (x sur 20). */
function projection(releve, values) {
  if (!releve || !pendingEvals(releve, "general").length) return [];
  return values.map((x) => ({ x, avg: valueIfAll(releve, "general", x) })).filter((r) => r.avg != null);
}

/* Moyenne générale si les évaluations à venir d'une seule matière valaient x, les autres restant sans note. */
function generalIfFill(releve, matLabel, x) {
  const pending = new Set(pendingEvals(releve, "mat:" + matLabel));
  const filled = { ue: releve.ue.map((ue) => ({ ...ue, matieres: (ue.matieres || []).map((m) => ({ ...m, evals: (m.evals || []).map((e) => (pending.has(e) ? { ...e, note: x } : e)) })) })) };
  return generalAvg(filled);
}

/* Classement des matières à prioriser : celles dont les évaluations à venir peuvent le plus faire bouger la
   moyenne générale (levier = écart de moyenne générale entre 20 et 0 sur ces évaluations), avec la note à
   viser pour atteindre `target` dans la matière elle-même. Décroissant ; vide s'il ne reste rien à venir. */
function priorities(releve, target) {
  const out = [];
  scopes(releve).filter((sc) => sc.id.startsWith("mat:")).forEach((sc) => {
    const label = sc.id.slice(4), hi = generalIfFill(releve, label, 20), lo = generalIfFill(releve, label, 0);
    if (hi == null || lo == null) return;
    const sim = simulate(releve, sc.id, target);
    out.push({ label, pending: sim.pending, coeff: sim.coeff, lever: hi - lo, status: sim.status, needed: sim.needed == null ? null : sim.needed, max: sim.max == null ? null : sim.max, current: sim.current });
  });
  return out.sort((a, b) => b.lever - a.lever || a.label.localeCompare(b.label, "fr"));
}

/* Historique de la moyenne générale : un point seulement quand elle change. Renvoie la nouvelle liste,
   ou null s'il n'y a rien à ajouter. */
function nextHistory(history, releve, now) {
  const avg = generalAvg(releve);
  if (avg == null) return null;
  const rounded = Math.round(avg * 100) / 100, list = history || [];
  if (list.length && list[list.length - 1].avg === rounded) return null;
  return list.concat({ at: now, avg: rounded }).slice(-HISTORY_MAX);
}


/* Odin ne date pas les notes : on retient quand chaque note est vue pour la première fois (ou quand sa valeur change).
   Clé : "matière|évaluation" ("matière|" pour la note de matière, "UE|…" pour l'UE). Au tout premier relevé, tout compte
   comme ancien (at = 0). Ne modifie pas l'objet reçu : renvoie { seen, fresh }. Utilisé par l'extension, l'app Android et la PWA. */
function markSeen(previous, releve, now) {
  const seen = Object.assign({}, previous || {});
  // Relevé sans presque rien de commun avec les notes déjà vues (autre compte, autre semestre, liste perdue) : c'est un
  // nouveau point de départ, pas des dizaines de « nouvelles » notes.
  const keys = [];
  ((releve && releve.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
    if (m.note !== null && m.note !== undefined) keys.push(m.label + "|");
    (m.evals || []).forEach((e) => { if (e.note !== null && e.note !== undefined) keys.push(m.label + "|" + (e.key || e.label)); });
  }));
  const known = keys.filter((k) => previous && previous[k]).length;
  const restart = !!previous && keys.length >= 8 && known * 5 < keys.length;
  const at = previous && !restart ? now : 0;
  // Relevés vus avant le suivi des notes d'UE et des évaluations homonymes (« #2 ») : ces clés
  // apparaissent d'un coup sans être nouvelles — comptées comme anciennes une seule fois.
  const migrating = !!previous && seen.__v !== 2;
  seen.__v = 2;
  const fresh = [];
  const mark = (key, note, label) => {
    if (note === null || note === undefined) return;
    if (seen[key] && seen[key].note === note) return;
    const legacy = migrating && !seen[key] && (key.startsWith("UE|") || / #\d+$/.test(key));
    seen[key] = { note, at: legacy ? 0 : at };
    if (at && !legacy) fresh.push({ label, note, key });
  };
  ((releve && releve.ue) || []).forEach((ue) => {
    mark("UE|" + ue.label, ue.note, ue.label);
    (ue.matieres || []).forEach((m) => {
      mark(m.label + "|", m.note, m.label);
      const own = fresh.length && fresh[fresh.length - 1].key === m.label + "|" ? fresh.length - 1 : -1;
      (m.evals || []).forEach((e) => mark(m.label + "|" + (e.key || e.label), e.note, `${e.label.replace(/\s*\(sur[^)]*\)/i, "")} — ${m.label}`));
      // Une seule évaluation, de même valeur que la note de matière : une seule alerte, pas deux.
      if (own >= 0 && fresh.length === own + 2 && fresh[own + 1].note === fresh[own].note) fresh.splice(own, 1);
    });
  });
  return { seen, fresh };
}

/* Réunit deux historiques de moyenne (appareil + fichier importé) sans rien perdre : tri par date, jamais
   deux moyennes identiques de suite. */
function mergeHistory(a, b) {
  const all = [].concat(a || [], b || []).filter((p) => p && Number.isFinite(p.at) && Number.isFinite(p.avg)).sort((x, y) => x.at - y.at);
  const out = [];
  all.forEach((p) => {
    const last = out[out.length - 1];
    if (last && last.avg === p.avg) return;
    out.push({ at: p.at, avg: p.avg });
  });
  return out.slice(-HISTORY_MAX);
}

/* Réunit deux mémoires de « première apparition ». Même note : la date la plus ancienne connue gagne (une date vaut mieux
   que « déjà là », at = 0). Note différente : la version la plus récente gagne. */
function mergeSeen(a, b) {
  if (!a) return b || a;
  if (!b) return a;
  const out = Object.assign({}, a);
  Object.keys(b).forEach((k) => {
    const x = out[k], y = b[k];
    if (k === "__v" || !y || typeof y !== "object") { if (x === undefined) out[k] = y; return; }
    if (!x) { out[k] = y; return; }
    if (x.note !== y.note) { if ((y.at || 0) > (x.at || 0)) out[k] = y; return; }
    if (y.at > 0 && (!(x.at > 0) || y.at < x.at)) out[k] = y;
  });
  return out;
}

/* Reconstruit le passé de la courbe : Odin ne date pas les notes, mais l'extension retient depuis quand chaque évaluation est
   connue (notesSeen : "matière|évaluation" -> { at }, at = 0 pour les notes déjà là au premier relevé). On recalcule la moyenne
   générale telle qu'elle était à chaque date où une note est apparue (seules les évaluations connues à cette date comptent),
   puis on fusionne avec l'historique enregistré (un point par synchro qui a changé la moyenne). Renvoie [{ at, avg }]. */
function reconstructHistory(releve, notesSeen, history) {
  const stored = Array.isArray(history) ? history.filter((p) => p && Number.isFinite(p.at) && Number.isFinite(p.avg)) : [];
  const out = stored.slice();
  const seen = notesSeen || {};
  const times = [];
  ((releve && releve.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => (m.evals || []).forEach((e) => {
    const rec = seen[m.label + "|" + (e.key || e.label)];
    if (e.note != null && rec && rec.at > 0 && times.indexOf(rec.at) < 0) times.push(rec.at);
  })));
  times.sort((a, b) => a - b);
  const at = (t) => {
    const clone = { ue: ((releve && releve.ue) || []).map((ue) => ({ label: ue.label, coeff: ue.coeff, note: null, matieres: (ue.matieres || []).map((m) => ({
      label: m.label, coeff: m.coeff, note: null,
      evals: (m.evals || []).map((e) => { const rec = seen[m.label + "|" + (e.key || e.label)]; return rec && rec.at > t ? Object.assign({}, e, { note: null }) : e; }),
    })) })) };
    const v = generalAvg(clone);
    return v == null ? null : Math.round(v * 100) / 100;
  };
  const known = out.map((p) => p.at);
  // Point de départ : juste avant la première note datée (ce qui était déjà là au premier relevé).
  const rebuilt = times.length ? [times[0] - 1].concat(times) : [];
  rebuilt.forEach((t) => {
    if (known.some((k) => Math.abs(k - t) < 60000)) return;   // un vrai point de synchro existe déjà à ce moment
    const avg = at(t);
    if (avg != null) out.push({ at: t, avg });
  });
  out.sort((a, b) => a.at - b.at);
  // Pas deux points consécutifs identiques : la courbe ne montre que les changements.
  return out.filter((p, i) => i === 0 || p.avg !== out[i - 1].avg).slice(-HISTORY_MAX);
}

/* Évolution de la moyenne d'une UE, reconstruite comme la courbe générale : à chaque date où une note de l'UE est apparue,
   seules les évaluations déjà connues comptent. La dernière valeur est la moyenne actuelle (at = now). [{ at, avg, before? }]
   (before : état d'avant la première note datée, donc « avant le … »). */
function ueHistory(releve, notesSeen, label, now) {
  const ue = ((releve && releve.ue) || []).find((u) => u.label === label);
  if (!ue) return [];
  const seen = notesSeen || {};
  const recOf = (m, e) => seen[m.label + "|" + (e.key || e.label)];
  const times = [];
  (ue.matieres || []).forEach((m) => (m.evals || []).forEach((e) => {
    const rec = recOf(m, e);
    if (e.note != null && rec && rec.at > 0 && times.indexOf(rec.at) < 0) times.push(rec.at);
  }));
  times.sort((a, b) => a - b);
  const at = (t) => {
    const v = ueNote({ label: ue.label, coeff: ue.coeff, note: null, matieres: (ue.matieres || []).map((m) => ({ label: m.label, coeff: m.coeff, note: null,
      evals: (m.evals || []).map((e) => { const rec = recOf(m, e); return rec && rec.at > t ? Object.assign({}, e, { note: null }) : e; }) })) });
    return v == null ? null : Math.round(v * 100) / 100;
  };
  const out = [];
  if (times.length) {
    const start = at(times[0] - 1);
    if (start != null) out.push({ at: times[0], avg: start, before: true });
    times.forEach((t) => { const avg = at(t); if (avg != null) out.push({ at: t, avg }); });
  }
  const cur = ueNote(ue);
  if (cur != null) { const r = Math.round(cur * 100) / 100; if (!out.length || out[out.length - 1].avg !== r) out.push({ at: now, avg: r, now: true }); }
  return out;
}

/* Nombre d'UE validées (moyenne ≥ 10) à un instant t : seules les évaluations déjà vues à cette date comptent (comme la courbe).
   Renvoie { ok, ko, total }. */
function ueCountAt(releve, notesSeen, t) {
  const seen = notesSeen || {};
  return ueValidation({ ue: ((releve && releve.ue) || []).map((ue) => ({ label: ue.label, coeff: ue.coeff, note: null, matieres: (ue.matieres || []).map((m) => ({ label: m.label, coeff: m.coeff, note: null,
    evals: (m.evals || []).map((e) => { const rec = seen[m.label + "|" + (e.key || e.label)]; return rec && rec.at > t ? Object.assign({}, e, { note: null }) : e; }) })) })) });
}

/* Séries du graphique d'une matière : une barre par évaluation notée (note, moyenne de la classe). */
function matiereSeries(releve, label) {
  for (const ue of (releve && releve.ue) || []) {
    const m = (ue.matieres || []).find((x) => x.label === label);
    if (m) return (m.evals || []).filter((e) => e.note != null).map((e) => ({ key: e.key || e.label, label: e.label.replace(/\s*\(sur[^)]*\)/i, ""), note: e.note, moy: e.moy == null ? null : e.moy, coeff: e.coeff, maxi: e.maxi, mini: e.mini }));
  }
  return [];
}
function gradedMatieres(releve) {
  const out = [], seen = new Set();
  ((releve && releve.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
    if (seen.has(m.label)) return; seen.add(m.label);
    if ((m.evals || []).some((e) => e.note != null)) out.push(m.label);
  }));
  return out;
}

/* Barème écrit dans l'intitulé : « QCM1 (sur 12.0) » -> 12 ; null si absent. */
function maxOf(label) {
  const m = /\(\s*sur\s*(\d+(?:[.,]\d+)?)\s*\)/i.exec(String(label || ""));
  const n = m ? parseFloat(m[1].replace(",", ".")) : NaN;
  return n > 0 && Number.isFinite(n) ? n : null;
}
/* Clé d'une évaluation dans uca_scales (la même que celle des notes vues). */
function scaleKey(matLabel, ev) { return matLabel + "|" + (ev.key || ev.label); }

/* Copie du relevé où chaque évaluation dont l'utilisateur a choisi un barème autre que 20 est ramenée sur 20
   (note, moyenne, maxi, mini : × 20 / barème). Ajoute à chaque évaluation : max (barème de l'intitulé, ou null),
   choice (20, le barème, ou null si pas encore choisi), rawNote (note telle qu'écrite par Odin) et scaled.
   Les notes de matière et d'UE fixées par Odin ne sont pas gardées quand une de leurs évaluations est ramenée :
   elles sont recalculées avec les coefficients, pour que la moyenne suive le choix. Sans choix : relevé inchangé. */
function applyScales(releve, scales) {
  if (!releve || !Array.isArray(releve.ue)) return releve;
  const sc = scales && typeof scales === "object" ? scales : {};
  const scaled = Object.assign({}, releve, { ue: releve.ue.map((ue) => {
    let ueScaled = false;
    const matieres = (ue.matieres || []).map((m) => {
      let matScaled = false;
      const evals = (m.evals || []).map((e) => {
        const max = maxOf(e.label), out = Object.assign({}, e, { max, choice: null, rawNote: e.note, scaled: false });
        if (!max || max === 20) return out;
        const c = Number(sc[scaleKey(m.label, e)]);
        if (c === 20 || c === max) out.choice = c;
        if (out.choice === max && e.note != null) {
          const k = 20 / max;
          ["note", "moy", "maxi", "mini"].forEach((f) => { if (e[f] != null) out[f] = e[f] * k; });
          out.scaled = true; matScaled = true;
        }
        return out;
      });
      if (matScaled) ueScaled = true;
      return Object.assign({}, m, { evals }, matScaled ? { note: null } : {});
    });
    return Object.assign({}, ue, { matieres }, ueScaled ? { note: null } : {});
  }) });
  // Notes masquées par l'étudiant : rangées dans uca_scales sous « masque:<clé> », elles suivent ainsi partout les barèmes.
  return maskEvals(scaled, (key) => sc["masque:" + key] === true);
}

/* Écarte des moyennes les évaluations notées désignées par isMasked(clé) : note et coefficient vidés (elles ne comptent
   plus et ne passent pas pour « à venir »), valeurs gardées dans shownNote / shownCoeff pour l'affichage. Les notes de
   matière et d'UE fixées par Odin sont alors recalculées. */
function maskEvals(releve, isMasked) {
  if (!releve || !Array.isArray(releve.ue)) return releve;
  return Object.assign({}, releve, { ue: releve.ue.map((ue) => {
    let ueMasked = false;
    const matieres = (ue.matieres || []).map((m) => {
      let matMasked = false;
      const evals = (m.evals || []).map((e) => {
        if (e.note == null || !isMasked(scaleKey(m.label, e))) return e;
        matMasked = true;
        return Object.assign({}, e, { masked: true, shownNote: e.note, shownCoeff: e.coeff, note: null, coeff: null });
      });
      if (!matMasked) return m;
      ueMasked = true;
      return Object.assign({}, m, { evals, note: weightedAvg(evals) });   // moyenne recalculée, affichée tout de suite
    });
    return ueMasked ? Object.assign({}, ue, { matieres, note: ueNote({ matieres }) }) : ue;
  }) });
}


/* Compétences (UE) : « UE RT 1.1 - Assister l'administrateur du réseau » = département RT, semestre 1, compétence 1.
   Il faut 10/20 de moyenne à chaque UE ; la note d'une UE est celle d'Odin ou, à défaut, la moyenne pondérée de ses
   matières. Regroupées par année (BUT 1 = semestres 1 et 2...), avec la moyenne de chaque année et de chaque
   compétence sur l'année. */
const UE_RE = /^\s*UE\s+(?:([A-Za-zÀ-ÿ]+)\s+)?(\d+)\.(\d+)\s*[-–—:]?\s*(.*)$/;
function mean(list) { const v = list.filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }
/* Semestre d'une UE : « UE RT 2.3 » -> 2 ; à défaut, le semestre de la page d'Odin d'où elle vient. */
function semOf(ue) { const m = UE_RE.exec((ue && ue.label) || ""); return m ? +m[2] : (ue && ue.sem) || null; }
/* Moyenne entre UE : chaque UE pèse son propre coefficient (UE sans coefficient lisible : moyenne simple). */
function coeffMean(list) { const w = weightedAvg(list); return w != null ? w : mean(list.map((i) => i.note)); }
/* Année : les deux semestres, la moyenne de chaque compétence (UE 1.x et 2.x réunies) et la moyenne générale. */
function yearSummary(releve) {
  const ues = ((releve && releve.ue) || []).map((ue) => {
    const m = UE_RE.exec(ue.label || "");
    return { label: ue.label, sem: semOf(ue), idx: m ? +m[3] : null, coeff: ue.coeff, note: ueNote(ue) };
  }).filter((u) => u.sem != null);
  if (!ues.length) return null;
  const year = Math.ceil(Math.max(...ues.map((u) => u.sem)) / 2), sems = [2 * year - 1, 2 * year];
  const mine = ues.filter((u) => sems.includes(u.sem));
  const comps = [...new Set(mine.map((u) => u.idx).filter((i) => i != null))].sort((a, b) => a - b).map((idx) => {
    const of = mine.filter((u) => u.idx === idx);
    return { idx, parts: sems.map((s) => { const u = of.find((x) => x.sem === s); return u ? { note: u.note, coeff: u.coeff } : { note: null, coeff: null }; }), avg: coeffMean(of) };
  });
  return { year, sems, comps, semAvg: sems.map((s) => coeffMean(mine.filter((u) => u.sem === s))), avg: coeffMean(mine) };
}
function competences(releve) {
  const items = [], seen = new Set();
  ((releve && releve.ue) || []).forEach((ue) => {
    const m = UE_RE.exec(ue.label || ""); if (!m || seen.has(ue.label)) return; seen.add(ue.label);
    const sem = +m[2], idx = +m[3];
    items.push({ label: ue.label, dept: m[1], sem, idx, year: Math.ceil(sem / 2), title: m[4].trim(), short: `${m[1] ? m[1] + " " : ""}${sem}.${idx}`, coeff: ue.coeff, note: ueNote(ue) });
  });
  items.sort((a, b) => a.sem - b.sem || a.idx - b.idx);
  const years = [...new Set(items.map((i) => i.year))].sort((a, b) => a - b).map((year) => {
    const ues = items.filter((i) => i.year === year);
    const sems = [...new Set(ues.map((i) => i.sem))].map((sem) => ({ sem, ues: ues.filter((i) => i.sem === sem), avg: coeffMean(ues.filter((i) => i.sem === sem)) }));
    const comps = [...new Set(ues.map((i) => i.idx))].sort((a, b) => a - b).map((idx) => ({ idx, avg: coeffMean(ues.filter((i) => i.idx === idx)), count: ues.filter((i) => i.idx === idx && i.note != null).length }));
    return { year, ues, sems, comps, avg: coeffMean(ues) };
  });
  return { years, items };
}

/* Coefficient d'un examen depuis le relevé Odin : renvoyé UNIQUEMENT s'il est trouvé sans ambiguïté. */
function foldStr(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
function examCoeff(evTitle, releve) {
  if (!evTitle || !releve || !Array.isArray(releve.ue)) return null;
  const raw = String(evTitle);
  const fTitle = foldStr(raw);
  const codeM = /\b((?:R|SAE)\s*\d+(?:\.\d+)*)\b/i.exec(raw);
  const codeNorm = codeM ? foldStr(codeM[1].replace(/\s+/g, "")) : "";
  const subj = foldStr(raw.replace(/[\s\-–—:]+(exam\w*|ds\b.*|partiel\b.*|ctrl\b.*|contr[ôo]le\b.*|rattrapage\b.*)/i, "").trim());
  const byLabel = new Map();
  releve.ue.forEach((ue) => (ue.matieres || []).forEach((m) => {
    const ml = foldStr(m.label || "");
    const mCode = /\b((?:r|sae)\s*\d+(?:\.\d+)*)\b/i.exec(ml);
    const mCodeNorm = mCode ? mCode[1].replace(/\s+/g, "") : "";
    const hit = codeNorm ? (mCodeNorm === codeNorm) : (subj.length >= 3 && ml.includes(subj));
    if (!hit) return;
    const prev = byLabel.get(m.label);
    if (!prev) byLabel.set(m.label, { coeff: m.coeff, evals: m.evals || [], conflict: false });
    else if (prev.coeff !== m.coeff) prev.conflict = true;
  }));
  if (byLabel.size !== 1) return null;
  const entry = [...byLabel.values()][0];
  if (entry.conflict) return null;
  const evs = (entry.evals || []).filter((e) => e && e.coeff != null && isFinite(e.coeff) && e.coeff > 0);
  if (evs.length === 1) return evs[0].coeff;
  if (evs.length > 1) {
    const uniqCoeffs = [...new Set(evs.map((e) => e.coeff))];
    if (uniqCoeffs.length === 1) return uniqCoeffs[0];
    const matched = evs.filter((e) => {
      const el = foldStr(String(e.label || "").replace(/\s*\(sur[^)]*\)/i, "").trim());
      return el.length >= 2 && fTitle.includes(el);
    });
    const mCoeffs = [...new Set(matched.map((e) => e.coeff))];
    if (mCoeffs.length === 1) return mCoeffs[0];
    return null;
  }
  return entry.coeff != null && isFinite(entry.coeff) && entry.coeff > 0 ? entry.coeff : null;
}

/* Matière du relevé qui correspond à l'intitulé d'un examen, seulement si elle est unique. */
function examMatiere(title, releve) {
  const raw = String(title || ""), code = /\b((?:R|SA[ÉE])\s*\d+(?:\.\d+)*)\b/i.exec(raw);
  const norm = (c) => foldStr(c).replace(/\s+/g, "");
  const subj = foldStr(raw.replace(/[\s\-–—:]+(exam\w*|ds\b.*|partiel\b.*|ctrl\b.*|contr[ôo]le\b.*|rattrapage\b.*)/i, "").trim());
  const hits = new Map();
  ((releve && releve.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
    const mc = /\b((?:r|sae)\s*\d+(?:\.\d+)*)\b/i.exec(foldStr(m.label));
    if (code ? !!mc && norm(mc[1]) === norm(code[1]) : subj.length >= 3 && foldStr(m.label).includes(subj)) { if (!hits.has(m.label)) hits.set(m.label, m); }
  }));
  return hits.size === 1 ? [...hits.values()][0] : null;
}
/* Notes attendues : examens passés de l'emploi du temps (120 jours au plus) dont aucune note n'est arrivée depuis dans la même
   matière. Dans le doute (note sans date d'arrivée connue, matière introuvable ou ambiguë), l'examen n'est pas réclamé. */
function awaitedGrades(exams, releve, notesSeen, now) {
  const groups = new Map(), DAY = 86400000;
  (exams || []).forEach((ev) => {
    const end = new Date(ev.year, ev.month, ev.day, ev.endH, ev.endM).getTime();
    if (ev.cancelled || end > now || now - end > 120 * DAY) return;
    const m = examMatiere(ev.title, releve); if (!m || m.note != null) return;
    if (!groups.has(m.label)) groups.set(m.label, { m, list: [] });
    groups.get(m.label).list.push({ ev, end });
  });
  const out = [];
  groups.forEach(({ m, list }) => {
    const notes = (m.evals || []).filter((e) => e.note != null).map((e) => { const s = (notesSeen || {})[m.label + "|" + (e.key || e.label)]; return (s && s.at) || 0; }).sort((a, b) => a - b);
    list.sort((a, b) => a.end - b.end).forEach((x) => {
      const i = notes.findIndex((at) => !at || at >= x.end);
      if (i >= 0) { notes.splice(i, 1); return; }
      out.push({ ev: x.ev, matiere: m.label, days: Math.floor((now - x.end) / DAY) });
    });
  });
  return out.sort((a, b) => b.days - a.days);
}

/* Comparaison Semestre 1 / Semestre 2 : null si le relevé ne permet pas de distinguer les deux semestres. */
function semesterComparison(releve) {
  const { years } = competences(releve);
  if (!years.length) return null;
  // Cherche la dernière année ayant deux semestres distincts (impair / pair) tous deux notés.
  for (let i = years.length - 1; i >= 0; i--) {
    const sems = years[i].sems.filter((s) => s.avg != null);
    if (sems.length >= 2) {
      const s1 = sems[0], s2 = sems[1];
      const count = (sm) => {
        let ok = 0, ko = 0;
        sm.ues.forEach((u) => { if (u.note != null) { if (u.note >= 10) ok++; else ko++; } });
        return { ok, ko, total: ok + ko };
      };
      return {
        year: years[i].year,
        s1: Object.assign({ sem: s1.sem, avg: s1.avg }, count(s1)),
        s2: Object.assign({ sem: s2.sem, avg: s2.avg }, count(s2)),
        diff: Math.round((s2.avg - s1.avg) * 100) / 100,
      };
    }
  }
  return null;
}

root.UCA_GRADES = { semOf, yearSummary, ueCountAt, ueHistory, reconstructHistory, competences, examCoeff, awaitedGrades, semesterComparison, maxOf, scaleKey, applyScales, maskEvals, weightedAvg, matiereNote, ueNote, ueValidation, generalAvg, pendingEvals, scopes, simulate, projection, priorities, nextHistory, markSeen, mergeHistory, mergeSeen, matiereSeries, gradedMatieres };
})(self);
