(function () {
"use strict";

/* Chaque réglage : clé de UCA_SETTINGS_DEFAULTS, type "select" (options [valeur, libellé])
   "language" (drapeaux, core/lang.js) ou "switch". Ajouter un réglage = ajouter une ligne ici + sa valeur par défaut. */
const SECTIONS = [
  { title: "Langue", slot: "langSection", fields: [   // tout en haut de la page
    { key: "language", type: "language", label: "Langue de l'application", hint: "Langue de l'extension et des applications. « Automatique » suit la langue de ton appareil." },
  ] },
  { title: "Affichage", fields: [
    { key: "startView", type: "select", label: "Vue à l'ouverture", hint: "« Automatique » : Semaine sur ordinateur (5 jours si rien aujourd'hui), Liste sur téléphone.",
      options: [["auto", "Automatique"], ["list", "Liste (jour)"], ["day", "Jour (blocs)"], ["3day", "3 jours"], ["5day", "5 jours"], ["6day", "6 jours"], ["week", "Semaine"], ["month", "Mois"]] },
    { key: "hideWeekend", type: "switch", label: "Masquer le week-end", hint: "Vue Semaine : samedi et dimanche n'apparaissent que s'il y a cours." },
    { key: "compactCards", type: "switch", label: "Blocs de cours compacts", hint: "Masque le nom de l'enseignant dans les blocs de l'agenda (il reste dans le détail du cours)." },
    { key: "noteNewDays", type: "select", label: "Nouvelles notes en orange", hint: "Une note nouvelle (ou modifiée) reste orange pendant ce délai, puis jaune pendant le même délai.",
      options: [[1, "1 jour"], [2, "2 jours"], [3, "3 jours"], [5, "5 jours"], [7, "7 jours"]] },
  ] },
  { title: "Design automatique", fields: [
    { key: "themeMode", type: "select", label: "Mode clair ou sombre", hint: "Le sombre repose les yeux le soir. Il s'applique à tous les designs, à la page de choix du design et aux Paramètres.",
      options: [["", "Comme le design"], ["light", "☀️ Clair"], ["dark", "🌙 Sombre"], ["system", "Comme l'appareil"]] },
    { key: "autoDesign", type: "switch", label: "Suivre le thème clair/sombre du système", hint: "Le design change tout seul quand ton ordinateur ou ton téléphone passe du clair au sombre. Quand c'est activé, il remplace le design choisi à la main." },
    { key: "designLight", type: "select", label: "Design en thème clair", optionsFrom: "designs", options: [] },
    { key: "designDark", type: "select", label: "Design en thème sombre", optionsFrom: "designs", options: [] },
    { key: "designPicker", type: "designPicker", label: "Choisir mon thème", hint: "Regarde chaque design en images (agenda, notes, téléphone…) puis choisis-le : maintenant, pour le thème clair ou pour le thème sombre." },
  ] },
  { title: "Coefficients des notes Moodle", fields: [
    { key: "coeffPresets", type: "coeffs", label: "Coefficients souvent utilisés", hint: "Moodle ne donne pas les coefficients. Enregistre ici ceux qui reviennent souvent (3, 3,5, 10…) : ils sont proposés en un clic à côté de « Valider la note »." },
  ] },
  { title: "Comptes & Sessions", fields: [
    { key: "sessionsManager", type: "sessions", label: "Multi-comptes & Sessions", hint: "Connectez un ami ou un deuxième compte ENT/Odin. Vous pouvez jongler entre vos sessions en un clic depuis l'agenda ou ici." },
    { ext: true, key: "keepLogin", type: "switch", label: "Rester connecté après la fermeture du navigateur", hint: "Quand tu fermes puis rouvres le navigateur, ta session (et celles de tes amis) retrouvent leur connexion : pas besoin de te reconnecter. Les connexions sont copiées sur cet appareil, chiffrées, pendant 7 jours au plus ; elles sont effacées à la déconnexion. Désactivé, tu te reconnectes à chaque ouverture du navigateur." },
    { ext: true, key: "vaultPin", type: "vaultPin", label: "Phrase secrète sur le coffre de cookies", hint: "Optionnel : ajoute une phrase secrète (PBKDF2 + AES-GCM) pour protéger les cookies enregistrés si quelqu'un d'autre utilise ce PC." },
    { ext: true, key: "forceRelogin", type: "forceRelogin", label: "Forcer la reconnexion", hint: "Ferme la connexion de toutes les sessions et efface les copies : la prochaine synchronisation te demande de te reconnecter. Tes données (cours, notes, absences) sont gardées." },
  ] },
  { title: "Rappels et synchronisation", fields: [
    { notif: true, ext: true, key: "remindersEnabled", type: "switch", label: "Rappel avant chaque cours", hint: "Notification avec la matière et la salle." },
    { notif: true, key: "reminderList", type: "multi", label: "Délais du rappel", hint: "Coche un ou plusieurs délais : tu reçois une notification pour chacun. Au moins un reste coché.",
      options: [[5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"], [60, "1 h"], [120, "2 h"], [1440, "1 jour"]] },
    { ext: true, key: "autoSyncHours", type: "select", label: "Synchronisation automatique",
      hint: "En arrière-plan, tant que ta session Odin est valide. Si elle a expiré, rien ne s'ouvre : l'icône affiche « ! » et tu te reconnectes quand tu veux.",
      options: [[0, "Désactivée"], [1, "Toutes les heures"], [3, "Toutes les 3 h"], [6, "Toutes les 6 h"], [12, "Toutes les 12 h"]] },
    { ext: true, key: "badgeMode", type: "select", label: "Pastille sur l'icône",
      hint: "« 25m » quand un cours commence dans moins d'une heure, sinon l'heure (« 14h »).",
      options: [["next", "Prochain cours du jour"], ["remaining", "Cours restants aujourd'hui"], ["off", "Aucune"]] },
  ] },
  { title: "Alertes", fields: [
    { notif: true, ext: true, key: "notifyEdtChanges", type: "switch", label: "Changement d'emploi du temps", hint: "Cours ajouté, annulé, déplacé ou changement de salle, détecté à chaque synchro. Les cours concernés sont aussi marqués dans l'agenda pendant 7 jours." },
    { notif: true, ext: true, key: "statusWatch", type: "switch", label: "Surveiller Odin en arrière-plan", hint: "Teste Odin et la connexion toutes les 5 minutes et te prévient quand ils tombent en panne, puis quand ils reviennent." },
    { notif: true, ext: true, key: "taskReminders", type: "switch", label: "Devoirs et examens la veille", hint: "Une notification la veille à 18 h pour chaque devoir à rendre (liste Devoirs) et chaque examen de ton emploi du temps." },
    { app: true, key: "pinNext", type: "pinNext", label: "Notification « prochain cours »", hint: "Garde le prochain cours (ou « Examen dans X h ») dans tes notifications. Mise à jour à chaque ouverture de l'app, pas en continu : l'app n'a pas de serveur qui peut la réveiller. Autorisation demandée à l'activation." },
    { key: "absenceAlert", type: "select", label: "Alerte d'absences non justifiées", hint: "Quand ce nombre est atteint : message dans le panneau Absences et notification. Désactivée par défaut.",
      options: [[0, "Désactivée"], [2, "À 2 absences"], [3, "À 3 absences"], [4, "À 4 absences"], [5, "À 5 absences"], [6, "À 6 absences"], [8, "À 8 absences"], [10, "À 10 absences"]] },
    { key: "activityKeepDays", type: "select", label: "Conserver les notifications de la cloche", hint: "Les notifications que tu as « gardées » ne sont jamais supprimées ; les autres disparaissent après ce délai.",
      options: [[7, "7 jours"], [14, "14 jours"], [30, "30 jours"], [90, "90 jours"], [0, "Illimité"]] },
    { ext: true, key: "moodleNotes", type: "switch", label: "Notes Moodle", hint: "Cherche tes notes sur Moodle à chaque synchro. Chaque nouvelle note te demande de la valider ou de la refuser : seules les notes validées entrent dans ton tableau et tes moyennes (les contrôles fictifs de Moodle restent ignorés)." },
    { notif: true, ext: true, key: "notifyNewGrades", type: "switch", label: "Nouvelle note", hint: "Notification quand une note apparaît (ou change) dans ton relevé." },
  ] },
];

// Réinitialiser l'agenda : vide les données synchronisées (cours, notes perso, absences, relevé,
// changements d'EDT), jamais les réglages ni le design. Une sauvegarde est gardée 10 min pour
// pouvoir annuler (uca_reset_backup, hors uca_settings : jamais exportée ni dans un lien de partage).
const RESET_KEYS = ["uca_events", "uca_last_sync", "uca_notes", "uca_grade_notes", "uca_absences", "uca_absences_sync",
  "uca_releve_notes", "uca_releve_notes_sync", "uca_notes_seen", "uca_moodle", "uca_moodle_report", "uca_moodle_checkpoint", "uca_notes_history", "uca_tasks", "uca_absence_alert", "uca_edt_changes", "uca_activity", "uca_activity_seen", "uca_scales", "uca_app_imported_at", "uca_app_exported_at"];
const UNDO_WINDOW_MS = 10 * 60 * 1000;

function $(id) { return document.getElementById(id); }
const SESSION_STATE_TEXT = { connected: "Connectée", expired: "Connexion expirée", never: "Jamais connectée" };
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

/* Paramètres suit le design déjà choisi (extension et app) : couleurs reprises de
   designs.json (préparées pour les pages app/app.css, voir core/env.js, réutilisées ici
   avec les noms de variables de settings.html). */
function paintDesignColors() {
  chrome.storage.local.get("uca_design", ({ uca_design }) => {
    if (!uca_design) return;
    fetch(chrome.runtime.getURL("designs/designs.json")).then((r) => r.json()).then((designs) => {
      const design = designs.find((d) => d.id === uca_design);
      if (!design) return;
      // Mode forcé (clair ou sombre) opposé à la palette habituelle du design : on prend sa palette « previewAlt ».
      const want = window.UCA_THEME ? UCA_THEME.wanted() : "";
      const dark = (c) => parseInt(c.slice(1, 3), 16) + parseInt(c.slice(3, 5), 16) + parseInt(c.slice(5, 7), 16) < 384;
      const p = want && design.previewAlt && dark(design.preview.background) !== (want === "dark") ? design.previewAlt : design.preview;
      const root = document.documentElement.style;
      [["--bg", "background"], ["--surface", "surface"], ["--border", "border"], ["--text", "text"],
        ["--text-dim", "textDim"], ["--focus", "accent"], ["--on-focus", "onAccent"]].forEach(([cssVar, key]) => {
        if (p[key]) root.setProperty(cssVar, p[key]);
      });
    }).catch(() => {});
  });
}
paintDesignColors();
document.addEventListener("uca-theme", paintDesignColors);

let savedTimer = 0;
function flashSaved() {
  $("saved").classList.add("show");
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => $("saved").classList.remove("show"), 1200);
}
function save(key, value) { UCA_saveSettings({ [key]: value }).then(flashSaved); }

function sessionsControl() {
  const wrap = el("div", "sessions-ctrl");
  wrap.id = "f-sessionsManager";

  async function refresh() {
    wrap.innerHTML = "";
    if (typeof UCA_SESSIONS === "undefined") {
      wrap.innerHTML = '<div class="hint">Module de sessions non chargé.</div>';
      return;
    }
    const [sessions, active, states] = await Promise.all([
      UCA_SESSIONS.getAll(),
      UCA_SESSIONS.getActive(),
      UCA_SESSIONS.status()
    ]);

    const toolbar = el("div", "sessions-toolbar");
    const btnNew = el("button", "upd-btn primary", "+ Ajouter une session");
    btnNew.type = "button";
    btnNew.onclick = async () => {
      if (!(await UCA_SESSIONS.askAccess())) { alert("Sans l'accès aux sites uca.fr, les connexions ne peuvent pas être séparées."); return; }
      const name = prompt("Nom de la nouvelle session (ex: Ami, Thomas, Second compte) :", "Ami");
      if (!name || !name.trim()) return;
      try {
        await UCA_SESSIONS.createSession(name.trim());
        location.reload();
      } catch (err) {
        alert(err.message || "Erreur lors de la création de la session.");
      }
    };

    toolbar.append(btnNew);
    wrap.appendChild(toolbar);

    const listEl = el("div", "sessions-list");
    sessions.forEach((s) => {
      const item = el("div", "session-item" + (s.isCurrent ? " active-session" : ""));
      const info = el("div", "session-info");
      const titleRow = el("div", "session-title-row");
      titleRow.append(el("span", "session-icon", "👤"), el("span", "session-name", s.name || "Session"));
      if (s.id === "session_main") {
        titleRow.appendChild(el("span", "session-badge-main", "★ Principal"));
      }
      if (s.isCurrent) {
        titleRow.appendChild(el("span", "session-badge-active", "✓ Session active"));
      }
      const state = states && states[s.id];
      if (state) titleRow.appendChild(el("span", "session-state " + state, SESSION_STATE_TEXT[state]));
      info.appendChild(titleRow);

      const sub = el("div", "session-sub");
      const evCount = s.eventCount != null ? `${s.eventCount} cours` : "Données locales";
      sub.textContent = evCount;
      info.appendChild(sub);

      const actions = el("div", "session-actions");

      if (!s.isCurrent) {
        const btnSwitch = el("button", "upd-btn primary", "Basculer");
        btnSwitch.type = "button";
        btnSwitch.title = "Passer sur cette session";
        btnSwitch.onclick = async () => {
          btnSwitch.disabled = true;
          btnSwitch.textContent = "Bascule…";
          await UCA_SESSIONS.switchSession(s.id);
          location.reload();
        };
        actions.appendChild(btnSwitch);
      }

      if (state === "expired" || state === "never") {
        const btnRe = el("button", "upd-btn primary session-reconnect", "Se reconnecter");
        btnRe.type = "button";
        btnRe.title = "Ouvre la connexion UCA de cette session";
        btnRe.onclick = async () => { btnRe.disabled = true; btnRe.textContent = "Ouverture…"; await UCA_SESSIONS.reconnect(s.id); setTimeout(() => location.reload(), 800); };
        actions.appendChild(btnRe);
      }

      if (s.id !== "session_main") {
        const btnMain = el("button", "upd-btn", "Passer en principal");
        btnMain.type = "button";
        btnMain.title = "Définir ce compte comme compte principal";
        btnMain.onclick = async () => {
          btnMain.disabled = true;
          btnMain.textContent = "Bascule…";
          try {
            const ok = await UCA_SESSIONS.promoteToMain(s.id);
            if (ok) location.reload();
            else { btnMain.disabled = false; btnMain.textContent = "Passer en principal"; }
          } catch (err) {
            alert(err.message || "Impossible de basculer ce compte en principal.");
            btnMain.disabled = false;
            btnMain.textContent = "Passer en principal";
          }
        };
        actions.appendChild(btnMain);
      }

      const btnRename = el("button", "upd-btn", "Renommer");
      btnRename.type = "button";
      btnRename.onclick = async () => {
        const newName = prompt("Nouveau nom pour cette session :", s.name);
        if (!newName || !newName.trim() || newName.trim() === s.name) return;
        await UCA_SESSIONS.renameSession(s.id, newName.trim());
        await refresh();
      };
      actions.appendChild(btnRename);

      if (sessions.length > 1) {
        const btnDel = el("button", "upd-btn danger", "Supprimer");
        btnDel.type = "button";
        btnDel.onclick = async () => {
          if (!confirm(`Supprimer définitivement la session "${s.name}" ? Toutes ses données associées seront effacées.`)) return;
          await UCA_SESSIONS.deleteSession(s.id);
          location.reload();
        };
        actions.appendChild(btnDel);
      }

      item.append(info, actions);
      listEl.appendChild(item);
    });

    wrap.appendChild(listEl);

    const out = el("button", "upd-btn danger sessions-logout", "Déconnexion"); out.type = "button"; out.id = "sessionsLogoutBtn";
    out.title = "Déconnecter mon compte UCA : garder ou supprimer mes données";
    out.onclick = openLogout;
    wrap.appendChild(out);
  }

  refresh();
  return wrap;
}

function control(field, value) {
  if (field.type === "sessions") return sessionsControl();
  if (field.type === "language") { const w = UCA_LANG.picker(value || "auto", (v) => save(field.key, v)); w.id = "f-" + field.key; return w; }
  if (field.type === "coeffs") { const w = UCA_coeffEditor(value, (list) => save(field.key, list)); w.id = "f-" + field.key; return w; }
  if (field.type === "pinNext") {
    const wrap = el("label", "switch");
    const input = el("input"); input.type = "checkbox"; input.checked = !!value && typeof Notification !== "undefined" && Notification.permission === "granted"; input.id = "f-" + field.key;
    input.addEventListener("change", async () => {
      if (input.checked && Notification.permission !== "granted") {
        const res = await Notification.requestPermission().catch(() => "denied");
        if (res !== "granted") { input.checked = false; return; }
      }
      save(field.key, input.checked);
    });
    wrap.append(input, el("span"));
    return wrap;
  }
  if (field.type === "multi") {
    // Plusieurs choix : boutons à cocher ; au moins un reste actif. Écrit la liste complète et, pour les anciens lecteurs, le plus court délai.
    const wrap = el("div", "multi-ctl"); wrap.id = "f-" + field.key; wrap.setAttribute("role", "group"); wrap.setAttribute("aria-label", field.label);
    let chosen = (Array.isArray(value) ? value : []).map(Number);
    const buttons = [];
    const paint = () => buttons.forEach(([v, b]) => { const on = chosen.includes(v); b.setAttribute("aria-pressed", String(on)); b.classList.toggle("on", on); });
    field.options.forEach(([v, l]) => {
      const b = el("button", "multi-chip", l); b.type = "button"; b.dataset.value = String(v);
      b.addEventListener("click", () => {
        const next = chosen.includes(v) ? chosen.filter((x) => x !== v) : chosen.concat(v);
        if (!next.length) return;   // au moins un délai
        chosen = next.sort((a, c) => c - a); paint();
        UCA_saveSettings({ [field.key]: chosen, reminderMinutes: Math.min.apply(null, chosen) }).then(flashSaved);
      });
      buttons.push([v, b]); wrap.appendChild(b);
    });
    paint();
    return wrap;
  }
  if (field.type === "vaultPin") {
    const wrap = el("div", "vault-pin-ctrl");
    wrap.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;align-items:center;";
    const status = el("span", "", "Chargement…");
    status.style.cssText = "font-size:12px;color:var(--text-dim);";
    const btnSet = el("button", "upd-btn", "Définir une phrase secrète"); btnSet.type = "button"; btnSet.id = "f-vaultPin";
    const btnUnlock = el("button", "upd-btn", "Déverrouiller"); btnUnlock.type = "button"; btnUnlock.hidden = true;
    const refresh = async () => {
      try {
        const st = await chrome.runtime.sendMessage({ type: "UCA_VAULT_STATUS" });
        if (!st || !st.ok) { status.textContent = "Indisponible"; return; }
        status.textContent = st.protected ? (st.locked ? "🔒 Verrouillé" : "🔓 Protégé et déverrouillé") : "Clé locale automatique";
        btnSet.textContent = st.protected ? "Modifier / retirer la phrase" : "Définir une phrase secrète";
        btnUnlock.hidden = !st.locked;
      } catch (_) { status.textContent = "Indisponible"; }
    };
    btnSet.addEventListener("click", async () => {
      const st = await chrome.runtime.sendMessage({ type: "UCA_VAULT_STATUS" }).catch(() => null);
      let oldPin = "";
      if (st && st.protected) {
        oldPin = prompt("Phrase secrète actuelle :");
        if (oldPin === null) return;
      }
      const pin = prompt("Nouvelle phrase secrète pour le coffre de cookies (8 caractères au moins ; laisse vide pour revenir à la clé automatique) :");
      if (pin === null) return;
      const r = await chrome.runtime.sendMessage({ type: "UCA_VAULT_SET_PIN", pin, oldPin }).catch(() => null);
      status.textContent = r && r.ok ? (r.protected ? "Phrase secrète enregistrée ✓" : "Protection par phrase retirée ✓") : (r && r.error) || "Échec";
      setTimeout(refresh, 900);
    });
    btnUnlock.addEventListener("click", async () => {
      const pin = prompt("Entre ta phrase secrète pour restaurer les sessions :");
      if (!pin) return;
      const r = await chrome.runtime.sendMessage({ type: "UCA_VAULT_UNLOCK", pin }).catch(() => null);
      status.textContent = r && r.ok ? "Coffre déverrouillé ✓" : (r && r.error) || "Phrase incorrecte";
      setTimeout(refresh, 900);
    });
    wrap.append(btnSet, btnUnlock, status);
    refresh();
    return wrap;
  }
  if (field.type === "forceRelogin") {
    const b = el("button", "upd-btn danger", "Forcer la reconnexion"); b.type = "button"; b.id = "f-forceRelogin";
    b.addEventListener("click", async () => {
      if (!confirm("Fermer la connexion de toutes les sessions ? Tes données sont gardées ; il faudra te reconnecter à la prochaine synchronisation.")) return;
      b.disabled = true; b.textContent = "Déconnexion…";
      let ok = false;
      try { ok = !!((await chrome.runtime.sendMessage({ type: "UCA_LOGOUT_REQUEST" })) || {}).ok; } catch (e) { ok = false; }
      b.textContent = ok ? "Connexions fermées ✓" : "Échec : réessaie";
      setTimeout(() => { b.disabled = false; b.textContent = "Forcer la reconnexion"; if (ok) location.reload(); }, 1600);
    });
    return b;
  }
  if (field.type === "designPicker") {
    const b = el("button", "dp-open", "🎨 Choisir mon thème"); b.type = "button"; b.id = "f-designPicker";
    b.addEventListener("click", () => openDesignPicker(b));
    return b;
  }
  if (field.type === "switch") {
    const wrap = el("label", "switch");
    const input = el("input"); input.type = "checkbox"; input.checked = !!value; input.id = "f-" + field.key;
    input.addEventListener("change", () => save(field.key, input.checked));
    wrap.append(input, el("span"));
    return wrap;
  }
  const select = el("select"); select.id = "f-" + field.key;
  field.options.forEach(([v, l]) => { const o = el("option", "", l); o.value = String(v); select.appendChild(o); });
  select.value = String(value);
  select.addEventListener("change", () => {
    const raw = select.value;
    save(field.key, typeof UCA_SETTINGS_DEFAULTS[field.key] === "number" ? Number(raw) : raw);
  });
  return select;
}

let DESIGN_OPTIONS = [], DESIGNS = [];
/* Le vrai agenda du design, avec les données de l'appareil, en lecture seule : rien n'est choisi tant qu'on ne clique pas
   sur « Utiliser maintenant ». */
function openDesignPreview(d, from) {
  const o = el("div", "dp-overlay"); o.id = "dpPreview"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); o.setAttribute("aria-label", "Aperçu : " + (d.name || d.id));
  o.style.zIndex = "1001";
  const box = el("div", "dp-box"); box.style.cssText = "display:flex;flex-direction:column;height:92vh;width:min(1200px,96vw);max-width:96vw;";
  const head = el("div", "dp-head"), back = el("button", "dp-close", "← Retour"); back.type = "button";
  head.append(el("h2", "", "Aperçu : " + (d.name || d.id)), back);
  const frame = el("iframe"); frame.title = "Aperçu du design " + (d.name || d.id); frame.src = chrome.runtime.getURL(d.folder + "/agenda.html?apercu=1");
  frame.tabIndex = -1; frame.style.cssText = "flex:1;width:100%;border:1px solid rgba(127,127,127,.5);border-radius:10px;pointer-events:none;background:#fff;";
  box.append(head, frame); o.appendChild(box);
  const shut = () => { window.removeEventListener("keydown", onKey, true); o.remove(); if (document.contains(from)) from.focus(); };
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); shut(); } };
  window.addEventListener("keydown", onKey, true);
  back.addEventListener("click", shut);
  o.addEventListener("click", (e) => { if (e.target === o) shut(); });
  document.body.appendChild(o); back.focus();
}
/* Galerie « Choisir mon thème » : pour chaque design, ses images (agenda, notes, popup, téléphone…) et trois boutons :
   l'utiliser maintenant, le prendre pour le thème clair, le prendre pour le thème sombre. */
function openDesignPicker(from) {
  const old = $("dpOverlay"); if (old) old.remove();
  const o = el("div", "dp-overlay"); o.id = "dpOverlay"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true"); o.setAttribute("aria-label", "Choisir mon thème");
  const box = el("div", "dp-box"), head = el("div", "dp-head"), close = el("button", "dp-close", "✕ Fermer"); close.type = "button";
  head.append(el("h2", "", "Choisir mon thème"), close); box.appendChild(head);
  const note = el("p", "dp-note", "Clique sur une miniature pour l'agrandir. « Utiliser maintenant » change tout de suite ton design."); box.appendChild(note);
  const grid = el("div", "dp-grid"); box.appendChild(grid);
  const shut = () => { document.removeEventListener("keydown", onKey, true); o.remove(); if (from && document.contains(from)) from.focus(); };
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); } };
  close.addEventListener("click", shut); o.addEventListener("click", (e) => { if (e.target === o) shut(); });
  document.addEventListener("keydown", onKey, true);
  Promise.all([UCA_getSettings(), chrome.storage.local.get("uca_design")]).then(([st, cur]) => {
    const flag = (txt) => { const f = el("span", "dp-flag", txt); return f; };
    DESIGNS.forEach((d) => {
      const card = el("article", "dp-card"); card.dataset.design = d.id;
      const shots = d.screenshots || [];
      const main = el("img", "dp-main"); main.alt = shots[0] ? shots[0].label : d.name; if (shots[0]) main.src = chrome.runtime.getURL(shots[0].src); main.loading = "lazy";
      const cap = el("div", "dp-cap", shots[0] ? shots[0].label : "");
      const thumbs = el("div", "dp-thumbs");
      shots.forEach((sh, i) => {
        const t = el("button", "dp-thumb"); t.type = "button"; t.setAttribute("aria-label", sh.label); t.title = sh.label;
        const im = el("img"); im.src = chrome.runtime.getURL(sh.src); im.alt = ""; im.loading = "lazy"; t.appendChild(im);
        t.addEventListener("click", () => { main.src = im.src; main.alt = sh.label; cap.textContent = sh.label; thumbs.querySelectorAll(".dp-thumb").forEach((x) => x.classList.toggle("on", x === t)); });
        if (!i) t.classList.add("on"); thumbs.appendChild(t);
      });
      const title = el("h3", "", d.name || d.id), desc = el("p", "dp-desc", d.description || "");
      const flags = el("div", "dp-flags");
      if (cur.uca_design === d.id) flags.appendChild(flag("Design actuel"));
      if (st.designLight === d.id) flags.appendChild(flag("Thème clair"));
      if (st.designDark === d.id) flags.appendChild(flag("Thème sombre"));
      const acts = el("div", "dp-acts");
      const now = el("button", "dp-now", "Utiliser maintenant"), lt = el("button", "", "☀ Pour le thème clair"), dk = el("button", "", "🌙 Pour le thème sombre");
      [now, lt, dk].forEach((b) => { b.type = "button"; });
      now.addEventListener("click", () => { chrome.runtime.sendMessage({ type: "UCA_SET_DESIGN", id: d.id }, (res) => { if (res && res.ok) { flashSaved(); shut(); } }); });
      lt.addEventListener("click", () => { save("designLight", d.id); shut(); setTimeout(() => location.reload(), 400); });
      dk.addEventListener("click", () => { save("designDark", d.id); shut(); setTimeout(() => location.reload(), 400); });
      const see = el("button", "dp-see", "👁 Voir avec mes cours"); see.type = "button";
      see.addEventListener("click", () => openDesignPreview(d, see));
      acts.append(now, see, lt, dk);
      card.append(main, cap, thumbs, title, desc, flags, acts); grid.appendChild(card);
    });
  });
  o.appendChild(box); document.body.appendChild(o); close.focus();
}
function render(settings) {
  const root = $("sections"); root.innerHTML = ""; $("langSection").innerHTML = "";
  SECTIONS.forEach((sec) => {
    const noNotif = typeof chrome.notifications === "undefined";
    const fields = sec.fields.filter((f) => !(window.UCA_APP && f.ext) && !(!window.UCA_APP && f.app) && !(noNotif && f.notif) && !(f.app && !("Notification" in window)));
    if (!fields.length) return;
    const s = el("section"); s.appendChild(el("h2", "", sec.title));
    fields.forEach((f) => {
      const row = el("div", "row" + (f.type === "sessions" || f.type === "language" ? " row-full" : ""));
      const txt = el("div", "txt");
      const lbl = el("label", "lbl", f.label); lbl.htmlFor = "f-" + f.key;
      txt.appendChild(lbl);
      if (f.hint) txt.appendChild(el("div", "hint", f.hint));
      const val = f.type === "multi" && f.key === "reminderList" ? UCA_reminderLeads(settings) : settings[f.key];
      const ctl = f.optionsFrom === "designs" ? control(Object.assign({}, f, { options: DESIGN_OPTIONS }), val) : control(f, val);
      row.append(txt, ctl);
      s.appendChild(row);
    });
    (sec.slot ? $(sec.slot) : root).appendChild(s);
  });
}

$("backBtn").addEventListener("click", () => {
  // App : Paramètres remplace la page dans le même onglet (core/env.js) -> un vrai retour existe.
  // Extension : Paramètres s'ouvre dans un onglet dédié (chrome.tabs.create) -> rien à quoi
  // revenir, on ferme cet onglet à la place.
  if (history.length > 1) history.back();
  else window.close();
});

$("resetBtn").addEventListener("click", () => {
  chrome.storage.local.set({ uca_settings: Object.assign({}, UCA_SETTINGS_DEFAULTS) }).then(() => { render(UCA_SETTINGS_DEFAULTS); flashSaved(); });
});

/* Double clic (confirmation) : 1er clic arme le bouton pendant quelques secondes, 2e clic agit. */
let wipeArmed = 0;
const WIPE_LABEL = "Réinitialiser l'agenda";
function setWipeArmed(on) {
  clearTimeout(wipeArmed);
  const b = $("wipeBtn");
  if (on) {
    b.textContent = "Confirmer : tout sera supprimé"; b.classList.add("armed");
    wipeArmed = setTimeout(() => setWipeArmed(false), 4000);
  } else { b.textContent = WIPE_LABEL; b.classList.remove("armed"); }
}
$("wipeBtn").addEventListener("click", () => {
  if (!$("wipeBtn").classList.contains("armed")) { setWipeArmed(true); return; }
  setWipeArmed(false);
  chrome.storage.local.get(RESET_KEYS).then((backup) => chrome.storage.local.set({ uca_reset_backup: { at: Date.now(), data: backup } })
    .then(() => chrome.storage.local.remove(RESET_KEYS))).then(renderUndoBanner);
});
document.addEventListener("click", (e) => { if (!e.target.closest("#wipeBtn") && $("wipeBtn").classList.contains("armed")) setWipeArmed(false); });

/* Remise à blanc complète : toutes les données de l'extension sur cet appareil (hors état des mises à jour), puis retour au choix du design.
   Même confirmation en deux clics que « Réinitialiser l'agenda », mais sans annulation possible. */
let fullArmed = 0;
const FULL_LABEL = "Tout supprimer et remettre à blanc";
const FULL_KEEP = ["uca_integrity", "uca_store_build", "uca_update_available", "uca_current_version", "uca_latest_version", "uca_update_check_failed"];
function setFullArmed(on) {
  clearTimeout(fullArmed);
  const b = $("fullWipeBtn");
  if (on) { b.textContent = "Confirmer : tout supprimer, sans retour"; b.classList.add("armed"); fullArmed = setTimeout(() => setFullArmed(false), 5000); }
  else { b.textContent = FULL_LABEL; b.classList.remove("armed"); }
}
async function fullWipe() {
  if (window.UCA_VERROU && !(await window.UCA_VERROU.closeConnections())) { alert("Impossible de fermer les connexions UCA : rien n'a été supprimé. Réessaie."); throw new Error("connexions"); }
  const all = await chrome.storage.local.get(null);
  await chrome.storage.local.remove(Object.keys(all).filter((k) => !FULL_KEEP.includes(k)));
  try { if (chrome.storage.session && chrome.storage.session.clear) await chrome.storage.session.clear(); } catch (e) { /* absent selon le navigateur */ }
  try { Object.keys(localStorage).filter((k) => k.indexOf("uca_") === 0 && k !== "uca_store").forEach((k) => localStorage.removeItem(k)); } catch (e) { /* stockage indisponible */ }
  try { sessionStorage.clear(); } catch (e) { /* ignoré */ }
  try { indexedDB.deleteDatabase("uca_cahier"); } catch (e) { /* ignoré */ }   // images du cahier
  try { if (window.caches) { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); } } catch (e) { /* ignoré */ }
  try { if (chrome.alarms && chrome.alarms.clearAll) await chrome.alarms.clearAll(); } catch (e) { /* ignoré */ }
}
$("fullWipeBtn").addEventListener("click", () => {
  if (!$("fullWipeBtn").classList.contains("armed")) { setFullArmed(true); return; }
  setFullArmed(false);
  $("fullWipeBtn").disabled = true;
  fullWipe().then(() => { location.href = chrome.runtime.getURL("choose.html?tab=1"); }, () => { $("fullWipeBtn").disabled = false; });
});
document.addEventListener("click", (e) => { if (!e.target.closest("#fullWipeBtn") && $("fullWipeBtn").classList.contains("armed")) setFullArmed(false); });

/* Plusieurs comptes : le travail est fait par background.js (UCA_PROFILES). Ici, seulement l'affichage. */
function profileCall(msg) {
  return new Promise((resolve) => chrome.runtime.sendMessage(Object.assign({ type: "UCA_PROFILES" }, msg), (r) => resolve(r || { ok: false, error: "L'extension ne répond pas." })));
}
function profileSay(text, bad) { const m = $("profileMsg"); m.textContent = text; m.classList.toggle("err", !!bad); }
let profileDelArmed = null;
function renderProfiles(res) {
  const ul = $("profileList"); ul.textContent = "";
  res.list.forEach((p) => {
    const li = el("li"), name = el("span", "pname", p.name);
    li.appendChild(name);
    if (p.id === res.active) { li.appendChild(el("span", "ptag", "Compte actif")); }
    else {
      const sw = el("button", "upd-btn", "Passer à ce compte"); sw.type = "button";
      sw.addEventListener("click", async () => {
        sw.disabled = true; const r = await profileCall({ action: "switch", id: p.id });
        if (!r.ok) { sw.disabled = false; return profileSay(r.error, true); }
        renderProfiles(r); profileSay("Compte « " + p.name + " » chargé. Pour le mettre à jour, lance Synchroniser (fenêtre privée, identifiants redemandés), sauf s'il s'agit du compte principal.");
      });
      li.appendChild(sw);
    }
    const rn = el("button", "upd-btn", "Renommer"); rn.type = "button";
    rn.addEventListener("click", () => {
      const inp = el("input"); inp.type = "text"; inp.maxLength = 40; inp.value = p.name; inp.setAttribute("aria-label", "Nouveau nom du compte " + p.name);
      name.replaceWith(inp); inp.focus(); inp.select(); rn.textContent = "Enregistrer";
      const save = async () => { const r = await profileCall({ action: "rename", id: p.id, name: inp.value }); if (r.ok) renderProfiles(r); else profileSay(r.error, true); };
      rn.onclick = save; inp.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); if (e.key === "Escape") profileCall({ action: "list" }).then(renderProfiles); });
    });
    li.appendChild(rn);
    if (res.list.length > 1) {
      const del = el("button", "upd-btn danger", "Supprimer"); del.type = "button";
      del.addEventListener("click", async () => {
        if (profileDelArmed !== p.id) { profileDelArmed = p.id; del.textContent = "Confirmer : données supprimées"; del.classList.add("armed"); setTimeout(() => { if (profileDelArmed === p.id) { profileDelArmed = null; del.textContent = "Supprimer"; del.classList.remove("armed"); } }, 4000); return; }
        profileDelArmed = null; const r = await profileCall({ action: "delete", id: p.id });
        if (r.ok) { renderProfiles(r); profileSay("Compte supprimé."); } else profileSay(r.error, true);
      });
      li.appendChild(del);
    }
    ul.appendChild(li);
  });
}
$("profileAddBtn").addEventListener("click", async () => {
  const b = $("profileAddBtn"); b.disabled = true;
  const r = await profileCall({ action: "add", name: $("profileNewName").value });
  b.disabled = false;
  if (!r.ok) return profileSay(r.error, true);
  $("profileNewName").value = ""; renderProfiles(r);
  profileSay("Nouveau compte créé. Une fenêtre privée s'ouvre sur la connexion de l'UCA : saisis les identifiants de cette personne. Ta session principale reste en place.");
  chrome.runtime.sendMessage({ type: "UCA_SYNC_REQUEST", mode: "login" });
});
$("profileNewName").addEventListener("keydown", (e) => { if (e.key === "Enter") $("profileAddBtn").click(); });
profileCall({ action: "list" }).then((r) => { if (r.ok) renderProfiles(r); });

/* Se déconnecter : même fenêtre à questions partout (core/logout.js). « Tout supprimer » réutilise la remise à blanc ci-dessus. */
function openLogout() {
  window.UCA_LOGOUT.open({ wipe: fullWipe, afterWipe: () => { location.href = chrome.runtime.getURL("choose.html?tab=1"); } });
}
$("logoutBtn").addEventListener("click", openLogout);
const listLogout = $("profileLogoutBtn"); if (listLogout) listLogout.addEventListener("click", openLogout);
// « Déconnexion » dans le menu des comptes de l'agenda : la fenêtre s'ouvre à l'arrivée (une seule fois).
if (location.hash === "#deconnexion") { history.replaceState(null, "", location.pathname + location.search); setTimeout(openLogout, 0); }

let undoTimer = 0;
function renderUndoBanner() {
  chrome.storage.local.get("uca_reset_backup").then(({ uca_reset_backup: backup }) => {
    let bar = $("undoBar");
    clearTimeout(undoTimer);
    const left = backup ? backup.at + UNDO_WINDOW_MS - Date.now() : 0;
    if (!backup || left <= 0) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = el("div", "undo-bar"); bar.id = "undoBar";
      const txt = el("span", "", "Agenda réinitialisé.");
      const btn = el("button", "upd-btn primary", "Annuler"); btn.type = "button";
      btn.addEventListener("click", () => chrome.storage.local.set(backup.data).then(() => chrome.storage.local.remove("uca_reset_backup")).then(() => { flashSaved(); renderUndoBanner(); }));
      bar.append(txt, btn);
      document.body.appendChild(bar);
    }
    undoTimer = setTimeout(renderUndoBanner, Math.min(left, 60000));
  });
}
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.uca_reset_backup) renderUndoBanner(); });
renderUndoBanner();
$("agendaBtn").addEventListener("click", () => {
  Promise.all([fetch(chrome.runtime.getURL("designs/designs.json")).then((r) => r.json()), chrome.storage.local.get("uca_design")])
    .then(([designs, d]) => {
      const design = designs.find((x) => x.id === d.uca_design);
      location.href = chrome.runtime.getURL(design ? `${design.folder}/agenda.html` : "choose.html?tab=1");
    });
});

/* Mises à jour : même mécanisme que le bandeau de l'agenda (background.js pour l'extension,
   core/env.js pour l'app). Version périmée : la page est bloquée, seul "Mettre à jour" reste. */
let storeBuild = false;
const CHECK_BTN_LABEL_STORE = "Vérifier la mise à jour";
/* Paquet des magasins : le navigateur met l'extension à jour tout seul ; ce bouton lui demande de vérifier tout de suite
   (chrome.runtime.requestUpdateCheck). Extension chargée à la main (dossier) ou navigateur sans cette API : message clair. */
async function isSideloaded() {
  // management.getSelf ne demande aucune permission : « development » = dossier chargé à la main. Les magasins Firefox
  // n'ajoutent pas d'« update_url » au manifeste, son absence seule ne prouve donc rien.
  try { if (chrome.management && chrome.management.getSelf) return (await chrome.management.getSelf()).installType === "development"; } catch (e) { /* repli ci-dessous */ }
  const m = chrome.runtime.getManifest && chrome.runtime.getManifest();
  return !(m && m.update_url) && !/firefox/i.test(navigator.userAgent);
}
async function checkStoreUpdate() {
  const b = $("checkUpdBtn"), note = $("updNote"), ver = (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || "—";
  if (b.dataset.reload) { chrome.runtime.reload(); return; }
  b.disabled = true; b.textContent = "Vérification…"; note.textContent = "";
  let msg, again = true, link = false;
  try {
    if (!chrome.runtime.requestUpdateCheck) throw new Error("no-api");
    // Une extension venue d'un magasin a un « update_url » dans son manifeste ; sans lui (dossier chargé à la main), le navigateur
    // répond « à jour » quoi qu'il arrive : on le dit plutôt que d'afficher un faux « à jour ».
    if (await isSideloaded()) throw new Error("sideload");
    let r = await chrome.runtime.requestUpdateCheck();
    const status = Array.isArray(r) ? r[0] : r && r.status, details = Array.isArray(r) ? r[1] : r;
    if (status === "update_available") { msg = `Mise à jour trouvée${details && details.version ? " (v" + details.version + ")" : ""} : elle s'installe toute seule. Recharge l'extension pour l'appliquer tout de suite.`; b.dataset.reload = "1"; b.textContent = "Recharger l'extension"; b.disabled = false; again = false; }
    else if (status === "no_update") msg = `À jour ✓ (version ${ver}).`;
    else if (status === "throttled") msg = "Le navigateur a déjà vérifié il y a peu : réessaie dans quelques minutes.";
    else msg = `Vérification faite (${status || "réponse vide"}).`;
  } catch (e) {
    msg = /no-api/.test(String(e && e.message)) ? `Ton navigateur met cette extension à jour tout seul (version ${ver}).`
      : `Extension chargée à la main (dossier) : le navigateur ne la met pas à jour tout seul. Version ${ver}. Pour la renouveler, remplace le dossier puis « Recharger » dans la page des extensions.`;
    link = !/no-api/.test(String(e && e.message));
  }
  note.textContent = msg;
  if (link) { const a = el("a", "", "Page de téléchargement"); a.href = "https://kiricoucou.github.io/uca-extension/extension/"; a.target = "_blank"; a.rel = "noopener noreferrer"; note.append(" ", a); }
  if (again) { b.disabled = false; b.textContent = CHECK_BTN_LABEL_STORE; }
}
function renderUpdate(d) {
  if (chrome.runtime.getManifest && /beta/i.test(chrome.runtime.getManifest().version_name || "")) {
    $("updState").textContent = `Beta ${chrome.runtime.getManifest().version} : mises à jour désactivées`;
    $("checkUpdBtn").hidden = true; $("updErr").textContent = "";
    const stale = $("updBlock"); if (stale) stale.remove();
    return;
  }
  if (d.uca_store_build) {
    // Paquet du magasin : mises à jour automatiques, rien à vérifier ni à appliquer ici.
    const stateText = (sideloaded) => { $("updState").textContent = `Installée : ${d.uca_current_version || "—"} · ` + (sideloaded ? "chargée à la main (pas de mise à jour automatique)" : "mises à jour automatiques par ton navigateur"); };
    stateText(false);
    if (chrome.runtime.requestUpdateCheck) isSideloaded().then((v) => { if (v) stateText(true); });
    storeBuild = true;
    $("checkUpdBtn").hidden = false; $("checkUpdBtn").textContent = $("checkUpdBtn").dataset.reload ? "Recharger l'extension" : CHECK_BTN_LABEL_STORE; $("updErr").textContent = "";
    const old = $("updBlock"); if (old) old.remove();
    return;
  }
  $("checkUpdBtn").hidden = false;
  $("verCur").textContent = d.uca_current_version || "—";
  $("verLat").textContent = d.uca_latest_version || "—";
  $("updErr").textContent = d.uca_update_check_failed ? "Vérification impossible (pas de connexion, ou github.com injoignable)." : "";
  let block = $("updBlock");
  if (!d.uca_update_available) { if (block) block.remove(); return; }
  if (block) return;
  block = el("div", "upd-block"); block.id = "updBlock";
  const box = el("div", "box");
  box.append(el("h2", "", "Nouvelle version disponible"),
    el("p", "hint", `Installée : ${d.uca_current_version || "?"} · Dernière : ${d.uca_latest_version || "?"}`));
  const b = el("button", "upd-btn primary", "Mettre à jour"); b.type = "button";
  b.addEventListener("click", () => { b.disabled = true; chrome.runtime.sendMessage({ type: "UCA_APPLY_UPDATE" }); });
  box.appendChild(b); block.appendChild(box); document.body.appendChild(block);
}
const UPD_KEYS = ["uca_store_build", "uca_update_available", "uca_current_version", "uca_latest_version", "uca_update_check_failed"];
chrome.storage.local.get(UPD_KEYS).then(renderUpdate);
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && UPD_KEYS.some((k) => c[k])) chrome.storage.local.get(UPD_KEYS).then(renderUpdate); });
const CHECK_BTN_LABEL = "Vérifier les mises à jour";
$("checkUpdBtn").addEventListener("click", () => {
  if (storeBuild) { checkStoreUpdate(); return; }
  const b = $("checkUpdBtn"); b.disabled = true; b.textContent = "Vérification…";
  chrome.runtime.sendMessage({ type: "UCA_FORCE_UPDATE_CHECK" });
  // Jusqu'à 2 essais côté background.js/env.js (environ 1,2 s entre les deux) : on laisse la marge.
  setTimeout(() => chrome.storage.local.get(UPD_KEYS).then((d) => {
    renderUpdate(d);
    // Mise à jour disponible : le bloc plein écran (un seul bouton "Mettre à jour") prend le
    // relais, pas la peine de réactiver celui-ci dessous.
    if (d.uca_update_available) return;
    b.disabled = false;
    b.textContent = d.uca_update_check_failed ? "Réessayer" : "À jour ✓";
    setTimeout(() => { if (!$("updBlock")) b.textContent = CHECK_BTN_LABEL; }, 2500);
  }), 4000);
});
chrome.runtime.sendMessage({ type: "UCA_FORCE_UPDATE_CHECK" });

/* Journal de diagnostic (uca_diag_log, écrit par background.js) ; le texte copié est composé par UCA_DIAG (core/updategate.js). */
function renderDiag() {
  chrome.storage.local.get(["uca_diag_log", "uca_scrape_issues"]).then(({ uca_diag_log: log, uca_scrape_issues: issues }) => {
    const n = (log || []).length, last = n ? log[n - 1] : null;
    $("diagState").textContent = n ? `${n} événement${n > 1 ? "s" : ""} · dernier : ${last.event} (${UCA_when(last.at)})` : "Aucun événement.";
    $("diagClearBtn").disabled = !n;
  });
}
$("diagCopyBtn").addEventListener("click", () => window.UCA_DIAG.copy($("diagCopyBtn")));
$("diagClearBtn").addEventListener("click", () => chrome.storage.local.remove("uca_diag_log").then(renderDiag));
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && (c.uca_diag_log || c.uca_scrape_issues)) renderDiag(); });
renderDiag();

/* Statut des sites : sonde au chargement puis toutes les 30 s tant que la page est visible ;
   le service worker (surveillance) écrit aussi dans uca_status, d'où l'écoute du stockage. */
const ST_LABEL = { ok: "En ligne", slow: "Lent", down: "En panne", unknown: "Inconnu" };
function ago(at) {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  return s < 5 ? "à l'instant" : s < 60 ? `il y a ${s} s` : `il y a ${Math.round(s / 60)} min`;
}
function sparkline(history) {
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "st-spark"); svg.setAttribute("viewBox", "0 0 84 22"); svg.setAttribute("aria-hidden", "true");
  const max = Math.max(1000, ...history.map((h) => h.ms));
  history.forEach((h, i) => {
    const r = document.createElementNS(NS, "rect"), down = h.state === "down";
    const ht = down ? 22 : Math.max(3, Math.round(22 * Math.min(h.ms, max) / max));
    r.setAttribute("x", i * 4.2); r.setAttribute("width", 3); r.setAttribute("y", 22 - ht); r.setAttribute("height", ht);
    if (down) r.setAttribute("class", "down");
    svg.appendChild(r);
  });
  return svg;
}
function renderStatus(data) {
  const sites = (data && data.sites) || {};
  const rows = $("stRows"); rows.innerHTML = "";
  const down = []; let measured = 0;
  UCA_STATUS.SITES.forEach((site) => {
    const r = sites[site.id], state = r ? r.state : "unknown";
    if (r) measured++;
    if (state === "down") down.push(site.label);
    const row = el("div", "st-row"); row.dataset.state = state; row.id = "st-" + site.id;
    const txt = el("div", "txt");
    txt.appendChild(el("div", "lbl", site.label));
    const detail = r
      ? (state === "down" ? r.reason : `${r.ms} ms${r.exact ? "" : " · joignable (état exact non lisible)"}`) + " · " + ago(r.at)
      : site.host;
    txt.appendChild(el("div", "hint", detail));
    row.append(el("span", "st-dot"), txt);
    if (r && r.history && r.history.length > 1) row.appendChild(sparkline(r.history));
    row.appendChild(el("span", "st-state", ST_LABEL[state]));
    rows.appendChild(row);
  });
  const sum = $("stSummary");
  sum.className = "st-sum" + (down.length ? " bad" : measured ? " ok" : "");
  sum.textContent = !measured ? "Test en cours…" : down.length ? `En panne : ${down.join(", ")}` : "Tout fonctionne";
}
let stBusy = false;
async function runStatus() {
  if (stBusy) return;
  stBusy = true;
  const b = $("stTestBtn"); b.disabled = true; b.textContent = "Test en cours…";
  try { await UCA_STATUS.checkAll(); } catch (e) { /* l'affichage garde le dernier état */ }
  stBusy = false; b.disabled = false; b.textContent = "Tester maintenant";
}
$("stTestBtn").addEventListener("click", runStatus);
chrome.storage.local.get("uca_status").then(({ uca_status }) => renderStatus(uca_status));
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.uca_status) renderStatus(c.uca_status.newValue); });
setInterval(() => { if (!document.hidden) runStatus(); }, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) runStatus(); });
runStatus();

async function renderAnnonces() {
  const container = $("annoncesRows");
  if (!container) return;
  if (!window.UCA_ANNONCES) {
    container.innerHTML = '<div class="row"><div class="txt"><div class="hint">Système d\'annonces non chargé.</div></div></div>';
    return;
  }
  const list = await window.UCA_ANNONCES.getAll();
  if (!list.length) {
    container.innerHTML = '<div class="row"><div class="txt"><div class="hint">Aucune annonce répertoriée pour le moment.</div></div></div>';
    return;
  }

  const state = (window.UCA_ANNONCES.getState ? await window.UCA_ANNONCES.getState() : null) || { dismissed: [] };
  const dismissedList = state.dismissed || [];

  container.innerHTML = "";
  list.forEach((ann) => {
    const row = el("div", "row");
    const txt = el("div", "txt");
    const titre = (ann.contenu && ann.contenu.titre) || "Annonce";
    const badge = (ann.contenu && ann.contenu.badge) ? `[${ann.contenu.badge}] ` : "";
    const isDismissed = dismissedList.includes(ann.id);
    const isUpToDate = window.UCA_ANNONCES.isUpToDate ? window.UCA_ANNONCES.isUpToDate(ann) : false;
    const isUpd = ann.type === "maj" || (ann.actions && ann.actions.some((a) => a.type_action === "maj")) || (ann.ciblage && (ann.ciblage.version_max || ann.ciblage.version_cible));

    let statusSuffix = "";
    if (isDismissed) {
      statusSuffix += " (Ignorée)";
    } else if (isUpd && isUpToDate) {
      statusSuffix += " · ✓ À jour";
    }

    const lbl = el("div", "lbl", badge + titre + statusSuffix);
    txt.appendChild(lbl);
    if (ann.contenu && ann.contenu.sous_titre) {
      txt.appendChild(el("div", "hint", ann.contenu.sous_titre));
    }
    const right = el("div", "foot-right");

    // Bouton Ignorer / Réactiver
    if (isDismissed) {
      const btnReactivate = el("button", "upd-btn", "Réactiver");
      btnReactivate.type = "button";
      btnReactivate.onclick = async () => {
        if (window.UCA_ANNONCES.undismissId) await window.UCA_ANNONCES.undismissId(ann.id);
        await renderAnnonces();
      };
      right.appendChild(btnReactivate);
    } else {
      const btnIgnorer = el("button", "upd-btn", "Ignorer");
      btnIgnorer.type = "button";
      btnIgnorer.onclick = async () => {
        if (window.UCA_ANNONCES.dismissId) await window.UCA_ANNONCES.dismissId(ann.id);
        await renderAnnonces();
      };
      right.appendChild(btnIgnorer);
    }

    const btn = el("button", "upd-btn primary", "Consulter");
    btn.type = "button";
    btn.onclick = () => window.UCA_ANNONCES.show(ann.id, { consultation: true });
    right.appendChild(btn);

    row.append(txt, right);
    container.appendChild(row);
  });
}

chrome.storage.onChanged.addListener((c, area) => {
  if (area === "local" && (c.uca_annonces || c.uca_annonces_state)) renderAnnonces();
});

if ($("annRefreshBtn")) {
  $("annRefreshBtn").addEventListener("click", async () => {
    $("annRefreshBtn").textContent = "Vérification...";
    if (window.UCA_ANNONCES) await window.UCA_ANNONCES.sync();
    await renderAnnonces();
    $("annRefreshBtn").textContent = "Actualiser";
  });
}

/* ============================= Aide / Tutoriel ============================= */
const HELP_GH_URL = "https://raw.githubusercontent.com/kiricoucou/uca-extension/main/aide.html";
const HELP_SITE_BASE = "https://kiricoucou.github.io/uca-extension/";
let helpArticlesCache = null;

function foldHelp(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function sanitizeHelpNode(src) {
  const ALLOWED = new Set(["P", "DIV", "SPAN", "B", "STRONG", "I", "EM", "U", "CODE", "PRE", "UL", "OL", "LI", "BR", "A", "IMG", "H3", "H4"]);
  const walk = (node) => {
    if (node.nodeType === 3) return document.createTextNode(node.textContent);
    if (node.nodeType !== 1) return null;
    const tag = node.tagName.toUpperCase();
    if (!ALLOWED.has(tag)) {
      const frag = document.createDocumentFragment();
      node.childNodes.forEach((c) => { const k = walk(c); if (k) frag.appendChild(k); });
      return frag;
    }
    const out = document.createElement(tag.toLowerCase());
    if (tag === "A") {
      const raw = node.getAttribute("href") || "";
      let href = raw;
      if (raw.startsWith("#")) href = HELP_SITE_BASE + "aide.html" + raw;
      else if (raw && !/^https?:\/\//i.test(raw)) href = new URL(raw, HELP_SITE_BASE).href;
      if (/^https?:\/\//i.test(href)) { out.href = href; out.target = "_blank"; out.rel = "noopener noreferrer"; }
    } else if (tag === "IMG") {
      const raw = node.getAttribute("src") || "";
      const srcUrl = /^https?:\/\//i.test(raw) ? raw : new URL(raw, HELP_SITE_BASE).href;
      if (/^https?:\/\//i.test(srcUrl)) { out.src = srcUrl; out.alt = node.getAttribute("alt") || ""; out.loading = "lazy"; }
    }
    node.childNodes.forEach((c) => { const k = walk(c); if (k) out.appendChild(k); });
    return out;
  };
  const frag = document.createDocumentFragment();
  src.childNodes.forEach((c) => { const k = walk(c); if (k) frag.appendChild(k); });
  return frag;
}
async function fetchHelpArticles() {
  if (helpArticlesCache) return helpArticlesCache;
  let html = "";
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 3500);
    const r = await fetch(HELP_GH_URL, { cache: "no-store", signal: ctl.signal });
    clearTimeout(t);
    if (r.ok) html = await r.text();
  } catch (_) { /* repli local */ }
  if (!html) {
    const r = await fetch(chrome.runtime.getURL("aide.html"));
    if (r.ok) html = await r.text();
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  const list = [];
  doc.querySelectorAll("section[id]").forEach((sec) => {
    const h2 = sec.querySelector("h2");
    const cat = h2 ? h2.textContent.trim() : "";
    sec.querySelectorAll("details.qa").forEach((qa) => {
      const sum = qa.querySelector("summary");
      const ans = qa.querySelector(".a");
      if (!sum || !ans) return;
      const title = sum.textContent.trim();
      const text = ans.textContent.replace(/\s+/g, " ").trim();
      list.push({
        id: sec.id,
        category: cat,
        title,
        summary: text.length > 150 ? text.slice(0, 147) + "…" : text,
        searchText: foldHelp(cat + " " + title + " " + text),
        node: ans.cloneNode(true),
      });
    });
  });
  helpArticlesCache = list;
  return list;
}
function openHelpArticleModal(art) {
  const old = document.getElementById("helpModalBack");
  if (old) old.remove();
  const back = el("div", "help-modal-back"); back.id = "helpModalBack";
  const box = el("div", "help-modal"); box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", art.title);
  const head = el("div", "help-modal-head");
  const titles = el("div");
  if (art.category) titles.appendChild(el("div", "help-card-cat", art.category));
  titles.appendChild(el("h3", "", art.title));
  const close = el("button", "upd-btn", "✕ Fermer"); close.type = "button";
  const closeModal = () => { document.removeEventListener("keydown", onKey, true); back.remove(); };
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); closeModal(); } };
  close.addEventListener("click", closeModal);
  back.addEventListener("click", (e) => { if (e.target === back) closeModal(); });
  document.addEventListener("keydown", onKey, true);
  head.append(titles, close);
  const body = el("div", "help-modal-body");
  body.appendChild(sanitizeHelpNode(art.node));
  const foot = el("div", "help-card-foot"); foot.style.marginTop = "14px";
  const ext = el("a", "upd-btn", "Ouvrir sur la page d'aide ↗");
  ext.href = HELP_SITE_BASE + "aide.html#" + encodeURIComponent(art.id);
  ext.target = "_blank"; ext.rel = "noopener noreferrer";
  ext.style.cssText = "display:inline-flex;align-items:center;text-decoration:none;";
  foot.appendChild(ext);
  box.append(head, body, foot);
  back.appendChild(box);
  document.body.appendChild(back);
  close.focus();
}
async function runHelpSearch() {
  const input = $("helpSearchInput"), status = $("helpSearchStatus"), res = $("helpSearchResults");
  if (!input || !status || !res) return;
  const qRaw = input.value.trim();
  const words = foldHelp(qRaw).split(/\s+/).filter(Boolean);
  status.textContent = "Recherche dans l'aide…";
  res.innerHTML = "";
  try {
    const articles = await fetchHelpArticles();
    let matches = articles;
    if (words.length) {
      matches = articles.map((a) => {
        const tf = foldHelp(a.title), cf = foldHelp(a.category);
        let score = 0;
        for (const w of words) {
          if (tf.includes(w)) score += 3;
          else if (cf.includes(w)) score += 2;
          else if (a.searchText.includes(w)) score += 1;
        }
        return { a, score, all: words.every((w) => a.searchText.includes(w)) };
      }).filter((x) => x.score > 0).sort((x, y) => (y.all - x.all) || (y.score - x.score)).map((x) => x.a);
    } else {
      matches = articles.slice(0, 6);
    }
    status.textContent = words.length
      ? `${matches.length} résultat${matches.length > 1 ? "s" : ""} trouvé${matches.length > 1 ? "s" : ""} pour « ${qRaw} ».`
      : `${articles.length} articles disponibles — tape un mot-clé pour filtrer (ex. : synchroniser, notes, téléphone).`;
    if (!matches.length) {
      res.appendChild(el("div", "hint", "Aucun article ne correspond. Essaie avec d'autres mots-clés (ex. : Odin, Moodle, mot de passe, téléphone)."));
      return;
    }
    matches.slice(0, 12).forEach((art) => {
      const card = el("div", "help-card"); card.tabIndex = 0; card.setAttribute("role", "button");
      card.setAttribute("aria-label", `${art.title} — Voir l'article`);
      if (art.category) card.appendChild(el("div", "help-card-cat", art.category));
      card.appendChild(el("div", "help-card-title", art.title));
      card.appendChild(el("div", "help-card-desc", art.summary));
      const foot = el("div", "help-card-foot");
      const btn = el("button", "upd-btn primary", "Voir l'article"); btn.type = "button";
      btn.addEventListener("click", (e) => { e.stopPropagation(); openHelpArticleModal(art); });
      foot.appendChild(btn);
      card.appendChild(foot);
      card.addEventListener("click", () => openHelpArticleModal(art));
      card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openHelpArticleModal(art); } });
      res.appendChild(card);
    });
  } catch (err) {
    status.textContent = "Impossible de charger la page d'aide pour le moment.";
  }
}
if ($("helpSearchBtn")) $("helpSearchBtn").addEventListener("click", runHelpSearch);
if ($("helpSearchInput")) $("helpSearchInput").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); runHelpSearch(); } });
if ($("startTutorialBtn")) {
  $("startTutorialBtn").addEventListener("click", () => {
    Promise.all([
      fetch(chrome.runtime.getURL("designs/designs.json")).then((r) => r.json()),
      chrome.storage.local.get("uca_design"),
      chrome.storage.local.set({ uca_tour_pending: true }),
    ]).then(([designs, d]) => {
      const design = designs.find((x) => x.id === d.uca_design);
      location.href = chrome.runtime.getURL(design ? `${design.folder}/agenda.html?tour=1` : "choose.html?tab=1");
    });
  });
}

if ($("verrouEnableCb") && window.UCA_VERROU) {
  const V = window.UCA_VERROU;
  let vState = V.sanitize(null);
  const saveV = (next) => new Promise((res) => chrome.storage.local.set({ [V.KEY]: next }, () => { vState = next; res(); }));
  const paintV = () => {
    $("verrouEnableCb").checked = vState.enabled;
    $("verrouLogoutSyncCb").checked = vState.logoutAfterSync;
    $("verrouLocksWrap").hidden = !vState.enabled;
    if (!vState.enabled) $("verrouSetupRow").hidden = true;
    document.querySelectorAll(".verrou-lock-cb").forEach((cb) => { cb.checked = !!vState.locks[cb.dataset.lock]; });
  };
  const wipeAll = () => V.closeConnections().then((ok) => {
    if (!ok) { alert("Impossible de fermer les connexions UCA : rien n'a été supprimé. Réessaie."); return null; }
    return chrome.storage.local.clear().then(() => location.reload());
  });
  chrome.storage.local.get(V.KEY, (d) => { vState = V.sanitize(d && d[V.KEY]); paintV(); });

  $("verrouEnableCb").addEventListener("change", () => {
    const want = $("verrouEnableCb").checked;
    if (want) {
      $("verrouEnableCb").checked = false;
      $("verrouSetupRow").hidden = false;
      $("verrouNewCode").value = "";
      $("verrouMsg").textContent = "";
      $("verrouNewCode").focus();
      return;
    }
    // Désactiver demande le code !
    $("verrouEnableCb").checked = true;
    V.promptCodeModal({
      title: "🔓 Désactiver le verrou",
      subtitle: "Saisis ton code actuel pour désactiver le verrou.",
      confirmLabel: "Désactiver",
      onSuccess: async () => {
        await saveV(Object.assign({}, vState, { enabled: false, hash: "", salt: "" }));
        V.setUnlockedSession(false);
        paintV();
        flashSaved();
      },
      onWipe: wipeAll,
    });
  });

  $("verrouSaveCodeBtn").addEventListener("click", async () => {
    const code = $("verrouNewCode").value;
    if (!code || code.length < V.MIN_CODE) { $("verrouMsg").textContent = "Au moins " + V.MIN_CODE + " caractères."; return; }
    // Verrou déjà actif (état relu : un autre onglet a pu l'activer) : remplacer le code demande le code actuel.
    const cur = V.sanitize(await new Promise((res) => chrome.storage.local.get(V.KEY, (d) => res(d && d[V.KEY]))));
    if (cur.enabled && !(await new Promise((res) => V.promptCodeModal({
      title: "🔓 Changer le code", subtitle: "Saisis ton code actuel pour le remplacer.", confirmLabel: "Remplacer",
      onSuccess: () => res(true), onCancel: () => res(false),
    })))) return;
    const { hash, salt } = await V.hashCode(code);
    await saveV(Object.assign({}, vState, { enabled: true, hash, salt }));
    $("verrouNewCode").value = "";
    $("verrouSetupRow").hidden = true;
    paintV();
    flashSaved();
  });

  $("verrouLogoutSyncCb").addEventListener("change", async () => {
    const want = $("verrouLogoutSyncCb").checked;
    if (!want && vState.enabled) {
      $("verrouLogoutSyncCb").checked = true;
      V.promptCodeModal({
        title: "🔓 Modifier la sécurité",
        subtitle: "Saisis ton code pour désactiver la déconnexion automatique après synchro.",
        confirmLabel: "Confirmer",
        onSuccess: async () => {
          await saveV(Object.assign({}, vState, { logoutAfterSync: false }));
          paintV();
          flashSaved();
        },
        onWipe: wipeAll,
      });
      return;
    }
    await saveV(Object.assign({}, vState, { logoutAfterSync: want }));
    paintV();
    flashSaved();
  });

  document.querySelectorAll(".verrou-lock-cb").forEach((cb) => {
    cb.addEventListener("change", async () => {
      const k = cb.dataset.lock, want = cb.checked, perm = cb.dataset.perm;
      if (want && perm && typeof chrome !== "undefined" && chrome.permissions && chrome.permissions.request) {
        try {
          const ok = await chrome.permissions.request({ origins: [perm] });
          if (!ok) { cb.checked = false; return; }
        } catch (_) { /* contexte web sans permissions API : on garde l'état local */ }
      }
      if (!want && vState.enabled) {
        cb.checked = true;
        V.promptCodeModal({
          title: "🔓 Déverrouiller cette option",
          subtitle: "Saisis ton code pour retirer ce verrou.",
          confirmLabel: "Confirmer",
          onSuccess: async () => {
            const locks = Object.assign({}, vState.locks, { [k]: false });
            await saveV(Object.assign({}, vState, { locks }));
            paintV();
            flashSaved();
          },
          onWipe: wipeAll,
        });
        return;
      }
      const locks = Object.assign({}, vState.locks, { [k]: want });
      await saveV(Object.assign({}, vState, { locks }));
      paintV();
      flashSaved();
    });
  });
}

if ($("backupExportBtn")) {
  const paintBackupState = () => {
    chrome.storage.local.get(["uca_last_backup", "uca_backup_epoch"], (d) => {
      const at = Number(d && d.uca_last_backup) || 0;
      const elState = $("backupState"); if (!elState) return;
      if (!at) {
        const ep = Number(d && d.uca_backup_epoch) || 0;
        const days = ep ? Math.floor((Date.now() - ep) / 86400000) : 0;
        elState.textContent = days >= 30 ? "⚠️ Aucune sauvegarde depuis plus de 30 jours." : "Exporte tes cours, notes et devoirs dans un fichier .ucasync.";
      } else {
        const days = Math.floor((Date.now() - at) / 86400000);
        elState.textContent = `Dernière sauvegarde : ${new Date(at).toLocaleDateString("fr-FR")}${days >= 30 ? " (⚠️ plus de 30 jours)" : ""}`;
      }
    });
  };
  paintBackupState();
  $("backupExportBtn").addEventListener("click", async () => {
    if (!window.UCA_TRANSFER) return;
    let snap;
    try { snap = await UCA_TRANSFER.snapshot(); } catch (e) { return; }   // code de sécurité non donné
    UCA_TRANSFER.exportFile(snap);
    setTimeout(paintBackupState, 150);
  });
}

fetch(chrome.runtime.getURL("designs/designs.json")).then((r) => r.json()).then((designs) => { DESIGN_OPTIONS = designs.map((d) => [d.id, d.name || d.id]); DESIGNS = designs; }).catch(() => {})
  .then(() => UCA_getSettings()).then((st) => { render(st); renderAnnonces(); });
if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local && chrome.runtime && chrome.runtime.getManifest) {
  chrome.storage.local.get("uca_just_updated", (d) => {
    const u = d && d.uca_just_updated;
    if (!u || !u.from || !u.to || u.to !== chrome.runtime.getManifest().version) return;
    chrome.storage.local.remove("uca_just_updated");
    if (document.getElementById("ucaUpdatedBanner")) return;
    const bar = document.createElement("div");
    bar.id = "ucaUpdatedBanner"; bar.setAttribute("role", "status");
    bar.style.cssText = "position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147482500;max-width:min(520px,calc(100% - 28px));display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:12px;background:#146c2e;color:#fff;font:600 14px/1.35 system-ui,-apple-system,'Segoe UI',sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.3);";
    const sp = document.createElement("span"); sp.textContent = "Mise à jour réussie : " + u.from + " → " + u.to;
    const x = document.createElement("button"); x.type = "button"; x.textContent = "✕"; x.setAttribute("aria-label", "Fermer");
    x.style.cssText = "border:0;background:rgba(255,255,255,.18);color:#fff;border-radius:8px;width:28px;height:28px;cursor:pointer;font-weight:700;";
    x.addEventListener("click", () => bar.remove());
    bar.append(sp, x); document.body.appendChild(bar);
    setTimeout(() => { if (bar.parentNode) bar.remove(); }, 10000);
  });
}
})();
