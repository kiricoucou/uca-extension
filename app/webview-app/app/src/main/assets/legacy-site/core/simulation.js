/* Simulation du site : un BUT Informatique complet (BUT 1 à BUT 3, de septembre 2025 à juin 2028) avec emploi du temps,
   notes, absences, devoirs et notes Moodle, pour essayer le site sans extension ni application.
   Tout est inventé : des prénoms courants, des noms de famille fictifs, des salles tirées au sort. La logique, elle, est celle
   d'un vrai BUT : les ressources et SAÉ de chaque semestre, des cours magistraux en amphi, des TD en salle, des TP en salle
   informatique, des vacances, des jours fériés, une semaine d'examens en fin de semestre, un stage en fin d'année.
   Les données sont toujours les mêmes (tirage déterministe) ; seules les notes « du moment » dépendent de la date du jour.
   Chargé à la demande (page « Synchroniser » du site, ou clic sur Synchroniser en mode simulation) : ne fait rien tout seul. */
(function (root) {
"use strict";

const DAY = 86400000;
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const KEYS = ["uca_events", "uca_last_sync", "uca_app_imported_at", "uca_session_expired", "uca_settings", "uca_releve_notes", "uca_notes_seen",
  "uca_notes_history", "uca_edt_changes", "uca_activity", "uca_activity_seen", "uca_activity_dismissed", "uca_absences", "uca_tasks", "uca_moodle", "uca_profile", "uca_my_groups", "uca_simulation"];
const STASH = "uca_store_avant_simulation";

/* ---------------------------------------------------------------- tirage déterministe */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
let R = rng(20260101);
const pick = (arr) => arr[Math.floor(R() * arr.length)];
const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------------------------------------------------------------- enseignants : prénoms courants, noms fictifs */
const FEM = ["Sophie", "Camille", "Claire", "Nathalie", "Isabelle", "Émilie", "Laure", "Aurélie", "Hélène", "Céline", "Marion", "Delphine"];
const MAS = ["Thomas", "Nicolas", "Julien", "Antoine", "Karim", "Mathieu", "Olivier", "Laurent", "Sébastien", "Romain", "Yann", "Fabien"];
const NOMS = ["Vauquelin", "Castellane", "Aubertin", "Montclair", "Valdrac", "Lorrain-Sabot", "Peyrissac", "Haudebourg", "Marcillac", "Treville", "Escoffet", "Brissard", "Combelles", "Dorlhac", "Fontvieille",
  "Gerbaud", "Lacombrade", "Mauvezin", "Nogaret", "Quentrec", "Rochebrune", "Sauvagnac", "Tardivel", "Villemur", "Zanetti"];

/* ---------------------------------------------------------------- semestres : [code, intitulé, CM, TD, TP, UE]
   CM / TD / TP : 1 séance de 2 h chaque semaine, 0,5 une semaine sur deux, 0 aucune. UE : numéro de la compétence (1 à 6). */
const SEM_SRC = {
  1: { name: "S1", anne: 0, ue: ["Réaliser un développement d'application", "Optimiser des applications", "Administrer des systèmes informatiques communicants", "Gérer des données de l'information", "Conduire un projet", "Travailler dans une équipe informatique"], res: [
    ["R1.01", "Initiation au développement", 1, 1, 0.5, 1], ["R1.02", "Développement d'interfaces web", 1, 0.5, 0.5, 1], ["R1.03", "Introduction à l'architecture des ordinateurs", 0.5, 0.5, 0, 3],
    ["R1.04", "Introduction aux systèmes d'exploitation", 0.5, 0, 0.5, 3], ["R1.05", "Introduction aux bases de données et SQL", 1, 0.5, 0.5, 4], ["R1.06", "Mathématiques discrètes", 1, 1, 0, 2],
    ["R1.07", "Outils fondamentaux de l'analyse", 0.5, 0.5, 0, 2], ["R1.08", "Gestion de projet et des organisations", 0, 0.5, 0, 5], ["R1.09", "Économie durable et numérique", 0.5, 0, 0, 5],
    ["R1.10", "Anglais technique", 0, 1, 0, 6], ["R1.11", "Bases de la communication", 0, 0.5, 0, 6], ["R1.12", "Projet professionnel et personnel", 0, 0.5, 0, 6], ["SAÉ1.01", "Implémentation d'un besoin client", 0, 0, 1, 1]] },
  2: { name: "S2", anne: 0, ue: ["Réaliser un développement d'application", "Optimiser des applications", "Administrer des systèmes informatiques communicants", "Gérer des données de l'information", "Conduire un projet", "Travailler dans une équipe informatique"], res: [
    ["R2.01", "Développement orienté objets", 1, 1, 0.5, 1], ["R2.02", "Développement d'applications avec IHM", 1, 0.5, 0.5, 1], ["R2.03", "Qualité de développement", 0.5, 0.5, 0, 1],
    ["R2.04", "Communication et fonctionnement bas niveau", 0.5, 0, 0.5, 3], ["R2.05", "Introduction aux services réseaux", 1, 0.5, 0.5, 3], ["R2.06", "Exploitation d'une base de données", 1, 0.5, 0.5, 4],
    ["R2.07", "Graphes", 1, 1, 0, 2], ["R2.08", "Outils numériques pour les statistiques descriptives", 0.5, 0.5, 0, 4], ["R2.09", "Méthodes d'optimisation", 0.5, 0, 0, 2],
    ["R2.10", "Anglais", 0, 1, 0, 6], ["R2.11", "Communication, fonctionnement des organisations", 0, 0.5, 0, 6], ["R2.12", "Projet professionnel et personnel", 0, 0.5, 0, 5], ["SAÉ2.01", "Construction d'une application", 0, 0, 1, 1]] },
  3: { name: "S3", anne: 1, ue: ["Réaliser un développement d'application", "Optimiser des applications", "Administrer des systèmes informatiques communicants", "Gérer des données de l'information", "Conduire un projet", "Travailler dans une équipe informatique"], res: [
    ["R3.01", "Développement Web", 1, 1, 0.5, 1], ["R3.02", "Développement efficace", 1, 0.5, 0.5, 2], ["R3.03", "Analyse", 0, 1, 0, 5], ["R3.04", "Qualité de développement", 0.5, 0, 0.5, 1],
    ["R3.05", "Programmation système", 1, 0.5, 0.5, 3], ["R3.06", "Architecture des réseaux", 1, 0.5, 0.5, 3], ["R3.07", "SQL dans un langage de programmation", 0.5, 0.5, 0, 4],
    ["R3.08", "Probabilités", 0.5, 1, 0, 2], ["R3.09", "Cryptographie et sécurité", 0.5, 0, 0, 3], ["R3.10", "Management des systèmes d'information", 0.5, 0, 0, 5],
    ["R3.12", "Anglais", 0, 1, 0, 6], ["R3.13", "Communication professionnelle", 0, 0.5, 0, 6], ["SAÉ3.01", "Développement d'une application complexe", 0, 0, 1, 1]] },
  4: { name: "S4", anne: 1, ue: ["Réaliser un développement d'application", "Optimiser des applications", "Administrer des systèmes informatiques communicants", "Gérer des données de l'information", "Conduire un projet", "Travailler dans une équipe informatique"], res: [
    ["R4.01", "Architecture logicielle", 1, 1, 0.5, 1], ["R4.02", "Qualité et non-régression", 0.5, 0.5, 0.5, 1], ["R4.03", "Méthodes d'optimisation", 0.5, 1, 0, 2], ["R4.04", "Anglais", 0, 1, 0, 6],
    ["R4.05", "Communication interne", 0, 0.5, 0, 6], ["R4.06", "Management avancé des systèmes d'information", 1, 0.5, 0, 5], ["R4.07", "Programmation avancée", 1, 0.5, 0.5, 1],
    ["R4.08", "Virtualisation", 0.5, 0, 0.5, 3], ["R4.09", "Bases de données avancées", 1, 0.5, 0.5, 4], ["R4.10", "Complément web", 0.5, 0.5, 0.5, 1], ["SAÉ4.01", "Application en équipe pour un client", 0, 0, 1, 5]] },
  5: { name: "S5", anne: 2, ue: ["Réaliser un développement d'application", "Optimiser des applications", "Administrer des systèmes informatiques communicants", "Gérer des données de l'information", "Conduire un projet", "Travailler dans une équipe informatique"], res: [
    ["R5.01", "Développement avancé", 1, 1, 0.5, 1], ["R5.02", "Architectures et conception d'applications", 1, 0.5, 0.5, 1], ["R5.03", "Qualité algorithmique", 0.5, 1, 0, 2], ["R5.04", "Programmation multimédia", 0.5, 0.5, 0.5, 1],
    ["R5.05", "Automatisation de la chaîne de production", 0.5, 0, 0.5, 3], ["R5.06", "Initiation à la gestion d'entreprise", 1, 0.5, 0, 5], ["R5.07", "Droit et propriété intellectuelle", 0.5, 0.5, 0, 5],
    ["R5.08", "Anglais professionnel", 0, 1, 0, 6], ["R5.09", "Préparation à l'insertion professionnelle", 0, 0.5, 0, 6], ["R5.10", "Gestion avancée des données", 1, 0.5, 0.5, 4], ["SAÉ5.01", "Projet de fin d'études", 0, 0, 1.5, 5]] },
  6: { name: "S6", anne: 2, ue: ["Réaliser un développement d'application", "Optimiser des applications", "Administrer des systèmes informatiques communicants", "Gérer des données de l'information", "Conduire un projet", "Travailler dans une équipe informatique"], res: [
    ["R6.01", "Initiation à l'entrepreneuriat", 1, 0.5, 0, 5], ["R6.02", "Droit du numérique", 1, 0.5, 0, 5], ["R6.03", "Anglais professionnel", 0, 1, 0, 6], ["R6.04", "Veille technologique", 0.5, 0.5, 0, 6],
    ["R6.05", "Soutenance et rapport de stage", 0, 0.5, 0, 6], ["SAÉ6.01", "Suivi du projet de fin d'études", 0, 0, 1, 5]] },
};

/* ---------------------------------------------------------------- calendrier universitaire */
function easter(y) {   // algorithme de Meeus/Jones/Butcher
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, mo - 1, da);
}
const mondayOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const firstMondayFrom = (y, m, d) => { const x = new Date(y, m, d); return addDays(x, (8 - x.getDay()) % 7); };
let holidays = new Set(), Y0 = 2025;
function fillHolidays() {
  holidays = new Set();
  [Y0, Y0 + 1, Y0 + 2, Y0 + 3].forEach((y) => {
    [[0, 1], [4, 1], [4, 8], [6, 14], [7, 15], [10, 1], [10, 11], [11, 25]].forEach(([m, d]) => holidays.add(iso(new Date(y, m, d))));
    const p = easter(y); [1, 39, 50].forEach((n) => holidays.add(iso(addDays(p, n))));
  });
}
function breakWeeks() {   // lundis des semaines sans cours : Toussaint, Noël (2 semaines), février, Pâques (2 semaines)
  const s = new Set();
  for (let y = Y0; y <= Y0 + 3; y++) {
    s.add(iso(mondayOf(new Date(y, 9, 27))));
    s.add(iso(mondayOf(new Date(y, 11, 23)))); s.add(iso(addDays(mondayOf(new Date(y, 11, 23)), 7)));
    s.add(iso(mondayOf(new Date(y, 1, 24))));
    const p = mondayOf(easter(y)); s.add(iso(p)); s.add(iso(addDays(p, 7)));
  }
  return s;
}
let BREAKS = new Set();
const SLOTS = [   // [jour 0=lundi, début h, m, fin h, m] : mercredi après-midi libre (sport, tutorat), vendredi après-midi allégé
  [0, 8, 0, 10, 0], [0, 10, 15, 12, 15], [0, 13, 30, 15, 30], [0, 15, 45, 17, 45],
  [1, 8, 0, 10, 0], [1, 10, 15, 12, 15], [1, 13, 30, 15, 30], [1, 15, 45, 17, 45],
  [2, 8, 0, 10, 0], [2, 10, 15, 12, 15],
  [3, 8, 0, 10, 0], [3, 10, 15, 12, 15], [3, 13, 30, 15, 30], [3, 15, 45, 17, 45],
  [4, 8, 0, 10, 0], [4, 10, 15, 12, 15], [4, 13, 30, 15, 30],
];
const ROOMS = { CM: ["Amphi A", "Amphi B", "Amphi C"], TD: ["B101", "B102", "B104", "B203", "B205", "C002", "C007", "D12"], TP: ["Labo Info 1", "Labo Info 2", "Labo Info 3", "Labo Info 4", "Labo Réseau"] };

/* ---------------------------------------------------------------- emploi du temps type d'un semestre */
function layout(sem) {
  const units = [];   // { r, type, parity (0 chaque semaine, 1 impaires, 2 paires) }
  const alt = { TD: [], TP: [], CM: [] };
  sem.res.forEach((r) => ["CM", "TD", "TP"].forEach((t, i) => {
    const w = r[2 + i]; if (!w) return;
    for (let k = 0; k < Math.floor(w); k++) units.push({ r, type: t, parity: 0 });
    if (w % 1) alt[t].push({ r, type: t });
  }));
  const pairs = [];   // deux séances « une semaine sur deux » partagent un créneau, une semaine sur deux chacune
  const rest = [].concat(alt.CM, alt.TD, alt.TP);
  for (let i = 0; i < rest.length; i += 2) pairs.push([Object.assign({ parity: 1 }, rest[i]), rest[i + 1] ? Object.assign({ parity: 2 }, rest[i + 1]) : null]);
  const slots = shuffle(SLOTS.map((s, i) => i)), used = {};   // créneau -> séances
  const dayOf = (si) => SLOTS[si][0], order = { CM: 0, TD: 1, TP: 2 };
  const place = (list) => {
    const first = list[0].r;
    const free = (si) => {
      const cap = used[si] || [];
      if (list.length === 2 || list[0].parity === 0) return cap.length === 0;
      return cap.length < 2 && cap.every((u) => u.parity !== 0 && u.parity !== list[0].parity);
    };
    const sameDay = (si) => Object.keys(used).some((k) => dayOf(+k) === dayOf(si) && used[k].some((u) => u.r === first));
    // le CM précède le TD, qui précède le TP
    const orderOk = (si) => Object.keys(used).every((k) => used[k].every((u) => u.r !== first || (order[u.type] < order[list[0].type] ? dayOf(+k) <= dayOf(si) : order[u.type] > order[list[0].type] ? dayOf(+k) >= dayOf(si) : true)));
    const cands = slots.filter((si) => free(si) && !sameDay(si));
    const best = cands.find(orderOk) ?? cands[0] ?? slots.find(free) ?? slots[0];
    (used[best] = used[best] || []).push(...list);
    list.forEach((u) => { u.slot = best; u.room = pick(ROOMS[u.type]); });
  };
  units.filter((u) => u.type === "CM").forEach((u) => place([u]));
  units.filter((u) => u.type === "TD").forEach((u) => place([u]));
  units.filter((u) => u.type === "TP").forEach((u) => place([u]));
  pairs.forEach((p) => place(p.filter(Boolean)));
  return units.concat(pairs.flat().filter(Boolean));
}

/* ---------------------------------------------------------------- évaluations de chaque ressource (une par ~ 5 semaines) */
/* ---------------------------------------------------------------- semaine par semaine */
function semesterRange(n) {   // [premier lundi, dernier lundi de cours, lundi de la semaine d'examens]
  const sem = SEM_SRC[n], y0 = Y0 + sem.anne;
  if (n % 2 === 1) {
    const start = firstMondayFrom(y0, 8, 1), exam = mondayOf(new Date(y0 + 1, 0, 12));
    return [start, addDays(exam, -7), exam];
  }
  const start = addDays(mondayOf(new Date(y0 + 1, 0, 12)), 14);
  const exam = n === 2 ? mondayOf(new Date(y0 + 1, 4, 18)) : n === 4 ? mondayOf(new Date(y0 + 1, 3, 13)) : mondayOf(new Date(y0 + 1, 1, 23));
  return [start, addDays(exam, -7), exam];
}
function titleOf(r, type) { return `${r[0]} ${r[1]} ${type}`; }
/* ---------------------------------------------------------------- génération du monde (déterministe pour une graine et une année de départ) */
let SEM = null, events = [], EXAMS = [], profPool = [], profNext = 0;
const nextProf = () => profPool[profNext++ % profPool.length];
function generate(seed, y0) {
  R = rng(seed); Y0 = y0;
  fillHolidays(); BREAKS = breakWeeks();
  profPool = shuffle(NOMS.map((n, i) => (i % 2 === 0 ? "Mme " + FEM[(i >> 1) % FEM.length] + " " + n : "M. " + MAS[(i >> 1) % MAS.length] + " " + n))); profNext = 0;
  SEM = JSON.parse(JSON.stringify(SEM_SRC)); events = []; EXAMS = [];
  Object.values(SEM).forEach((s) => s.res.forEach((r) => { r.prof = nextProf(); r.prof2 = R() < 0.4 ? nextProf() : r.prof; }));
  Object.values(SEM).forEach((s) => { s.units = layout(s); });
  Object.values(SEM).forEach((s) => s.res.forEach((r) => {
    const n = r[0].startsWith("SAÉ") ? 2 : (r[2] + r[3] + r[4] >= 2 ? 3 : 2);
    r.evals = [];
    const names = r[0].startsWith("SAÉ") ? ["Livrable intermédiaire", "Soutenance"] : r[4] > 0 ? ["DS", "TP noté", "DS final"] : r[3] > 0 ? ["DS", "Contrôle", "DS final"] : ["QCM", "DS", "DS final"];
    for (let i = 0; i < n; i++) r.evals.push({ label: names[i] + " (sur 20.0)", coeff: i === n - 1 ? 2 : 1, rank: i, offset: 0.2 + (i + R() * 0.6) / n * 0.7, weekFrac: 0 });
  }));

  function addEvent(d, h1, m1, h2, m2, title, teacher, room) {
    events.push({ date: iso(d), year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), startH: h1, startM: m1, endH: h2, endM: m2, title, teacher, room, raw: title, color: "#888" });
  }
  for (let n = 1; n <= 6; n++) {
    const sem = SEM[n], [start, lastLesson, exam] = semesterRange(n);
    let wk = 0;
    for (let mon = new Date(start); mon <= lastLesson; mon = addDays(mon, 7), wk++) {
      if (BREAKS.has(iso(mon))) continue;
      const parity = (Math.round((mon.getTime() - start.getTime()) / (7 * DAY)) % 2 === 0) ? 1 : 2;
      sem.units.forEach((u) => {
        if (u.parity && u.parity !== parity) return;
        const [dow, h1, m1, h2, m2] = SLOTS[u.slot], d = addDays(mon, dow);
        if (holidays.has(iso(d))) return;
        let type = u.type;
        // un contrôle en cours de semestre à la place de la séance, aux semaines prévues pour la ressource
        const weeks = Math.max(1, Math.round((lastLesson.getTime() - start.getTime()) / (7 * DAY)));
        const hit = u.r.evals.some((e, i) => i < u.r.evals.length - 1 && Math.round(e.offset * weeks) === Math.round((mon.getTime() - start.getTime()) / (7 * DAY)) && (u.type === "TD" || (u.type === "CM" && !u.r[3] && !u.r[4]) || (u.type === "TP" && !u.r[3])));
        const title = hit ? `${u.r[0]} ${u.r[1]} DS Examen` : titleOf(u.r, type);
        addEvent(d, h1, m1, h2, m2, title, u.type === "TP" ? u.r.prof2 : u.r.prof, hit ? pick(ROOMS.CM) : u.room);
      });
    }
    // semaine d'examens : une épreuve par ressource évaluée, deux heures, en amphi
    const exSlots = shuffle(SLOTS.filter((s) => s[0] !== 4 || s[1] < 13).map((s, i) => i));
    sem.res.filter((r) => r[2] + r[3] + r[4] >= 1 || r[0].startsWith("SAÉ")).forEach((r, i) => {
      const si = exSlots[i % exSlots.length], s = SLOTS.filter((x) => x[0] !== 4 || x[1] < 13)[si], d = addDays(exam, s[0]);
      if (holidays.has(iso(d)) || r[0].startsWith("SAÉ")) return;
      EXAMS.push({ n, r, date: d });
      addEvent(d, s[1], s[2], s[3], s[4], `${r[0]} ${r[1]} DS Examen`, r.prof, pick(ROOMS.CM));
    });
  }
  /* stages : 8 semaines en fin de BUT 2, 16 semaines en fin de BUT 3 (jours ouvrés, hors jours fériés), puis la soutenance */
  [[addDays(semesterRange(4)[2], 7), 8, "Stage de deuxième année"], [addDays(semesterRange(6)[2], 7), 16, "Stage de fin d'études"]].forEach(([from, weeks, label]) => {
    for (let i = 0; i < weeks * 7; i++) {
      const d = addDays(from, i); if (d.getDay() === 0 || d.getDay() === 6 || holidays.has(iso(d))) continue;
      addEvent(d, 9, 0, 17, 0, label, "Maître de stage", "Entreprise");
    }
  });
  addEvent(new Date(Y0 + 3, 5, 22), 14, 0, 15, 0, "SAÉ6.01 Soutenance de stage", pick(profPool), "Amphi A");
  events.sort((a, b) => (a.date + pad(a.startH) + pad(a.startM)).localeCompare(b.date + pad(b.startH) + pad(b.startM)));

}

/* ---------------------------------------------------------------- réglages possibles de la simulation */
const LEVELS = { difficulte: 10.2, moyen: 12.8, brillant: 15.6 };
const ASSIDUITE = { parfaite: 1, normale: 8, irreguliere: 16 };   // nombre de déclarations d'absence
const ELEVES_PRENOMS = ["Léa", "Hugo", "Inès", "Noé", "Manon", "Yanis", "Jade", "Lucas", "Zoé", "Mathis", "Chloé", "Enzo", "Sarah", "Adam", "Camille", "Louis"];
const ELEVES_NOMS = ["Valmorin", "Chastenet", "Dubreuil-Lanoé", "Pellerin-Roche", "Montagnac", "Sorbier", "Tavernier-Lys", "Belcastel", "Fougerolle", "Aubagnac", "Lestrade-Vaux", "Marcenay"];
const academicYear = (d) => (d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1);
const clampYear = (y) => Math.min(3, Math.max(1, parseInt(y, 10) || 2));

/* Profil de l'étudiant fictif : tiré d'une graine à part pour ne pas changer l'emploi du temps quand on change juste le nom. */
function makeProfile(seed, year) {
  const r = rng((seed ^ 0x5bd1e995) >>> 0);
  const firstName = ELEVES_PRENOMS[Math.floor(r() * ELEVES_PRENOMS.length)], lastName = ELEVES_NOMS[Math.floor(r() * ELEVES_NOMS.length)];
  const plain = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]+/g, "-");
  return { name: `${firstName} ${lastName}`, firstName, lastName, id: "9" + String(Math.floor(r() * 9000000) + 1000000),
    formation: `BUT Informatique, ${year === 1 ? "1re" : year + "e"} année (simulation)`, email: `${plain(firstName)}.${plain(lastName)}@etu.simulation.invalid` };
}

/* Quelques changements d'emploi du temps déjà « arrivés » (cloche, notifications, couleurs de l'agenda). */
function makeChanges(evs, now) {
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), nowMs = now.getTime();
  const cand = evs.filter((e) => { const x = new Date(e.year, e.month, e.day).getTime(); return x >= dayStart + DAY && x <= dayStart + 8 * DAY && !/DS Examen|Stage|Soutenance/.test(e.title); });
  const changes = [], activity = [];
  if (cand.length < 4) return { changes, activity, events: evs };
  const snap = (e) => ({ date: e.date, year: e.year, month: e.month, day: e.day, startH: e.startH, startM: e.startM, endH: e.endH, endM: e.endM, title: e.title, room: e.room, teacher: e.teacher });
  const dshort = (e) => new Date(e.year, e.month, e.day).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  const rngTxt = (e) => `${pad(e.startH)}:${pad(e.startM)}–${pad(e.endH)}:${pad(e.endM)}`;
  const record = (type, e, before, details, hoursAgo) => {
    const at = nowMs - hoursAgo * 3600000, key = e.date + "_" + pad(e.startH) + ":" + pad(e.startM) + "_" + e.title;
    changes.push({ type, kinds: [type], details, before: before ? snap(before) : undefined, key, ev: e, at });
    const label = { cancelled: "Annulé", room: "Salle changée", teacher: "Enseignant changé" }[type];
    activity.push({ id: `edt|${at}|${activity.length}|${key}`, at, kind: "edt", type, day: e.date, past: false, title: `${label} : ${e.title}`,
      text: [`${dshort(e)} ${pad(e.startH)}:${pad(e.startM)}`].concat(type !== "cancelled" ? details : []).join(" — ") });
  };
  const pool = shuffle(cand), [a, b, c] = pool;
  { const o = snap(a); a.room = pick(ROOMS[/CM$/.test(a.title) ? "CM" : /TP$/.test(a.title) ? "TP" : "TD"].filter((x) => x !== a.room)); record("room", a, o, [`Salle : ${o.room} → ${a.room}`], 3); }
  { const o = snap(b); b.teacher = pick(profPool.filter((x) => x !== b.teacher)); record("teacher", b, o, [`Enseignant : ${o.teacher} → ${b.teacher}`], 11); }
  { const out = evs.filter((x) => x !== c); record("cancelled", c, null, [`${dshort(c)} ${rngTxt(c)}, salle ${c.room}`], 28); return { changes, activity, events: out }; }
}

/* ---------------------------------------------------------------- semestre en cours, relevé de notes */
function currentSemester(now) {
  for (let n = 1; n <= 6; n++) { const [start, , exam] = semesterRange(n); const end = addDays(exam, 7); if (now < end) return { n, start, exam }; }
  return { n: 6, start: semesterRange(6)[0], exam: semesterRange(6)[2] };
}
function semesterGradeDate(n, r, e) {   // date de la note : au prorata dans le semestre
  const [start, last, exam] = semesterRange(n), span = (last.getTime() - start.getTime());
  const base = e.rank === r.evals.length - 1 ? exam.getTime() + 2 * DAY : start.getTime() + span * Math.min(0.92, e.offset) + 2 * DAY;
  const d = new Date(base); d.setHours(14 + Math.floor(R() * 3), [0, 15, 30, 45][Math.floor(R() * 4)], 0, 0); return d.getTime();
}

/* opts : { seed, year (1 à 3 : année de BUT en cours), level ("difficulte" | "moyen" | "brillant"), assiduite ("parfaite" | "normale" | "irreguliere"), now } */
function build(opts) {
  opts = opts && typeof opts.getTime !== "function" ? opts : { now: opts };
  const now = opts.now || new Date(), nowMs = now.getTime();
  const seed = (parseInt(opts.seed, 10) || 20260101) >>> 0, year = clampYear(opts.year);
  const levelKey = LEVELS[opts.level] ? opts.level : "moyen", assKey = ASSIDUITE[opts.assiduite] ? opts.assiduite : "normale";
  generate(seed, academicYear(now) - (year - 1));
  const cur = currentSemester(now), sem = SEM[cur.n];
  const ev = (label, coeff, note, moy, maxi, mini) => ({ label, key: label, coeff, note, moy: note === null ? null : moy, maxi: note === null ? null : maxi, mini: note === null ? null : mini });
  const level = LEVELS[levelKey], seen = { __v: 2 }, gradeActivity = [];
  const ueMap = {};
  sem.res.forEach((r) => {
    const off = (R() - 0.5) * 5;
    const evals = r.evals.map((e) => {
      const when = semesterGradeDate(cur.n, r, e);
      if (when > nowMs) return ev(e.label, e.coeff, null);
      const note = Math.min(19.5, Math.max(2, Math.round((level + off + (R() - 0.5) * 6) * 2) / 2));
      const moy = Math.round((10.4 + R() * 2.4) * 10) / 10, maxi = Math.min(20, Math.round((Math.max(note, moy) + 1 + R() * 3) * 2) / 2), mini = Math.max(0, Math.round((moy - 4 - R() * 3) * 2) / 2);
      const x = ev(e.label, e.coeff, note, moy, maxi, Math.min(mini, note));
      seen[r[0] + " : " + r[1] + "|" + e.label] = { at: when, note };
      if (nowMs - when < 6 * DAY) gradeActivity.push({ id: `grade|${when}|${r[0]}`, at: when, kind: "grade", type: "grade", title: "Nouvelle note", text: `${r[0]} ${e.label.replace(/ \(sur.*/, "")} : ${String(note).replace(".", ",")}` });
      return x;
    });
    const coeff = r[0].startsWith("SAÉ") ? 3 : (r[2] + r[3] + r[4] >= 2 ? 3 : r[2] + r[3] + r[4] >= 1 ? 2 : 1);
    (ueMap[r[5]] = ueMap[r[5]] || []).push({ label: `${r[0]} : ${r[1]}`, coeff, evals });
  });
  const ueList = Object.keys(ueMap).map(Number).sort().map((k) => ({ label: `UE ${cur.n}.${k} ${sem.ue[k - 1]}`, coeff: ueMap[k].reduce((s, m) => s + m.coeff, 0), matieres: ueMap[k] }));
  const releve = { ue: ueList.map((u) => ({ label: u.label, coeff: u.coeff, note: null, matieres: u.matieres.map((m) => ({ label: m.label, coeff: m.coeff, note: null, evals: m.evals })) })) };

  // absences : réparties sur les 9 derniers mois (le nombre dépend de l'assiduité choisie)
  const MOTIFS = [["Certificat médical (consultation)", "justifiee"], ["Rendez-vous médical (certificat fourni)", "justifiee"], ["Retard de transport (grève attestée)", "justifiee"], ["Convocation officielle (journée défense)", "justifiee"],
    ["Entretien de stage (convocation de l'entreprise)", "justifiee"], ["Raison personnelle", "refusee"], ["Panne de réveil", "refusee"], ["Certificat médical (envoyé hier)", "attente"]];
  const declarations = [];
  const lessonDays = events.filter((e) => new Date(e.year, e.month, e.day).getTime() < nowMs - DAY && nowMs - new Date(e.year, e.month, e.day).getTime() < 270 * DAY);
  const chosen = shuffle(lessonDays.filter((e) => e.startH === 8)).slice(0, ASSIDUITE[assKey]).sort((a, b) => a.date.localeCompare(b.date));
  chosen.forEach((e, i) => {
    const [motif, statut] = MOTIFS[i % MOTIFS.length], day0 = new Date(e.year, e.month, e.day);
    const half = i % 3 === 1 ? [13, 17] : i % 3 === 2 ? [8, 17] : [8, 12];
    const a = new Date(day0); a.setHours(half[0], 0, 0, 0); const b = new Date(day0); b.setHours(half[1], 0, 0, 0);
    declarations.push({ debut: a.getTime(), fin: b.getTime(), depose: a.getTime() + DAY, motif, statut, statutLibelle: statut === "justifiee" ? "Justifiée" : statut === "refusee" ? "Refusée" : "En attente" });
  });
  const refused = declarations.filter((d) => d.statut === "refusee");
  const absences = { declarees: declarations.length, justifiees: declarations.filter((d) => d.statut === "justifiee").length, nonJustifiees: refused.length, avecMotifs: declarations.length,
    journeesNonJustifiees: new Set(refused.map((d) => new Date(d.debut).toDateString())).size, declarations };

  // devoirs : les prochains travaux à rendre, avec les ressources du semestre en cours
  const dowNow = (now.getDay() + 6) % 7, dayN = (n) => iso(addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), n));
  const rs = sem.res.filter((r) => r[3] > 0 || r[4] > 0 || r[0].startsWith("SAÉ"));
  const tasks = [
    { id: "sim-t1", title: `Rendre le compte rendu de ${rs[0][0]}`, subject: rs[0][0], due: dayN(1), done: false, created: 1 },
    { id: "sim-t2", title: `Réviser le DS de ${rs[1 % rs.length][0]}`, subject: rs[1 % rs.length][0], due: dayN(Math.max(2, 4 - dowNow)), done: false, created: 2 },
    { id: "sim-t3", title: `Préparer la soutenance de ${rs[rs.length - 1][0]}`, subject: rs[rs.length - 1][0], due: dayN(9), done: false, created: 3 },
    { id: "sim-t4", title: `Pousser le projet de ${rs[2 % rs.length][0]} sur le dépôt`, subject: rs[2 % rs.length][0], due: dayN(-2), done: true, created: 4 },
  ];

  // notes Moodle : quelques notes en attente de validation, le reste déjà validé
  const items = {}; let cid = 4100;
  sem.res.filter((r) => r[3] > 0 || r[4] > 0).slice(0, 5).forEach((r, i) => {
    cid += 7;
    const acts = [["Quiz de cours", "quiz", 15.5], ["Rendu de TP", "assign", 13], ["Devoir à la maison", "assign", 17]].slice(0, i < 2 ? 3 : 2);
    acts.forEach(([title, type, note20], k) => {
      const id = "MDL|" + cid + "|" + title.toLowerCase();
      const pending = (i + k) % 4 === 0;
      items[id] = { id, courseId: String(cid), course: `${r[0]} ${r[1]}`, title, type, raw: note20, max: 20, note20, feedback: k === 1 ? "Bon travail, attention à la présentation des résultats." : "",
        matiere: `${r[0]} : ${r[1]}`, coeff: 1, status: pending ? "pending" : "validated", at: nowMs - (3 + i * 5 + k * 2) * DAY, decidedAt: pending ? undefined : nowMs - (2 + i * 5) * DAY };
    });
  });
  const moodle = { sync: now.toISOString(), items };

  const ch = makeChanges(events, now);
  return {
    uca_events: ch.events.slice(), uca_last_sync: now.toISOString(), uca_session_expired: false,
    uca_settings: { absenceAlert: 3, noteNewDays: 2 }, uca_releve_notes: releve, uca_notes_seen: seen, uca_notes_history: [], uca_edt_changes: ch.changes,
    uca_activity: ch.activity.concat(gradeActivity).sort((a, b) => b.at - a.at), uca_absences: absences, uca_tasks: tasks, uca_moodle: moodle,
    uca_profile: makeProfile(seed, year), uca_my_groups: ["Groupe TP2 (fictif)"],
    uca_simulation: { created: now.toISOString(), semester: cur.n, year, seed, level: levelKey, assiduite: assKey, version: 2 },
  };
}

/* ---------------------------------------------------------------- mise en place / retrait (stockage du site) */
const store = () => root.chrome && root.chrome.storage && root.chrome.storage.local;
const storeGet = (keys) => new Promise((ok) => store().get(keys, ok));
const storeSet = (o) => new Promise((ok) => store().set(o, ok));
const storeRemove = (k) => new Promise((ok) => store().remove(k, ok));

async function create(opts) {
  const before = await storeGet(KEYS);
  if (!before.uca_simulation && ["uca_events", "uca_releve_notes", "uca_tasks", "uca_moodle"].some((k) => before[k] !== undefined && before[k] !== null)) {
    try { localStorage.setItem(STASH, JSON.stringify(before)); } catch (e) { /* stockage plein : tant pis, la page prévient avant */ }
  }
  await storeRemove(KEYS);
  await storeSet(build(opts));
}
async function remove() {
  await storeRemove(KEYS);
  let back = null; try { back = JSON.parse(localStorage.getItem(STASH) || "null"); localStorage.removeItem(STASH); } catch (e) { back = null; }
  if (back && typeof back === "object") { delete back.uca_simulation; await storeSet(back); }
}
const isActive = async () => !!(await storeGet(["uca_simulation"])).uca_simulation;
const hasStash = () => { try { return !!localStorage.getItem(STASH); } catch (e) { return false; } };
/* Un autre profil : nouvelle graine, mêmes autres réglages (pour le bouton « Un autre profil » de l'assistant). */
const randomSeed = () => 1 + Math.floor(Math.random() * 0x7fffffff);
const preview = (opts) => { const d = build(opts); return { profile: d.uca_profile, sim: d.uca_simulation, events: d.uca_events.length }; };

root.UCA_SIM = { build, create, remove, isActive, hasStash, randomSeed, preview, makeProfile, LEVELS: Object.keys(LEVELS), ASSIDUITE: Object.keys(ASSIDUITE), keys: KEYS,
  get _events() { return events; }, get _sem() { return SEM; } };
})(typeof window !== "undefined" ? window : globalThis);
