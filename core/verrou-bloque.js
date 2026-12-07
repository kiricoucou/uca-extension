/* Page de blocage d'un site verrouillé (verrou-bloque.html). Le site demandé n'est jamais chargé : background.js
   envoie l'onglet ici, vérifie le code (avec limite d'essais) puis renvoie l'onglet vers le site s'il est verrouillable. */
(function () {
"use strict";
const target = new URLSearchParams(location.search).get("u") || "";
let host = "";
try { const u = new URL(target); if (u.protocol === "https:" || u.protocol === "http:") host = u.hostname; } catch (_) {}
document.getElementById("site").textContent = host || "ce site";

const form = document.getElementById("form"), inp = document.getElementById("code");
const err = document.getElementById("err"), btn = document.getElementById("unlock");
let timer = 0;
function waitDown(ms) {
  clearInterval(timer);
  const end = Date.now() + ms;
  btn.disabled = true;
  const tick = () => {
    const left = end - Date.now();
    if (left <= 0) { clearInterval(timer); btn.disabled = false; err.textContent = ""; return; }
    const s = Math.ceil(left / 1000);
    err.textContent = "Trop d'essais. Réessaie dans " + (s < 60 ? s + " s" : Math.ceil(s / 60) + " min") + ".";
  };
  tick();
  timer = setInterval(tick, 1000);
}
form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (btn.disabled) return;
  btn.disabled = true;
  chrome.runtime.sendMessage({ type: "UCA_VERROU_UNLOCK_SITE", code: inp.value, url: host ? target : "" }, (res) => {
    btn.disabled = false;
    if (chrome.runtime.lastError || !res) { err.textContent = "Extension indisponible, recharge la page."; return; }
    if (res.ok) { err.textContent = ""; if (!host) history.back(); return; }
    inp.value = "";
    if (res.wait) waitDown(res.wait); else err.textContent = res.error || "Code incorrect.";
    inp.focus();
  });
});
inp.focus();
})();
