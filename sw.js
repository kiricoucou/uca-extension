/* Service worker de l'app (GitHub Pages ; inutilisé par l'extension). Même fichier pour toutes
   les façons d'ouvrir l'app : app installée sur ordinateur ou téléphone, raccourci d'écran
   d'accueil, simple onglet du navigateur.
   À la racine pour que sa portée couvre app/, core/ et designs/.
   - Toujours le réseau d'abord : en ligne, chaque page et chaque fichier viennent de la dernière
     version publiée, sans rien à « mettre à jour » à la main. Le cache ne sert que de repli hors
     ligne (ou si le réseau ne répond pas en NETWORK_TIMEOUT_MS).
   - Requêtes « no-store » (vérification de version, core/env.js) : jamais servies par le cache.
   - Android « Partager → EDT UCA » : le fichier .ucasync reçu est déposé en cache pour app/import.html. */
const CACHE = "uca-app-v15";
const NETWORK_TIMEOUT_MS = 4000;
const SHELL = [
  "index.html", "install.html", "aide.html", "synchro-moodle.html", "404.html", "site.css", "app/index.html", "app/shell.html", "app/shell.js", "app/shell.css", "core/status.js", "lieux-map.html", "transport.html", "version.json", "app/import.html", "app/install.html", "app/import.js", "app/synchroniser.html", "app/synchroniser.js", "app/simulation.html", "app/simulation.js", "core/simulation.js", "core/toolbar.js", "app/app.css", "app.webmanifest", "manifest.json",
  "app/icons/icon-192.png", "app/icons/icon-512.png",
  "core/env.js", "core/lang.js", "core/lang-en.js", "core/lang-es.js", "core/lang-uk.js", "core/agenda-search.js", "core/revision.js", "core/common-free.js", "core/theme.js", "core/logout.js", "core/profiles.js", "core/settings.js", "core/shared.js", "core/grades.js", "core/moodle.js", "core/moodle-scan.js", "core/tools.js", "core/tasks.js", "core/activity.js", "core/edtdiff.js", "core/transfer.js", "core/agenda-absences.js", "core/agenda-notes.js", "core/agenda-panels.js", "core/agenda-mobile.js", "core/agenda.js", "core/widgets.js",
  "choose.html", "choose.js", "settings.html", "settings.js", "simuler.html", "simuler.js", "designs/designs.json", "vendor/jsQR.js", "vendor/qrcode.js",
];

/* Hors ligne complet : en plus du SHELL, l'installation met en cache tout ce que chaque design et chaque page
   du SHELL référencent (scripts, feuilles de style, images, polices, pages liées), repéré dans leur source,
   plus les icônes SVG des designs (construites par design.js, donc invisibles dans le HTML). Un design jamais
   ouvert fonctionne donc aussi sans réseau. Un échec isolé n'empêche jamais l'installation. */
const SVG_ICONS = ["bolt", "calendar", "gear", "link", "lock", "mail", "notes", "pen", "phone", "pin", "rocket", "search", "stats", "sync", "time", "trash", "user"];
const PAGE_REFS = /(?:src|href)="([^"#?:][^"]*)"|url\(["']?([^)"':][^)"']*)["']?\)/g;
function scopeUrl(p) { return new URL(p, self.registration.scope); }
function refsOf(text, base) {
  const out = new Set(); let m; PAGE_REFS.lastIndex = 0;
  while ((m = PAGE_REFS.exec(text)) !== null) {
    try {
      const u = new URL(m[1] || m[2], base);
      if (u.origin === location.origin && u.href.startsWith(self.registration.scope) && !/\/$/.test(u.pathname)) { u.hash = ""; u.search = ""; out.add(u.href); }
    } catch (e) { /* référence invalide : ignorée */ }
  }
  return out;
}
// Un échec réseau isolé est réessayé une fois ; il n'abandonne jamais les autres fichiers (contrairement à cache.addAll).
async function putUrl(cache, url, wantText) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(new Request(url, { cache: "reload" }));
      if (!res.ok) return "";
      await cache.put(cacheKey({ url }), res.clone());
      return wantText ? await res.text() : "";
    } catch (e) { /* nouvel essai */ }
  }
  return "";
}
async function precacheAll() {
  const cache = await caches.open(CACHE);
  await Promise.all(SHELL.map((p) => putUrl(cache, scopeUrl(p).href, false)));
  const todo = new Set();
  const pages = SHELL.filter((p) => p.endsWith(".html")).map((p) => scopeUrl(p).href);
  let designs = [];
  try { designs = await (await fetch(new Request(scopeUrl("designs/designs.json"), { cache: "reload" }))).json(); } catch (e) { /* hors ligne à l'installation : le SHELL suffit */ }
  designs.forEach((d) => {
    pages.push(scopeUrl(d.folder + "/agenda.html").href, scopeUrl(d.folder + "/aide.html").href);
    todo.add(scopeUrl(d.folder + "/design.js").href);
    SVG_ICONS.forEach((n) => todo.add(scopeUrl(`${d.folder}/svg/${n}.svg`).href));
  });
  for (const page of pages) {
    const text = await putUrl(cache, page, true);
    refsOf(text, page).forEach((u) => todo.add(u));
  }
  await Promise.all([...todo].map((u) => putUrl(cache, u, false)));
}

self.addEventListener("install", (e) => {
  // Réseau d'abord partout : basculer tout de suite sur le nouveau service worker est sans risque.
  self.skipWaiting();
  e.waitUntil(precacheAll().catch(() => {}));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== "uca-share").map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Notification « prochain cours » : un appui ouvre (ou ramène) l'app.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => (list.length ? list[0].focus() : self.clients.openWindow(new URL("app/index.html?go=1", self.registration.scope).href))));
});
self.addEventListener("message", (e) => { if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting(); });

function cacheKey(request) { const u = new URL(request.url); u.search = ""; return u.href; }

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.method === "POST" && url.pathname.endsWith("/app/import.html")) {
    e.respondWith((async () => {
      // Un formulaire hébergé sur un autre site ne doit pas pouvoir déposer un fichier ici. Le partage natif du système
      // arrive sans page d'origine (référent vide). Sec-Fetch-Site n'est pas toujours lisible depuis un service worker :
      // on contrôle aussi le référent et Origin. Une page tierce peut masquer les deux : import.js redemande toujours
      // une confirmation qui dit ce qui sera remplacé.
      const site = e.request.headers.get("Sec-Fetch-Site"), origin = e.request.headers.get("Origin"), ref = e.request.referrer;
      const foreign = site === "cross-site" || site === "same-site"
        || (origin && origin !== "null" && origin !== self.location.origin)
        || (/^https?:/.test(ref || "") && new URL(ref).origin !== self.location.origin);
      if (foreign) return Response.redirect(new URL("app/import.html", self.registration.scope).href, 303);
      const form = await e.request.formData();
      const file = form.get("file");
      if (file && file.size <= 5 * 1024 * 1024) await (await caches.open("uca-share")).put(new URL("app/shared-file", self.registration.scope).href, new Response(await file.text()));
      return Response.redirect(new URL("app/import.html?shared=1", self.registration.scope).href, 303);
    })());
    return;
  }
  if (e.request.method !== "GET" || e.request.cache === "no-store") return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // "Réseau d'abord" doit vraiment interroger le réseau : fetch(e.request) réutilise le mode de
    // cache HTTP par défaut du navigateur, qui peut rendre une réponse sans round-trip (GitHub
    // Pages envoie des en-têtes Cache-Control avec max-age) — une page rechargée après "Mettre à
    // jour" pouvait alors réafficher une version déjà périmée avant même d'atteindre ce service
    // worker. "no-store" force une vraie requête à chaque fois ; seul le cache applicatif (Cache
    // API, ci-dessous) sert de mémoire, en ligne comme hors ligne.
    const network = fetch(new Request(e.request, { cache: "no-store" })).then((res) => {
      if (res.ok && res.type === "basic") cache.put(cacheKey(e.request), res.clone());
      return res;
    });
    const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, null));
    try {
      const res = await Promise.race([network, timeout]);
      if (res) return res;
    } catch (err) { /* hors ligne : repli sur le cache ci-dessous */ }
    const cached = await cache.match(cacheKey(e.request), { ignoreSearch: true });
    if (cached) return cached;
    try { return await network; } catch (err) {
      if (e.request.mode === "navigate") {
        const offline = await cache.match(new URL("404.html", self.registration.scope).href);
        if (offline) return offline;
      }
      throw err;
    }
  })());
});
