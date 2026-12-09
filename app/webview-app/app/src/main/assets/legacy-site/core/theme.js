/* Mode clair ou sombre (réglage themeMode) : "" = comme le design (rien n'est changé), "light", "dark" ou "system".
   Le mode choisi pose data-theme sur la page et force les règles « prefers-color-scheme » de toutes les feuilles de
   style, y compris celles ajoutées plus tard par les scripts. Chargé en fin de <head> : la valeur est recopiée dans
   localStorage pour être appliquée avant le premier affichage, sans éclair de l'autre couleur. */
(function () {
"use strict";
const KEY = "uca_theme_mode", MODES = ["light", "dark", "system"];
const mq = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");
const originals = new WeakMap();
let mode = "";
try { mode = localStorage.getItem(KEY) || ""; } catch (e) { /* stockage refusé : mode du design */ }

function wanted() {
  if (mode === "system") return mq && mq.matches ? "dark" : "light";
  return MODES.includes(mode) ? mode : "";
}
function walk(rules, want) {
  for (const rule of rules) {
    if (rule.media && rule.cssRules) {
      const original = originals.get(rule) || rule.media.mediaText;
      if (original.includes("prefers-color-scheme")) {
        originals.set(rule, original);
        const next = !want ? original : original.replace(/\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/g,
          (all, tone) => (tone === want ? "(min-width: 0px)" : "(min-width: 9999999px)"));
        if (rule.media.mediaText !== next) rule.media.mediaText = next;
      }
    }
    if (rule.cssRules) walk(rule.cssRules, want);
  }
}
function paint() {
  const want = wanted();
  for (const sheet of document.styleSheets) {
    try { walk(sheet.cssRules, want); } catch (e) { /* feuille d'une autre origine : laissée telle quelle */ }
  }
}
function apply() {
  const root = document.documentElement, want = wanted();
  if (want) root.setAttribute("data-theme", want); else root.removeAttribute("data-theme");
  paint();
  document.dispatchEvent(new CustomEvent("uca-theme", { detail: want }));
}
function set(next) {
  const value = MODES.includes(next) ? next : "";
  if (value === mode) return;
  mode = value;
  try { if (value) localStorage.setItem(KEY, value); else localStorage.removeItem(KEY); } catch (e) { /* idem */ }
  apply();
}
window.UCA_THEME = { set, wanted, mode: () => mode };

apply();
if (mq && mq.addEventListener) mq.addEventListener("change", () => { if (mode === "system") apply(); });
new MutationObserver((list) => {
  if (!wanted()) return;
  if (list.some((m) => (m.target.nodeName === "STYLE") || Array.from(m.addedNodes).some((n) => n.nodeName === "STYLE" || n.nodeName === "LINK"))) paint();
}).observe(document.documentElement, { childList: true, subtree: true });
document.addEventListener("DOMContentLoaded", () => {
  paint();
  // Le réglage fait foi (import, autre profil, autre onglet) ; dans l'app web, chrome.storage n'existe qu'à ce moment.
  if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) return;
  chrome.storage.local.get("uca_settings", (d) => set(((d && d.uca_settings) || {}).themeMode));
  if (chrome.storage.onChanged) chrome.storage.onChanged.addListener((c, area) => {
    if (area === "local" && c.uca_settings) set((c.uca_settings.newValue || {}).themeMode);
  });
});
window.addEventListener("load", paint);
})();
