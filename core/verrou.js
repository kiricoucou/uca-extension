/* Verrou par code (PBKDF2, jamais en clair) : protège sur demande Notes, Absences, Devoirs/Cahier, Liens,
   et coordonne le blocage des sites (ENT/Odin, Mail, Moodle) ainsi que la déconnexion après synchro.
   Décoché par défaut ; désactiver ou alléger le verrou demande le code. */
(function (root) {
"use strict";

const KEY = "uca_verrou";
const UNLOCKED_SS = "uca_verrou_unlocked_at";
const DEFAULT_LOCKS = { notes: false, absences: false, tasks: false, links: false, mail: false, moodle: false, ent: false };

function sanitize(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const locks = {};
  Object.keys(DEFAULT_LOCKS).forEach((k) => { locks[k] = !!(r.locks && r.locks[k]); });
  return {
    enabled: !!r.enabled && typeof r.hash === "string" && r.hash.length >= 32 && typeof r.salt === "string" && r.salt.length >= 16,
    hash: typeof r.hash === "string" ? r.hash : "",
    salt: typeof r.salt === "string" ? r.salt : "",
    logoutAfterSync: !!r.logoutAfterSync,
    locks,
  };
}

function toHex(buf) { return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join(""); }
function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
function randomSalt() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return toHex(a);
}
async function hashCode(code, saltHex) {
  const salt = saltHex || randomSalt();
  const enc = new TextEncoder().encode(String(code || ""));
  const km = await crypto.subtle.importKey("raw", enc, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromHex(salt), iterations: 100000, hash: "SHA-256" }, km, 256);
  return { hash: toHex(bits), salt };
}
async function verifyCode(code, state) {
  if (!state || !state.hash || !state.salt) return false;
  const derived = await hashCode(code, state.salt);
  if (derived.hash.length !== state.hash.length) return false;
  let diff = 0;
  for (let i = 0; i < derived.hash.length; i++) diff |= derived.hash.charCodeAt(i) ^ state.hash.charCodeAt(i);
  return diff === 0;
}

/* Site verrouillé ? Rend la clé du verrou (ent, mail, moodle) ou "" ; seulement http(s). */
function lockedSiteHost(rawUrl, v) {
  if (!v || !v.enabled || !rawUrl) return "";
  let u;
  try { u = new URL(rawUrl); } catch (_) { return ""; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "";
  const host = u.hostname.toLowerCase().replace(/\.+$/, "");   // « mail.uca.fr. » est le même site
  if (v.locks.ent && (host === "ent.uca.fr" || host === "odin.iut.uca.fr")) return "ent";
  if (v.locks.mail && host === "mail.uca.fr") return "mail";
  if (v.locks.moodle && /^moodle\d*\.uca\.fr$/.test(host)) return "moodle";
  return "";
}

/* Limite des essais : après MAX_FREE mauvais codes, attente de 30 s, doublée à chaque nouvel échec (15 min au plus).
   Compteur rangé dans chrome.storage.local : il survit au rechargement de la page et au redémarrage du service worker. */
const FAILS = "uca_verrou_fails";
const MIN_CODE = 6;
const MAX_FREE = 5;
function waitAfter(n) { return n < MAX_FREE ? 0 : Math.min(30000 * Math.pow(2, n - MAX_FREE), 15 * 60000); }
function storeGet(keys) { return new Promise((res) => chrome.storage.local.get(keys, (d) => res(d || {}))); }
function waitText(ms) {
  const s = Math.ceil(ms / 1000);
  return "Trop d'essais. Réessaie dans " + (s < 60 ? s + " s" : Math.ceil(s / 60) + " min") + ".";
}
/* Une seule vérification à la fois, toutes pages et service worker confondus : sinon des essais lancés en parallèle
   lisent tous le même compteur. Le compteur est aussi incrémenté AVANT le calcul. */
let queue = Promise.resolve();
function checkCode(code) {
  const locks = typeof navigator !== "undefined" && navigator.locks;
  if (locks && locks.request) return locks.request("uca_verrou_check", () => checkCodeNow(code));
  const next = queue.then(() => checkCodeNow(code));
  queue = next.catch(() => {});
  return next;
}
async function checkCodeNow(code) {
  const d = await storeGet([KEY, FAILS]);
  const st = sanitize(d[KEY]);
  if (!st.enabled) return { ok: true };
  const f = d[FAILS] && typeof d[FAILS] === "object" ? d[FAILS] : {};
  const n = Number(f.n) || 0, until = Number(f.until) || 0, now = Date.now();
  if (until > now) return { ok: false, wait: until - now, error: waitText(until - now) };
  const next = n + 1, wait = waitAfter(next);
  await chrome.storage.local.set({ [FAILS]: { n: next, until: wait ? now + wait : 0 } });
  if (await verifyCode(code, st)) {
    await chrome.storage.local.remove(FAILS);
    return { ok: true };
  }
  if (wait) return { ok: false, wait, error: waitText(wait) };
  const left = MAX_FREE - next;
  return { ok: false, error: "Code incorrect." + (left <= 2 ? ` (${left} essai${left > 1 ? "s" : ""} avant une attente)` : "") };
}

function isUnlockedSession() {
  try { return !!sessionStorage.getItem(UNLOCKED_SS); } catch (_) { return false; }
}
function setUnlockedSession(on) {
  try {
    if (on) sessionStorage.setItem(UNLOCKED_SS, String(Date.now()));
    else sessionStorage.removeItem(UNLOCKED_SS);
  } catch (_) {}
}

let current = sanitize(null);
let loaded = false;
/* Rubrique encore fermée dans cette page ? Tant que l'état n'est pas lu, on considère que oui. */
function locked(kind) { return !loaded || (current.enabled && !!current.locks[kind] && !isUnlockedSession()); }
/* Avant de sortir des données protégées (export, lien, transfert) : le code, sauf s'il a déjà été donné dans cette page. */
async function requireUnlock(kinds) {
  const d = await storeGet([KEY]);
  const st = sanitize(d[KEY]);
  if (!st.enabled || isUnlockedSession() || !kinds.some((k) => st.locks[k])) return;
  await new Promise((resolve, reject) => promptCodeModal({
    title: "🔒 Données protégées",
    subtitle: "Ces données contiennent une rubrique verrouillée : saisis ton code de sécurité.",
    onSuccess: () => { setUnlockedSession(true); applyLockBadges(); resolve(); },
    onCancel: () => { const e = new Error("Code de sécurité requis."); e.cancelled = true; reject(e); },
  }));
}
/* « Tout supprimer » avec un verrou actif : les connexions uca.fr (toutes les sessions) sont fermées AVANT d'effacer le verrou,
   sinon n'importe qui retirerait le verrou sans code et garderait la messagerie ouverte. Rend false si ce n'est pas possible. */
async function closeConnections() {
  const d = await storeGet([KEY]);
  if (!sanitize(d[KEY]).enabled) return true;
  // App Android : les cookies sont dans la WebView, hors de portée de la page. L'app fait alors elle-même l'effacement complet
  // (connexions de toutes les sessions comprises). App trop ancienne pour le faire : on refuse.
  if (root.AndroidUCA) { try { return root.AndroidUCA.wipeEverything() === true; } catch (e) { return false; } }
  if (root.UCA_APP || !(chrome.runtime && chrome.runtime.id && chrome.runtime.sendMessage)) return true;
  const res = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), 20000);
    try { chrome.runtime.sendMessage({ type: "UCA_LOGOUT_REQUEST" }, (r) => { void chrome.runtime.lastError; clearTimeout(t); resolve(r); }); }
    catch (e) { clearTimeout(t); resolve(null); }
  });
  return !!(res && res.ok);
}
function applyLockBadges() {
  const lockedNotes = current.enabled && current.locks.notes && !isUnlockedSession();
  const avg = document.getElementById("notesAvg");
  if (avg && lockedNotes) { avg.textContent = "🔒"; avg.setAttribute("aria-label", "Notes verrouillées par code"); }
  const inline = document.querySelector("#notesBtn .notes-avg-inline");
  if (inline && lockedNotes) { inline.textContent = "🔒"; inline.setAttribute("aria-label", "Notes verrouillées par code"); }
}

function promptCodeModal({ title, subtitle, confirmLabel, onSuccess, onWipe, onCancel }) {
  const old = document.getElementById("verrouOverlay");
  if (old) old.remove();
  const ov = document.createElement("div");
  ov.id = "verrouOverlay";
  ov.style.cssText = "position:fixed;inset:0;z-index:2147483500;background:rgba(10,14,22,.68);display:flex;align-items:center;justify-content:center;padding:16px;";
  const box = document.createElement("div");
  box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", title || "Accès verrouillé");
  box.style.cssText = "background:var(--surface,#fff);color:var(--text,#111);border:1px solid var(--border,#ccc);border-radius:16px;padding:20px;width:min(380px,100%);font:14px/1.45 system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.45);";
  const h = document.createElement("h3"); h.textContent = title || "🔒 Accès verrouillé"; h.style.cssText = "margin:0 0 6px;font-size:18px;";
  const p = document.createElement("p"); p.textContent = subtitle || "Saisis ton code de sécurité pour continuer."; p.style.cssText = "margin:0 0 12px;opacity:.85;";
  const form = document.createElement("form");
  const inp = document.createElement("input"); inp.type = "password"; inp.id = "verrouCodeInput"; inp.autocomplete = "off"; inp.placeholder = "Code de sécurité";
  inp.style.cssText = "width:100%;box-sizing:border-box;padding:9px 12px;border-radius:10px;border:1px solid var(--border,#ccc);background:var(--bg,#fff);color:inherit;font:inherit;";
  const err = document.createElement("div"); err.id = "verrouErr"; err.setAttribute("role", "alert"); err.style.cssText = "color:#d93025;font-weight:700;font-size:12.5px;min-height:18px;margin-top:6px;";
  const acts = document.createElement("div"); acts.style.cssText = "display:flex;gap:8px;justify-content:flex-end;margin-top:12px;flex-wrap:wrap;";
  const cancel = document.createElement("button"); cancel.type = "button"; cancel.textContent = "Annuler";
  cancel.style.cssText = "padding:7px 14px;border-radius:10px;border:1px solid var(--border,#ccc);background:transparent;color:inherit;font:inherit;font-weight:600;cursor:pointer;";
  const ok = document.createElement("button"); ok.type = "submit"; ok.id = "verrouOkBtn"; ok.textContent = confirmLabel || "Déverrouiller";
  ok.style.cssText = "padding:7px 14px;border-radius:10px;border:none;background:var(--accent,#0b57d0);color:#fff;font:inherit;font-weight:700;cursor:pointer;";
  acts.append(cancel, ok);
  form.append(inp, err, acts);
  box.append(h, p, form);

  if (onWipe) {
    const forgot = document.createElement("div"); forgot.style.cssText = "margin-top:12px;padding-top:10px;border-top:1px solid var(--border,#ddd);font-size:12.5px;";
    const fBtn = document.createElement("button"); fBtn.type = "button"; fBtn.id = "verrouForgotBtn"; fBtn.textContent = "Code oublié ? Tout supprimer";
    fBtn.style.cssText = "border:none;background:none;color:#d93025;font:inherit;font-weight:700;cursor:pointer;padding:0;text-decoration:underline;";
    fBtn.addEventListener("click", async () => {
      if (!fBtn.dataset.armed) { fBtn.dataset.armed = "1"; fBtn.textContent = "Confirmer : tout supprimer et remettre à blanc"; return; }
      ov.remove();
      await onWipe();
    });
    forgot.appendChild(fBtn);
    box.appendChild(forgot);
  }

  const close = () => { document.removeEventListener("keydown", onKey, true); ov.remove(); };
  const abort = () => { close(); if (onCancel) onCancel(); };
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); abort(); } };
  cancel.addEventListener("click", abort);
  ov.addEventListener("click", (e) => { if (e.target === ov) abort(); });
  document.addEventListener("keydown", onKey, true);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    ok.disabled = true;
    const r = await checkCode(inp.value);
    ok.disabled = false;
    if (!r.ok) { err.textContent = r.error || "Code incorrect."; inp.select(); return; }
    close();
    if (onSuccess) onSuccess();
  });
  ov.appendChild(box);
  document.body.appendChild(ov);
  inp.focus();
}

async function wipeAllFromLock() {
  if (!(await closeConnections())) { alert("Impossible de fermer les connexions UCA : rien n'a été supprimé. Réessaie."); return; }
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
    await chrome.storage.local.clear();
  }
  setUnlockedSession(false);
  location.reload();
}

function lockKindForTarget(target) {
  if (!target || !target.closest) return null;
  if (target.closest("#notesBtn, #notesAvg, #ucaMobileTabs [data-mtab='notes']")) return "notes";
  if (target.closest("#absencesBtn")) return "absences";
  if (target.closest("#tasksBtn, [data-tb-id='notebook'], #tkNotebook, #openNotebookBtn, #ucaMobileTabs [data-mtab='tasks'], #ucaMobileTabs [data-mtab='cahier']")) return "tasks";
  if (target.closest("#linksBtn")) return "links";
  const mi = target.closest("#mobileMenu .mi, #tbMenu li button");
  if (mi) {
    const txt = (mi.textContent || "").toLowerCase();
    if (txt.includes("notes")) return "notes";
    if (txt.includes("absences")) return "absences";
    if (txt.includes("devoirs") || txt.includes("cahier")) return "tasks";
    if (txt.includes("liens")) return "links";
  }
  return null;
}

function initAgendaGuard() {
  if (typeof document === "undefined" || !document.getElementById("periodLabel")) return;
  const refresh = () => {
    chrome.storage.local.get(KEY, (d) => {
      current = sanitize(d && d[KEY]);
      loaded = true;
      applyLockBadges();
      document.dispatchEvent(new CustomEvent("uca-verrou-state"));
    });
  };
  refresh();
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === "local" && c[KEY]) { current = sanitize(c[KEY].newValue); applyLockBadges(); }
  });
  document.addEventListener("click", (e) => {
    if (!current.enabled || isUnlockedSession()) return;
    if (e.target && e.target.closest && e.target.closest("#verrouOverlay")) return;
    const kind = lockKindForTarget(e.target);
    if (!kind || !current.locks[kind]) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    const clickTarget = e.target;
    promptCodeModal({
      title: "🔒 Zone verrouillée",
      subtitle: "Cette rubrique est protégée par ton code de sécurité.",
      onSuccess: () => {
        setUnlockedSession(true);
        applyLockBadges();
        try { clickTarget.click(); } catch (_) {}
      },
      onWipe: wipeAllFromLock,
    });
  }, true);
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initAgendaGuard);
  else initAgendaGuard();
}

root.UCA_VERROU = { KEY, FAILS, MIN_CODE, DEFAULT_LOCKS, sanitize, hashCode, verifyCode, checkCode, lockedSiteHost, isUnlockedSession, setUnlockedSession, promptCodeModal, applyLockBadges, locked, requireUnlock, closeConnections };
})(typeof self !== "undefined" ? self : window);
