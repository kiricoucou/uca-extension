/* Design Quai : tableau de départs de gare, graphite et ambre, angles droits, chiffres en chasse fixe (mêmes fonctions que les autres designs) */
(function () {
"use strict";

const ICONS = {
  book: "notes", clock: "time", calendar: "calendar", user: "user",
  pin: "pin", note: "pen", chart: "stats", link: "link",
  mail: "mail", sync: "sync", alert: "lock", key: "lock",
  logout: "bolt", tasks: "pen", design: "rocket", settings: "gear", filter: "search", export: "calendar", phone: "phone",
};

UCA_defineDesign({
  icon(name, variant) {
    const file = ICONS[name];
    return file ? `<img class="gi${variant === "title" ? " lg" : ""}" src="svg/${file}.svg" alt="" style="width:16px;height:16px;vertical-align:-3px;margin-right:6px;">` : "";
  },
  noteBadge(context) {
    return context === "grid"
      ? `<div class="ev-note" title="Mémo"><svg class="qi" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path d="M12 22V13M7 3h10l-1 9H8z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="miter"/></svg></div>`
      : `<div class="day-note" title="Mémo"><svg class="qi" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path d="M12 22V13M7 3h10l-1 9H8z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="miter"/></svg></div>`;
  },
  emptyHtml(kind) {
    return kind === "notes" ? "" : '<svg class="qi" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><path d="M3 5h18v16H3zM3 10h18M8 2v6M16 2v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter"/></svg>';
  },
  grid: { overlap: "cascade", fontScale: false, metaMerged: true },
  dayView: "grid",
  text: {
    view_list: "Liste",
    view_day: "Jour",
    view_3day: "3 Jours",
    view_5day: "5 jours",
    view_6day: "6 Jours",
    view_week: "Semaine",
    view_month: "Mois",
    today: "Aujourd'hui",
    rawData: "Données brutes :",
    noCourse: "Aucun cours",
    teacherPrefix: "",
    roomPrefix: "",
    timeSep: "–",
    syncing: "Synchronisation...",
    loginOpening: "Connexion à l'ENT...",
    "stage_resync": "Vérification...",
    "stage_login-opening": "Ouverture SSO...",
    "stage_login-waiting": "Authentification requise...",
    "stage_scraping": "Récupération du planning...",
    syncOk: "Emploi du temps synchronisé",
    syncSilent: "Synchronisé",
    errorPrefix: "Échec : ",
    loggedOut: "Déconnecté",
    current: "En cours",
  },
});
})();
