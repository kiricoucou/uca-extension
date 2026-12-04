/* Logique du popup, commune à tous les designs (visuel : window.UCA_DESIGN). */
(function () {
"use strict";

const D = window.UCA_DESIGN;
const T = D.t;

const DAY_NAMES = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const MONTHS = ["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"];

function pad(n) { return String(n).padStart(2, "0"); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function $(id) { return document.getElementById(id); }
let changes = new Map();
let subjectColors = {};
function eventKey(ev) { return ev.date + "_" + pad(ev.startH) + ":" + pad(ev.startM) + "_" + ev.title; }
function eventColorKey(title) { return title.replace(/\b(CM|TD|TDA|TP|TPA)\b/gi, "").trim() || title; }

function setStatus(msg) {
  const el = $("status");
  if (!msg) { el.classList.remove("show"); el.textContent = ""; return; }
  el.textContent = msg; el.classList.add("show");
}

function setBusy(busy) {
  $("loginBtn").disabled = busy;
  $("syncBtn").disabled = busy;
}

function renderLastSync(iso) {
  $("lastSync").textContent = iso ? "Dernière synchro : " + new Date(iso).toLocaleString("fr-FR") : "Jamais synchronisé";
}

/* Prochain cours (ou cours en cours) sous la ligne de dernière synchro ; recalculé chaque 30 s. */
let lastEvents = [];
function renderNext() {
  let box = $("nextCourse");
  if (!box) {
    box = document.createElement("div"); box.id = "nextCourse"; box.setAttribute("role", "status");
    box.style.cssText = "padding:6px 14px;font-size:13px;font-weight:600;line-height:1.35;border-bottom:1px solid var(--border, rgba(128,128,128,.3));";
    $("lastSync").insertAdjacentElement("afterend", box);
  }
  const text = UCA_TOOLS.nextCourseText(UCA_TOOLS.nextCourse(lastEvents));
  box.textContent = text; box.hidden = !text;
}
setInterval(renderNext, 30000);

function metaText(ev) {
  if (D.grid.metaMerged) return [ev.teacher, ev.room].filter(Boolean).join(" · ");
  return [ev.teacher && T("teacherPrefix") + ev.teacher, ev.room && T("roomPrefix") + ev.room].filter(Boolean).join(" ");
}

function renderEvents(events) {
  const list = $("list");
  list.innerHTML = "";
  if (!events || events.length === 0) {
    list.innerHTML = `<div class="empty"><div class="big">${D.emptyHtml("popup")}</div>${escapeHtml(T("noEvents"))}<br>${escapeHtml(T("noEventsHint"))}</div>`;
    return;
  }
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayKey = today.getFullYear() + "-" + pad(today.getMonth() + 1) + "-" + pad(today.getDate());
  const upcoming = events.filter(e => e.date >= todayKey && UCA_TOOLS.passes(e)).sort((a, b) => a.date.localeCompare(b.date) || (a.startH * 60 + a.startM) - (b.startH * 60 + b.startM));
  const groups = {};
  upcoming.slice(0, 40).forEach(e => { (groups[e.date] = groups[e.date] || []).push(e); });
  Object.keys(groups).sort().forEach(dk => {
    const items = groups[dk];
    const d = new Date(items[0].year, items[0].month, items[0].day);
    const g = document.createElement("div"); g.className = "day-group";
    const head = document.createElement("div"); head.className = "day-head";
    head.textContent = DAY_NAMES[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()];
    g.appendChild(head);
    items.forEach(ev => {
      const isToday = dk === todayKey;
      const state = isToday && nowMin >= ev.endH * 60 + ev.endM ? "past" : (isToday && nowMin >= ev.startH * 60 + ev.startM ? "current" : "");
      const row = document.createElement("div"); row.className = "ev" + (state ? " " + state : "");
      row.innerHTML = `<div class="stripe" style="background:${Number.isInteger(subjectColors[eventColorKey(ev.title)]) ? D.swatch(subjectColors[eventColorKey(ev.title)]) : D.eventColor(eventColorKey(ev.title))}"></div>
        <div class="time">${pad(ev.startH)}:${pad(ev.startM)}–${pad(ev.endH)}:${pad(ev.endM)}${state === "current" ? `<span class="ev-state">${escapeHtml(T("current"))}</span>` : ""}</div>
        <div class="info"><div class="title">${changes.has(eventKey(ev)) ? D.changeBadge(changes.get(eventKey(ev)).type) : ""}${escapeHtml(ev.title)}</div>
        <div class="meta">${escapeHtml(metaText(ev))}</div></div>`;
      g.appendChild(row);
    });
    list.appendChild(g);
  });
}

function renderSessionState(expired) {
  if (expired) $("lastSync").innerHTML = `<span class="session-expired">${D.icon("alert")}${escapeHtml(T("sessionExpired"))}</span>`;
}

function renderConnectionButtons(connected) {
  $("loginBtn").classList.toggle("hidden", connected);
  $("logoutBtn").classList.toggle("hidden", !connected);
}

function loadFromStorage() {
  chrome.storage.local.get(["uca_events", "uca_last_sync", "uca_session_expired", "uca_edt_changes", "uca_subject_colors"], (data) => {
    subjectColors = data.uca_subject_colors || {};
    lastEvents = data.uca_events || [];
    changes = new Map((data.uca_edt_changes || []).filter(c => c.type !== "cancelled").map(c => [c.key, c]));
    renderLastSync(data.uca_last_sync);
    renderEvents(data.uca_events);
    renderNext();
    renderSessionState(!!data.uca_session_expired);
    renderConnectionButtons(!!data.uca_last_sync && !data.uca_session_expired);
  });
}

/* ============================= Déconnexion ============================= */
function formatDuration(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) return null;
  const totalMin = Math.floor(ms / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const minutes = totalMin % 60;
  const parts = [];
  if (days) parts.push(days + " jour" + (days > 1 ? "s" : ""));
  if (hours) parts.push(hours + " heure" + (hours > 1 ? "s" : ""));
  if (minutes || parts.length === 0) parts.push(minutes + " minute" + (minutes > 1 ? "s" : ""));
  return parts.join(" ");
}

$("logoutBtn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "UCA_SESSION_INFO_REQUEST" }, (res) => {
    const dur = res && formatDuration(res.ms);
    $("logoutText").textContent = dur
      ? `Voulez-vous vraiment vous déconnecter ? Votre session reste valable encore ${dur}.`
      : "Voulez-vous vraiment vous déconnecter ?";
    $("logoutOverlay").classList.remove("hidden");
  });
});
$("logoutCancelBtn").addEventListener("click", () => $("logoutOverlay").classList.add("hidden"));
$("logoutConfirmBtn").addEventListener("click", () => {
  const btn = $("logoutConfirmBtn");
  btn.disabled = true;
  chrome.runtime.sendMessage({ type: "UCA_LOGOUT_REQUEST" }, () => {
    btn.disabled = false;
    $("logoutOverlay").classList.add("hidden");
    setStatus(T("loggedOut"));
    setTimeout(() => setStatus(null), 2500);
    loadFromStorage();
  });
});

/* ============================= Actions ============================= */
$("agendaBtn").addEventListener("click", () => {
  chrome.tabs.create({ url: new URL("agenda.html", location.href).href });
});
$("loginBtn").addEventListener("click", () => {
  setBusy(true); setStatus(T("loginOpening"));
  chrome.runtime.sendMessage({ type: "UCA_SYNC_REQUEST", mode: "login" });
});
$("syncBtn").addEventListener("click", () => {
  setBusy(true); setStatus(T("syncing"));
  chrome.runtime.sendMessage({ type: "UCA_SYNC_REQUEST", mode: "resync" });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg) return;
  if (msg.type === "UCA_SYNC_PROGRESS") {
    const label = T("stage_" + msg.stage);
    if (label) setStatus(label);
    UCA_CORE.loginHelp(msg.stage === "login-waiting");
  } else if (msg.type === "UCA_SYNC_RESULT") {
    UCA_CORE.loginHelp(false);
    if (!msg.ok) {
      setStatus(T("errorPrefix") + (msg.error || "Erreur"));
      // Annulation : les boutons redeviennent cliquables tout de suite. Échec réel : pause avant
      // de réessayer (évite de marteler Synchroniser si Odin est en panne).
      if (msg.retryAfterMs) UCA_CORE.syncCooldown([$("loginBtn"), $("syncBtn")], msg.retryAfterMs);
      else setBusy(false);
      return;
    }
    setBusy(false);
    setStatus(msg.silent ? T("syncSilent") : T("syncOk"));
    setTimeout(() => setStatus(null), 3000);
    loadFromStorage();
  } else if (msg.type === "UCA_UPDATE_STATE") {
    UCA_CORE.renderUpdate(msg.updateAvailable, msg.current, msg.latest);
  }
});

UCA_CORE.initUpdate();
/* Lecteurs d'écran : titre, zones repérées (landmarks) et liens du pied de page assez grands. */
(function () {
  if (!document.querySelector("h1")) {
    const h = document.createElement("h1"); h.textContent = "Emploi du temps UCA";
    h.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;";
    const banner = document.querySelector("header");
    if (banner) banner.insertBefore(h, banner.firstChild);
    else { const hd = document.createElement("header"); hd.appendChild(h); document.body.insertBefore(hd, document.body.firstChild); }
  }
  const set = (id, attrs) => { const e = $(id); if (e) Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k])); };
  set("lastSync", { role: "region", "aria-label": "Dernière synchronisation" });
  set("list", { role: "main", "aria-label": "Prochains cours" });
  set("disclaimer", { role: "contentinfo" });
  ["settingsBtn", "designBtn", "phoneBtn", "linkBtn"].forEach((id) => { const e = $(id); if (e) { e.style.minHeight = "24px"; e.style.padding = "4px 6px"; } });
})();
UCA_CORE.initDesignSwitch(false);
UCA_CORE.initSettings();
UCA_CORE.initAutoDesign();
if ($("phoneBtn")) $("phoneBtn").addEventListener("click", () => chrome.tabs.create({ url: new URL("agenda.html#phone", location.href).href }));
// Génère le lien de partage (même que Exporter → Copier un lien), le copie, puis affiche le code avec son propre bouton « Copier ».
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (_) {
    const ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch (_) {} ta.remove(); return ok;
  }
}
function showShareResult(share, linkCopied) {
  let box = document.getElementById("shareResult");
  if (!box) {
    box = document.createElement("div"); box.id = "shareResult"; box.setAttribute("role", "status");
    box.style.cssText = "margin:6px 0;padding:8px 10px;border:1px solid currentColor;border-radius:10px;font-size:12px;line-height:1.5;display:flex;flex-direction:column;gap:6px;";
    const row = $("linkBtn").parentElement; row.parentElement.insertBefore(box, row.nextSibling);
  }
  box.textContent = "";
  const mk = (tag, text, css) => { const e = document.createElement(tag); e.textContent = text; if (css) e.style.cssText = css; return e; };
  const line1 = mk("div", linkCopied ? "✓ Lien copié dans le presse-papiers." : "Copie du lien impossible : utilise le bouton ci-dessous.", "font-weight:700;");
  const line2 = document.createElement("div"); line2.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;";
  const code = mk("code", share.code, "font-size:16px;font-weight:800;letter-spacing:.12em;padding:2px 8px;border-radius:6px;background:rgba(127,127,127,.18);user-select:all;cursor:pointer;");
  code.title = "Cliquer pour copier le code"; code.tabIndex = 0; code.setAttribute("role", "button");
  const bCode = mk("button", "Copier le code"), bLink = mk("button", "Copier le lien");
  [bCode, bLink].forEach((b) => { b.type = "button"; b.style.cssText = "font:inherit;font-weight:700;padding:3px 9px;border-radius:7px;cursor:pointer;"; });
  const flash = (b, label) => { const t = b.textContent; b.textContent = label; setTimeout(() => { b.textContent = t; }, 1600); };
  bCode.addEventListener("click", async () => flash(bCode, (await copyText(share.code)) ? "Code copié ✓" : "Copie impossible"));
  code.addEventListener("click", () => bCode.click());
  code.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); bCode.click(); } });
  bLink.addEventListener("click", async () => flash(bLink, (await copyText(share.link)) ? "Lien copié ✓" : "Copie impossible"));
  const note = mk("div", "Donne le lien puis le code (deux messages séparés).", "opacity:.75;font-size:11px;");
  line2.append(mk("span", "Code :"), code, bCode, bLink);
  box.append(line1, line2, note);
  clearTimeout(showShareResult.t); showShareResult.t = setTimeout(() => box.remove(), 90000);
}
$("linkBtn").addEventListener("click", async () => {
  const btn = $("linkBtn"), original = btn.textContent;
  try {
    const share = await UCA_TRANSFER.makeShareLink();
    const ok = await copyText(share.link);
    btn.textContent = ok ? "Lien copié ✓" : "Copie impossible";
    showShareResult(share, ok);
  } catch (e) {
    btn.textContent = "Génération impossible";
  }
  setTimeout(() => { btn.textContent = original; }, 3000);
});
/* iPhone/iPad uniquement : « Envoyer les données à l'app », seulement si la page de l'app a déjà été ouverte
   dans ce navigateur (content-bridge.js pose uca_app_seen) et que des données existent. */
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
if (IS_IOS && $("linkBtn")) {
  chrome.storage.local.get(["uca_app_seen", "uca_events"], (d) => {
    if (!d.uca_app_seen || !(d.uca_events || []).length || $("appSendBtn")) return;
    const b = document.createElement("button");
    b.id = "appSendBtn"; b.type = "button"; b.className = $("linkBtn").className; b.textContent = "Envoyer les données à l'app";
    b.style.cssText = $("linkBtn").style.cssText;
    $("linkBtn").after(b);
    b.addEventListener("click", async () => {
      const original = b.textContent;
      try {
        const share = await UCA_TRANSFER.makeShareLink();
        let ok = false;
        if (UCA_TRANSFER.canShare()) { try { ok = await UCA_TRANSFER.shareLink(share); } catch (_) {} }
        const copied = await copyText(share.link);
        b.textContent = ok || copied ? "Envoyé ✓" : "Envoi impossible";
        showShareResult(share, copied);
      } catch (e) { b.textContent = "Génération impossible"; }
      setTimeout(() => { b.textContent = original; }, 3000);
    });
  });
}
/* Code de déchiffrement toujours visible sous « Générer le lien » ; un clic le copie. */
(async function showCodeChip() {
  const btn = $("linkBtn"); if (!btn || typeof UCA_TRANSFER === "undefined") return;
  let code; try { code = (await UCA_TRANSFER.shareDetails()).code; } catch (_) { return; }
  const chip = document.createElement("button");
  chip.id = "codeChip"; chip.type = "button"; chip.className = btn.className;
  chip.style.cssText = btn.style.cssText;
  chip.style.minHeight = "28px"; chip.style.minWidth = "44px"; chip.style.padding = "4px 8px"; chip.style.display = "inline-block"; chip.style.margin = "2px 3px";
  const label = "Code : " + code;
  chip.textContent = label; chip.title = "Code de déchiffrement du lien : clique pour le copier";
  chip.setAttribute("aria-label", "Code de déchiffrement " + code + ", clique pour le copier");
  chip.addEventListener("click", async () => {
    chip.textContent = (await copyText(code)) ? "Code copié ✓" : "Copie impossible";
    setTimeout(() => { chip.textContent = label; }, 1800);
  });
  btn.after(chip);
})();
/* Bouton « Vérifier les mises à jour » : force la lecture de la version sur GitHub (sinon toutes les 5 min). */
(function updateBtn() {
  const anchor = $("codeChip") || $("linkBtn"); if (!$("linkBtn")) return;
  const b = document.createElement("button");
  b.id = "updNowBtn"; b.type = "button"; b.className = $("linkBtn").className; b.style.cssText = $("linkBtn").style.cssText;
  b.style.minHeight = "28px"; b.style.padding = "4px 8px"; b.style.display = "inline-block"; b.style.margin = "2px 3px";
  const LABEL = "🔄 Mises à jour"; b.textContent = LABEL;
  const KEYS = ["uca_store_build", "uca_update_available", "uca_current_version", "uca_latest_version", "uca_update_check_failed"];
  b.addEventListener("click", () => {
    b.disabled = true; b.textContent = "Vérification…";
    chrome.runtime.sendMessage({ type: "UCA_FORCE_UPDATE_CHECK" });
    setTimeout(() => chrome.storage.local.get(KEYS, (d) => {
      b.disabled = false;
      b.textContent = /beta/i.test(chrome.runtime.getManifest().version_name || "") ? "Beta : mises à jour désactivées" : d.uca_store_build ? "Mises à jour gérées par le magasin" : d.uca_update_check_failed ? "Vérification impossible : réessayer" : d.uca_update_available ? "Nouvelle version " + d.uca_latest_version + " : voir Paramètres" : "À jour ✓ (v" + (d.uca_current_version || "?") + ")";
      setTimeout(() => { b.textContent = LABEL; }, 4000);
    }), 2800);
  });
  setTimeout(() => { const a = $("codeChip") || $("linkBtn"); a.after(b); }, 0);
})();
/* Liens du bas d'un seul bloc : coupés sur deux lignes (police large), leur zone cliquable recouvrait les boutons voisins. */
(function keepLinksWhole() {
  const st = document.createElement("style");
  st.textContent = "#disclaimer a{display:inline-block;white-space:nowrap;line-height:24px;}";
  document.head.appendChild(st);
})();
UCA_TOOLS.load(loadFromStorage);
})();
