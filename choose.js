// © 2026 kiricoucou — tous droits réservés. Copie, réutilisation et entraînement d'IA interdits sans accord écrit : voir NOTICE.md.
(function () {
"use strict";

const params = new URLSearchParams(location.search);
const tabMode = params.has("tab");
const changeMode = params.has("change");
const forceWizard = params.has("assistant");   // ?assistant=1 : rouvre l'assistant même quand un design est déjà choisi
document.body.classList.add(tabMode ? "page" : "popup");

function $(id) { return document.getElementById(id); }
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function showError(msg) {
  $("error").textContent = msg;
  $("error").hidden = false;
}

function targetPage(folder) {
  // App web (PWA) : retour dans la coque à onglets, comme l'app Android (l'APK a sa propre barre native : window.AndroidUCA).
  if (tabMode && window.UCA_APP && !window.AndroidUCA) return chrome.runtime.getURL("app/index.html");
  return chrome.runtime.getURL(`${folder}/${tabMode ? "agenda.html" : "popup.html"}`);
}

function choose(id) {
  chrome.runtime.sendMessage({ type: "UCA_SET_DESIGN", id }, (res) => {
    if (!res || !res.ok) { showError((res && res.error) || "Impossible d'appliquer ce design."); return; }
    location.replace(targetPage(res.folder));
  });
}

/* ============================= Agrandissement ============================= */
let lb = null; // { shots, index }
function lbImage() {
  let img = $("lbImg");
  if (!img) { img = el("img"); img.id = "lbImg"; $("lightbox").insertBefore(img, $("lbNext")); }
  return img;
}
function lbShow() {
  const shot = lb.shots[lb.index];
  lbImage();
  $("lbImg").src = chrome.runtime.getURL(shot.src);
  $("lbImg").alt = shot.label;
  $("lbCap").textContent = `${shot.label} — ${lb.index + 1} / ${lb.shots.length}`;
  $("lbPrev").disabled = lb.index === 0;
  $("lbNext").disabled = lb.index === lb.shots.length - 1;
}
function lbOpen(shots, index) { lb = { shots, index }; lbShow(); $("lightbox").classList.add("open"); }
function lbClose() { $("lightbox").classList.remove("open"); lb = null; }
function lbStep(dir) { if (!lb) return; lb.index = Math.max(0, Math.min(lb.shots.length - 1, lb.index + dir)); lbShow(); }
$("lightbox").addEventListener("click", (e) => { if (e.target === $("lightbox") || e.target === $("lbImg")) lbClose(); });
$("lbPrev").addEventListener("click", (e) => { e.stopPropagation(); lbStep(-1); });
$("lbNext").addEventListener("click", (e) => { e.stopPropagation(); lbStep(1); });
document.addEventListener("keydown", (e) => {
  if (!lb) return;
  if (e.key === "Escape") lbClose();
  else if (e.key === "ArrowLeft") lbStep(-1);
  else if (e.key === "ArrowRight") lbStep(1);
});

/* ============================= Galerie d'un design ============================= */
function buildGallery(shots, fallback) {
  const gallery = el("div", "gallery");
  const track = el("div", "track");
  track.tabIndex = 0; track.setAttribute("role", "group"); track.setAttribute("aria-label", "Captures du design : flèches gauche et droite pour les parcourir");
  if (!shots.length) {
    const fig = el("figure", "slide");
    fig.style.background = fallback.background;
    track.appendChild(fig);
    gallery.appendChild(track);
    return gallery;
  }
  shots.forEach((shot, i) => {
    const fig = el("figure", "slide");
    const img = el("img");
    img.src = chrome.runtime.getURL(shot.src);
    img.alt = shot.label;
    img.loading = i === 0 ? "eager" : "lazy";
    fig.appendChild(img);
    fig.addEventListener("click", () => lbOpen(shots, i));
    track.appendChild(fig);
  });
  const caption = el("div", "caption", shots[0].label);
  const dots = el("div", "dots");
  const prev = el("button", "nav prev", "‹"); prev.type = "button"; prev.setAttribute("aria-label", "Capture précédente");
  const next = el("button", "nav next", "›"); next.type = "button"; next.setAttribute("aria-label", "Capture suivante");
  // Animation pilotée en JS : le défilement doux natif est annulé par le magnétisme
  // (scroll-snap) quand il part d'un vrai clic souris.
  let anim = 0;
  const goTo = (i) => {
    i = Math.max(0, Math.min(shots.length - 1, i));
    const from = track.scrollLeft, to = i * track.clientWidth, t0 = performance.now(), dur = 280;
    cancelAnimationFrame(anim);
    track.style.scrollSnapType = "none";
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), ease = 1 - Math.pow(1 - k, 3);
      track.scrollLeft = from + (to - from) * ease;
      if (k < 1) anim = requestAnimationFrame(step);
      else { track.style.scrollSnapType = ""; sync(); }
    };
    anim = requestAnimationFrame(step);
  };
  const current = () => Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
  shots.forEach((shot, i) => {
    const dot = el("button", "dot"); dot.type = "button"; dot.setAttribute("aria-label", `Capture ${i + 1} : ${shot.label}`);
    dot.addEventListener("click", () => goTo(i));
    dots.appendChild(dot);
  });
  const sync = () => {
    const i = current();
    caption.textContent = shots[i].label;
    [...dots.children].forEach((d, k) => d.classList.toggle("on", k === i));
    prev.disabled = i === 0;
    next.disabled = i === shots.length - 1;
  };
  prev.addEventListener("click", () => goTo(current() - 1));
  next.addEventListener("click", () => goTo(current() + 1));
  track.addEventListener("scroll", () => requestAnimationFrame(sync), { passive: true });
  gallery.append(track, prev, next, caption, dots);
  requestAnimationFrame(sync);
  return gallery;
}

function render(designs, currentId) {
  const wrap = $("cards");
  wrap.textContent = "";
  designs.forEach((d) => {
    const card = el("section", "card" + (d.id === currentId ? " current" : ""));
    card.appendChild(buildGallery(d.screenshots || [], d.preview || { background: "#888" }));
    const info = el("div", "info");
    const txt = el("div", "txt");
    const logo = el("img", "design-logo"); logo.src = chrome.runtime.getURL(d.logo || (d.folder + "/svg/logo.svg")); logo.alt = ""; logo.width = 44; logo.height = 44;
    const name = el("div", "name", d.name);
    if (d.id === currentId) name.appendChild(el("span", "tag", "Actuel"));
    txt.append(name, el("div", "desc", d.description || ""));
    const btn = el("button", "choose-btn", d.id === currentId ? "Garder" : "Choisir");
    btn.type = "button";
    btn.addEventListener("click", () => choose(d.id));
    info.append(logo, txt, btn);
    card.appendChild(info);
    wrap.appendChild(card);
  });
}

/* Mode clair ou sombre, valable pour tous les designs : appliqué tout de suite à cette page (core/theme.js). */
function modeButtons() {
  const box = document.getElementById("modes");
  chrome.storage.local.get("uca_settings", ({ uca_settings }) => {
    const current = (uca_settings || {}).themeMode || "";
    box.textContent = "";
    const label = document.createElement("b"); label.textContent = "Affichage :"; box.appendChild(label);
    [["", "Comme le design"], ["light", "☀️ Clair"], ["dark", "🌙 Sombre"], ["system", "Comme l'appareil"]].forEach(([value, text]) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.dataset.mode = value;
      b.setAttribute("aria-pressed", String(value === current));
      b.addEventListener("click", () => chrome.storage.local.get("uca_settings", (d) => {
        if (window.UCA_THEME) UCA_THEME.set(value);
        chrome.storage.local.set({ uca_settings: Object.assign({}, d.uca_settings, { themeMode: value }) }, modeButtons);
      }));
      box.appendChild(b);
    });
  });
}
modeButtons();

/* Langue de l'application : dès la première page, puis dans les Paramètres (core/lang.js recharge la page dans la langue). */
(function languageChoice() {
  const box = document.getElementById("langBox"); if (!box || !window.UCA_LANG || !UCA_LANG.set) return;
  const select = document.createElement("select"); select.id = "langSelect"; select.setAttribute("aria-label", "Langue");
  [["auto", "Automatique"], ["fr", "Français"], ["en", "English"], ["es", "Español"], ["uk", "Українська"]].forEach(([v, l]) => { const o = document.createElement("option"); o.value = v; o.textContent = l; o.selected = v === UCA_LANG.choice; select.appendChild(o); });
  select.addEventListener("change", () => chrome.storage.local.get("uca_settings", (d) => {
    UCA_LANG.set(select.value);
    chrome.storage.local.set({ uca_settings: Object.assign({}, d.uca_settings, { language: select.value }) }, () => location.reload());
  }));
  box.append("🌐 ", select);
})();

/* ============================= Première utilisation ============================= */
/* Extension seulement, tant qu'aucun design n'est choisi : trois questions, dans l'ordre (où sont les notes, quelle interface, quel
   design). Aucun design par défaut : l'agenda ne s'ouvre qu'après le choix. Les réponses restent sur l'appareil et se changent ensuite
   (Paramètres ; « Changer de design »). */
const inExtension = !window.AndroidUCA && !window.UCA_APP && !!(chrome.runtime && chrome.runtime.id);

const PAGE_LEAD = $("lead").textContent;
const SHOTS = {
  burger: [{ src: "onboarding/menu-burger-1.jpg", label: "Une seule ligne : le bouton Menu en haut à droite" }, { src: "onboarding/menu-burger-2.jpg", label: "Menu ouvert, avec la recherche" }],
  rows: [{ src: "onboarding/menu-rows-1.jpg", label: "Deux lignes : tous les boutons visibles" }],
};

function stepHead(index, title, lead) {
  $("wizBar").hidden = false;
  $("wizStep").textContent = `Étape ${index} sur 3`;
  $("wizBack").hidden = index === 1;
  $("wizSkip").hidden = index === 3;   // le design, lui, se choisit
  $("title").textContent = title;
  $("lead").textContent = lead;
  $("modes").hidden = index !== 3;
  $("cards").textContent = "";
  $("title").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function stepNotes(designs) {
  stepHead(1, "Où sont tes notes ?", "Pour chercher tes notes au bon endroit. Tu pourras le changer dans les Paramètres.");
  $("wizSkip").onclick = () => stepInterface(designs);
  const box = el("div", "wiz-options");
  chrome.storage.local.get("uca_usage", ({ uca_usage }) => {
    [["odin", "📋", "Odin", "Le relevé officiel : emploi du temps, notes et absences."],
      ["moodle", "📚", "Le module (Moodle)", "Les notes publiées par les enseignants dans les cours Moodle."],
      ["both", "✅", "Les deux", "Odin et Moodle : le plus complet."]].forEach(([value, icon, name, desc]) => {
      const b = el("button", "wiz-option" + (uca_usage && uca_usage.v === value ? " current" : "")); b.type = "button"; b.dataset.usage = value;
      const ico = el("div", "wiz-ico", icon); ico.setAttribute("aria-hidden", "true");
      b.append(ico, el("b", "", name), el("span", "", desc));
      b.addEventListener("click", () => {
        // Même enregistrement que la question posée par l'agenda (core/agenda.js, askUsageOnce), qui ne sera donc plus reposée.
        Promise.resolve(window.UCA_saveSettings({ moodleNotes: value !== "odin" }))
          .then(() => chrome.storage.local.set({ uca_usage: { v: value, at: Date.now() } }))
          .then(() => stepInterface(designs), () => showError("Réponse non enregistrée : réessaie."));
      });
      box.appendChild(b);
    });
    $("cards").appendChild(box);
  });
}

function stepInterface(designs) {
  stepHead(2, "Comment veux-tu l'interface ?", "Fais défiler les captures (ici avec le design Studio), puis choisis. Le menu choisi vaut pour tous les designs, et se change dans les Paramètres.");
  $("wizBack").onclick = () => stepNotes(designs);
  $("wizSkip").onclick = () => stepDesign(designs);
  chrome.storage.local.get("uca_toolbar", ({ uca_toolbar }) => {
    const current = uca_toolbar ? (uca_toolbar.burger ? "burger" : "rows") : "";
    $("cards").textContent = "";
    [["burger", "Menu ☰ (hamburger)", "Une barre épurée : le reste est rangé dans le menu."],
      ["rows", "Menu en 2 lignes", "Tous les boutons sous les yeux, sur deux lignes."]].forEach(([value, name, desc]) => {
      const card = el("section", "card" + (value === current ? " current" : "")); card.dataset.style = value;
      card.appendChild(buildGallery(SHOTS[value], { background: "#888" }));
      const info = el("div", "info"), txt = el("div", "txt");
      txt.append(el("div", "name", name), el("div", "desc", desc));
      const btn = el("button", "choose-btn", value === current ? "Garder" : "Choisir"); btn.type = "button";
      btn.addEventListener("click", () => chrome.storage.local.get("uca_toolbar", (d) => {
        // Les autres réglages de la barre (boutons, ordre…) sont conservés.
        chrome.storage.local.set({ uca_toolbar: Object.assign({}, d.uca_toolbar, { burger: value === "burger" }) }, () => stepDesign(designs));
      }));
      info.append(txt, btn);
      card.appendChild(info);
      $("cards").appendChild(card);
    });
  });
}

let knownDesign = null;   // design déjà choisi (assistant rouvert) : sa carte propose « Garder »
function stepDesign(designs) {
  stepHead(3, "Choisis ton design", PAGE_LEAD);
  $("wizBack").onclick = () => stepInterface(designs);
  render(designs, knownDesign);
}

/* Popup avant la configuration : elle se ferme au moindre clic ailleurs, les questions se font donc dans un onglet. */
function popupStart() {
  $("title").textContent = "Bienvenue";
  $("lead").textContent = "Trois petites questions pour régler My UCA à ton goût : tes notes, l'interface, puis le design.";
  $("modes").hidden = true;
  const b = el("button", "choose-btn", "Commencer"); b.type = "button"; b.id = "wizStart";
  b.addEventListener("click", () => { chrome.tabs.create({ url: chrome.runtime.getURL("choose.html?tab=1") }); window.close(); });
  $("cards").appendChild(b);
}

Promise.all([
  fetch(chrome.runtime.getURL("designs/designs.json")).then((r) => r.json()),
  chrome.storage.local.get("uca_design"),
]).then(([designs, data]) => {
  const current = designs.find((d) => d.id === data.uca_design);
  // Design déjà choisi mais popup pas encore basculé (service worker endormi) : on redirige.
  if (current && !changeMode && !tabMode) { location.replace(targetPage(current.folder)); return; }
  knownDesign = current && current.id;
  if (forceWizard && inExtension && tabMode) { stepNotes(designs); return; }
  if (!current && !changeMode && inExtension) { if (tabMode) stepNotes(designs); else popupStart(); return; }
  render(designs, current && current.id);
  if (changeMode && inExtension) {   // « Changer de design » : on peut aussi refaire toutes les questions
    const a = el("a", "", "Refaire l'assistant (notes, interface, design)");
    a.href = chrome.runtime.getURL("choose.html?tab=1&assistant=1"); a.id = "wizRedo";
    a.target = tabMode ? "_self" : "_blank";
    const p = el("p", "lead"); p.appendChild(a); $("lead").after(p);
  }
}).catch(() => showError("Registre des designs illisible (designs/designs.json)."));
})();
