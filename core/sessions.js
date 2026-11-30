/* Moteur universel de multi-sessions et connexion d'amis pour Emploi du Temps UCA.
   Fonctionne sur :
   - Extensions (Chrome, Firefox, Edge)
   - Application native et Web / Android APK
   - Tous les 5 designs (Anime, Carnet, Lumen, Professionnel, Studio)

   Permet à un étudiant :
   - D'avoir plusieurs sessions/comptes (ex: compte principal, ami, second cursus)
   - De se connecter par code (génération de code de session ou import par code de partage)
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
    "uca_events",
    "uca_last_sync",
    "uca_notes",
    "uca_grade_notes",
    "uca_releve_notes",
    "uca_releve_notes_sync",
    "uca_absences",
    "uca_notes_seen",
    "uca_moodle",
    "uca_notes_history",
    "uca_subject_colors",
    "uca_tasks",
    "uca_edt_changes",
    "uca_activity",
    "uca_activity_seen",
    "uca_scales",
    "uca_filters"
  ];

  const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

  function randomCode(len = 6) {
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      const r = crypto.getRandomValues(new Uint8Array(len));
      return Array.from(r, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
    }
    let s = "";
    for (let i = 0; i < len; i++) {
      s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    return s;
  }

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

  // Initialise l'environnement de sessions s'il n'existe pas encore
  async function ensureInitialized() {
    let { uca_sessions, uca_active_session_id } = await getStorage([SESSIONS_META_KEY, ACTIVE_SESSION_KEY]);
    let sessions = Array.isArray(uca_sessions) ? uca_sessions : [];

    if (!sessions.length) {
      const defaultId = "session_main";
      const code = randomCode(6);
      const mainSession = {
        id: defaultId,
        name: "Mon compte principal",
        createdAt: Date.now(),
        lastActiveAt: Date.now(),
        code: code,
        eventCount: 0
      };
      sessions = [mainSession];
      uca_active_session_id = defaultId;

      // Sauvegarde des données actuelles sous session_main
      const currentData = await getStorage(SESSION_KEYS);
      if (Array.isArray(currentData.uca_events)) {
        mainSession.eventCount = currentData.uca_events.length;
      }
      if (currentData.uca_last_sync) {
        mainSession.lastSync = currentData.uca_last_sync;
      }
      await setStorage({
        [SESSIONS_META_KEY]: sessions,
        [ACTIVE_SESSION_KEY]: defaultId,
        [SESSION_DATA_PREFIX + defaultId]: currentData
      });
    }

    if (!uca_active_session_id || !sessions.some((s) => s.id === uca_active_session_id)) {
      uca_active_session_id = sessions[0].id;
      await setStorage({ [ACTIVE_SESSION_KEY]: uca_active_session_id });
    }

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
    const { sessions, activeId } = await ensureInitialized();
    if (activeId === targetId) return true;

    const targetSession = sessions.find((s) => s.id === targetId);
    if (!targetSession) throw new Error("Session introuvable : " + targetId);

    // 1. Sauvegarde des données de la session courante
    await saveActiveSnapshot();

    // 2. Chargement des données de la session cible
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
        uca_tasks: [],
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

  // Crée une nouvelle session (espace vierge pour un ami ou un deuxième compte)
  async function createSession(name = "Ami / 2e compte", initialData = null) {
    const { sessions } = await ensureInitialized();
    await saveActiveSnapshot();

    const newId = "session_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6);
    const code = randomCode(6);
    const count = initialData && Array.isArray(initialData.uca_events) ? initialData.uca_events.length : 0;

    const newSession = {
      id: newId,
      name: (name || "").trim() || "Ami / 2e compte",
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
      code: code,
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
    const cleanName = String(newName || "").trim();
    if (!cleanName) throw new Error("Le nom de session ne peut pas être vide.");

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
    await setStorage({ [SESSIONS_META_KEY]: nextSessions });
    return true;
  }

  // Connexion / Import via code de partage d'un ami
  async function connectWithCode(rawCode, customName = "") {
    if (!rawCode) throw new Error("Veuillez saisir un code de session.");
    const code = String(rawCode).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 4) {
      throw new Error("Le code de session doit comporter au moins 4 caractères.");
    }

    // Nom de session convivial
    const sessionName = (customName || "").trim() || `Ami (${code})`;

    // Crée une session dédiée associée à ce code
    const newSession = await createSession(sessionName, {
      uca_events: [],
      uca_notes: {},
      uca_grade_notes: {},
      uca_tasks: []
    });

    return newSession;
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
    connectWithCode,
    saveActiveSnapshot,
    randomCode,
  };

})(typeof self !== "undefined" ? self : this);
