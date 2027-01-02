/* Fabriqué par tools/site_i18n.py à partir de site-nav.js. Ne pas modifier à la main. */
/* Menu hamburger commun (site, pages publiques et application) : une icône SVG colorée et différente par entrée,
   bascule Clair / Sombre / Auto (soleil, lune), bouton « Accueil » sur les pages sans barre d'en-tête.
   Chemins relatifs à ce script (racine du site). Styles injectés ici : fonctionne aussi dans les pages à palette propre. */
(function () {
  "use strict";
  var s = document.currentScript, base = new URL('.', s.src).href, LANG = (/\/(en|es|uk)\/$/.exec(base) || [])[1] || 'fr', root = LANG === 'fr' ? base : new URL('..', base).href;   // base : pages dans cette langue ; root : images et fichiers communs
  var KEY = 'uca-site-theme';

  /* ---------- écran de chargement : seulement si la page met plus de 2 s à se charger complètement ---------- */
  (function () {
    try {
      if (document.readyState === 'complete' || document.getElementById('ucaLoading')) return;
      var wait = Math.max(0, 2000 - (window.performance && performance.now ? performance.now() : 0)), box = null, bar = null, pct = 0, timer = 0, done = false;
      function show() {
        if (done || document.readyState === 'complete') return;
        var st = document.createElement('style');
        st.textContent = '#ucaLoading{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:var(--bg,#fff);color:var(--text,#111);font:600 17px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;opacity:1;transition:opacity .3s}' +
          '#ucaLoading.off{opacity:0;pointer-events:none}#ucaLoading .in{display:grid;gap:14px;justify-items:center;text-align:center;padding:24px;width:min(86vw,360px)}' +
          '#ucaLoading .lg{width:72px;height:72px;border-radius:18px;box-shadow:0 2px 8px rgba(0,0,0,.18)}#ucaLoading .sp{width:100%;height:8px;border-radius:99px;background:rgba(127,127,127,.25);overflow:hidden}' +
          '#ucaLoading .sp i{display:block;height:100%;width:8%;border-radius:99px;background:var(--accent,#0b6fa8);transition:width .4s}#ucaLoading small{font-weight:500;opacity:.7;font-size:14px}' +
          '@media (prefers-reduced-motion:reduce){#ucaLoading,#ucaLoading .sp i{transition:none}}';
        document.head.appendChild(st);
        box = document.createElement('div'); box.id = 'ucaLoading'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite');
        box.innerHTML = '<div class="in"><img class="lg" alt="" src="' + root + 'app/icons/icon-192.png' + '"><div>Cargando el sitio…</div><div class="sp"><i></i></div><small>Unos segundos más</small></div>';
        document.body.appendChild(box); bar = box.querySelector('i');
        timer = setInterval(function () { pct += (92 - pct) * 0.12; bar.style.width = pct.toFixed(0) + '%'; }, 300);
      }
      function hide() {
        done = true; clearInterval(timer);
        if (!box) return;
        bar.style.width = '100%'; box.classList.add('off');
        setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 400);
      }
      setTimeout(show, wait);
      window.addEventListener('load', hide);
    } catch (e) { /* l'écran de chargement est un confort : jamais bloquant */ }
  })();

  /* ---------- icônes : [couleur, forme teintée (fermée), traits] ---------- */
  var I = {
    home:    ['#0b7bc4', 'M4 11l8-7 8 7v9H4z', 'M3 12l9-8 9 8M9 20v-6h6v6'],
    agenda:  ['#16a34a', 'M4 6h16v14H4z', 'M4 10h16M8 3v4M16 3v4M8 14h2M12 14h2M8 17h2'],
    news:    ['#f59e0b', 'M12 3l2.4 5.6 6 .6-4.5 4 1.4 6-5.3-3.2L6.7 19.2l1.4-6-4.5-4 6-.6z', 'M12 3l2.4 5.6 6 .6-4.5 4 1.4 6-5.3-3.2L6.7 19.2l1.4-6-4.5-4 6-.6z'],
    help:    ['#8b5cf6', 'M3 12a9 9 0 1018 0 9 9 0 10-18 0', 'M9.6 9.5a2.5 2.5 0 114 2c-.9.6-1.6 1-1.6 2.2M12 17h.01'],
    bus:     ['#f97316', 'M5 4h14a1 1 0 011 1v11H4V5a1 1 0 011-1z', 'M4 11h16M7 20v-2M17 20v-2M7.5 15h.01M16.5 15h.01M4 16h16'],
    pin:     ['#ef4444', 'M12 21s7-6.5 7-12a7 7 0 10-14 0c0 5.5 7 12 7 12z', 'M12 21s7-6.5 7-12a7 7 0 10-14 0c0 5.5 7 12 7 12zM12 9m-2.5 0a2.5 2.5 0 105 0 2.5 2.5 0 10-5 0'],
    puzzle:  ['#0d9488', 'M5 8h4a2 2 0 114 0h4v4a2 2 0 110 4v4H5z', 'M5 8h4a2 2 0 114 0h4v4a2 2 0 110 4v4H5z'],
    install: ['#4f46e5', 'M4 15v5h16v-5', 'M12 3v12M7 10l5 5 5-5M4 15v5h16v-5'],
    phone:   ['#22c55e', 'M7 2h10a1 1 0 011 1v18a1 1 0 01-1 1H7a1 1 0 01-1-1V3a1 1 0 011-1z', 'M7 2h10a1 1 0 011 1v18a1 1 0 01-1 1H7a1 1 0 01-1-1V3a1 1 0 011-1zM11 19h2'],
    update:  ['#06b6d4', 'M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3', 'M18 3v4h-4M6 21v-4h4M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3'],
    heart:   ['#ec4899', 'M12 20s-8-5-8-11a4.5 4.5 0 018-2.7A4.5 4.5 0 0120 9c0 6-8 11-8 11z', 'M12 20s-8-5-8-11a4.5 4.5 0 018-2.7A4.5 4.5 0 0120 9c0 6-8 11-8 11z'],
    thanks:  ['#84cc16', 'M4 9h16v4H4zM5 13h14v7H5z', 'M4 9h16v4H4zM5 13h14v7H5zM12 9v11M12 9c-2-4-5-4-5-2s3 2 5 2c2 0 5 0 5-2s-3-2-5 2'],
    shield:  ['#475569', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4'],
    globe:   ['#0ea5e9', 'M3 12a9 9 0 1018 0 9 9 0 10-18 0', 'M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18'],
    play:    ['#d946ef', 'M5 4l15 8-15 8z', 'M5 4l15 8-15 8z'],
    compare: ['#14b8a6', 'M4 5h7v14H4zM13 9h7v10h-7z', 'M4 5h7v14H4zM13 9h7v10h-7z'],
    faq:     ['#a855f7', 'M4 5h16v11H9l-5 4z', 'M4 5h16v11H9l-5 4zM9.5 9.5a2.5 2.5 0 114 1.8c-.8.5-1.5.8-1.5 1.7M12 14.6h.01'],
    user:    ['#3b82f6', 'M8 8a4 4 0 108 0 4 4 0 10-8 0', 'M8 8a4 4 0 108 0 4 4 0 10-8 0M4 21a8 8 0 0116 0'],
    sun:     ['#f59e0b', 'M8 12a4 4 0 108 0 4 4 0 10-8 0', 'M8 12a4 4 0 108 0 4 4 0 10-8 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5'],
    moon:    ['#6366f1', 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z', 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z'],
    auto:    ['#64748b', 'M3 5h18v11H3z', 'M3 5h18v11H3zM8 20h8M12 16v4'],
    guide:   ['#7c3aed', 'M3 6l9-3 9 3v13l-9 3-9-3z', 'M3 6l9-3 9 3v13l-9 3-9-3zM12 3v19M3 6l9 3 9-3'],
    burger:  ['currentColor', '', 'M4 6h16M4 12h16M4 18h16'],
    back:    ['#0b7bc4', '', 'M15 5l-7 7 7 7']
  };
  function svg(k) {
    var a = I[k] || I.home, tint = a[1] ? '<path d="' + a[1] + '" style="fill:' + a[0] + ';fill-opacity:.16;stroke:none"/>' : '';
    /* styles en ligne : une feuille de style de page (svg{stroke:currentColor}, ex. l'application) ne peut pas les écraser */
    return '<svg class="nv-i" viewBox="0 0 24 24" width="22" height="22" style="fill:none;stroke:' + a[0] + ';stroke-width:2;stroke-linecap:round;stroke-linejoin:round" aria-hidden="true">' + tint + '<path d="' + a[2] + '" style="fill:none;stroke:' + a[0] + '"/></svg>';
  }

  /* ---------- toutes les pages : [titre, lien, icône, description courte, mots-clés pour la recherche] ---------- */
  var L = [
    ['El sitio', [
      ['Inicio', '', 'home', 'My UCA en un minuto: qué hace.', 'inicio presentacion sitio demo'],
      ['Instalar', 'installer.html', 'install', 'Ordenador o Android, en imágenes.', 'instalar descargar app aplicacion extension zip chrome edge apk android iphone ios windows linux mac instalador bat exe msi tutorial imagenes paso a paso qr'],
      ['Actualizar', 'mise-a-jour.html', 'update', 'Mira tu versión y actualiza.', 'actualizar actualizacion piloto automatico estado version detectar recargar bat sh command'],
      ['Ayuda', 'aide.html', 'help', 'Preguntas frecuentes y primeros pasos.', 'faq problema pregunta soporte conexion ayuda'],
      ['Notas de Moodle', 'synchro-moodle.html', 'guide', 'Añade tus notas de Moodle a tu boletín.', 'moodle sincronizacion notas validar rechazar papelera coeficiente asignatura'],
      ['Campus', 'campus.html', 'pin', 'Mapa de lugares, autobús y tranvía.', 'mapa plano aula edificio campus bus autobus tranvia t2c horarios transportes biblioteca comedor crous'],
      ['Demo', 'index.html#demo', 'play', 'Prueba la agenda con datos inventados.', 'demo probar horario clases planning calendario agenda']
    ]],
    ['El proyecto', [
      ['Novedades', 'nouveautes.html', 'news', 'Lo que cambia en cada versión.', 'version changelog novedades historial'],
      ['Privacidad', 'confidentialite.html', 'shield', 'Adónde van tus datos.', 'privacidad datos rgpd seguridad'],
      ['Apoyar', 'don.html', 'heart', 'Una donación, si la app te sirve.', 'donar donacion paypal crypto apoyar']
    ]]
  ];
  // Agenda dans le navigateur : ouvert seulement sur iPhone et iPad (core/env.js) ; ailleurs, l'adresse mène à la page Installer.
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) L[0][1].splice(1, 0, ['Mi agenda', 'app/shell.html#home', 'agenda', 'Tu horario en este iPhone.', 'horario clases planning odin calendario web agenda en linea']);
  var TOP = { 'index.html#demo': 'play', '': 'home', 'index.html': 'home', 'installer.html': 'install', 'aide.html': 'help', 'campus.html': 'pin', 'mise-a-jour.html': 'update', 'nouveautes.html': 'news', 'app/': 'agenda', 'app/index.html': 'agenda', '#demo': 'play', '#compare': 'compare', '#faq': 'faq', 'aide.html#partage': 'help' };
  I.search = ['currentColor', '', 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM20 20l-4.6-4.6'];

  /* ---------- langues : chaque page existe déjà traduite dans en/, es/ et uk/ (tools/site_i18n.py) ---------- */
  var LANGS = [['fr', 'Fran\u00e7ais'], ['en', 'English'], ['es', 'Espa\u00f1ol'], ['uk', '\u0423\u043a\u0440\u0430\u0457\u043d\u0441\u044c\u043a\u0430']], LKEY = 'uca-site-lang';
  var TRAD = /^(index|installer|mise-a-jour|campus|aide|synchro-moodle|confidentialite|don|merci|nouveautes)\.html$/;
  function langUrl(l) {
    var p = location.href.split(/[?#]/)[0], name = p.indexOf(base) === 0 ? p.slice(base.length) : '';
    if (name === 'index.html' || !TRAD.test(name)) name = '';
    return root + (l === 'fr' ? '' : l + '/') + name + location.search + location.hash;
  }
  function saveLang(l) { try { localStorage.setItem(LKEY, l); } catch (e) {} }
  // Langue déjà choisie : un lien venu d'ailleurs (extension, message) s'ouvre dans cette langue. Jamais pendant la navigation dans le site.
  (function () {
    var want = null, name = location.href.split(/[?#]/)[0].slice(base.length);
    try { want = localStorage.getItem(LKEY); } catch (e) {}
    if (/[?&]auto=1/.test(location.search) || !want || want === LANG || !LANGS.some(function (l) { return l[0] === want; }) || (name && !TRAD.test(name)) || location.href.indexOf(base) !== 0) return;
    if (document.referrer.indexOf(root) === 0 || (window.performance && performance.getEntriesByType && (performance.getEntriesByType('navigation')[0] || {}).type === 'back_forward')) return;
    location.replace(langUrl(want));
  })();
  // Drapeaux dessinés (Windows n'affiche pas les drapeaux en émoji).
  var FLAG = {
    fr: '<path fill="#fff" d="M0 0h24v16H0z"/><path fill="#0b3fa8" d="M0 0h8v16H0z"/><path fill="#e1000f" d="M16 0h8v16h-8z"/>',
    en: '<path fill="#012169" d="M0 0h24v16H0z"/><path stroke="#fff" stroke-width="3.2" d="M0 0l24 16M24 0L0 16"/><path stroke="#c8102e" stroke-width="1.4" d="M0 0l24 16M24 0L0 16"/><path stroke="#fff" stroke-width="5.2" d="M12 0v16M0 8h24"/><path stroke="#c8102e" stroke-width="3" d="M12 0v16M0 8h24"/>',
    es: '<path fill="#aa151b" d="M0 0h24v16H0z"/><path fill="#f1bf00" d="M0 4h24v8H0z"/>',
    uk: '<path fill="#0057b7" d="M0 0h24v8H0z"/><path fill="#ffd700" d="M0 8h24v8H0z"/>'
  };
  function flag(l) { return '<svg class="nv-flag" viewBox="0 0 24 16" width="24" height="16" aria-hidden="true">' + FLAG[l] + '</svg>'; }
  function langLinks() { return LANGS.map(function (l) { return '<a href="' + langUrl(l[0]) + '" hreflang="' + l[0] + '" lang="' + l[0] + '" data-lang="' + l[0] + '"' + (l[0] === LANG ? ' aria-current="true"' : '') + '>' + flag(l[0]) + l[1] + '</a>'; }).join(''); }
  function langBtn() {
    var w = document.createElement('div'); w.className = 'nv-lang';
    w.innerHTML = '<button type="button" aria-expanded="false" aria-label="Idioma del sitio" title="Idioma del sitio">' + flag(LANG) + '<b>' + (LANG === 'uk' ? 'UA' : LANG.toUpperCase()) + '</b></button><div class="nv-lpop" hidden></div>';
    var b = w.firstChild, pop = w.lastChild;
    function set(o) { pop.hidden = !o; b.setAttribute('aria-expanded', String(o)); if (o) { pop.innerHTML = langLinks(); } }
    b.addEventListener('click', function () { set(pop.hidden); });
    document.addEventListener('click', function (e) { if (!w.contains(e.target)) set(false); });
    w.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !pop.hidden) { set(false); b.focus(); } });
    return w;
  }
  document.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[data-lang]'); if (a) { saveLang(a.dataset.lang); a.href = langUrl(a.dataset.lang); } });

  /* ---------- thème ---------- */
  function getTheme() { try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; } }
  function setTheme(t) {
    try { if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch (e) {}
    applyTheme(t);
    document.querySelectorAll('.nv-theme button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.t === t)); });
  }
  function applyTheme(t) { if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme'); }
  applyTheme(getTheme());

  /* ---------- styles ---------- */
  var css = '' +
    '.nv-bar{position:sticky;top:0;z-index:900;display:flex;align-items:center;gap:10px;padding:8px 16px;background:color-mix(in srgb,var(--bg,#fff) 90%,transparent);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-bottom:1px solid var(--border,#e4e4e7);font-family:var(--font,system-ui,sans-serif)}' +
    '.nv-bar .nv-spacer{flex:1}' +
    '.nv-home,.nv-burger{display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:0 14px;border-radius:12px;border:1px solid var(--border,#e4e4e7);background:var(--surface,#fff);color:var(--text,#09090b);font:600 14.5px/1 var(--font,system-ui,sans-serif);text-decoration:none;cursor:pointer}' +
    '.nv-home:hover,.nv-burger:hover{border-color:var(--accent-2,#3d9be9)}' +
    '.nv-burger{width:44px;padding:0;justify-content:center}.nv-burger svg{width:22px;height:22px}' +
    '.topbar .nv-burger{margin-left:6px;flex-shrink:0}' +
    '.topbar .nav a .nv-i{width:18px;height:18px;margin-right:6px;vertical-align:-4px}' +
    '.topbar.nv-mini .nav .nv-l{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.topbar.nv-mini .nav a{position:relative;padding:9px 10px}.topbar.nv-mini .nav a .nv-i{margin:0;width:20px;height:20px}.topbar.nv-min2 .nv-find .nv-fl,.topbar.nv-min2 .nv-find kbd{display:none}' +
    '.topbar .nav{flex:0 0 auto}' +
    '.topbar .wrap{max-width:1480px}.topbar .brand{flex-shrink:0}.topbar .brand span{display:inline}.topbar .nav{min-width:0}' +
    '@media (max-width:480px){.topbar .wrap{gap:8px;padding:0 10px}.topbar .brand{gap:7px;font-size:14px}}' +
    // Téléphone : le nom prend la place restante et se coupe avec « … » ; les trois boutons restent toujours sur la première ligne.
    '@media (min-width:761px) and (max-width:900px){.topbar .nav{display:none}}@media (max-width:900px){.topbar .brand,.nv-bar .nv-home{flex:1 1 0;min-width:0}.topbar .brand span,.nv-home span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nv-bar{gap:8px;padding:6px 10px}.nv-bar .nv-spacer{display:none}}' +
    '@media (max-width:340px){.topbar .brand img,.nv-home img{display:none}}' +
    '.nv-overlay{position:fixed;inset:0;z-index:950;background:rgba(9,9,11,.5);display:none}.nv-overlay.open{display:block}' +
    '.nv-panel{position:fixed;top:0;right:0;bottom:0;width:min(350px,90vw);z-index:960;background:var(--surface,#fff);color:var(--text,#09090b);border-left:1px solid var(--border,#e4e4e7);transform:translateX(100%);visibility:hidden;transition:transform .25s ease,visibility .25s;display:flex;flex-direction:column;font-family:var(--font,system-ui,sans-serif)}' +
    '.nv-panel.open{transform:none;visibility:visible;box-shadow:-12px 0 32px rgba(9,9,11,.22)}' +
    '.nv-panel header{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--border,#e4e4e7);font-weight:800;font-size:17px}' +
    '.nv-panel header button{width:40px;height:40px;border-radius:50%;border:1px solid var(--border,#e4e4e7);background:var(--surface-2,#f1f8fe);color:var(--text,#09090b);font-size:20px;cursor:pointer}' +
    '.nv-theme{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:12px 14px;border-bottom:1px solid var(--border,#e4e4e7)}' +
    '.nv-theme button{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 4px;border-radius:12px;border:1px solid var(--border,#e4e4e7);background:var(--surface,#fff);color:var(--text,#09090b);font:600 12.5px var(--font,system-ui,sans-serif);cursor:pointer}' +
    '.nv-theme button svg{width:24px;height:24px}' +
    '.nv-theme button[aria-pressed="true"]{border-color:var(--accent,#0069a4);background:var(--accent-tint,#e6f3fd)}' +
    '.nv-panel nav{overflow-y:auto;padding:8px 10px 24px;display:flex;flex-direction:column;gap:2px}' +
    '.nv-panel nav h4{margin:14px 10px 4px;font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim,#52525b)}' +
    '.nv-panel nav a{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:10px;color:var(--text,#09090b);text-decoration:none;font-weight:600;font-size:15.5px}' +
    '.nv-panel nav a:hover,.nv-panel nav a[aria-current="page"]{background:var(--accent-tint,#e6f3fd)}' +
    '.nv-panel nav a .nv-i{flex-shrink:0}' +
    '.nv-menu a{display:flex;align-items:center;gap:12px;padding:11px 4px;color:inherit;text-decoration:none;font-weight:600;border-bottom:1px solid rgba(127,127,127,.18)}' +
    '.nv-menu a:last-child{border-bottom:0}.nv-menu h4{margin:12px 0 2px;font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;opacity:.65}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ---------- styles : descriptions sous les liens, recherche ---------- */
  var css2 = '' +
    '.nv-panel nav a{align-items:flex-start;padding:9px 12px}' +
    '.nv-panel nav a .nv-i{margin-top:2px}' +
    '.nv-t{display:flex;flex-direction:column;gap:1px;min-width:0}' +
    '.nv-t small{font-weight:500;font-size:13px;line-height:1.35;color:var(--text-dim,#52525b)}' +
    '.nv-menu a{align-items:flex-start}.nv-menu .nv-t small{opacity:.75}' +
    '.nv-find{display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:0 12px;border-radius:12px;border:1px solid var(--border,#e4e4e7);background:var(--surface,#fff);color:var(--text-dim,#52525b);font:500 14px/1 var(--font,system-ui,sans-serif);cursor:pointer;flex-shrink:0}' +
    '.nv-find:hover{border-color:var(--accent-2,#3d9be9)}.nv-find svg{width:18px;height:18px}' +
    '.nv-find kbd{font:600 11px var(--font,system-ui,sans-serif);padding:2px 6px;border-radius:6px;border:1px solid var(--border,#e4e4e7)}' +
    '@media (max-width:640px){.nv-find .nv-fl,.nv-find kbd{display:none}.nv-find{width:44px;padding:0;justify-content:center}}' +
    '.topbar .nv-find{margin-left:6px}' +
    '.nv-sbox{position:fixed;inset:0;z-index:970;background:rgba(9,9,11,.5);display:none;align-items:flex-start;justify-content:center;padding:10vh 16px 16px}' +
    '.nv-sbox.open{display:flex}' +
    '.nv-sdlg{width:min(560px,100%);max-height:78vh;display:flex;flex-direction:column;border-radius:16px;background:var(--surface,#fff);color:var(--text,#09090b);border:1px solid var(--border,#e4e4e7);box-shadow:0 24px 60px rgba(9,9,11,.3);overflow:hidden;font-family:var(--font,system-ui,sans-serif)}' +
    '.nv-sin{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--border,#e4e4e7)}.nv-sin svg{width:20px;height:20px;flex-shrink:0}' +
    '.nv-sin input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:inherit;font:500 17px var(--font,system-ui,sans-serif);min-height:36px}' +
    '.nv-sin button{border:1px solid var(--border,#e4e4e7);background:transparent;color:inherit;border-radius:8px;padding:6px 10px;font:600 12.5px var(--font,system-ui,sans-serif);cursor:pointer}' +
    '.nv-sres{overflow-y:auto;padding:6px}.nv-sres a{display:flex;align-items:flex-start;gap:12px;padding:10px 12px;border-radius:10px;color:inherit;text-decoration:none;font-weight:600}' +
    '.nv-sres a.on,.nv-sres a:hover{background:var(--accent-tint,#e6f3fd)}.nv-sres p{margin:14px;color:var(--text-dim,#52525b);font-size:14px}' +
    '.nv-lang{position:relative;flex-shrink:0;margin-left:6px}.nv-lang>button{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 10px;border-radius:12px;border:1px solid var(--border,#e4e4e7);background:var(--surface,#fff);color:var(--text,#09090b);font:600 13.5px/1 var(--font,system-ui,sans-serif);cursor:pointer}.nv-lang>button:hover{border-color:var(--accent-2,#3d9be9)}.nv-flag{width:24px;height:16px;flex-shrink:0;border-radius:3px;box-shadow:0 0 0 1px rgba(127,127,127,.35)}' +
    '.nv-tip{position:fixed;z-index:940;top:0;left:0;max-width:260px;padding:10px 14px;border-radius:14px;background:var(--surface,#fff);color:var(--text,#09090b);border:1px solid var(--border,#e4e4e7);box-shadow:0 14px 34px rgba(9,9,11,.18);font-family:var(--font,system-ui,sans-serif);pointer-events:none;opacity:0;visibility:hidden;transform:translateY(-6px) scale(.96);transform-origin:var(--o,50%) 0;transition:opacity .16s ease,transform .2s cubic-bezier(.2,.8,.2,1),visibility 0s .2s}.nv-tip.on{opacity:1;visibility:visible;transform:none;transition-delay:0s}' +
    '.nv-tip b{display:block;font-size:15px;line-height:1.3}.nv-tip span{display:block;margin-top:2px;font-size:13.5px;line-height:1.4;color:var(--text-dim,#52525b)}@media (prefers-reduced-motion:reduce){.nv-tip,.nv-tip.on{transition:none;transform:none}}' +
    '.nv-lpop{position:absolute;right:0;top:calc(100% + 8px);z-index:30;min-width:170px;padding:6px;border-radius:16px;background:var(--surface,#fff);border:1px solid var(--border,#e4e4e7);box-shadow:0 18px 40px rgba(9,9,11,.22)}.nv-lpop[hidden]{display:none}' +
    '.nv-lpop a,.nv-panel .nv-langs a{display:flex;align-items:center;gap:10px;padding:11px 12px;border-radius:10px;color:var(--text,#09090b);text-decoration:none;font:600 15px var(--font,system-ui,sans-serif)}.nv-lpop a:hover,.nv-lpop a[aria-current],.nv-panel .nv-langs a[aria-current]{background:var(--accent-tint,#e6f3fd)}' +
    '.nv-panel .nv-langs{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:12px 14px;border-bottom:1px solid var(--border,#e4e4e7)}.nv-panel .nv-langs a{border:1px solid var(--border,#e4e4e7);padding:9px 6px;font-size:14px}' +
    '.nv-sres h4{margin:12px 12px 4px;font-size:12.5px;color:var(--text-dim,#52525b)}.nv-sres mark{background:color-mix(in srgb,var(--accent,#0069a4) 22%,transparent);color:inherit;border-radius:3px}' +
    '@media (max-width:480px){.nv-lang>button b{display:none}.nv-lang{margin-left:0}.topbar .nv-find,.topbar .nv-burger{margin-left:0}}' +
    '.nv-find.nv-pfind{margin:12px 14px 0;width:calc(100% - 28px);min-height:44px;padding:0 14px;justify-content:flex-start;font-size:15px}.nv-pfind .nv-fl{display:inline!important}.nv-pfind kbd{margin-left:auto}' +
    '.nv-home.nv-brand{border:0;background:none;padding:0;min-height:44px;gap:10px;font-weight:760;font-size:16px;letter-spacing:-.02em}.nv-home.nv-brand img{width:32px;height:32px;border-radius:9px}@media (max-width:480px){.nv-home.nv-brand{gap:7px;font-size:14px}}' +
    '.nv-burger,.nv-find,.nv-lang>button{min-height:44px}@media (max-width:480px){.nv-lang>button{width:44px;padding:0;justify-content:center}}';
  css2 +=
    // Logo : la partie haute seulement, le texte du dessous est illisible à cette taille.
    '.topbar .brand img,.nv-home.nv-brand img{box-sizing:border-box;width:54px;height:32px;padding:8px 5px 6px;border-radius:9px;background:#fff;object-fit:cover;object-position:50% 11%}' +
    '@media (max-width:400px){.topbar .brand,.nv-home.nv-brand{gap:5px;font-size:13.5px}.topbar .brand img,.nv-home.nv-brand img{width:44px;padding:9px 4px 8px}.topbar .wrap,.nv-bar{gap:6px;padding-left:8px;padding-right:8px}}';
  var st2 = document.createElement('style'); st2.textContent = css2; document.head.appendChild(st2);

  function norm(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function item(a, cur) {
    var u = (a[1].indexOf('app/') === 0 ? root : base) + a[1];
    return '<a href="' + u + '"' + (cur && u.split('#')[0] === cur && a[1].indexOf('#') < 0 ? ' aria-current="page"' : '') + '>' + svg(a[2]) + '<span class="nv-t"><span>' + a[0] + '</span><small>' + a[3] + '</small></span></a>';
  }
  function here() { return location.href.split('#')[0].split('?')[0]; }
  function links(cur) {
    var h = '';
    L.forEach(function (g) { h += '<h4>' + g[0] + '</h4>'; g[1].forEach(function (a) { h += item(a, cur); }); });
    return h;
  }
  /* ---------- recherche globale : titre, description et mots-clés de chaque page, sans accents ---------- */
  function search(q) {
    var words = norm(q).split(/[\s'’-]+/).filter(function (w) { return w.length > 1; }), out = [];
    L.forEach(function (g) {
      g[1].forEach(function (a) {
        var title = norm(a[0]), hay = title + ' ' + norm(a[3]) + ' ' + norm(a[4]) + ' ' + norm(g[0]);
        if (!words.length) { out.push([0, a]); return; }
        var score = 0;
        for (var i = 0; i < words.length; i++) {
          var w = words[i], stem = w.length > 6 ? w.slice(0, w.length - 3) : w;   // « telechargement » trouve « telecharger »
          if (hay.indexOf(w) < 0 && hay.indexOf(stem) < 0) return;
          score += title.indexOf(stem) >= 0 ? 3 : 1;
        }
        if (words.length > 1 && hay.indexOf(words.join(' ')) >= 0) score += 4;   // expression entière (« mise a jour »)
        out.push([score, a]);
      });
    });
    return out.sort(function (x, y) { return y[0] - x[0]; }).map(function (x) { return x[1]; });
  }
  /* ---------- recherche dans le contenu : titres et questions de toutes les pages (site-index.js, chargé à la première recherche) ---------- */
  function loadIndex(done) {
    if (window.UCA_INDEX) { done(); return; }
    if (loadIndex.asked) return; loadIndex.asked = true;
    var j = document.createElement('script'); j.src = base + 'site-index.js'; j.onload = done; document.head.appendChild(j);
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function deep(q) {
    var words = norm(q).split(/[\s'’-]+/).filter(function (w) { return w.length > 1; }), out = [];
    if (!words.length) return out;
    (window.UCA_INDEX || []).forEach(function (r) {
      var t = r.n || (r.n = norm(r[2])), h = r.h || (r.h = t + ' ' + norm(r[3])), score = 0;
      for (var i = 0; i < words.length; i++) {
        var w = words[i], stem = w.length > 6 ? w.slice(0, w.length - 3) : w;
        if (h.indexOf(stem) < 0) return;
        score += t.indexOf(w) >= 0 ? 5 : t.indexOf(stem) >= 0 ? 4 : 1;
      }
      out.push([score, r]);
    });
    return out.sort(function (a, b) { return b[0] - a[0]; }).slice(0, 12).map(function (x) { return x[1]; });
  }
  function pageName(p) { var n = p; L.forEach(function (g) { g[1].forEach(function (a) { if ((a[1] || 'index.html') === p) n = a[0]; }); }); return n; }
  function deepItem(r) { return '<a role="option" href="' + base + r[0] + '#' + encodeURIComponent(r[1]) + '">' + svg(TOP[r[0]] || 'faq') + '<span class="nv-t"><span>' + esc(r[2]) + '</span><small>' + esc(pageName(r[0])) + ' · ' + esc(r[3].slice(0, 110)) + '…</small></span></a>'; }
  // Un lien vers une question fermée l'ouvre.
  function reveal() {
    var id = ''; try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) {}
    var t = id && document.getElementById(id); if (!t) return;
    for (var d = t.closest('details'), any = false; d; d = d.parentElement && d.parentElement.closest('details')) if (!d.open) { d.open = true; any = true; }
    if (any || /^q-/.test(id)) setTimeout(function () { var h = document.querySelector('.topbar, .nv-bar'); window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - (window.UCA_PARTS && window.UCA_PARTS.offset ? window.UCA_PARTS.offset() : (h ? h.offsetHeight : 0) + 12) - 4, behavior: 'instant' }); }, 150);
  }
  window.addEventListener('hashchange', reveal); window.addEventListener('load', reveal);
  function buildSearch() {
    var box = document.createElement('div'); box.className = 'nv-sbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Buscar en el sitio');
    box.innerHTML = '<div class="nv-sdlg"><div class="nv-sin">' + svg('search') + '<input type="search" id="nvSearch" placeholder="Buscar en todo el sitio…" aria-label="Buscar en todo el sitio" autocomplete="off"><button type="button">Esc</button></div><div class="nv-sres" id="nvRes" role="listbox"></div></div>';
    document.body.appendChild(box);
    var input = box.querySelector('input'), res = box.querySelector('.nv-sres'), sel = 0;
    function render() {
      var r = search(input.value), d = deep(input.value); sel = 0;
      res.innerHTML = (r.length ? r.map(function (a) { return item(a, null).replace('<a ', '<a role="option" '); }).join('') : '') +
        (d.length ? '<h4 role="presentation">En las páginas</h4>' + d.map(deepItem).join('') : '') ||
        '<p>Nada encontrado. Prueba otra palabra, por ejemplo «notas», «actualizar» o «autobús».</p>';
      var f = res.querySelector('a'); if (f) f.classList.add('on');
    }
    function mark() { var as = res.querySelectorAll('a'); as.forEach(function (a, i) { a.classList.toggle('on', i === sel); }); if (as[sel]) as[sel].scrollIntoView({ block: 'nearest' }); }
    function set(o) { box.classList.toggle('open', o); document.body.style.overflow = o ? 'hidden' : ''; if (o) { input.value = ''; render(); loadIndex(render); setTimeout(function () { input.focus(); }, 30); } }
    input.addEventListener('input', render);
    input.addEventListener('keydown', function (e) {
      var as = res.querySelectorAll('a');
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, as.length - 1); mark(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); mark(); }
      else if (e.key === 'Enter' && as[sel]) { e.preventDefault(); location.href = as[sel].href; set(false); }
    });
    box.addEventListener('click', function (e) { if (e.target === box || e.target.closest('.nv-sin button')) set(false); else if (e.target.closest('a')) set(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && box.classList.contains('open')) set(false);
      var tag = (e.target && e.target.tagName) || '';
      if ((e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) && !/INPUT|TEXTAREA|SELECT/.test(tag) && !e.target.isContentEditable) { e.preventDefault(); set(true); }
    });
    return set;
  }
  function findBtn(openSearch, extra) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'nv-find' + (extra ? ' ' + extra : ''); b.setAttribute('aria-label', 'Buscar en el sitio');
    b.innerHTML = svg('search') + '<span class="nv-fl">Buscar</span><kbd>/</kbd>';
    b.addEventListener('click', function () { openSearch(true); });
    return b;
  }
  function build(openSearch) {
    var cur = here().replace(/index\.html$/, '');
    var ov = document.createElement('div'); ov.className = 'nv-overlay';
    var p = document.createElement('div'); p.className = 'nv-panel'; p.id = 'nvPanel'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Menú'); p.setAttribute('aria-hidden', 'true');
    var t = getTheme();
    function tb(k, label, ic) { return '<button type="button" data-t="' + k + '" aria-pressed="' + (t === k) + '">' + svg(ic) + label + '</button>'; }
    p.innerHTML = '<header><span>Menú</span><button type="button" aria-label="Cerrar el menú">✕</button></header>' +
      '<div class="nv-theme" role="group" aria-label="Tema">' + tb('light', 'Claro', 'sun') + tb('dark', 'Oscuro', 'moon') + tb('auto', 'Auto', 'auto') + '</div><div class="nv-langs" role="group" aria-label="Idioma del sitio">' + langLinks() + '</div><nav>' + links(cur) + '</nav>';
    var pf = findBtn(function () { set(false); openSearch(true); }, 'nv-pfind'); p.insertBefore(pf, p.querySelector('.nv-theme'));
    document.body.appendChild(ov); document.body.appendChild(p);
    function set(o) { ov.classList.toggle('open', o); p.classList.toggle('open', o); p.setAttribute('aria-hidden', String(!o)); document.body.style.overflow = o ? 'hidden' : ''; if (o) p.querySelector('header button').focus(); }
    ov.addEventListener('click', function () { set(false); });
    p.querySelector('header button').addEventListener('click', function () { set(false); });
    p.addEventListener('click', function (e) { if (e.target.closest('a')) set(false); var b = e.target.closest('.nv-theme button'); if (b) setTheme(b.dataset.t); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') set(false); });
    return set;
  }
  function decorateTop() {
    document.querySelectorAll('.topbar .nav a').forEach(function (a) {
      if (a.querySelector('.nv-i')) return;
      var h = a.getAttribute('href') || '', k = TOP[h] || TOP[h.replace(/^(\.\.\/)+/, '')] || TOP[h.replace(/^.*(#.*)$/, '$1')] || 'home';
      a.dataset.tip = a.textContent.trim();
      a.innerHTML = '<span class="nv-l">' + a.innerHTML + '</span>';
      a.insertAdjacentHTML('afterbegin', svg(k));
    });
  }
  // Au survol (ou au clavier) d'un bouton du haut : son nom et une courte description ; la bulle se referme en quittant le bouton.
  function tips() {
    var nav = document.querySelector('.topbar .nav'); if (!nav) return;
    var tip = document.createElement('div'), last = 0; tip.className = 'nv-tip'; tip.setAttribute('aria-hidden', 'true'); document.body.appendChild(tip);
    var info = {}; L.forEach(function (g) { g[1].forEach(function (a) { info[a[1]] = a[3]; }); });
    function show(a) {
      if (getComputedStyle(nav).position === 'absolute') return;   // menu déroulant du téléphone
      clearTimeout(last);
      tip.textContent = ''; var b = document.createElement('b'), d = document.createElement('span');
      b.textContent = a.dataset.tip; d.textContent = info[a.getAttribute('href')] || ''; tip.appendChild(b); if (d.textContent) tip.appendChild(d);
      var r = a.getBoundingClientRect(), w = tip.offsetWidth, mid = r.left + r.width / 2, x = Math.max(10, Math.min(mid - w / 2, document.documentElement.clientWidth - w - 10));
      tip.style.left = x + 'px'; tip.style.top = r.bottom + 10 + 'px'; tip.style.setProperty('--o', mid - x + 'px'); tip.classList.add('on');
    }
    function hide() { clearTimeout(last); last = setTimeout(function () { tip.classList.remove('on'); }, 60); }
    nav.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('pointerenter', function (e) { if (e.pointerType !== 'touch') show(a); }); a.addEventListener('pointerleave', hide);
      a.addEventListener('focus', function () { if (a.matches(':focus-visible')) show(a); }); a.addEventListener('blur', hide); a.addEventListener('click', hide);
    });
    window.addEventListener('scroll', hide, { passive: true }); document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
  }
  // Barre du haut : le titre reste entier ; un lien qui ne tient pas en entier est masqué (il reste dans le menu).
  function fitTop() {
    var nav = document.querySelector('.topbar .nav');
    if (!nav) return;
    var links = nav.querySelectorAll('a'), i, top = nav.closest('.topbar'), pb = top.querySelector('.pb:not([hidden]) ol');
    for (i = 0; i < links.length; i++) links[i].style.display = '';
    top.classList.remove('nv-mini', 'nv-min2');
    // Avec les parties de la page dans la barre : liens en icônes, puis recherche en icône, puis liens dans le menu seulement.
    var tight = function () { return pb && pb.scrollWidth > pb.clientWidth + 1; };
    if (pb && getComputedStyle(nav).position !== 'absolute') {
      if (tight()) top.classList.add('nv-mini');
      if (tight()) top.classList.add('nv-min2');
      for (i = links.length - 1; i >= 0 && tight(); i--) links[i].style.display = 'none';
      return;
    }
    if (getComputedStyle(nav).position === 'absolute') return;   // liste déroulante : rien à masquer
    for (i = links.length - 1; i >= 0 && nav.scrollWidth > nav.clientWidth + 1; i--) links[i].style.display = 'none';
  }
  function init() {
    var openSearch = buildSearch();
    var set = build(openSearch);
    window.UCA_NAV = { open: function () { set(true); }, close: function () { set(false); }, search: function () { openSearch(true); }, menuHtml: function () { return '<div class="nv-menu">' + links(null) + '</div>'; }, homeUrl: base, fit: fitTop };
    decorateTop(); tips();
    var b = document.createElement('button'); b.type = 'button'; b.className = 'nv-burger'; b.setAttribute('aria-label', 'Abrir el menú'); b.setAttribute('aria-controls', 'nvPanel'); b.innerHTML = svg('burger');
    b.addEventListener('click', function () { set(true); });
    var tb = document.querySelector('.topbar .wrap');
    if (tb) {
      tb.appendChild(findBtn(openSearch)); tb.appendChild(langBtn()); tb.appendChild(b); fitTop();
      window.addEventListener('resize', fitTop); window.addEventListener('load', fitTop);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitTop);
      return;
    }
    if (document.body.hasAttribute('data-nv-none')) return;   // pages qui ont leur propre barre (application)
    var bar = document.createElement('header'); bar.className = 'nv-bar';
    bar.innerHTML = '<a class="nv-home nv-brand" href="' + base + '"><img src="' + root + 'app/icons/icon-192.png" alt="" width="32" height="32"><span></span></a><span class="nv-spacer"></span>';
    bar.querySelector('.nv-brand span').textContent = bar.firstChild.title = 'Horario UCA';
    bar.appendChild(findBtn(openSearch)); bar.appendChild(langBtn());
    bar.appendChild(b);
    document.body.insertBefore(bar, document.body.firstChild);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
