/* Guide d'utilisation de l'application de bureau : recherche dans les rubriques, ouverture des détails correspondants. */
(function () {
"use strict";
const $ = (id) => document.getElementById(id);
const sections = Array.from(document.querySelectorAll("main.guide section.card"));
const index = sections.map((s) => ({ el: s, text: s.textContent.toLowerCase() }));
const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const foldedIndex = index.map((i) => ({ el: i.el, text: norm(i.text) }));

function filter() {
  const q = norm($("q").value.trim());
  let shown = 0;
  foldedIndex.forEach(({ el, text }) => {
    const ok = !q || q.split(/\s+/).every((w) => text.includes(w));
    el.hidden = !ok;
    if (ok) shown++;
    // Les rubriques dépliables qui contiennent le mot s'ouvrent ; les autres se referment.
    el.querySelectorAll("details").forEach((d) => { d.open = !!q && norm(d.textContent).includes(q.split(/\s+/)[0]); });
  });
  $("noRes").classList.toggle("on", !!q && shown === 0);
  document.querySelectorAll("#toc a").forEach((a) => {
    const t = document.querySelector(a.getAttribute("href"));
    a.parentElement.hidden = !!t && t.hidden;
  });
}

$("q").addEventListener("input", filter);
// Un lien du sommaire ouvre la rubrique visée si elle contient des détails.
document.querySelectorAll("#toc a").forEach((a) => a.addEventListener("click", () => { $("q").value = ""; filter(); }));
// F1 ouvre déjà ce guide depuis la coque ; ici, Échap vide la recherche.
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("q").value) { $("q").value = ""; filter(); } });
// Retour : revient d'où l'on vient si possible (la coque garde l'onglet), sinon au Compte.
$("backLink").addEventListener("click", (e) => { if (history.length > 1 && document.referrer) { e.preventDefault(); history.back(); } });
// Rubrique visée par l'adresse (#notes, #depannage…) : ouverte directement.
if (location.hash) { const t = document.querySelector(location.hash); if (t) t.scrollIntoView(); }
})();
