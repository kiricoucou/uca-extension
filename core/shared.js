/* Chargé en premier par chaque page de design (popup.html / agenda.html).
   - UCA_defineDesign(spec) : appelé par le design.js du dossier de design. Tout champ
     absent de spec prend la valeur par défaut ci-dessous, donc un nouveau design n'a
     besoin de définir que ce qui change visuellement.
   - UCA_CORE : briques communes (mise à jour GitHub, changement de design). */
(function () {
"use strict";

const DEFAULT_TEXT = {
  view_list: "Liste", view_day: "Jour", view_3day: "3 jours", view_5day: "5 jours", view_6day: "6 jours", view_week: "Semaine", view_month: "Mois",
  today: "Aujourd'hui",
  rawData: "Toutes les données (brut) :",
  noCourse: "Aucun cours ce jour-là",
  teacherPrefix: "", roomPrefix: "",
  timeSep: "–",
  syncing: "Synchronisation…",
  loginOpening: "Ouverture de la connexion UCA…",
  "stage_resync": "Vérification de ta session…",
  "stage_login-opening": "Ouverture de la fenêtre de connexion…",
  "stage_login-waiting": "Connecte-toi (identifiant, 2FA)… prends ton temps.",
  "stage_scraping": "Récupération de ton emploi du temps…",
  syncOk: "Connecté et synchronisé",
  syncSilent: "Resynchronisé automatiquement",
  errorPrefix: "",
  loggedOut: "Déconnecté",
  sessionExpired: "Session expirée, reconnecte-toi",
  noEvents: "Aucun emploi du temps.",
  noEventsHint: "Connecte-toi pour le récupérer.",
  current: "En cours",
};

const CHANGE_LABELS = { added: "Nouveau", moved: "Déplacé", room: "Salle changée", time: "Horaire modifié", title: "Intitulé modifié", teacher: "Enseignant changé", info: "Infos modifiées", cancelled: "Annulé" };
const DEFAULT_PALETTE = ["#1967d2", "#0b8043", "#8e24aa", "#c5221f", "#b06000", "#3f51b5", "#00796b", "#ad1457", "#5f6368", "#795548"];
function hashString(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return h; }

const DEFAULTS = {
  // icon(name, variant) -> HTML. Noms utilisés par le core : book, clock, calendar, user,
  // pin, note, chart, link, mail, sync, alert, key, logout, design. variant : "title" | undefined.
  icon: () => "",
  eventColor: (key) => DEFAULT_PALETTE[hashString(key) % DEFAULT_PALETTE.length],
  // Les 10 couleurs proposées pour une matière (détail d'un cours) ; chaque design donne les siennes.
  swatch: (i) => DEFAULT_PALETTE[i % DEFAULT_PALETTE.length],
  // Indicateur "note personnelle" sur un cours. context : "grid" | "day".
  noteBadge: (context) => `<span class="note-badge" title="Note personnelle" style="font-size:${context === 'day' ? '14px' : '11px'};margin-left:4px;vertical-align:middle;">📝</span>`,
  // Badge d'un cours modifié depuis la dernière synchro. type : clé de CHANGE_LABELS.
  changeBadge: (type) => `<span class="chg-badge chg-${String(type).replace(/[^a-z-]/g, "")}">${CHANGE_LABELS[type] || ""}</span>`,
  // Illustration des états vides. kind : "day" | "notes" | "popup".
  emptyHtml: () => "",
  // overlap : "side" (cours simultanés côte à côte) | "cascade" (décalés en escalier).
  // fontScale : police proportionnelle à la hauteur du bloc. metaMerged : prof · salle sur une ligne.
  grid: { overlap: "side", fontScale: false, metaMerged: true },
  // Vue Jour : "grid" (grille horaire) | "list" (liste de cartes).
  dayView: "grid",
  text: {},
};

window.UCA_defineDesign = function (spec) {
  const D = Object.assign({}, DEFAULTS, spec);
  D.grid = Object.assign({}, DEFAULTS.grid, spec.grid);
  D.text = Object.assign({}, DEFAULT_TEXT, spec.text);
  D.t = (key) => (D.text[key] !== undefined ? D.text[key] : "");
  D.hashString = hashString;
  D.changeLabels = CHANGE_LABELS;
  window.UCA_DESIGN = D;
};

function $(id) { return document.getElementById(id); }

let cooldownTimer = 0;
window.UCA_CORE = {
  /* Après un échec de synchro réel (pas une annulation) : garde les boutons donnés désactivés
     pendant `ms`, puis les réactive — évite de marteler Synchroniser si Odin est en panne.
     Un nouvel appel pendant le délai le remplace (pas de chevauchement). */
  syncCooldown(buttons, ms) {
    clearInterval(cooldownTimer);
    const list = buttons.filter(Boolean);
    // Texte du bouton : l'élément .btn-label, sinon le dernier texte non vide (designs avec icône seule + texte brut).
    const labelOf = (b) => {
      const el = b.querySelector(".btn-label");
      if (el) return { set: (t) => { el.textContent = t; }, get: () => el.textContent };
      let node = null;
      const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (n.textContent.trim()) node = n;
      return node ? { set: (t) => { node.textContent = t; }, get: () => node.textContent } : null;
    };
    const saved = list.map((b) => {
      const l = labelOf(b);
      // Nouvel appel pendant un compte à rebours : on garde le texte d'origine, pas « Patiente… ».
      if (b.dataset.ucaOrig === undefined) { b.dataset.ucaOrig = l ? l.get() : ""; b.dataset.ucaOpacity = b.style.opacity; b.dataset.ucaCursor = b.style.cursor; }
      return { b, l, text: b.dataset.ucaOrig, opacity: b.dataset.ucaOpacity, cursor: b.dataset.ucaCursor };
    });
    const end = Date.now() + ms;
    const paint = () => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      saved.forEach((s) => { if (s.l) s.l.set("Patiente " + left + " s"); });
    };
    saved.forEach((s) => { s.b.disabled = true; s.b.style.opacity = ".55"; s.b.style.cursor = "not-allowed"; s.b.setAttribute("aria-live", "polite"); });
    paint();
    cooldownTimer = setInterval(() => {
      if (Date.now() < end) { paint(); return; }
      clearInterval(cooldownTimer);
      saved.forEach((s) => { if (s.l) s.l.set(s.text); s.b.disabled = false; s.b.style.opacity = s.opacity; s.b.style.cursor = s.cursor; s.b.removeAttribute("aria-live"); delete s.b.dataset.ucaOrig; delete s.b.dataset.ucaOpacity; delete s.b.dataset.ucaCursor; });
    }, 250);
  },
  /* Écran (#updateOverlay) ou bandeau (#updateBar) selon ce que le design fournit. */
  renderUpdate(available, current, latest) {
    const el = $("updateOverlay") || $("updateBar");
    if (!el) return;
    // App web ouverte dans sa coque (app/shell.html) : c'est la coque qui propose la mise à jour, sur tous les onglets.
    const framed = window.UCA_APP && !window.AndroidUCA && window.top !== window;
    el.classList.toggle("hidden", !available || framed);
    if (!available || framed) return;
    if ($("updCurrent")) $("updCurrent").textContent = current || "?";
    if ($("updLatest")) $("updLatest").textContent = latest || "?";
    UCA_CORE.renderUpdateNews(el);
  },
  /* Nouveautés défilantes dans l'écran de mise à jour de l'app web : tout ce qui a changé, pas seulement la dernière version
     (version.json, champ history). Rien dans l'extension : son dossier ne contient pas version.json. */
  renderUpdateNews(el) {
    if (!window.UCA_APP || window.AndroidUCA || el.querySelector(".upd-news")) return;
    const btn = el.querySelector("button");
    if (!btn) return;
    fetch(chrome.runtime.getURL("version.json?t=" + Date.now()), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((v) => {
      const hist = v && Array.isArray(v.history) ? v.history : [];
      if (!hist.length || el.querySelector(".upd-news")) return;
      const box = document.createElement("div"); box.className = "upd-news"; box.tabIndex = 0;
      box.style.cssText = "max-height:min(40vh,300px);overflow-y:auto;text-align:left;margin:12px 0;padding:4px 12px 8px;border:1px solid var(--border,#888);border-radius:12px;font-size:13px;-webkit-overflow-scrolling:touch;";
      hist.forEach((h) => {
        const t = document.createElement("div"); t.style.cssText = "font-weight:700;margin:10px 0 2px;"; t.textContent = `v${h.app || h.version}${h.title ? " · " + h.title : ""}`;
        const ul = document.createElement("ul"); ul.style.cssText = "margin:0;padding-left:18px;";
        (h.items || []).forEach((i) => { const li = document.createElement("li"); li.textContent = String(i); ul.appendChild(li); });
        box.append(t, ul);
      });
      btn.parentNode.insertBefore(box, btn);
    }).catch(() => {});
  },
  initUpdate() {
    const refresh = () => chrome.storage.local.get(["uca_update_available", "uca_current_version", "uca_latest_version"], (data) => {
      UCA_CORE.renderUpdate(!!data.uca_update_available, data.uca_current_version, data.uca_latest_version);
    });
    if ($("updApplyBtn")) $("updApplyBtn").addEventListener("click", () => chrome.runtime.sendMessage({ type: "UCA_APPLY_UPDATE" }));
    chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes.uca_update_available) refresh(); });
    refresh();
    chrome.runtime.sendMessage({ type: "UCA_FORCE_UPDATE_CHECK" });
  },
  /* Pendant la connexion CAS : bandeau de secours si la détection automatique ne voit pas
     qu'on est arrivé sur Odin. Le clic force la récupération de l'emploi du temps. */
  loginHelp(show) {
    let bar = $("ucaLoginHelp");
    if (!show) { if (bar) bar.remove(); return; }
    if (bar) return;
    bar = document.createElement("div");
    bar.id = "ucaLoginHelp";
    bar.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:6000;max-width:min(520px,calc(100% - 32px));background:#1f2125;color:#fff;border-radius:14px;padding:12px 14px;box-shadow:0 6px 24px rgba(0,0,0,.35);font:14px/1.4 system-ui,sans-serif;display:flex;gap:12px;align-items:center;";
    bar.innerHTML = '<span style="flex:1">Connecté ? Va sur ton emploi du temps Odin dans la fenêtre de connexion, puis clique ici.</span>';
    const btn = document.createElement("button");
    btn.type = "button"; btn.textContent = "C'est fait";
    btn.style.cssText = "font:inherit;font-weight:600;border:0;border-radius:10px;padding:8px 14px;background:#8ab4f8;color:#0b1d3a;cursor:pointer;white-space:nowrap;";
    btn.addEventListener("click", () => { btn.disabled = true; btn.textContent = "Récupération…"; chrome.runtime.sendMessage({ type: "UCA_LOGIN_DONE" }); });
    bar.appendChild(btn);
    document.body.appendChild(bar);
  },
  /* Bouton #settingsBtn : ouvre la page Paramètres (commune à tous les designs). */
  openSettings(hash) { chrome.tabs.create({ url: chrome.runtime.getURL("settings.html") + (typeof hash === "string" ? hash : "") }); },
  initSettings() {
    if ($("settingsBtn")) $("settingsBtn").addEventListener("click", UCA_CORE.openSettings);
  },
  showUpdatedBanner() {
    if (window.UCA_APP || !window.chrome || !chrome.storage || !chrome.storage.local || !chrome.runtime || !chrome.runtime.getManifest) return;
    if (/popup\.html$/.test(location.pathname) || /[?&](demo|apercu)=1/.test(location.search)) return;
    if (this._updatedBannerChecked) return;
    chrome.storage.local.get("uca_just_updated", (d) => {
      const u = d && d.uca_just_updated;
      if (!u || !u.from || !u.to) return;
      const cur = chrome.runtime.getManifest().version;
      if (u.to !== cur) return;
      this._updatedBannerChecked = true;
      chrome.storage.local.remove("uca_just_updated");
      if (document.getElementById("ucaUpdatedBanner")) return;
      const bar = document.createElement("div");
      bar.id = "ucaUpdatedBanner";
      bar.setAttribute("role", "status");
      bar.style.cssText = "position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147482500;max-width:min(520px,calc(100% - 28px));display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:12px;background:#146c2e;color:#fff;font:600 14px/1.35 system-ui,-apple-system,'Segoe UI',sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.3);";
      const txt = document.createElement("span");
      txt.textContent = "Mise à jour réussie : " + u.from + " → " + u.to;
      const cls = document.createElement("button");
      cls.type = "button"; cls.textContent = "✕"; cls.setAttribute("aria-label", "Fermer");
      cls.style.cssText = "border:0;background:rgba(255,255,255,.18);color:#fff;border-radius:8px;width:28px;height:28px;cursor:pointer;font-weight:700;";
      cls.addEventListener("click", () => bar.remove());
      bar.append(txt, cls);
      (document.body || document.documentElement).appendChild(bar);
      setTimeout(() => { if (bar.parentNode) bar.remove(); }, 10000);
    });
  },
  /* Design automatique (Paramètres) : le design suit le thème clair/sombre du système. Un design clair
     et un design sombre au choix ; la page courante est rechargée dans l'autre design quand le système bascule. */
  initAutoDesign() {
    const mq = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");
    if (!mq || /[?&]apercu=1/.test(location.search)) return;   // aperçu d'un design : jamais remplacé par le thème automatique
    const apply = () => Promise.all([UCA_getSettings(), fetch(chrome.runtime.getURL("designs/designs.json")).then((r) => r.json())]).then(([st, designs]) => {
      if (!st.autoDesign) return;
      const want = designs.find((d) => d.id === (mq.matches ? st.designDark : st.designLight));
      const here = designs.find((d) => location.pathname.includes("/" + d.folder + "/"));
      if (!want || !here || want.id === here.id) return;
      const page = location.pathname.split("/").pop() || "agenda.html";
      chrome.storage.local.set({ uca_design: want.id }).then(() => { location.replace(chrome.runtime.getURL(`${want.folder}/${page}`) + location.search + location.hash); });
    }).catch(() => {});
    apply();
    if (mq.addEventListener) mq.addEventListener("change", apply);
  },
  /* Bouton #designBtn : rouvre le sélecteur. tabMode : page plein onglet (agenda). */
    initDesignSwitch(tabMode) {
    const btn = $("designBtn");
    if (!btn) return;
    btn.addEventListener("click", () => {
      location.href = chrome.runtime.getURL("choose.html?change=1" + (tabMode ? "&tab=1" : ""));
    });
  },
};
if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => UCA_CORE.showUpdatedBanner());
  else UCA_CORE.showUpdatedBanner();
}
// Si DOMContentLoaded est deja passe ou differe, executer des que le DOM est pret
setTimeout(() => { if (document.body) UCA_CORE.showUpdatedBanner(); }, 50);
})();
