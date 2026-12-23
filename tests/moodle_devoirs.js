// Devoirs et quiz du calendrier Moodle (core/moodle.js, core/moodle-scan.js) : node tests/moodle_devoirs.js
// Structure relevée sur le Moodle de l'UCA (Moodle 4, décembre 2026) ; intitulés inventés.
const path = require("path");
require(path.join(__dirname, "..", "core", "moodle.js"));
require(path.join(__dirname, "..", "core", "moodle-scan.js"));
const M = globalThis.UCA_MOODLE, S = globalThis.UCA_MOODLE_SCAN;
let fails = 0, total = 0;
const check = (name, ok, detail) => { total++; if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + name + (!ok ? " — " + JSON.stringify(detail === undefined ? null : detail).slice(0, 500) : "")); };
const O = "https://moodle2026.uca.fr";
const sec = (y, m, d, h, mi) => Math.floor(new Date(y, m, d, h || 0, mi || 0).getTime() / 1000);
const now = new Date(2026, 9, 5, 12).getTime();
const event = (id, mod, type, title, ts, hm, course = "R107 - Fondamentaux de la programmation (R&amp;T1)", cm = 500 + id) => `<div data-type="event" data-course-id="42" data-event-id="${id}" class="event mt-3" data-event-component="${mod}" data-event-eventtype="${type}" data-eventtype-course="1" data-event-title="${title}" data-event-count="1">
 <div class="card rounded"><div class="box card-header"><h3 class="name d-inline-block">${title}</h3></div><div class="description card-body">
 <div class="row"><div class="col-1"><i class="icon fa fa-clock-o" title="Quand"></i></div><div class="col-11"><a href="${O}/calendar/view.php?view=day&amp;time=${ts}">vendredi 9 octobre</a>, ${hm}</div></div>
 <div class="row mt-1"><div class="col-1"><i title="Type d’événement"></i></div><div class="col-11">Événement de cours</div></div>
 <div class="row mt-1"><div class="col-1"><i title="Cours"></i></div><div class="col-11"><a href="${O}/course/view.php?id=42">${course}</a></div></div></div>
 <div class="card-footer text-end"><a href="${O}/mod/${mod.slice(4)}/view.php?id=${cm}&amp;action=editsubmission" class="card-link">Ajouter un travail</a></div></div></div>`;
const wrap = (x) => `<div class="calendarwrapper" data-view="x">${x}</div>`;
const month = (days) => wrap(`<table>${days.map(([ts, n]) => `<td class="day text-sm-center" data-day-timestamp="${ts}" data-day="1">${n ? '<a data-action="view-event" data-event-id="1" href="#">x</a>' : ""}</td>`).join("")}</table>`);

(async () => {
  const rendu = event(1, "mod_assign", "due", "Compte rendu &quot;TP1&quot; doit être rendu", sec(2026, 9, 9, 23), "23:00");
  let l = M.parseDeadlines(wrap(rendu + event(2, "mod_quiz", "open", "Quiz A", sec(2026, 9, 9, 8), "08:00") + event(3, "mod_quiz", "close", "Quiz A se termine", sec(2026, 9, 9), "18:30") + event(4, "core", "site", "Portes ouvertes", sec(2026, 9, 9), "10:00")), O);
  check("rendu et fermeture de quiz lus ; ouverture et événement du site ignorés", l.map((x) => x.id).join() === "1,3", l);
  check("titre décodé, sans « doit être rendu »", l[0].title === 'Compte rendu "TP1"' && l[1].title === "Quiz A", l);
  check("cours, date et heure exactes (même si le lien ne donne que le jour)", l[0].course.startsWith("R107 - ") && l[0].at === new Date(2026, 9, 9, 23).getTime() && l[1].at === new Date(2026, 9, 9, 18, 30).getTime(), l);
  check("lien du devoir : page du devoir sur Moodle, sans autre paramètre", l[0].url === O + "/mod/assign/view.php?id=501", l[0].url);
  check("page vide ou inconnue : rien", M.parseDeadlines("", O).length === 0 && M.parseDeadlines("<div data-type=\"event\" data-event-id=\"x\">", O).length === 0);

  let m = M.mergeDeadlines([{ id: "a", title: "Moi", done: false }], [], l, now);
  check("ajoutés aux devoirs, le mien est gardé", m.added === 2 && m.tasks.length === 3 && m.tasks[1].due === "2026-10-09" && m.tasks[1].title === 'Compte rendu "TP1" (23:00)' && m.tasks[2].title === "Quiz A (18:30)" && m.tasks[1].subject === "R107", m.tasks);
  check("quiz dont le titre ne le dit pas : précisé", M.mergeDeadlines([], [], [Object.assign({}, l[1], { title: "Chapitre 2" })], now).tasks[0].title === "Quiz : Chapitre 2 (18:30)");
  let again = M.mergeDeadlines(m.tasks, m.seen, l, now);
  check("deuxième lecture : aucun doublon", again.added === 0 && again.changed === 0 && again.tasks.length === 3);
  const less = m.tasks.filter((t) => t.id !== "moodle-1");
  check("supprimé par la personne : ne revient jamais", M.mergeDeadlines(less, m.seen, l, now).tasks.length === 2);
  const doneList = m.tasks.map((t) => t.id === "moodle-1" ? Object.assign({}, t, { done: true, url: "https://exemple.fr/x" }) : t);
  const moved = M.mergeDeadlines(doneList, m.seen, [Object.assign({}, l[0], { at: new Date(2026, 9, 12, 8).getTime() })], now);
  const t1 = moved.tasks.find((t) => t.id === "moodle-1");
  check("date reportée par le prof : mise à jour, « terminé » et mon lien gardés", moved.changed === 1 && t1.due === "2026-10-12" && t1.done && t1.url === "https://exemple.fr/x", t1);
  const mid = M.mergeDeadlines([], [], [Object.assign({}, l[0], { at: new Date(2026, 9, 9, 0, 0).getTime() })], now).tasks[0];
  check("minuit : à rendre la veille au soir", mid.due === "2026-10-08" && mid.title.endsWith("(avant minuit)"), mid);
  check("échéance déjà passée : pas ajoutée", M.mergeDeadlines([], [], [Object.assign({}, l[0], { at: now - 1 })], now).tasks.length === 0);
  check("liste pleine (200) : rien d'écrasé", M.mergeDeadlines(Array.from({ length: 200 }, (_, i) => ({ id: "t" + i })), [], l, now).tasks.length === 200);

  // Lecture du calendrier : « à venir », puis trois mois, puis les jours marqués.
  const calls = [], d1 = sec(2026, 9, 9), d2 = sec(2026, 10, 20), old = sec(2026, 9, 1);
  const get = async (p) => {
    calls.push(p);
    const html = p.includes("upcoming") ? wrap(rendu) : p.includes("view=month") ? month(calls.filter((c) => c.includes("month")).length === 1 ? [[old, 1], [d1, 1], [d1 + 86400, 0]] : calls.filter((c) => c.includes("month")).length === 2 ? [[d2, 1]] : [])
      : p.endsWith("time=" + d2) ? wrap(event(9, "mod_assign", "due", "Projet doit être rendu", sec(2026, 10, 20, 17), "17:00")) : wrap(rendu);
    return { status: 200, url: O + p, html };
  };
  const env = { origin: O, get }, nosleep = async () => {};
  l = await S.readCalendar(env, now, nosleep);
  check("échéance lointaine trouvée par la vue du mois, sans doublon", l.map((x) => x.id).join() === "1,9", l);
  check("six pages seulement, jamais un jour passé ou vide", calls.length === 6 && !calls.some((c) => c.endsWith("time=" + old)), calls);
  check("calendrier refusé, en panne ou connexion perdue : null, rien ne casse", (await S.readCalendar({ origin: O, get: async () => { throw new Error("x"); } }, now, nosleep)) === null
    && (await S.readCalendar({ origin: O, get: async () => ({ status: 200, url: "https://ent.uca.fr/cas/login", html: "" }) }, now, nosleep)) === null);
  console.log(`\n${total - fails}/${total} vérifications OK`);
  process.exit(fails ? 1 : 0);
})();
