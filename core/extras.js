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
  { sel: "#syncBtn", title: "Synchroniser", text: "Ce bouton va chercher ton emploi du temps, tes notes et tes absences." },
  { sel: "#viewTabs, .view-tabs, .tabs, #viewSelect", title: "Les vues", text: "Jour, 3 jours, semaine, mois… Les flèches changent de période." },
  { sel: "#notesBtn", title: "Notes", text: "Tes notes, les UE validées et le graphique de ta moyenne." },
  { sel: "#tasksBtn", title: "Devoirs et cahier", text: "Devoirs, examens et ton cahier de cours." },
  { sel: "#settingsBtn, #designBtn", title: "À ta façon", text: "Thème, rappels, notifications : tout se règle ici." },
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
.ux-spot{position:fixed;z-index:2147483001;border:3px solid #ffb000;border-radius:10px;box-shadow:0 0 0 9999px rgba(8,12,22,.6);pointer-events:none}
.ux-tip{position:fixed;z-index:2147483002;width:min(320px,calc(100vw - 24px))}`;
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
function startTour() {
  style();
  ["uxSpot", "uxTip"].forEach((id) => { const o = document.getElementById(id); if (o) o.remove(); });
  const spot = el("div", "ux-spot"); spot.id = "uxSpot";
  const tip = el("div", "ux-box ux-tip"); tip.id = "uxTip"; tip.setAttribute("role", "dialog"); tip.setAttribute("aria-modal", "true"); tip.setAttribute("aria-label", "Visite guidée");
  document.body.append(spot, tip);
  let i = 0;
  const end = () => { document.removeEventListener("keydown", key, true); window.removeEventListener("resize", show); spot.remove(); tip.remove(); chrome.storage.local.set({ [TOUR]: true }); };
  const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(); } };
  ["click", "pointerdown"].forEach((t) => tip.addEventListener(t, (e) => e.stopPropagation()));
  function show() {
    const s = STEPS[i], target = visible(s.sel), r = target && target.getBoundingClientRect();
    tip.innerHTML = "";
    const next = el("button", "ux-main", i === STEPS.length - 1 ? "Terminer" : "Suivant"), skip = el("button", "", "Passer"), acts = el("div", "ux-actions");
    next.type = skip.type = "button";
    next.addEventListener("click", () => { if (++i >= STEPS.length) end(); else show(); });
    skip.addEventListener("click", end);
    acts.append(skip, next);
    tip.append(el("h2", "", s.title), el("div", "", s.text), el("div", "", "Étape " + (i + 1) + " sur " + STEPS.length), acts);
    // Bouton absent (téléphone : rangé dans le menu) : bulle au centre, sans cadre.
    spot.style.left = (r ? r.left - 5 : innerWidth / 2) + "px"; spot.style.top = (r ? r.top - 5 : innerHeight / 2) + "px";
    spot.style.width = (r ? r.width + 10 : 0) + "px"; spot.style.height = (r ? r.height + 10 : 0) + "px"; spot.style.borderWidth = r ? "3px" : "0";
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

/* Au premier lancement : visite guidée. Après une mise à jour : « Quoi de neuf ». Jamais par-dessus une autre fenêtre,
   dans un aperçu, dans la démo, ni dans un navigateur piloté par les tests (sauf s'ils le demandent). */
async function welcome() {
  if (/[?&]apercu=1/.test(location.search) || (root.UCA_APP && (root.UCA_APP.demo || root.UCA_APP.simulation))) return;
  const d = await chrome.storage.local.get([TOUR, NEWS_SEEN, "uca_last_sync", "uca_intro_test"]);
  if (navigator.webdriver && !d.uca_intro_test) return;
  if (document.querySelector(".modal-overlay.open, #uxNews, #uxTip")) return;
  if (d[NEWS_SEEN] === NEWS.id) return;
  if (!d[TOUR] && !d.uca_last_sync) { chrome.storage.local.set({ [NEWS_SEEN]: NEWS.id }); startTour(); }
  else showNews();
}
if (typeof document !== "undefined" && document.getElementById("detailOverlay")) setTimeout(() => welcome().catch(() => {}), 1200);

root.UCA_EXTRAS = { NOTEBOOK, NEWS, pastNotes, openNotebook, startTour, showNews, welcome };
})(window);
