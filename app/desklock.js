/* Application de bureau : mise à jour obligatoire, comme l'extension. Quand version.json annonce une version plus récente
   (desktop_version, vérifiée par la partie native), une couche plein écran bloque l'application jusqu'à l'installation :
   pas de « Plus tard », ni Échap ni clic à côté. Le bouton ouvre l'installateur publié (adresse contrôlée côté natif).
   Utilisée par l'accueil (bienvenue.js) et par la coque (shell.js). */
(function () {
"use strict";
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

window.UCA_DESK_LOCK = function (r) {
  if (!r || !r.available) return;
  let box = document.getElementById("ucaDeskLock");
  if (!box) {
    box = document.createElement("div");
    box.id = "ucaDeskLock";
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "ucaDeskLockTitle");
    box.style.cssText = "position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(8,12,20,.72);";
    document.body.appendChild(box);
    // Rien derrière la couche ne doit répondre au clavier (Échap, raccourcis, Tab vers la page).
    document.addEventListener("keydown", (e) => {
      if (!document.getElementById("ucaDeskLock")) return;
      if (e.key === "Tab") { const b = box.querySelector("button"); if (b) { e.preventDefault(); b.focus(); } return; }
      if (e.key !== "Enter" && e.key !== " ") { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
  }
  box.innerHTML = `<div style="max-width:480px;width:100%;background:var(--surface,#fff);color:var(--text,#111);border:1px solid var(--border,#d0d5dd);border-radius:18px;padding:24px;box-shadow:0 20px 60px rgba(0,0,0,.35);font:inherit">
    <h2 id="ucaDeskLockTitle" style="margin:0 0 8px">Mise à jour obligatoire (v${esc(r.latest)})</h2>
    <p style="margin:0 0 6px">Tu utilises la v${esc(r.current)}. Cette version n'est plus à jour : installe la nouvelle pour continuer.</p>
    <p style="margin:0 0 16px;opacity:.75;font-size:.92em">Le téléchargement s'ouvre dans ton navigateur ; lance ensuite l'installateur par-dessus l'ancienne version. Tes données sont conservées.</p>
    <button class="btn primary" type="button" id="ucaDeskLockBtn" style="width:100%">Télécharger la mise à jour</button>
    <p id="ucaDeskLockMsg" role="status" aria-live="polite" style="margin:10px 0 0;font-size:.9em"></p>
  </div>`;
  const btn = document.getElementById("ucaDeskLockBtn");
  btn.addEventListener("click", async () => {
    const msg = document.getElementById("ucaDeskLockMsg");
    try { await window.AndroidUCA.openExternal(r.url); msg.textContent = "Téléchargement ouvert dans ton navigateur. Lance l'installateur, il fermera l'application."; }
    catch (e) { msg.textContent = "Impossible d'ouvrir le lien : télécharge la nouvelle version sur kiricoucou.github.io/uca-extension/bureau.html"; }
  });
  btn.focus();
};

/* Vérifie au chargement (accueil et coque), puis toutes les 15 minutes : une version publiée pendant que l'app est ouverte la verrouille aussi. */
window.UCA_DESK_CHECK = async function () {
  if (!(window.AndroidUCA && window.AndroidUCA.desktop && window.AndroidUCA.checkUpdate)) return;
  try { const r = await window.AndroidUCA.checkUpdate(); if (r && r.available) window.UCA_DESK_LOCK(r); } catch (e) { /* hors ligne : on réessaiera */ }
};
})();
