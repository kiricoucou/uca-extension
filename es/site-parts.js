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
    ".pb a i{position:absolute;left:0;right:0;bottom:0;height:3px;transform:scaleX(var(--p,0));transform-origin:left;background:var(--accent);border-radius:99px}" +
    ".nv-bar:has(.pb) .nv-spacer,.nv-bar:has(.pb) .nv-fl,.nv-bar:has(.pb) kbd{display:none}.nv-bar:has(.pb) .nv-find{width:44px;padding:0;justify-content:center}" +
    ".pb a span{position:relative}.pb a[aria-current]{background:var(--accent-tint);color:var(--accent)}" +
    ".pb a:focus-visible{outline:2px solid var(--accent);outline-offset:-4px}" +
    "[data-part]{scroll-margin-top:80px}" +
    // Écran étroit : la piste passe sous la barre,
    // accrochée sous elle : elle se replie quand on descend et revient dès qu'on remonte, sans décaler la page.
    "@media(max-width:900px){.topbar,.nv-bar{background:color-mix(in srgb,var(--bg) 96%,transparent)}.topbar .wrap,.nv-bar{height:auto!important;padding-top:6px;padding-bottom:6px}.has-pb .topbar,.has-pb .nv-bar{margin-bottom:50px}" +
    ".has-pb .topbar::after,.has-pb .nv-bar::after{content:\"\";position:absolute;left:0;right:0;bottom:-1px;height:2px;background:var(--accent);transform:scaleX(var(--page,0));transform-origin:left}" +
    ".pb{position:absolute;left:0;right:0;top:calc(100% + 1px);padding:3px 10px;background:var(--bg);border-bottom:1px solid var(--border);clip-path:inset(0 0 0 0);transition:clip-path .2s ease,visibility .2s}.pb-off .pb:not(:focus-within){clip-path:inset(0 0 100% 0);pointer-events:none}" +
    ".pb ol{flex:1;padding:0;border:0;gap:4px;border-radius:12px;background:none}.pb a{min-height:44px;padding:0 14px;background:none}.pb a i{display:none}.pb a[aria-current]{background:none;color:var(--on-accent)}.pb a[aria-current]::before{content:\"\";position:absolute;inset:4px 0;border-radius:99px;background:var(--accent)}" +
    ".pb.more-r ol{-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 44px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 44px),transparent)}.pb.more-l ol{-webkit-mask-image:linear-gradient(270deg,#000 calc(100% - 44px),transparent);mask-image:linear-gradient(270deg,#000 calc(100% - 44px),transparent)}.pb.more-l.more-r ol{-webkit-mask-image:linear-gradient(90deg,transparent,#000 44px,#000 calc(100% - 44px),transparent);mask-image:linear-gradient(90deg,transparent,#000 44px,#000 calc(100% - 44px),transparent)}[data-part]{scroll-margin-top:120px}}" +
    "@media(prefers-reduced-motion:reduce){.pb{transition:none}}";
  var bar = null, list = null, parts = [], links = [], current = -1, busy = false, wantHash = location.hash, lastY = 0, hold = 0, page = document.documentElement;
  function visible(e) { return !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length); }
  function slug(t) { return "partie-" + t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function head() { return document.querySelector(".topbar, .nv-bar"); }
  function offset() { var h = head(); return (h ? h.offsetHeight : 0) + (bar && !bar.hidden && getComputedStyle(bar).position === "absolute" ? bar.offsetHeight : 0) + 12; }
  function build() {
    parts = Array.prototype.filter.call(document.querySelectorAll("[data-part]"), visible);
    page.classList.toggle("has-pb", parts.length > 1); page.classList.remove("pb-off");
    if (parts.length < 2) { if (bar) bar.hidden = true; return; }
    if (!bar) {
      var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
      bar = document.createElement("nav"); bar.className = "pb"; bar.setAttribute("aria-label", "Partes de la página"); list = document.createElement("ol"); bar.appendChild(list); list.addEventListener("scroll", edges, { passive: true }); window.addEventListener("resize", edges);
      var h = head(), brand = h && h.querySelector(".brand, .nv-home"); if (brand) brand.after(bar); else document.body.prepend(bar);
    }
    bar.hidden = false; list.textContent = ""; current = -1;
    links = parts.map(function (p) {
      if (!p.id) p.id = slug(p.dataset.part);
      var li = document.createElement("li"), a = document.createElement("a"), fill = document.createElement("i"), t = document.createElement("span");
      a.href = "#" + p.id; t.textContent = p.dataset.part; a.append(fill, t); li.appendChild(a); list.appendChild(li);
      a.addEventListener("click", function (e) {
        e.preventDefault(); hold = Date.now() + 2400; page.classList.remove("pb-off");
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
    paint(); edges();
  }
  function paint() {
    busy = false; if (!links.length || !bar || bar.hidden) return;
    var y = window.scrollY + offset() + 1, end = document.documentElement.scrollHeight - window.innerHeight, atEnd = window.scrollY >= end - 2 && end > 0, now = 0;
    if (head()) head().style.setProperty("--page", end > 0 ? Math.max(0, Math.min(1, window.scrollY / end)).toFixed(3) : 0);
    // On descend : la piste laisse la place au texte ; on remonte, ou on revient en haut : elle réapparaît.
    var d = window.scrollY - lastY;
    if (window.scrollY < 140 || Date.now() < hold) { page.classList.remove("pb-off"); lastY = window.scrollY; }
    else if (Math.abs(d) > 10) { page.classList.toggle("pb-off", d > 0); lastY = window.scrollY; }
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
  // Fondu sur le bord où il reste des parties à faire défiler.
  function edges() { if (!bar) return; var x = list.scrollLeft, max = list.scrollWidth - list.clientWidth; bar.classList.toggle("more-l", x > 4); bar.classList.toggle("more-r", x < max - 4); }
  function ask() { if (!busy) { busy = true; requestAnimationFrame(paint); } }
  function start() {
    build(); window.addEventListener("scroll", ask, { passive: true }); window.addEventListener("resize", ask);
    if ("ResizeObserver" in window) new ResizeObserver(ask).observe(document.body);
    if (wantHash && /^#partie-/.test(wantHash)) { var t = document.getElementById(wantHash.slice(1)); if (t) t.scrollIntoView(); }
  }
  window.UCA_PARTS = { refresh: build, offset: offset };
  // site-nav.js (defer, chargé avant) pose l'en-tête des pages qui n'en ont pas.
  if (document.readyState === "complete") start(); else window.addEventListener("DOMContentLoaded", function () { setTimeout(start, 0); });
})();
