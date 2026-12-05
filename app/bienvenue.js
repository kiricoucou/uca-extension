/* Accueil de l'application de bureau : un seul bouton pour se connecter à l'ENT. La connexion elle-même se fait dans la
   fenêtre de l'université (ouverte par la partie native) ; ici on lance la demande et on attend le résultat. */
(function () {
"use strict";
const $ = (id) => document.getElementById(id);
const desktop = !!(window.AndroidUCA && window.AndroidUCA.desktop);
// Hors de l'application de bureau, cette page n'a pas de sens : on renvoie vers l'import (lien, QR, fichier).
if (!desktop) { location.replace("import.html"); return; }

let busy = false, tipIndex = -1;
function status(text, kind) { const s = $("status"); s.textContent = text || ""; s.className = "status" + (kind ? " " + kind : ""); }
function showTip() { const t = window.UCA_TIPS.pick(tipIndex); tipIndex = t.index; $("tipText").textContent = t.text; }
function setBusy(on) { busy = on; $("loginBtn").disabled = on; $("loginBtn").textContent = on ? "Connexion en cours…" : "Me connecter à l'ENT"; }

function login() {
  if (busy) return;
  setBusy(true);
  status("Une fenêtre de connexion s'est ouverte : saisis tes identifiants dedans. Elle peut se trouver derrière celle-ci.");
  chrome.runtime.sendMessage({ type: "UCA_SYNC_REQUEST", mode: "login" });
}

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg) return;
  if (msg.type === "UCA_SYNC_RESULT") {
    if (msg.ok) {
      status("Connecté ! Ton emploi du temps est chargé.", "ok");
      setTimeout(() => location.replace("index.html?go=1"), 900);
    } else {
      setBusy(false);
      status(msg.error || "La connexion n'a pas abouti. Réessaie.", "err");
    }
  } else if (msg.type === "UCA_SYNC_PROGRESS" && busy) {
    status("Lecture de ton emploi du temps…");
  }
});

$("loginBtn").addEventListener("click", login);
$("tipBtn").addEventListener("click", showTip);
$("skipBtn").addEventListener("click", () => {
  try {
    sessionStorage.setItem("uca_import_skip", "1");
    // Application de bureau : « Plus tard » vaut aussi pour les prochains démarrages (sinon l'accueil revenait à chaque ouverture).
    if (window.AndroidUCA && window.AndroidUCA.desktop) localStorage.setItem("uca_desk_skip_welcome", "1");
  } catch (e) { /* stockage indisponible */ }
  location.replace("index.html?go=1");
});
showTip();
// Mise à jour obligatoire dès l'accueil (avant toute connexion), puis toutes les 15 minutes (app/desklock.js).
if (window.UCA_DESK_CHECK) { window.UCA_DESK_CHECK(); setInterval(window.UCA_DESK_CHECK, 15 * 60 * 1000); }
})();
