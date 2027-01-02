/* Fabriqué par tools/site_i18n.py à partir de site-fx.js. Ne pas modifier à la main. */
/* Effets des pages publiques : apparition au défilement et ombre de la barre du haut. Aucun appel réseau. */
(function () {
  "use strict";
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var bar = document.querySelector(".topbar");
  if (bar) {
    var onScroll = function () { bar.classList.toggle("scrolled", window.scrollY > 8); };
    onScroll(); window.addEventListener("scroll", onScroll, { passive: true });
  }
  // (Le menu hamburger de téléphone est celui de site-nav.js : un seul bouton dans la barre du haut.)
  // « Installer » s'adapte à l'appareil ; sur téléphone, l'accueil montre d'abord le bon appareil et un bouton fixe en bas.
  var ua = navigator.userAgent || "", os = /Android/i.test(ua) ? "android" : /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "" : /Windows/i.test(ua) ? "windows" : /Mac/i.test(ua) ? "mac" : /Linux|X11/i.test(ua) ? "linux" : "";
  var label = { android: "Встановити на Android", windows: "Встановити на Windows", mac: "Встановити на Mac", linux: "Встановити на Linux" }[os], tel = matchMedia("(max-width:760px)").matches;
  function adapt(a) { if (!os) return; a.href = a.getAttribute("href").split("#")[0] + "#" + os; var t = a.querySelector("span"); if (t) t.textContent = label; }
  document.querySelectorAll("a[data-installer]").forEach(adapt);
  var oss = document.querySelector(".oss"), mine = oss && os && oss.querySelector('[data-os="' + os + '"]');
  if (mine && tel) {
    oss.prepend(mine); oss.classList.add("few");
    var more = document.createElement("button"); more.type = "button"; more.className = "btn"; more.textContent = "Показати інші пристрої"; oss.after(more);
    var all = function () { oss.classList.remove("few"); more.remove(); };
    more.addEventListener("click", function () { all(); var n = oss.children[1]; n.tabIndex = -1; n.focus({ preventScroll: true }); });
    var aimed = function () { var t = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t && oss.contains(t) && !mine.contains(t)) { all(); t.scrollIntoView(); } };
    aimed(); window.addEventListener("hashchange", aimed);
  }
  var hero = document.querySelector(".hero");
  if (hero && tel && "IntersectionObserver" in window) {
    var dock = document.createElement("div"); dock.className = "dock"; dock.inert = true;
    var go = document.createElement("a"); go.className = "btn primary"; go.href = "installer.html"; var gt = document.createElement("span"); gt.textContent = "Встановити"; go.appendChild(gt); adapt(go); dock.appendChild(go); document.body.appendChild(dock);
    var seen = new Set([hero]), io2 = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) seen.add(e.target); else seen.delete(e.target); }); dock.classList.toggle("on", !seen.size); dock.inert = !!seen.size; });
    [hero, document.getElementById("demo"), document.getElementById("installer"), document.querySelector("footer.site")].forEach(function (e) { if (e) io2.observe(e); });
  }
  // Nouveautés : n'afficher que l'application, l'extension ou le site.
  var filt = document.querySelector(".news-f");
  if (filt) filt.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    filt.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    document.querySelectorAll(".news-item").forEach(function (n) { n.hidden = !!b.dataset.k && !n.querySelector(".chip-" + b.dataset.k); });
    if (window.UCA_PARTS) window.UCA_PARTS.refresh();
  });
  // Téléphone : pas d'apparition progressive, un défilement rapide montrerait des blocs vides.
  if (reduce || tel || !("IntersectionObserver" in window)) return;
  var items = document.querySelectorAll("section.block, .card, .fg, .hero .wrap > *");
  document.documentElement.classList.add("fx");
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
  }, { threshold: .08 });
  items.forEach(function (el, k) { el.classList.add("reveal-up"); el.style.transitionDelay = Math.min(k % 4, 3) * 60 + "ms"; io.observe(el); });
})();
