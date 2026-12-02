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
  const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);

  window.AndroidUCA = {
    // ---- Garde des données (UserBackup.kt côté Android) ----
    saveBackup: (json) => { invoke("save_backup", { json }).catch(() => {}); },
    // window.__ucaBackupCache est injecté par Rust AVANT ce script (valeur lue sur disque de façon
    // synchrone à l'ouverture de la fenêtre) : pas d'appel asynchrone possible ici, core/env.js
    // lit la garde des données tout de suite, à l'exécution de son tout premier script.
    loadBackup: () => window.__ucaBackupCache || null,

    // ---- Emploi du temps / notes / absences (UcaSync.kt côté Android) ----
    requestSync: (mode) => { invoke("request_sync", { mode: mode || "resync" }).catch((e) => {
      window.postMessage({ source: "uca-extension", type: "UCA_SYNC_RESULT", ok: false, error: String(e) }, "*");
    }); },

    // ---- Notes Moodle (UcaMoodle.kt côté Android) ----
    requestMoodle: (manual) => { invoke("request_moodle", { manual: !!manual }).catch(() => {}); },
    requestMoodleLogin: () => { invoke("request_moodle_login").catch(() => {}); },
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
  // Transmis à la fenêtre courante ET à ses iframes (ex: agendaFrame dans app/shell.html).
  window.__ucaDeliver = (payload) => {
    try {
      const msg = Object.assign({ source: "uca-extension" }, payload);
      try { window.postMessage(msg, "*"); } catch (_) {}
      try {
        const frames = document.querySelectorAll("iframe");
        for (let i = 0; i < frames.length; i++) {
          try {
            if (frames[i].contentWindow) frames[i].contentWindow.postMessage(msg, "*");
          } catch (_) {}
        }
      } catch (_) {}
    } catch (e) {}
  };
})();
