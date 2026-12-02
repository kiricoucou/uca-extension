/* Page « Synchroniser » du site : propose l'extension, l'application ou la simulation (core/simulation.js). */
(function () {
"use strict";
const $ = (id) => document.getElementById(id);
const sim = window.UCA_SIM;

/* Dans l'extension, l'app Android ou l'application de bureau, la vraie synchro existe : cette page n'a pas lieu d'être. */
if ((window.AndroidUCA && window.AndroidUCA.requestSync) || (window.chrome && window.chrome.runtime && window.chrome.runtime.id)) {
  location.replace("index.html");
  return;
}

async function refresh() {
  const on = !!sim && (await sim.isActive());
  $("simIntro").classList.toggle("hidden", on);
  $("simOn").classList.toggle("hidden", !on);
  if (!on) {
    const data = await new Promise((ok) => chrome.storage.local.get(["uca_events", "uca_releve_notes", "uca_tasks", "uca_moodle"], ok));
    $("stashWarn").classList.toggle("hidden", !Object.values(data).some((v) => v !== undefined && v !== null));
  }
}
function say(text) { $("status").textContent = text; }
async function busy(btn, text, fn) {
  const all = document.querySelectorAll("button");
  all.forEach((b) => { b.disabled = true; });
  say(text);
  try { await fn(); } catch (e) { say("Impossible de continuer : " + ((e && e.message) || e)); all.forEach((b) => { b.disabled = false; }); return false; }
  all.forEach((b) => { b.disabled = false; });
  return true;
}
function openAgenda() { try { sessionStorage.setItem("uca_app_go", "1"); } catch (e) { /* ignoré */ } location.href = "index.html?go=1"; }

$("createBtn").addEventListener("click", async () => {
  if (await busy($("createBtn"), "Création de la simulation…", () => sim.create())) { say("Simulation prête."); openAgenda(); }
});
$("refreshBtn").addEventListener("click", async () => {
  if (await busy($("refreshBtn"), "Nouvelle simulation…", () => sim.create())) { say("Simulation recréée."); await refresh(); }
});
$("quitBtn").addEventListener("click", async () => {
  if (await busy($("quitBtn"), "Suppression des données fictives…", () => sim.remove())) { say("Simulation supprimée."); await refresh(); }
});
$("openBtn").addEventListener("click", openAgenda);
refresh();
})();
