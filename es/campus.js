/* Fabriqué par tools/site_i18n.py à partir de campus/campus.js. Ne pas modifier à la main. */
/* Page Campus : carte (MapLibre GL + tuiles OpenFreeMap, données OpenStreetMap, sans compte ni clé) et liste des lieux.
   L'image carte-*.webp, enregistrée sur ce site, est visible tout de suite ; la carte interactive la remplace dès qu'elle est prête.
   Sans réseau ou sans WebGL, l'image et la liste restent. */
(function () {
  "use strict";
  // Positions relevées dans OpenStreetMap (recherche de chaque lieu par son nom, décembre 2026).
  var KINDS = { iut: ["IUT y escuelas", "#0b7bc4"], fac: ["Facultades", "#7c3aed"], bu: ["Bibliotecas", "#b45309"], resto: ["Comedores", "#15803d"] };
  var PLACES = [
    ["IUT Clermont Auvergne", "Campus des Cézeaux · Aubière", "iut", 45.76199, 3.10876],
    ["ISIMA", "Escuela de ingenieros · Campus des Cézeaux", "iut", 45.75924, 3.11102],
    ["SIGMA Clermont", "Escuela de ingenieros · Campus des Cézeaux", "iut", 45.75782, 3.11285],
    ["INSPÉ Clermont-Auvergne", "Chamalières", "iut", 45.77102, 3.07299],
    ["Biblioteca de Ciencias de Cézeaux", "Campus des Cézeaux · Aubière", "bu", 45.76022, 3.11396],
    ["Biblioteca Lafayette (Letras y Humanidades)", "Rue Bardoux · Clermont-Ferrand", "bu", 45.77396, 3.088],
    ["Comedor universitario de Cézeaux", "Campus des Cézeaux · Aubière", "resto", 45.7584, 3.1138],
    ["Facultad de Derecho", "Cours Raymond Poincaré · Clermont-Ferrand", "fac", 45.77064, 3.08958],
    ["Medicina y Farmacia", "Clermont-Ferrand", "fac", 45.75899, 3.08926],
    ["Odontología", "Rue de Braga · Clermont-Ferrand (Saint-Jean)", "fac", 45.78651, 3.11201]
  ].map(function (p) { return { name: p[0], sub: p[1], kind: p[2], lat: p[3], lon: p[4] }; });
  var $ = function (id) { return document.getElementById(id); }, box = $("carte"), listEl = $("lieux"), still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var map = null, markers = [], kind = "all", popup = null;
  var el = function (t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
  function dark() { var t = document.documentElement.getAttribute("data-theme"); return t ? t === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches; }
  function go(p) {
    var a = el("div", "cp-go");
    [["Google Maps", "https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=" + p.lat + "," + p.lon], ["Waze", "https://waze.com/ul?navigate=yes&ll=" + p.lat + "," + p.lon],
      ["OpenStreetMap", "https://www.openstreetmap.org/?mlat=" + p.lat + "&mlon=" + p.lon + "#map=18/" + p.lat + "/" + p.lon]].forEach(function (x) {
      var l = el("a", "", x[0]); l.href = x[1]; l.target = "_blank"; l.rel = "noopener"; l.setAttribute("aria-label", "Itinerario a " + p.name + " con " + x[0]); a.appendChild(l);
    });
    return a;
  }
  function select(p, fromMap) {
    listEl.querySelectorAll("li").forEach(function (li) { var on = li._p === p; li.classList.toggle("on", on); li.querySelector("button").setAttribute("aria-expanded", String(on)); });
    if (!map) return;
    if (popup) popup.remove();
    var c = el("div", "cp-pop"); c.append(el("b", "", p.name), el("span", "", p.sub), go(p));
    popup = new maplibregl.Popup({ offset: 24, maxWidth: "300px" }).setLngLat([p.lon, p.lat]).setDOMContent(c).addTo(map);
    map[still ? "jumpTo" : "flyTo"]({ center: [p.lon, p.lat], zoom: 16.4, pitch: 50, bearing: -18, duration: 1400 });
    if (!fromMap && window.innerWidth < 860) box.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  }
  function shown(p) { return kind === "all" || p.kind === kind; }
  function draw() {
    listEl.textContent = "";
    PLACES.filter(shown).forEach(function (p) {
      var li = el("li"), b = el("button"), t = el("span", "cp-t"); li._p = p; b.type = "button"; b.setAttribute("aria-expanded", "false");
      var dot = el("i", "cp-dot"); dot.style.background = KINDS[p.kind][1]; t.append(el("b", "", p.name), el("small", "", p.sub)); b.append(dot, t);
      b.addEventListener("click", function () { select(p); }); li.append(b, go(p)); listEl.appendChild(li);
    });
    markers.forEach(function (m) { m.getElement().style.display = shown(m._p) ? "" : "none"; });
  }
  function all() { return PLACES.filter(shown).reduce(function (b, p) { return b.extend([p.lon, p.lat]); }, new maplibregl.LngLatBounds()); }
  function overview() { if (popup) popup.remove(); map.fitBounds(all(), { padding: { top: 70, bottom: 50, left: 50, right: 50 }, maxZoom: 15.5, pitch: 0, bearing: 0, duration: still ? 0 : 1100 }); }
  var filters = $("filtres");
  [["all", "Todo"]].concat(Object.keys(KINDS).map(function (k) { return [k, KINDS[k][0]]; })).forEach(function (f) {
    var b = el("button", "seg", f[1]); b.type = "button"; b.setAttribute("aria-pressed", String(f[0] === "all"));
    b.addEventListener("click", function () { kind = f[0]; filters.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); draw(); if (map) overview(); });
    filters.appendChild(b);
  });
  draw();

  function style() { return "https://tiles.openfreemap.org/styles/" + (dark() ? "fiord" : "liberty"); }
  function start() {
    if (map || !window.maplibregl) return;
    try {
      map = new maplibregl.Map({ container: "carteVive", style: style(), bounds: all(), fitBoundsOptions: { padding: 56 }, cooperativeGestures: true, attributionControl: { compact: true },
        locale: { "CooperativeGesturesHandler.WindowsHelpText": "Ctrl + rueda para ampliar", "CooperativeGesturesHandler.MacHelpText": "⌘ + rueda para ampliar", "CooperativeGesturesHandler.MobileHelpText": "Dos dedos para mover el mapa",
          "NavigationControl.ZoomIn": "Acercar", "NavigationControl.ZoomOut": "Alejar", "NavigationControl.ResetBearing": "Volver a poner el norte arriba", "Popup.Close": "Cerrar", "Map.Title": "Mapa de los campus", "FullscreenControl.Enter": "Pantalla completa", "FullscreenControl.Exit": "Salir de pantalla completa" } });
    } catch (e) { map = null; $("carteMsg").textContent = "El mapa interactivo no está disponible en este navegador: aquí tienes la imagen y la lista de lugares."; return; }
    map.addControl(new maplibregl.NavigationControl(), "top-right"); map.addControl(new maplibregl.FullscreenControl(), "top-right");
    map.once("load", function () {
      box.classList.add("vive");
      PLACES.forEach(function (p) {
        var b = el("button", "cp-pin"); b.type = "button"; b.style.setProperty("--c", KINDS[p.kind][1]); b.setAttribute("aria-label", p.name); b.appendChild(el("span", "", p.name));
        b.addEventListener("click", function (e) { e.stopPropagation(); select(p, true); });
        var hold = el("div"); hold.appendChild(b);   // la carte positionne l'enveloppe, la punaise garde son propre style
        var m = new maplibregl.Marker({ element: hold, anchor: "bottom", offset: [0, -5] }).setLngLat([p.lon, p.lat]).addTo(map); m._p = p; markers.push(m);
        // La liste à côté donne les mêmes lieux au clavier et aux lecteurs d'écran : les punaises n'y sont pas répétées.
        ["role", "tabindex", "aria-label"].forEach(function (n) { hold.removeAttribute(n); }); hold.setAttribute("aria-hidden", "true"); b.tabIndex = -1;
      });
      draw();
    });
    map.on("error", function () { if (!box.classList.contains("vive")) $("carteMsg").textContent = "Mapa interactivo no disponible por ahora: aquí tienes la imagen y la lista de lugares."; });
    new MutationObserver(function () { map.setStyle(style()); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () { map.setStyle(style()); });
    window.UCA_CARTE = map;
  }
  $("toutVoir").addEventListener("click", function () { if (map) overview(); });
  // La bibliothèque (1 Mo) n'est chargée que lorsque la carte approche de l'écran.
  function load() { var s = document.createElement("script"); s.src = "../campus/maplibre-gl.js"; s.onload = start; s.onerror = function () { $("carteMsg").textContent = "Mapa interactivo no disponible: aquí tienes la imagen y la lista de lugares."; }; document.head.appendChild(s); }
  if ("IntersectionObserver" in window) { var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); load(); } }, { rootMargin: "400px" }); io.observe(box); } else load();

  // Bus et tram : la page Transports elle-même, dans un cadre de même origine qui prend la hauteur de son contenu.
  var f = $("bus");
  if (f) f.addEventListener("load", function () {
    try {
      var d = f.contentDocument, st = d.createElement("style"); st.textContent = "body{background:transparent!important}.trans-header,.nv-bar,.pb,.nv-foot{display:none!important}.app-container{padding:0!important;max-width:none!important}"; d.head.appendChild(st);
      var fit = function () { f.style.height = Math.max(320, d.body.scrollHeight + 8) + "px"; }; fit(); new ResizeObserver(fit).observe(d.body);
      var theme = function () { var t = document.documentElement.getAttribute("data-theme"); if (t) d.documentElement.setAttribute("data-theme", t); else d.documentElement.removeAttribute("data-theme"); }; theme();
      new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    } catch (e) { f.style.height = "900px"; }
  });
})();
