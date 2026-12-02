/* Assistant d'arrivée sur le calendrier en ligne : « Bienvenue », puis « Bienvenue sur la simulation » (profil et emploi du temps
   générés, réglages facultatifs), puis le choix du design. Tout est fictif : pas d'import, pas de synchronisation (core/simulation.js). */
(function () {
"use strict";
const $ = (id) => document.getElementById(id);
const sim = window.UCA_SIM;

/* Dans l'extension, l'app Android ou l'application de bureau, cette page n'a pas lieu d'être. */
if ((window.AndroidUCA && window.AndroidUCA.requestSync) || (window.chrome && window.chrome.runtime && window.chrome.runtime.id)) { location.replace("index.html"); return; }

const cfg = { seed: sim.randomSeed(), year: 2, level: "moyen", assiduite: "normale" };
// Réglages déjà utilisés (« Régénérer » depuis le Compte) : on repart d'eux.
chrome.storage.local.get("uca_simulation", (d) => {
  const s = d.uca_simulation;
  if (s) { cfg.seed = s.seed || cfg.seed; cfg.year = s.year || cfg.year; cfg.level = s.level || cfg.level; cfg.assiduite = s.assiduite || cfg.assiduite; $("selYear").value = String(cfg.year); $("selLevel").value = cfg.level; $("selAss").value = cfg.assiduite; $("cfg").open = true; }
  refresh();
});

function refresh() {
  const p = sim.preview(cfg);
  $("whoName").textContent = p.profile.name;
  $("whoInfo").textContent = p.profile.formation + " · n° " + p.profile.id + " (fictif)";
  $("avatar").textContent = (p.profile.firstName[0] || "?") + (p.profile.lastName[0] || "");
  $("seedInfo").textContent = "Profil n° " + cfg.seed + " : les mêmes réglages redonnent exactement la même simulation.";
}
function step(n) {
  $("step1").classList.toggle("on", n === 1); $("step2").classList.toggle("on", n === 2);
  $("d1").classList.toggle("on", n === 1); $("d2").classList.toggle("on", n === 2);
  window.scrollTo(0, 0);
  (n === 1 ? $("next1") : $("go")).focus();
}
$("next1").addEventListener("click", () => { step(2); refresh(); });
$("back2").addEventListener("click", () => step(1));
$("otherBtn").addEventListener("click", () => { cfg.seed = sim.randomSeed(); refresh(); });
$("selYear").addEventListener("change", () => { cfg.year = parseInt($("selYear").value, 10); refresh(); });
$("selLevel").addEventListener("change", () => { cfg.level = $("selLevel").value; refresh(); });
$("selAss").addEventListener("change", () => { cfg.assiduite = $("selAss").value; refresh(); });

$("go").addEventListener("click", async () => {
  document.querySelectorAll("button").forEach((b) => { b.disabled = true; });
  $("status").textContent = "Génération de la simulation…";
  try {
    await sim.create(cfg);
    // L'annonce « Bienvenue » ne se répète pas sur la page suivante : on vient de la voir.
    await new Promise((ok) => chrome.storage.local.get("uca_annonces_state", (d) => {
      const st = d.uca_annonces_state || { dismissed: [] };
      st.dismissed = Array.from(new Set((st.dismissed || []).concat(["annonce-bienvenue-uca-2026"])));
      chrome.storage.local.set({ uca_annonces_state: st }, ok);
    }));
    try { sessionStorage.setItem("uca_app_go", "1"); localStorage.setItem("uca_install_seen", "1"); } catch (e) { /* ignoré */ }
    // Un design est déjà choisi (régénération depuis le Compte) : retour à l'app ; sinon, choix du design.
    chrome.storage.local.get("uca_design", (d) => { location.href = d.uca_design ? "index.html?go=1" : "../choose.html?tab=1"; });
  } catch (e) {
    $("status").textContent = "Impossible de générer la simulation : " + ((e && e.message) || e);
    document.querySelectorAll("button").forEach((b) => { b.disabled = false; });
  }
});
})();
