/* Trois aides de l'agenda : le cahier de cours (une page par matière, avec recherche), la visite guidée en 5 étapes et la
   fenêtre « Quoi de neuf » après une mise à jour. Tout reste dans le stockage de l'appareil ; textes affichés avec
   textContent uniquement. */
(function (root) {
"use strict";
const NOTEBOOK = "uca_notebook", TOUR = "uca_tour_done", NEWS_SEEN = "uca_news_seen";
/* À changer à chaque version : id différent = la fenêtre s'affiche une fois. */
const NEWS = { id: "1.49-beta", items: [
  "Cahier de cours : une page par matière, avec recherche (menu Devoirs ou fiche d'un cours).",
  "Cours en cours : barre d'avancement, et ton prochain trou de la journée.",
  "Notes : « il te manque X points » sur les UE non validées, couleurs selon le nombre d'UE validées.",
  "Absences : compte à rebours du justificatif (règle le délai de ta formation).",
  "Moodle : temps restant, bouton « Annuler la recherche » et résumé à la fin.",
] };
const STEPS = [
  { sel: "#syncBtn", title: "Synchroniser avec Odin", text: "Ce bouton principal récupère ton emploi du temps, tes notes et tes absences depuis Odin. En cas de session expirée, il te permet aussi de te reconnecter à l'ENT.", safeDemo: true },
  { sel: "#viewTabs, .view-tabs, .tabs, #viewSelect", title: "Changer de vue", text: "Bascule entre Liste, Jour, 3 jours, 5 jours, 6 jours, Semaine ou Mois pour adapter l'affichage à ton organisation.", safeDemo: false },
  { sel: "#prevBtn", title: "Période précédente", text: "Recule d'un jour, d'une semaine ou d'un mois selon la vue actuellement affichée." },
  { sel: "#nextBtn", title: "Période suivante", text: "Avance vers la période suivante pour consulter tes cours à venir." },
  { sel: "#todayBtn", title: "Revenir à aujourd'hui", text: "Un clic ici te ramène instantanément à la date et à l'heure actuelles." },
  { sel: "#zoomCtrl", title: "Zoom de la grille", text: "Agrandis (+) ou réduis (-) la hauteur des créneaux horaires pour lire plus confortablement ou voir toute la journée d'un coup.", safeDemo: true },
  { sel: "#notesBtn", title: "Notes et moyenne", text: "Ouvre ton relevé de notes : tu y vois tout de suite le compteur d'UE validées (✓ vert) et non validées (✗ rouge), ainsi que les nouvelles notes détectées sur Moodle." },
  { sel: "#notesPanel", title: "Dans les Notes : UE validées, simulateur et graphiques", text: "Clique sur « UE validées » pour dérouler le graphique des UE avec le seuil à 10/20, ouvre « Voir mes compétences », utilise le simulateur d'objectif et consulte l'évolution de ta moyenne !", beforeShow: () => { const b = document.getElementById("notesBtn"); if (b && !document.getElementById("notesPanel")?.classList.contains("open")) b.click(); }, safeDemo: true },
  { sel: "#tasksBtn", title: "Devoirs, examens et cahier", text: "Gère tes devoirs à rendre, visualise tes examens à venir et ouvre « Mon cahier de cours » pour prendre des notes par matière." },
  { sel: "#absencesBtn", title: "Suivi des absences", text: "Consulte le récapitulatif de tes absences (déclarées, justifiées, non justifiées, avec motif) et le compte à rebours pour déposer tes justificatifs." },
  { sel: "#filterBtn", title: "Filtres et emploi du temps de la classe", text: "Filtre tes cours par matière, type (CM, TD, TP) ou enseignant, et bascule sur l'emploi du temps de toute la classe (ADE) pour voir les créneaux des autres groupes !" },
  { sel: "#filterPanel", title: "Explorer les filtres et groupes de classe", text: "Dans ce panneau, tu peux masquer/afficher des matières, chercher un cours précis ou activer l'affichage multi-groupes de ta classe.", beforeShow: () => { const b = document.getElementById("filterBtn"); if (b && !document.getElementById("filterPanel")?.classList.contains("open")) b.click(); }, safeDemo: true },
  { sel: "#exportBtn", title: "Exporter et partager", text: "Exporte ton emploi du temps en fichier .ics (Google Agenda, Apple Calendar, Outlook) ou génère un lien / QR code pour l'envoyer sur ton téléphone." },
  { sel: "#linksBtn", title: "Liens utiles", text: "Accès rapide aux pages du projet (accueil, installation mobile, transports & mobilité, nouveautés)." },
  { sel: "a[href*='moodle.uca.fr'], [data-tb-id='moodle']", title: "Moodle UCA", text: "Ouvre Moodle directement. Les notes publiées sur Moodle sont aussi détectées automatiquement dans le panneau Notes.", safeDemo: true },
  { sel: "a[href*='mail.uca.fr'], [data-tb-id='mail']", title: "Messagerie UCA (Mail)", text: "Accède en un clic à ta messagerie universitaire Zimbra.", safeDemo: true },
  { sel: "#bellBtn, [data-tb-id='activity']", title: "Activité et notifications", text: "Retrouve l'historique des changements d'emploi du temps (cours déplacé, annulé, changement de salle) et tes alertes." },
  { sel: "a[href*='aide.html'], [data-tb-id='help']", title: "Aide et FAQ (?)", text: "Ouvre la page d'aide complète avec toutes les réponses aux questions fréquentes.", safeDemo: true },
  { sel: "#designBtn", title: "Changer de design", text: "Passe d'un thème visuel à un autre (Animé, Carnet, Lumen, Professionnel, Quai ou Studio) à tout moment.", safeDemo: true },
  { sel: "#settingsBtn", title: "Paramètres complets", text: "Configure tout en détail : thème clair/sombre, fréquence de synchro automatique, rappels de cours, personnalisation des boutons, gestion de plusieurs comptes, actualités et recherche dans l'aide / relance de ce tutoriel.", safeDemo: true },
];

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const CSS = `.ux-back{position:fixed;inset:0;z-index:2147483000;background:rgba(8,12,22,.6);display:flex;align-items:center;justify-content:center;padding:12px}
.ux-box{box-sizing:border-box;width:100%;max-width:760px;max-height:92vh;overflow:auto;background:#fff;color:#141a26;border-radius:14px;padding:18px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.45)}
.ux-box h2{margin:0 0 10px;font-size:19px;color:#141a26}
.ux-box button{font:600 13px system-ui,sans-serif;padding:7px 13px;border-radius:9px;border:1px solid #8a93a6;background:#fff;color:#141a26;cursor:pointer}
.ux-box button.ux-main{background:#1d4ed8;border-color:#1d4ed8;color:#fff}
.ux-box input,.ux-box textarea{box-sizing:border-box;width:100%;font:14px/1.5 system-ui,sans-serif;padding:8px 10px;border:1px solid #8a93a6;border-radius:9px;background:#fff;color:#141a26}
.ux-box textarea{min-height:200px;resize:vertical}
.ux-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
.ux-cols{display:grid;grid-template-columns:minmax(0,220px) minmax(0,1fr);gap:12px;margin-top:10px}
@media (max-width:620px){.ux-cols{grid-template-columns:minmax(0,1fr)}}
.ux-list{display:flex;flex-direction:column;gap:4px;max-height:50vh;overflow:auto}
.ux-box .ux-list button{text-align:left;font-weight:500}
.ux-box .ux-list button[aria-pressed="true"]{background:#1d4ed8;border-color:#1d4ed8;color:#fff}
.ux-past{margin-top:8px;border-left:3px solid #c7d0e0;padding-left:8px;white-space:pre-wrap;overflow-wrap:anywhere}
.ux-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px;flex-wrap:wrap}
.ux-tour-shield{position:fixed;inset:0;z-index:2147482999;background:transparent}
.ux-spot{position:fixed;z-index:2147483001;border:3px solid #ffb000;border-radius:12px;box-shadow:0 0 0 5px rgba(255,176,0,.28),0 0 0 9999px rgba(0,0,0,.45);pointer-events:none;transition:left .35s cubic-bezier(.22,1,.36,1),top .35s cubic-bezier(.22,1,.36,1),width .35s cubic-bezier(.22,1,.36,1),height .35s cubic-bezier(.22,1,.36,1)}
.ux-zoom-target{transform:scale(1.06)!important;transition:transform .25s ease!important;position:relative!important;z-index:2147483001!important}
.ux-tip{position:fixed;z-index:2147483002;width:min(360px,calc(100vw - 24px))}
.ux-prog-wrap{margin-top:10px}
.ux-prog-meta{display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:700;color:#4b5563;margin-bottom:4px}
.ux-prog-bar{height:7px;border-radius:999px;background:#e5e7eb;overflow:hidden}
.ux-prog-fill{height:100%;border-radius:999px;background:#1d4ed8;transition:width .3s ease}
.ux-test-row{margin-top:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ux-nav-row{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:6px;margin-top:10px}
.ux-nav-row .ux-nav-l{justify-self:start}
.ux-nav-row .ux-nav-c{justify-self:center}
.ux-nav-row .ux-nav-r{justify-self:end}
.ux-nav-row button{white-space:nowrap;padding:6px 10px}
.ux-cursor{position:fixed;z-index:2147483005;width:28px;height:28px;pointer-events:none;transition:left .55s cubic-bezier(.22,1,.36,1),top .55s cubic-bezier(.22,1,.36,1),transform .15s ease;filter:drop-shadow(0 3px 6px rgba(0,0,0,.45))}
.ux-cursor.ux-click{transform:scale(.82)}
.ux-ripple{position:fixed;z-index:2147483004;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;border:3px solid #ffb000;pointer-events:none;animation:uxRipple .55s ease-out forwards}
@keyframes uxRipple{0%{transform:scale(.4);opacity:1}100%{transform:scale(2.1);opacity:0}}
.ux-test-ok{margin-top:6px;font-size:12.5px;font-weight:700;color:#15803d}`;
function style() { if (!document.getElementById("uxStyle")) { const s = el("style"); s.id = "uxStyle"; s.textContent = CSS; document.head.appendChild(s); } }
function dialog(id, label) {
  style();
  const old = document.getElementById(id); if (old) old.remove();
  const from = document.activeElement;
  const back = el("div", "ux-back"); back.id = id;
  const box = el("div", "ux-box"); box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", label); box.tabIndex = -1;
  back.appendChild(box); document.body.appendChild(back);
  const api = { back, box, onClose: null, close() { if (api.onClose) api.onClose(); document.removeEventListener("keydown", key, true); back.remove(); if (from && document.contains(from) && from.focus) from.focus(); } };
  const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); api.close(); } };
  document.addEventListener("keydown", key, true);
  // Les clics dans la fenêtre ne doivent pas fermer les panneaux de l'agenda ouverts dessous.
  ["click", "pointerdown"].forEach((t) => back.addEventListener(t, (e) => e.stopPropagation()));
  back.addEventListener("click", (e) => { if (e.target === back) api.close(); });
  return api;
}

/* ============================= Cahier de cours ============================= */
/* Notes personnelles des séances, rangées par matière. Clé d'une note : « date_HH:MM_titre ». */
function pastNotes(notes) {
  const out = {};
  Object.keys(notes || {}).forEach((k) => {
    const m = k.match(/^(\d{4}-\d{2}-\d{2})_(\d{2}:\d{2})_([\s\S]+)$/);
    if (m && notes[k]) (out[m[3]] = out[m[3]] || []).push({ date: m[1], time: m[2], text: String(notes[k]) });
  });
  Object.values(out).forEach((l) => l.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)));
  return out;
}
const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
async function openNotebook(subject) {
  const data = await chrome.storage.local.get([NOTEBOOK, "uca_notes", "uca_events"]);
  const pages = Object.assign({}, data[NOTEBOOK]), past = pastNotes(data.uca_notes);
  const names = [...new Set([...(data.uca_events || []).map((e) => e.title), ...Object.keys(pages), ...Object.keys(past), ...(subject ? [subject] : [])])].filter(Boolean).sort((a, b) => a.localeCompare(b, "fr"));
  const d = dialog("uxNotebook", "Mon cahier de cours");
  const head = el("div", "ux-head"), close = el("button", "", "✕ Fermer"); close.type = "button"; head.append(el("h2", "", "Mon cahier de cours"), close);
  const search = el("input"); search.type = "search"; search.id = "uxSearch"; search.placeholder = "Chercher dans les matières et les notes…"; search.setAttribute("aria-label", "Chercher dans le cahier");
  const cols = el("div", "ux-cols"), list = el("div", "ux-list"), page = el("div");
  cols.append(list, page); d.box.append(head, search, cols);
  let current = subject || names.find((n) => pages[n] || past[n]) || names[0] || "", timer = null;
  const save = () => { clearTimeout(timer); timer = null; chrome.storage.local.set({ [NOTEBOOK]: pages }); };
  d.onClose = () => { if (timer) save(); };
  close.addEventListener("click", () => d.close());
  const showPage = () => {
    page.innerHTML = "";
    if (!current) { page.textContent = "Aucune matière pour l'instant : synchronise ton emploi du temps."; return; }
    const area = el("textarea"); area.id = "uxPage"; area.value = pages[current] || ""; area.placeholder = "Ce que tu veux retenir pour cette matière…"; area.setAttribute("aria-label", "Page de la matière " + current);
    area.addEventListener("input", () => { if (area.value.trim()) pages[current] = area.value; else delete pages[current]; clearTimeout(timer); timer = setTimeout(save, 400); });
    page.append(el("strong", "", current), area);
    (past[current] || []).forEach((n) => page.appendChild(el("div", "ux-past", "Séance du " + n.date.split("-").reverse().join("/") + " à " + n.time + "\n" + n.text)));
  };
  const showList = () => {
    list.innerHTML = "";
    const q = fold(search.value.trim());
    const found = names.filter((n) => !q || fold(n + " " + (pages[n] || "") + " " + (past[n] || []).map((p) => p.text).join(" ")).includes(q));
    found.forEach((n) => {
      const b = el("button", "", (pages[n] || past[n] ? "📝 " : "") + n); b.type = "button"; b.setAttribute("aria-pressed", String(n === current));
      b.addEventListener("click", () => { if (timer) save(); current = n; showList(); showPage(); });
      list.appendChild(b);
    });
    if (!found.length) list.appendChild(el("div", "", "Rien trouvé."));
  };
  search.addEventListener("input", showList);
  showList(); showPage(); search.focus();
}

/* ============================= Visite guidée ============================= */
function visible(sel) { return [...document.querySelectorAll(sel)].find((n) => n.offsetParent !== null && n.getBoundingClientRect().width > 0) || null; }
function cursorSvg() {
  const wrap = el("div", "ux-cursor"); wrap.id = "uxCursor"; wrap.setAttribute("aria-hidden", "true");
  wrap.innerHTML = `<svg viewBox="0 0 28 28" width="28" height="28" fill="none"><path d="M5 3l17 9.5-7.4 2.2-3.4 7.3z" fill="#111" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/></svg>`;
  return wrap;
}
function spawnRipple(x, y) {
  const rp = el("div", "ux-ripple");
  rp.style.left = x + "px"; rp.style.top = y + "px";
  document.body.appendChild(rp);
  setTimeout(() => rp.remove(), 600);
}
function startTour(opts) {
  style();
  ["uxShield", "uxSpot", "uxTip", "uxCursor"].forEach((id) => { const o = document.getElementById(id); if (o) o.remove(); });
  document.querySelectorAll(".ux-zoom-target").forEach((n) => n.classList.remove("ux-zoom-target"));
  const firstTime = !!(opts && opts.firstTime);
  const allowSkip = !firstTime || !!(opts && opts.allowEscape);
  const shield = el("div", "ux-tour-shield"); shield.id = "uxShield";
  const spot = el("div", "ux-spot"); spot.id = "uxSpot";
  const tip = el("div", "ux-box ux-tip"); tip.id = "uxTip"; tip.setAttribute("role", "dialog"); tip.setAttribute("aria-modal", "true"); tip.setAttribute("aria-label", "Visite guidée");
  const cursor = cursorSvg();
  cursor.style.left = (innerWidth / 2) + "px"; cursor.style.top = (innerHeight / 2) + "px";
  document.body.append(shield, spot, tip, cursor);
  const activeSteps = STEPS.filter((s) => s.beforeShow || visible(s.sel));
  const tourSteps = activeSteps.length ? activeSteps : STEPS;
  let i = 0, activeTarget = null, clickTimer = null;
  const closePanels = () => {
    document.querySelectorAll(".absences-panel.open").forEach((p) => p.classList.remove("open"));
  };
  const clearZoom = () => { if (activeTarget) { activeTarget.classList.remove("ux-zoom-target"); activeTarget = null; } };
  const end = (completed) => {
    clearTimeout(clickTimer);
    clearZoom();
    closePanels();
    document.removeEventListener("keydown", key, true);
    window.removeEventListener("resize", show);
    shield.remove(); spot.remove(); tip.remove(); cursor.remove();
    if (completed || allowSkip) chrome.storage.local.set({ [TOUR]: true });
  };
  const key = (e) => {
    if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation();
      if (allowSkip) end(false);
    }
  };
  ["click", "pointerdown"].forEach((t) => {
    tip.addEventListener(t, (e) => e.stopPropagation());
    shield.addEventListener(t, (e) => e.stopPropagation());
  });
  function show() {
    clearZoom();
    clearTimeout(clickTimer);
    closePanels();
    const s = tourSteps[i];
    if (s.beforeShow) { try { s.beforeShow(); } catch (_) { /* rien */ } }
    const target = visible(s.sel), r = target && target.getBoundingClientRect();
    if (target) { activeTarget = target; target.classList.add("ux-zoom-target"); }
    tip.innerHTML = "";
    const pct = Math.round(((i + 1) / tourSteps.length) * 100);
    const progWrap = el("div", "ux-prog-wrap");
    const progMeta = el("div", "ux-prog-meta");
    progMeta.append(el("span", "", `Étape ${i + 1} sur ${tourSteps.length}`), el("span", "ux-prog-pct", `${pct} %`));
    const progBar = el("div", "ux-prog-bar");
    progBar.setAttribute("role", "progressbar");
    progBar.setAttribute("aria-valuemin", "0");
    progBar.setAttribute("aria-valuemax", "100");
    progBar.setAttribute("aria-valuenow", String(pct));
    const progFill = el("div", "ux-prog-fill");
    progFill.style.width = pct + "%";
    progBar.appendChild(progFill);
    progWrap.append(progMeta, progBar);

    const testRow = el("div", "ux-test-row");
    const testStatus = el("div", "ux-test-ok");
    if (target) {
      const testBtn = el("button", "", "🖱 Tester le clic"); testBtn.type = "button";
      testBtn.addEventListener("click", () => {
        const tr = target.getBoundingClientRect();
        const cx = tr.left + tr.width * 0.55, cy = tr.top + tr.height * 0.55;
        cursor.style.left = cx + "px"; cursor.style.top = cy + "px";
        cursor.classList.add("ux-click");
        spawnRipple(cx, cy);
        setTimeout(() => cursor.classList.remove("ux-click"), 180);
        if (!s.safeDemo) { try { target.click(); } catch (_) { /* rien */ } }
        testStatus.textContent = "✓ Clic testé sur « " + s.title + " » !";
      });
      testRow.appendChild(testBtn);
    }

    const nav = el("div", "ux-nav-row");
    if (i > 0) {
      const prev = el("button", "ux-nav-l", "‹ Précédent"); prev.type = "button";
      prev.addEventListener("click", () => { i--; show(); });
      nav.appendChild(prev);
    } else {
      nav.appendChild(el("span", "ux-nav-l"));
    }
    if (allowSkip) {
      const skip = el("button", "ux-nav-c", "Ignorer"); skip.type = "button";
      skip.addEventListener("click", () => end(false));
      nav.appendChild(skip);
    } else {
      nav.appendChild(el("span", "ux-nav-c"));
    }
    const next = el("button", "ux-main ux-nav-r", i === tourSteps.length - 1 ? "Terminer ✓" : "Suivant ›");
    next.type = "button";
    next.addEventListener("click", () => { if (++i >= tourSteps.length) end(true); else show(); });
    nav.appendChild(next);

    tip.append(el("h2", "", s.title), el("div", "", s.text), progWrap, ...(target ? [testRow] : []), testStatus, nav);
    spot.style.left = (r ? r.left - 6 : innerWidth / 2) + "px"; spot.style.top = (r ? r.top - 6 : innerHeight / 2) + "px";
    spot.style.width = (r ? r.width + 12 : 0) + "px"; spot.style.height = (r ? r.height + 12 : 0) + "px"; spot.style.borderWidth = r ? "3px" : "0";
    const cx = r ? r.left + r.width * 0.55 : innerWidth / 2, cy = r ? r.top + r.height * 0.55 : innerHeight / 2;
    requestAnimationFrame(() => {
      cursor.style.left = cx + "px"; cursor.style.top = cy + "px";
      clickTimer = setTimeout(() => {
        cursor.classList.add("ux-click");
        if (r) spawnRipple(cx, cy);
        setTimeout(() => cursor.classList.remove("ux-click"), 200);
      }, 560);
    });
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(12, Math.min(innerWidth - w - 12, r ? r.left + r.width / 2 - w / 2 : (innerWidth - w) / 2)) + "px";
    tip.style.top = Math.max(12, Math.min(innerHeight - h - 12, !r ? (innerHeight - h) / 2 : r.bottom + 14 + h < innerHeight ? r.bottom + 14 : r.top - h - 14)) + "px";
    next.focus();
  }
  document.addEventListener("keydown", key, true);
  window.addEventListener("resize", show);
  show();
}

/* ============================= Quoi de neuf ============================= */
function showNews() {
  const d = dialog("uxNews", "Quoi de neuf");
  const ul = el("ul"); NEWS.items.forEach((t) => ul.appendChild(el("li", "", t)));
  const acts = el("div", "ux-actions"), tour = el("button", "", "Faire la visite guidée"), ok = el("button", "ux-main", "C'est noté");
  tour.type = ok.type = "button";
  d.onClose = () => chrome.storage.local.set({ [NEWS_SEEN]: NEWS.id });
  tour.addEventListener("click", () => { d.close(); startTour(); });
  ok.addEventListener("click", () => d.close());
  acts.append(tour, ok);
  d.box.append(el("h2", "", "Quoi de neuf"), ul, acts);
  ok.focus();
}

/* Au premier lancement (première synchro, hors compte secondaire) : visite guidée obligatoire.
   Depuis les paramètres (?tour=1) : visite guidée libre (ignorable). Après une mise à jour : « Quoi de neuf ». */
async function welcome() {
  if (/[?&]apercu=1/.test(location.search) || (root.UCA_APP && (root.UCA_APP.demo || root.UCA_APP.simulation))) return;
  const d = await chrome.storage.local.get([TOUR, NEWS_SEEN, "uca_last_sync", "uca_intro_test", "uca_tour_pending", "uca_profiles"]);
  if (navigator.webdriver && !d.uca_intro_test && !d.uca_tour_pending && !/[?&]tour=1/.test(location.search)) return;
  if (document.querySelector(".modal-overlay.open, #uxNews, #uxTip")) return;
  const fromSettings = d.uca_tour_pending || /[?&]tour=1/.test(location.search);
  if (fromSettings) {
    if (d.uca_tour_pending) chrome.storage.local.remove("uca_tour_pending");
    if (/[?&]tour=1/.test(location.search) && history.replaceState) {
      const u = new URL(location.href); u.searchParams.delete("tour");
      history.replaceState(null, "", u.pathname + u.search + u.hash);
    }
    startTour({ firstTime: false });
    return;
  }
  const hasSecondaryProfile = Array.isArray(d.uca_profiles) && d.uca_profiles.length > 1;
  if (hasSecondaryProfile && !d[TOUR]) chrome.storage.local.set({ [TOUR]: true });
  if (d.uca_intro_test) {
    if (d[NEWS_SEEN] === NEWS.id) return;
    if (!d[TOUR] && !d.uca_last_sync) { chrome.storage.local.set({ [NEWS_SEEN]: NEWS.id }); startTour({ firstTime: true, allowEscape: true }); }
    else showNews();
    return;
  }
  if (!d[TOUR] && d.uca_last_sync && !hasSecondaryProfile && !d[NEWS_SEEN]) {
    chrome.storage.local.set({ [NEWS_SEEN]: NEWS.id });
    startTour({ firstTime: true });
    return;
  }
  if (d[NEWS_SEEN] !== NEWS.id) showNews();
}
if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.uca_last_sync || changes.uca_last_sync.oldValue || !changes.uca_last_sync.newValue) return;
    chrome.storage.local.get([TOUR, "uca_profiles", "uca_intro_test"], (d) => {
      if (navigator.webdriver && !d.uca_intro_test) return;
      if (d[TOUR] || (Array.isArray(d.uca_profiles) && d.uca_profiles.length > 1)) return;
      if (document.getElementById("uxTip")) return;
      chrome.storage.local.set({ [NEWS_SEEN]: NEWS.id });
      startTour({ firstTime: true });
    });
  });
}
if (typeof document !== "undefined" && document.getElementById("detailOverlay")) setTimeout(() => welcome().catch(() => {}), 1200);

root.UCA_EXTRAS = { NOTEBOOK, NEWS, pastNotes, openNotebook, startTour, showNews, welcome };
})(window);
