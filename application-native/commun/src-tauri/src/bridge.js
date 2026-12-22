/* Injecté avant toute page (fenêtre principale ET l'iframe de l'agenda, cf. commentaire sur
   initialization_script côté Rust) : définit window.AndroidUCA, le même contrat que core/env.js
   sait déjà utiliser pour l'app Android (voir app/webview-app/.../core/env.js — c'est le
   document de référence de ce fichier : chaque méthode ici doit correspondre à ce qu'il attend).
   Rien n'est lu ni stocké ici : chaque méthode appelle une commande Tauri (Rust). */
(function () {
  "use strict";
  // Préserve l'objet webview natif de WebView2 pour l'IPC Tauri si un script réassigne window.chrome.
  const nativeWebview = window.chrome && window.chrome.webview;
  if (nativeWebview && !Object.getOwnPropertyDescriptor(window, "chrome")?.set) {
    let chromeObj = window.chrome;
    try {
      Object.defineProperty(window, "chrome", {
        configurable: true,
        enumerable: true,
        get: () => chromeObj,
        set: (val) => {
          chromeObj = Object.assign(val || {}, { webview: nativeWebview });
        }
      });
    } catch (_) {}
  }

  if (window.AndroidUCA) return;   // déjà injecté (une autre frame, ou un rechargement)
  // Dans l'iframe de l'agenda (app/shell.html), un appel IPC lancé par le cadre n'obtient jamais de réponse : on passe
  // par le pont de la page principale (même origine ; inaccessible, donc ignoré, si le cadre venait d'ailleurs).
  const topInvoke = () => {
    try {
      if (window.top !== window && window.top.__TAURI__ && window.top.__TAURI__.core) return window.top.__TAURI__.core.invoke;
    } catch (_) { /* cadre d'une autre origine : pas d'accès */ }
    return null;
  };
  // Les résultats (synchro, Moodle, déconnexion) reviennent au cadre qui a fait la demande : c'est lui qui attend la
  // réponse (bouton Synchroniser grisé, recherche Moodle en cours). Voir window.__ucaDeliver plus bas.
  const rememberRequester = (cmd) => {
    if (!/^request_/.test(cmd)) return;
    try { window.top.__ucaReplyTo = window; } catch (_) { /* autre origine */ }
  };
  const invoke = (cmd, args) => {
    rememberRequester(cmd);
    return (topInvoke() || window.__TAURI__.core.invoke)(cmd, args);
  };
  // Poste un message depuis CE cadre : core/env.js n'accepte que les messages dont la source est sa propre fenêtre.
  window.__ucaPost = (msg) => { window.postMessage(msg, "*"); };

  // Un agenda ouvert en pleine fenêtre (après « Choisir » un design, pages partagées avec l'extension) revient dans la coque
  // de l'application (menu Accueil / Études / Agenda…, mise à jour obligatoire) : l'agenda n'y est affiché que dans un cadre.
  if (window.top === window && /\/designs\/[^/]+\/agenda\.html$/.test(window.location.pathname)) {
    window.location.replace("/app/index.html" + (window.location.search || "?go=1"));
    return;
  }

  // Session affichée (compte principal ou ami, core/sessions.js) : envoyée avec CHAQUE demande, car les commandes ne sont pas
  // ordonnées entre elles. Chaque ami a son propre stockage de navigateur côté Rust (sessions.rs).
  let shownSession = null;
  const withSession = (args) => (shownSession ? Object.assign({ session: shownSession }, args) : args);

  window.AndroidUCA = {
    // ---- Sessions : un stockage de navigateur séparé par ami (sessions.rs) ----
    setActiveSession: (id) => { shownSession = String(id || ""); invoke("set_active_session", { id: shownSession }).catch(() => {}); },
    syncSessionIds: (json) => { invoke("sync_session_ids", { json: String(json || "[]") }).catch(() => {}); },
    sessionsSupported: () => window.__ucaSessionsSupported !== false,
    forgetSession: (id) => { invoke("forget_session", { id: String(id || "") }).catch(() => {}); },
    promoteSession: (id) => { invoke("promote_session", { id: String(id || "") }).catch(() => {}); },

    // ---- Garde des données (UserBackup.kt côté Android) ----
    saveBackup: (json) => { invoke("save_backup", { json }).catch(() => {}); },
    // window.__ucaBackupCache est injecté par Rust AVANT ce script (valeur lue sur disque de façon
    // synchrone à l'ouverture de la fenêtre) : pas d'appel asynchrone possible ici, core/env.js
    // lit la garde des données tout de suite, à l'exécution de son tout premier script.
    loadBackup: () => (typeof window.__ucaBackupCache === "string" ? window.__ucaBackupCache : null),

    // ---- Emploi du temps / notes / absences (UcaSync.kt côté Android) ----
    requestSync: (mode) => { invoke("request_sync", withSession({ mode: mode || "resync" })).catch((e) => {
      window.postMessage({ source: "uca-extension", type: "UCA_SYNC_RESULT", ok: false, error: String(e) }, "*");
    }); },

    // ---- Notes Moodle (UcaMoodle.kt côté Android) ----
    requestMoodle: (manual) => { invoke("request_moodle", withSession({ manual: !!manual })).catch(() => {}); },
    requestMoodleLogin: () => { invoke("request_moodle_login", withSession({})).catch(() => {}); },
    setMoodleCheckpoint: (json) => { invoke("set_moodle_checkpoint", { json: json || "" }).catch(() => {}); },

    // ---- Notifications système (changement d'emploi du temps, absence, note Moodle) ----
    notifyChanges: (json) => { invoke("notify_changes", { json }).catch(() => {}); },
    notifyMoodle: (count) => { invoke("notify_moodle", { count }).catch(() => {}); },

    // ---- Déconnexion (core/logout.js, plateforme « android » = pont natif) : ferme la connexion de la
    //      fenêtre de travail ; { wipe, a2f } -> avec ou sans effacement, avec ou sans A2F redemandée ----
    requestLogout: (json) => { invoke("request_logout", { json: json || "{}" }).catch(() => {}); },

    // ---- Emploi du temps de la classe (ADE) : pas encore porté sur ordinateur, on le dit clairement ----
    requestClass: () => {
      window.postMessage({ source: "uca-extension", type: "UCA_CLASS_RESULT", ok: false,
        error: "L'emploi du temps de toute la classe n'est pas encore disponible dans l'application de bureau. Utilise l'extension du navigateur ou l'application Android." }, "*");
    },

    // ---- Spécifique à l'application de bureau (aide, À propos, mises à jour, liens) ----
    desktop: true,
    appInfo: () => invoke("app_info"),
    checkUpdate: () => invoke("check_update"),
    openExternal: (url) => invoke("open_external", { url: String(url || "") }),

    // ---- Mise à jour / design : pas d'action native nécessaire (le design est juste mémorisé) ----
    onDesignChanged: () => {},
  };

  // Résultats envoyés par le Rust (synchro Odin, notes Moodle...) : toujours un
  // window.postMessage({ source: "uca-extension", ... }), jamais une donnée exécutée.
  // Le Rust l'appelle dans la page principale ; le message est posté par le cadre qui a fait la dernière demande
  // (l'agenda dans app/shell.html, par exemple), une seule fois, pour qu'il ne soit pas traité deux fois.
  window.__ucaDeliver = (payload) => {
    try {
      const msg = Object.assign({ source: "uca-extension" }, payload);
      let target = window;
      try {
        const w = window.__ucaReplyTo;
        const attached = w && w !== window && Array.prototype.some.call(document.querySelectorAll("iframe"), (f) => f.contentWindow === w);
        if (attached && typeof w.__ucaPost === "function") target = w;
      } catch (_) { target = window; }
      try { target.__ucaPost(msg); } catch (_) { window.postMessage(msg, "*"); }
    } catch (e) {}
  };
})();
