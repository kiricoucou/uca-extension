/* Fabriqué par tools/site_i18n.py à partir de site-parts.js. Ne pas modifier à la main. */
/* Barre de progression des pages : une piste arrondie dans la barre du haut, découpée en parties cliquables. Chaque élément [data-part="Nom"]
   devient un tronçon ; il se remplit pendant qu'on fait défiler sa partie. Un clic amène directement à la partie.
   Une page qui change de contenu (Installer) appelle UCA_PARTS.refresh(). Aucun appel réseau. */
(function () {
  "use strict";
  var css = ".pb{flex:1 1 0;min-width:0;display:flex;justify-content:center}" +
    ".pb ol{position:relative;list-style:none;margin:0;padding:3px;max-width:100%;display:flex;gap:3px;overflow-x:auto;scrollbar-width:none;border-radius:999px;background:var(--surface);border:1px solid var(--border)}" +
    ".pb ol::-webkit-scrollbar{display:none}.pb li{flex:1 0 auto;min-width:0}" +
    ".pb a{position:relative;display:flex;align-items:center;justify-content:center;min-height:36px;padding:0 13px;border-radius:999px;overflow:hidden;color:var(--text);background:var(--surface-2);font-weight:650;font-size:14px;text-decoration:none;white-space:nowrap}" +
    ".pb a i{position:absolute;inset:0;transform:scaleX(var(--p,0));transform-origin:left;background:color-mix(in srgb,var(--accent) 26%,transparent);border-radius:inherit}" +
    ".nv-bar:has(.pb) .nv-spacer,.nv-bar:has(.pb) .nv-fl,.nv-bar:has(.pb) kbd{display:none}.nv-bar:has(.pb) .nv-find{width:44px;padding:0;justify-content:center}" +
    ".pb a span{position:relative}.pb a[aria-current]{box-shadow:inset 0 0 0 2px var(--accent)}" +
    ".pb a:focus-visible{outline:2px solid var(--accent);outline-offset:-4px}" +
    "[data-part]{scroll-margin-top:80px}" +
    // Écran étroit : la piste passe sur une deuxième ligne de la même barre.
    "@media(max-width:900px){.topbar .wrap,.nv-bar{flex-wrap:wrap;height:auto!important;row-gap:6px}.topbar .wrap{padding-top:8px;padding-bottom:8px}.topbar .brand,.nv-home{margin-right:auto}.pb{order:9;flex:1 0 100%}.pb ol{flex:1}.pb a{min-height:44px;padding:0 14px}[data-part]{scroll-margin-top:132px}}";
  var bar = null, list = null, parts = [], links = [], current = -1, busy = false, wantHash = location.hash;
  function visible(e) { return !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length); }
  function slug(t) { return "partie-" + t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function head() { return document.querySelector(".topbar, .nv-bar"); }
  function offset() { var h = head(); return (h ? h.offsetHeight : 0) + 12; }
  function build() {
    parts = Array.prototype.filter.call(document.querySelectorAll("[data-part]"), visible);
    if (parts.length < 2) { if (bar) bar.hidden = true; return; }
    if (!bar) {
      var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
      bar = document.createElement("nav"); bar.className = "pb"; bar.setAttribute("aria-label", "Partes de la página"); list = document.createElement("ol"); bar.appendChild(list);
      var h = head(), brand = h && h.querySelector(".brand, .nv-home"); if (brand) brand.after(bar); else document.body.prepend(bar);
    }
    bar.hidden = false; list.textContent = ""; current = -1;
    links = parts.map(function (p) {
      if (!p.id) p.id = slug(p.dataset.part);
      var li = document.createElement("li"), a = document.createElement("a"), fill = document.createElement("i"), t = document.createElement("span");
      a.href = "#" + p.id; t.textContent = p.dataset.part; a.append(fill, t); li.appendChild(a); list.appendChild(li);
      a.addEventListener("click", function (e) {
        e.preventDefault();
        var calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        var aim = function () { return p === parts[0] ? 0 : p.getBoundingClientRect().top + window.scrollY - offset(); };
        window.scrollTo({ top: aim(), behavior: calm ? "auto" : "smooth" });
        // Une image chargée en chemin a pu décaler la page : on se recale à l'arrivée, sauf si la personne a repris la main.
        var stop = function () { clearTimeout(late); window.removeEventListener("scrollend", fix); }, late;
        var fix = function () { stop(); if (Math.abs(aim() - window.scrollY) > 8) window.scrollTo({ top: aim(), behavior: "instant" }); };
        ["wheel", "touchstart", "keydown"].forEach(function (n) { window.addEventListener(n, stop, { once: true, passive: true }); });
        window.addEventListener("scrollend", fix); late = setTimeout(fix, 1800);
        history.replaceState(null, "", "#" + p.id);
      });
      return a;
    });
    if (window.UCA_NAV && window.UCA_NAV.fit) window.UCA_NAV.fit();
    paint();
  }
  function paint() {
    busy = false; if (!links.length || !bar || bar.hidden) return;
    var y = window.scrollY + offset() + 1, end = document.documentElement.scrollHeight - window.innerHeight, atEnd = window.scrollY >= end - 2 && end > 0, now = 0;
    parts.forEach(function (p, i) {
      var a = p.getBoundingClientRect().top + window.scrollY, b = i + 1 < parts.length ? parts[i + 1].getBoundingClientRect().top + window.scrollY : end + offset();
      var v = atEnd ? 1 : Math.max(0, Math.min(1, (y - a) / Math.max(1, b - a)));
      links[i].style.setProperty("--p", (i === 0 && window.scrollY < 4 ? 0 : v).toFixed(3)); if (y >= a) now = i;
    });
    if (atEnd) now = parts.length - 1;
    if (now === current) return;
    current = now;
    links.forEach(function (a, i) { if (i === now) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); });
    var l = links[now].parentNode; list.scrollTo({ left: l.offsetLeft - list.offsetLeft - (list.clientWidth - l.offsetWidth) / 2, behavior: "smooth" });
  }
  function ask() { if (!busy) { busy = true; requestAnimationFrame(paint); } }
  function start() {
    build(); window.addEventListener("scroll", ask, { passive: true }); window.addEventListener("resize", ask);
    if ("ResizeObserver" in window) new ResizeObserver(ask).observe(document.body);
    if (wantHash && /^#partie-/.test(wantHash)) { var t = document.getElementById(wantHash.slice(1)); if (t) t.scrollIntoView(); }
  }
  window.UCA_PARTS = { refresh: build };
  // site-nav.js (defer, chargé avant) pose l'en-tête des pages qui n'en ont pas.
  if (document.readyState === "complete") start(); else window.addEventListener("DOMContentLoaded", function () { setTimeout(start, 0); });
})();
