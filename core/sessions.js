// © 2026 kiricoucou — tous droits réservés. Copie, réutilisation et entraînement d'IA interdits sans accord écrit : voir NOTICE.md.
/* Moteur universel de multi-sessions et connexion d'amis pour Emploi du Temps UCA.
   Fonctionne sur :
   - Extensions (Chrome, Firefox, Edge)
   - Application native et Web / Android APK
   - Tous les 5 designs (Anime, Carnet, Lumen, Professionnel, Studio)

   Permet à un étudiant :
   - D'avoir plusieurs sessions/comptes (ex: compte principal, ami, second cursus)
   - (Aucun code de partage : les sessions restent sur cet appareil, rien n'est envoyé)
   - De jongler instantanément entre les sessions depuis l'agenda ou les réglages
   - De modifier, renommer et supprimer des sessions en toute sécurité
*/
(function (root) {
  "use strict";

  const SESSIONS_META_KEY = "uca_sessions";
  const ACTIVE_SESSION_KEY = "uca_active_session_id";
  const SESSION_DATA_PREFIX = "uca_session_data_";

  // Clés de stockage appartenant strictement à une session (cours, notes, devoirs, etc.)
  const SESSION_KEYS = [
    // emploi du temps de la classe et absences : propres à chaque compte, jamais mélangés
    "uca_ade_url",
    "uca_class_events",
    "uca_class_diff",
    "uca_class_sync",
    "uca_my_groups",
    "uca_absences_sync",
    "uca_absence_track",
    "uca_events",
    "uca_last_sync",
    "uca_notes",
    "uca_notebook",
    "uca_notebook_colors",
    "uca_grade_notes",
    "uca_releve_notes",
    "uca_releve_notes_sync",
    "uca_absences",
    "uca_notes_seen",
    "uca_moodle",
    "uca_notes_history",
    "uca_subject_colors",
    "uca_tasks",
    "uca_moodle_tasks_seen",
    "uca_edt_changes",
    "uca_activity",
    "uca_activity_seen",
    "uca_scales",
    "uca_filters",
    // notes Moodle et alertes : sans ces clés, la session d'un ami affichait encore celles du compte principal
    "uca_moodle_all",
    "uca_moodle_report",
    "uca_moodle_checkpoint",
    "uca_moodle_progress",
    "uca_notes_viewed",
    "uca_activity_dismissed",
    "uca_notif_targets",
    "uca_absence_alert",
    "uca_scrape_issues",
    "uca_session_expired",
    "uca_hidden_grades"
  ];

  function getStorage(keys) {
    return new Promise((resolve) => {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(keys, resolve);
      } else {
        const out = {};
        const keyList = Array.isArray(keys) ? keys : [keys];
        keyList.forEach((k) => {
          try {
            const raw = localStorage.getItem(k);
            out[k] = raw ? JSON.parse(raw) : null;
          } catch (_) {
            out[k] = null;
          }
        });
        resolve(out);
      }
    });
  }

  function setStorage(data) {
    return new Promise((resolve) => {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set(data, resolve);
      } else {
        Object.keys(data).forEach((k) => {
          try {
            localStorage.setItem(k, JSON.stringify(data[k]));
          } catch (_) {}
        });
        resolve();
      }
    });
  }

  function removeStorage(keys) {
    return new Promise((resolve) => {
      const keyList = Array.isArray(keys) ? keys : [keys];
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.remove(keyList, resolve);
      } else {
        keyList.forEach((k) => {
          try { localStorage.removeItem(k); } catch (_) {}
        });
        resolve();
      }
    });
  }

  function generateSampleEvents(isFriend = false) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    const dayDate = (off) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + off);
    const dayStr = (off) => {
      const d = dayDate(off);
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };

    if (isFriend) {
      return [
        { date: dayStr(0), year: dayDate(0).getFullYear(), month: dayDate(0).getMonth(), day: dayDate(0).getDate(), startH: 8, startM: 30, endH: 10, endM: 30, title: "R3.01 Dév Avancé (Thomas) CM", teacher: "M. Martin", room: "Amphi Turing", color: "#2563eb" },
        { date: dayStr(0), year: dayDate(0).getFullYear(), month: dayDate(0).getMonth(), day: dayDate(0).getDate(), startH: 10, startM: 45, endH: 12, endM: 45, title: "R3.02 Base de données TD", teacher: "Mme Leroy", room: "B104", color: "#059669" },
        { date: dayStr(1), year: dayDate(1).getFullYear(), month: dayDate(1).getMonth(), day: dayDate(1).getDate(), startH: 13, startM: 30, endH: 15, endM: 30, title: "R3.04 Qualité logicielle TP", teacher: "M. Durand", room: "Labo 4", color: "#d97706" },
        { date: dayStr(2), year: dayDate(2).getFullYear(), month: dayDate(2).getMonth(), day: dayDate(2).getDate(), startH: 9, startM: 0, endH: 12, endM: 0, title: "SAE3.01 Projet agile TP", teacher: "M. Dupont", room: "Labo 2", color: "#7c3aed" },
        { date: dayStr(3), year: dayDate(3).getFullYear(), month: dayDate(3).getMonth(), day: dayDate(3).getDate(), startH: 14, startM: 0, endH: 16, endM: 0, title: "R3.07 Anglais technique TD", teacher: "Mrs Smith", room: "D12", color: "#dc2626" },
        { date: dayStr(4), year: dayDate(4).getFullYear(), month: dayDate(4).getMonth(), day: dayDate(4).getDate(), startH: 10, startM: 0, endH: 12, endM: 0, title: "R3.08 Économie & Droit CM", teacher: "Mme Petit", room: "Amphi B", color: "#0284c7" }
      ];
    } else {
      return [
        { date: dayStr(0), year: dayDate(0).getFullYear(), month: dayDate(0).getMonth(), day: dayDate(0).getDate(), startH: 8, startM: 0, endH: 10, endM: 0, title: "R1.01 Initiation au dév CM", teacher: "M. Dupont", room: "Amphi A", color: "#3b82f6" },
        { date: dayStr(0), year: dayDate(0).getFullYear(), month: dayDate(0).getMonth(), day: dayDate(0).getDate(), startH: 10, startM: 15, endH: 12, endM: 15, title: "R1.02 Développement Web TD", teacher: "Mme Martin", room: "B204", color: "#10b981" },
        { date: dayStr(1), year: dayDate(1).getFullYear(), month: dayDate(1).getMonth(), day: dayDate(1).getDate(), startH: 8, startM: 0, endH: 10, endM: 0, title: "R1.03 Maths discrètes CM", teacher: "M. Moreau", room: "Amphi B", color: "#8b5cf6" },
        { date: dayStr(2), year: dayDate(2).getFullYear(), month: dayDate(2).getMonth(), day: dayDate(2).getDate(), startH: 13, startM: 30, endH: 15, endM: 30, title: "SAE1.01 Projet d'équipe TP", teacher: "M. Durand", room: "Labo 3", color: "#f59e0b" },
        { date: dayStr(3), year: dayDate(3).getFullYear(), month: dayDate(3).getMonth(), day: dayDate(3).getDate(), startH: 10, startM: 15, endH: 12, endM: 15, title: "R1.04 Systèmes d'exploitation TP", teacher: "M. Girard", room: "Labo Unix", color: "#06b6d4" },
        { date: dayStr(4), year: dayDate(4).getFullYear(), month: dayDate(4).getMonth(), day: dayDate(4).getDate(), startH: 14, startM: 0, endH: 16, endM: 0, title: "R1.06 Communication TD", teacher: "Mme Petit", room: "D05", color: "#ec4899" }
      ];
    }
  }

  // Application Android : elle doit savoir quel compte est affiché (connexion et lien ADE séparés par session).
  function tellApp(id) {
    shownSession = id;
    try { if (root.AndroidUCA && root.AndroidUCA.setActiveSession) root.AndroidUCA.setActiveSession(id); } catch (_) {}
  }

  // Application Android : liste des sessions existantes, pour supprimer les profils de connexion des sessions disparues.
  function tellSessionIds(sessions) {
    try { if (root.AndroidUCA && root.AndroidUCA.syncSessionIds) root.AndroidUCA.syncSessionIds(JSON.stringify(sessions.map((s) => s.id))); } catch (_) {}
  }
  const WEBVIEW_TOO_OLD = "Compte d'un ami : mets d'abord à jour « Android System WebView » (Play Store), puis réessaie.";

  // Extension : chaque session a sa propre connexion (cookies échangés par background.js).
  const inExtension = () => typeof chrome !== "undefined" && !!(chrome.runtime && chrome.runtime.id && chrome.permissions);
  const ORIGINS = { origins: ["https://*.uca.fr/*"] };
  /* Firefox : une session = un conteneur (background.js). Plus d'échange de cookies, donc pas d'autorisation « *.uca.fr » à demander, et les
     liens uca.fr (messagerie, Moodle…) s'ouvrent dans le conteneur de la session affichée. Valeurs lues au chargement : les clics sont synchrones. */
  let containerMode = false, shownSession = null;
  if (inExtension()) {
    getStorage(["uca_container_mode", ACTIVE_SESSION_KEY]).then((d) => { containerMode = !!d.uca_container_mode; if (shownSession === null) shownSession = d[ACTIVE_SESSION_KEY] || "session_main"; }).catch(() => {});
    if (typeof document !== "undefined") document.addEventListener("click", (e) => {
      if (!containerMode || !shownSession || shownSession === "session_main" || e.defaultPrevented || e.button !== 0) return;
      const a = e.target && e.target.closest && e.target.closest("a[href]");
      let u = null;
      try { u = a && new URL(a.href); } catch (_) { u = null; }
      if (!u || u.protocol !== "https:" || !/(^|\.)uca\.fr$/.test(u.hostname)) return;
      e.preventDefault();
      chrome.runtime.sendMessage({ type: "UCA_OPEN_IN_SESSION", url: u.href }).catch(() => {});
    }, true);
  }
  /* À appeler directement dans le clic (le navigateur refuse la demande après une fenêtre de saisie). */
  async function askAccess() {
    if (!inExtension() || containerMode) return true;
    try { return await chrome.permissions.request(ORIGINS); }
    catch (e) { try { return await chrome.permissions.contains(ORIGINS); } catch (_) { return false; } }
  }
  async function cookieMessage(type, id) {
    if (!inExtension()) return { ok: true };
    return (await chrome.runtime.sendMessage({ type, id })) || { ok: false, error: "L'extension n'a pas répondu : recharge-la." };
  }
  function refuse(message) { if (typeof alert === "function") alert(message); return false; }

  /* État de connexion de chaque session : { id: "connected" | "expired" | "never" } (extension et APK Android). */
  async function status() {
    if (root.AndroidUCA && typeof root.AndroidUCA.sessionCookieStatuses === "function") {
      try {
        const { sessions } = await ensureInitialized();
        const raw = root.AndroidUCA.sessionCookieStatuses(JSON.stringify(sessions.map((s) => s.id)));
        const parsed = JSON.parse(raw || "{}");
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch (_) { return {}; }
    }
    if (!inExtension()) return {};
    try { const a = await chrome.runtime.sendMessage({ type: "UCA_COOKIE_STATUS" }); return (a && a.ok && a.states) || {}; }
    catch (_) { return {}; }
  }
  /* « Se reconnecter » : ouvre la connexion de CETTE session (on bascule dessus d'abord si besoin). */
  async function reconnect(id) {
    const active = await getStorage([ACTIVE_SESSION_KEY]);
    if (active[ACTIVE_SESSION_KEY] !== id) await switchSession(id);
    try {
      if (root.AndroidUCA && root.AndroidUCA.requestSync) root.AndroidUCA.requestSync("login");
      else if (inExtension()) await chrome.runtime.sendMessage({ type: "UCA_SYNC_REQUEST", mode: "login" });
    } catch (_) { /* la page affichera l'échec */ }
    return true;
  }

  // Initialise l'environnement de sessions s'il n'existe pas encore
  async function ensureInitialized() {
    let { uca_sessions, uca_active_session_id } = await getStorage([SESSIONS_META_KEY, ACTIVE_SESSION_KEY]);
    let sessions = Array.isArray(uca_sessions) ? uca_sessions : [];

    if (!sessions.length) {
      const defaultId = "session_main";
      const currentData = await getStorage(SESSION_KEYS);
      // Rien n'est inventé : seulement le compte réel, avec les données déjà présentes (éventuellement aucune).
      const mainEvents = Array.isArray(currentData.uca_events) ? currentData.uca_events : [];

      const mainSession = {
        id: defaultId,
        name: "Mon compte principal",
        createdAt: Date.now(),
        lastActiveAt: Date.now(),
        eventCount: mainEvents.length,
        lastSync: currentData.uca_last_sync || null
      };

      sessions = [mainSession];
      uca_active_session_id = defaultId;

      await setStorage({
        [SESSIONS_META_KEY]: sessions,
        [ACTIVE_SESSION_KEY]: defaultId,
        [SESSION_DATA_PREFIX + defaultId]: currentData
      });
    }

    let namesFixed = false;
    sessions = sessions.map((s) => {
      if (s.id === "session_main" && (s.name === "Ami" || s.name === "Ami / 2e compte" || s.name === "Ancien compte principal")) {
        namesFixed = true;
        return { ...s, name: "Mon compte principal" };
      }
      if (s.id !== "session_main" && s.name === "Mon compte principal") {
        namesFixed = true;
        return { ...s, name: "Ancien compte principal" };
      }
      return s;
    });
    if (namesFixed) {
      await setStorage({ [SESSIONS_META_KEY]: sessions });
    }

    if (!uca_active_session_id || !sessions.some((s) => s.id === uca_active_session_id)) {
      uca_active_session_id = sessions[0].id;
      await setStorage({ [ACTIVE_SESSION_KEY]: uca_active_session_id });
    }
    tellApp(uca_active_session_id);
    tellSessionIds(sessions);

    return { sessions, activeId: uca_active_session_id };
  }

  // Sauvegarde un instantané des données de la session actuellement active
  async function saveActiveSnapshot() {
    const { sessions, activeId } = await ensureInitialized();
    const currentData = await getStorage(SESSION_KEYS);

    const evCount = Array.isArray(currentData.uca_events) ? currentData.uca_events.length : 0;
    const lastSync = currentData.uca_last_sync || null;

    // Mise à jour des métadonnées
    const updatedSessions = sessions.map((s) => {
      if (s.id === activeId) {
        return {
          ...s,
          lastActiveAt: Date.now(),
          eventCount: evCount,
          lastSync: lastSync || s.lastSync
        };
      }
      return s;
    });

    await setStorage({
      [SESSION_DATA_PREFIX + activeId]: currentData,
      [SESSIONS_META_KEY]: updatedSessions
    });
  }

  // Liste toutes les sessions avec le statut actuel
  async function getSessions() {
    const { sessions, activeId } = await ensureInitialized();
    const currentData = await getStorage(["uca_events", "uca_last_sync"]);
    const currentCount = Array.isArray(currentData.uca_events) ? currentData.uca_events.length : 0;
    const currentSync = currentData.uca_last_sync || null;

    return sessions.map((s) => ({
      ...s,
      isCurrent: s.id === activeId,
      eventCount: s.id === activeId ? currentCount : (s.eventCount || 0),
      lastSync: s.id === activeId ? (currentSync || s.lastSync) : s.lastSync
    }));
  }

  // Bascule d'une session à une autre (sauvegarde de la session courante puis chargement de la cible)
  async function switchSession(targetId) {
    const access = askAccess();   // avant toute attente : encore dans le clic
    const { sessions, activeId } = await ensureInitialized();
    if (activeId === targetId) return true;

    const targetSession = sessions.find((s) => s.id === targetId);
    if (!targetSession) throw new Error("Session introuvable : " + targetId);

    if (!(await access)) return refuse("Sans l'accès aux sites uca.fr, les connexions ne peuvent pas être séparées : la session n'a pas changé.");

    // 1. Sauvegarde des données de la session courante
    await saveActiveSnapshot();
    const cookies = await cookieMessage("UCA_COOKIE_SWITCH", targetId);
    if (!cookies.ok) return refuse(cookies.error);

    // 2. Chargement des données de la session cible. Les clés sont d'abord vidées : sans cela, une session vierge
    //    gardait les cours de classe, le cahier et le lien ADE de la session précédente.
    tellApp(targetId);
    await removeStorage(SESSION_KEYS);
    const targetKey = SESSION_DATA_PREFIX + targetId;
    const targetStorage = await getStorage([targetKey]);
    const targetData = targetStorage[targetKey];

    if (targetData && typeof targetData === "object") {
      // Restaure toutes les clés de données de la session cible
      await setStorage(targetData);
    } else {
      // Session vierge : réinitialise les données d'agenda pour démarrer à blanc
      const emptyState = {
        uca_events: [],
        uca_last_sync: null,
        uca_releve_notes: null,
        uca_releve_notes_sync: null,
        uca_moodle: null,
        uca_absences: null,
        uca_absence_track: null,
        uca_tasks: [],
        uca_moodle_tasks_seen: [],
        uca_notes: {},
        uca_grade_notes: {},
        uca_edt_changes: [],
        uca_activity: [],
        uca_activity_seen: Date.now()
      };
      await setStorage(emptyState);
    }

    // 3. Mise à jour de la session active
    const updatedSessions = sessions.map((s) => {
      if (s.id === targetId) {
        return { ...s, lastActiveAt: Date.now() };
      }
      return s;
    });

    await setStorage({
      [ACTIVE_SESSION_KEY]: targetId,
      [SESSIONS_META_KEY]: updatedSessions
    });

    // 4. Notification aux écouteurs et rechargement
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("uca_session_switched", { detail: { targetId, session: targetSession } }));
    }

    return true;
  }

  function cleanSessionName(name, fallback = "Ami / 2e compte") {
    const s = String(name || "").trim().slice(0, 40).replace(/[<>"'&]/g, "");
    return s || fallback;
  }

  // Crée une nouvelle session (espace vierge pour un ami ou un deuxième compte)
  async function createSession(name = "Ami / 2e compte", initialData = null) {
    // Téléphone dont le WebView ne sépare pas les connexions : on le dit AVANT de créer la session, pas au premier échec.
    try { if (root.AndroidUCA && root.AndroidUCA.sessionsSupported && !root.AndroidUCA.sessionsSupported()) throw new Error(WEBVIEW_TOO_OLD); } catch (e) { if (e && e.message === WEBVIEW_TOO_OLD) throw e; }
    const { sessions } = await ensureInitialized();
    await saveActiveSnapshot();

    const newId = "session_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6);
    const count = initialData && Array.isArray(initialData.uca_events) ? initialData.uca_events.length : 0;

    const safeName = cleanSessionName(name, "Ami / 2e compte");
    const newSession = {
      id: newId,
      name: safeName,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
      eventCount: count,
      lastSync: (initialData && initialData.uca_last_sync) || null
    };

    const nextSessions = [...sessions, newSession];

    const writes = {
      [SESSIONS_META_KEY]: nextSessions,
      [SESSION_DATA_PREFIX + newId]: initialData || {
        uca_events: [],
        uca_last_sync: null,
        uca_releve_notes: null,
        uca_releve_notes_sync: null,
        uca_moodle: null,
        uca_absences: null,
        uca_tasks: [],
        uca_moodle_tasks_seen: [],
        uca_notes: {},
        uca_grade_notes: {},
        uca_edt_changes: [],
        uca_activity: []
      }
    };
    await setStorage(writes);

    // Bascule immédiatement sur la nouvelle session
    await switchSession(newId);

    return newSession;
  }

  // Renomme une session
  async function renameSession(id, newName) {
    const { sessions } = await ensureInitialized();
    const cleanName = cleanSessionName(newName, "");
    if (!cleanName) throw new Error("Le nom de session ne peut pas être vide ou contenir des caractères interdits.");

    const updated = sessions.map((s) => (s.id === id ? { ...s, name: cleanName } : s));
    await setStorage({ [SESSIONS_META_KEY]: updated });
    return true;
  }

  // Supprime une session
  async function deleteSession(id) {
    const { sessions, activeId } = await ensureInitialized();
    if (sessions.length <= 1) {
      throw new Error("Impossible de supprimer la seule session existante.");
    }

    // Si on supprime la session active, on bascule d'abord sur une autre
    if (activeId === id) {
      const other = sessions.find((s) => s.id !== id);
      if (other) {
        await switchSession(other.id);
      }
    }

    const nextSessions = sessions.filter((s) => s.id !== id);
    await removeStorage([SESSION_DATA_PREFIX + id]);
    await cookieMessage("UCA_COOKIE_FORGET", id);
    try { if (root.AndroidUCA && root.AndroidUCA.forgetSession) root.AndroidUCA.forgetSession(id); } catch (_) {}
    await setStorage({ [SESSIONS_META_KEY]: nextSessions });
    return true;
  }

  // Bascule une session secondaire en compte principal (échange avec session_main)
  async function promoteToMain(targetId) {
    const access = askAccess();
    const { sessions } = await ensureInitialized();
    if (!targetId || targetId === "session_main") return true;

    const mainSession = sessions.find((s) => s.id === "session_main");
    const targetSession = sessions.find((s) => s.id === targetId);
    if (!mainSession || !targetSession) throw new Error("Session introuvable : " + targetId);

    if (!(await access)) return refuse("Sans l'accès aux sites uca.fr, les connexions ne peuvent pas être séparées : la session n'a pas changé.");

    await saveActiveSnapshot();
    const cookies = await cookieMessage("UCA_COOKIE_PROMOTE", targetId);
    if (!cookies.ok) return refuse(cookies.error);
    try { if (root.AndroidUCA && root.AndroidUCA.promoteSession) root.AndroidUCA.promoteSession(targetId); } catch (_) {}

    const mainKey = SESSION_DATA_PREFIX + "session_main";
    const targetKey = SESSION_DATA_PREFIX + targetId;
    const stored = await getStorage([mainKey, targetKey]);
    const nextMainData = (stored[targetKey] && typeof stored[targetKey] === "object") ? stored[targetKey] : { uca_events: [], uca_last_sync: null };
    const nextTargetData = (stored[mainKey] && typeof stored[mainKey] === "object") ? stored[mainKey] : { uca_events: [], uca_last_sync: null };

    const promotedName = (targetSession.name === "Ami" || targetSession.name === "Ami / 2e compte" || targetSession.name === "Ancien compte principal")
      ? "Mon compte principal"
      : targetSession.name;
    const demotedName = mainSession.name === "Mon compte principal" ? "Ancien compte principal" : mainSession.name;

    const promoted = { ...targetSession, id: "session_main", name: promotedName, lastActiveAt: Date.now() };
    const demoted = { ...mainSession, id: targetId, name: demotedName };
    const others = sessions.filter((s) => s.id !== "session_main" && s.id !== targetId);
    const nextSessions = [promoted, demoted, ...others];

    tellApp("session_main");
    await removeStorage(SESSION_KEYS);
    await setStorage(nextMainData);
    await setStorage({
      [mainKey]: nextMainData,
      [targetKey]: nextTargetData,
      [ACTIVE_SESSION_KEY]: "session_main",
      [SESSIONS_META_KEY]: nextSessions
    });
    tellSessionIds(nextSessions);

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("uca_session_switched", { detail: { targetId: "session_main", session: promoted } }));
    }
    return true;
  }

  // Expose l'API globale
  root.UCA_SESSIONS = {
    getAll: getSessions,
    getActive: async () => {
      const all = await getSessions();
      return all.find((s) => s.isCurrent) || all[0];
    },
    switchSession,
    createSession,
    renameSession,
    deleteSession,
    promoteToMain,
    saveActiveSnapshot,
    askAccess,
    status,
    reconnect,
    generateSampleEvents,
  };

})(typeof self !== "undefined" ? self : this);
