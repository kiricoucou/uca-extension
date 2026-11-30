/* Moteur universel d'annonces, widgets interactifs et notifications GitHub.
   Fonctionne sur :
   - Application native de bureau (Tauri v2 : Windows, Linux, macOS)
   - Application web / PWA mobile (Android, iOS)
   - Extensions web (Chrome, Firefox, Edge, etc.)
   - Les 5 designs (Anime, Carnet, Lumen, Professionnel, Studio) et toutes les pages (agenda, settings, shell).
   
   Règle d'or : Les annonces sont pilotées depuis GitHub (annonces.json) et restent accessibles
   même hors-ligne une fois téléchargées. Toute annonce est automatiquement envoyée dans le journal
   d'activité (la cloche) et dans les paramètres (Dernières actualités). */
(function (root) {
  "use strict";

  const STORAGE_KEY = "uca_annonces";
  const STATE_KEY = "uca_annonces_state";
  const PRIMARY_URL = "https://raw.githubusercontent.com/kiricoucou/uca-extension/main/annonces.json";
  const FALLBACK_URL = "https://kiricoucou.github.io/uca-extension/annonces.json";
  const SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

  // Détection de l'environnement d'exécution (OS, plateforme, navigateur).
  function detectEnvironment() {
    const ua = navigator.userAgent || "";
    let os = "other";
    if (/Android/i.test(ua)) os = "android";
    else if (/iPhone|iPad|iPod/i.test(ua)) os = "ios";
    else if (/Windows/i.test(ua)) os = "windows";
    else if (/Macintosh|Mac OS X/i.test(ua)) os = "macos";
    else if (/Linux/i.test(ua)) os = "linux";

    let platform = "web";
    if (typeof window !== "undefined" && (window.__TAURI__ || window.__TAURI_INTERNALS__ || window.__ucaBackupCache)) {
      platform = "native";
    } else if (typeof window !== "undefined" && (window.UCA_APP || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches))) {
      platform = "app";
    } else if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id && !window.UCA_APP) {
      platform = "extension";
    }

    let browser = "other";
    if (/Firefox\//i.test(ua)) browser = "firefox";
    else if (/Edg\//i.test(ua)) browser = "edge";
    else if (navigator.brave && typeof navigator.brave.isBrave === "function") browser = "brave";
    else if (/Chrome\//i.test(ua)) browser = "chrome";
    else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "safari";

    return { os, platform, browser };
  }

  const CURRENT_ENV = detectEnvironment();

  // Teste si une annonce cible l'environnement courant.
  function matchesTarget(ciblage, env) {
    if (!ciblage) return true;
    const matchRule = (ruleList, currentVal) => {
      if (!ruleList || !ruleList.length || ruleList.includes("all")) return true;
      return ruleList.map((s) => String(s).toLowerCase()).includes(String(currentVal).toLowerCase());
    };
    return (
      matchRule(ciblage.os, env.os) &&
      matchRule(ciblage.plateformes, env.platform) &&
      matchRule(ciblage.navigateurs, env.browser)
    );
  }

  // Teste si une annonce est active dans le temps.
  function isTimeActive(diffusion, now) {
    if (!diffusion) return true;
    const t = now || Date.now();
    if (diffusion.debut) {
      const start = Date.parse(diffusion.debut);
      if (!isNaN(start) && t < start) return false;
    }
    if (diffusion.fin) {
      const end = Date.parse(diffusion.fin);
      if (!isNaN(end) && t > end) return false;
    }
    return true;
  }

  // Lit les données dans le stockage local.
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

  // Écrit les données dans le stockage local.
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

  // Synchronise les annonces actives avec le journal d'activité (cloche de l'agenda).
  async function syncWithActivity(annonces) {
    if (!annonces || !annonces.length) return;
    try {
      const entries = annonces.map((ann) => {
        let text = "";
        if (ann.contenu) {
          text = ann.contenu.sous_titre || "";
          if (!text && ann.contenu.corps_html) {
            const tmp = document.createElement("div");
            tmp.innerHTML = ann.contenu.corps_html;
            text = (tmp.textContent || tmp.innerText || "").trim().slice(0, 180);
          }
        }
        const at = ann.diffusion && ann.diffusion.debut ? Date.parse(ann.diffusion.debut) || Date.now() : Date.now();
        return {
          id: `ann|${ann.id}`,
          at: at,
          kind: "announcement",
          type: "announcement",
          title: (ann.contenu && ann.contenu.titre) || "Annonce",
          text: text,
          day: new Date(at).toISOString().slice(0, 10),
          past: false,
          kept: true, // Gardée par défaut pour ne jamais disparaître sans action explicite
        };
      });

      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        const { uca_activity, uca_activity_dismissed } = await getStorage(["uca_activity", "uca_activity_dismissed"]);
        if (root.UCA_ACTIVITY && root.UCA_ACTIVITY.merge) {
          const merged = root.UCA_ACTIVITY.merge(uca_activity, entries, Date.now(), { keepDays: 0, dismissed: uca_activity_dismissed });
          await setStorage({ uca_activity: merged });
        }
      }
    } catch (_) {}
  }

  // Télécharge le fichier annonces.json depuis GitHub avec gestion de secours et cachebuster.
  // En cas d'échec réseau ou avant publication sur GitHub, se replie sur le fichier annonces.json embarqué localement.
  async function fetchRemoteAnnounces() {
    const ts = Date.now();
    let res = null;
    try {
      res = await fetch(`${PRIMARY_URL}?t=${ts}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (_) {
      try {
        res = await fetch(`${FALLBACK_URL}?t=${ts}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } catch (err) {
        try {
          const localUrl = (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL)
            ? chrome.runtime.getURL("annonces.json")
            : (location.pathname.includes("/app/") || location.pathname.includes("/designs/") ? "../annonces.json" : "annonces.json");
          res = await fetch(localUrl, { cache: "no-store" });
        } catch (_) {
          return null;
        }
      }
    }
    if (!res || !res.ok) return null;
    try {
      const data = await res.json();
      return Array.isArray(data.annonces) ? data.annonces : [];
    } catch (_) {
      return null;
    }
  }

  // =========================================================================
  // GESTION DU WIDGET & MODALE GRAPHIQUE (CARROUSEL, VIDÉO, COMPTE À REBOURS)
  // =========================================================================

  let currentModalEl = null;
  let countdownTimer = null;
  let autoAdvanceTimer = null;
  let activeQueue = [];
  let currentIndex = 0;

  function injectStyles() {
    if (document.getElementById("ucaAnnoncesStyles")) return;
    const style = document.createElement("style");
    style.id = "ucaAnnoncesStyles";
    style.textContent = `
      .uca-ann-backdrop {
        position: fixed; inset: 0; z-index: 2147483640;
        background: rgba(10, 14, 23, 0.75);
        backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
        display: flex; align-items: center; justify-content: center;
        padding: 16px; box-sizing: border-box;
        animation: ucaAnnFadeIn 0.25s ease-out;
        font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      }
      @keyframes ucaAnnFadeIn { from { opacity: 0; } to { opacity: 1; } }
      @keyframes ucaAnnSlideDown { from { transform: translateY(-24px) scale(0.97); opacity: 0; } to { transform: translateY(0) scale(1); opacity: 1; } }

      .uca-ann-card {
        background: var(--uca-card-bg, #ffffff);
        color: var(--uca-card-fg, #111827);
        border-radius: var(--uca-card-radius, 18px);
        width: 100%; max-width: var(--uca-card-max-w, 540px);
        max-height: var(--uca-card-max-h, 85vh);
        box-shadow: 0 24px 48px -12px rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(255, 255, 255, 0.1);
        display: flex; flex-direction: column; overflow: hidden;
        animation: ucaAnnSlideDown 0.3s cubic-bezier(0.16, 1, 0.3, 1);
        position: relative;
      }
      @media (prefers-color-scheme: dark) {
        .uca-ann-card {
          --uca-card-bg: #181c24;
          --uca-card-fg: #f3f4f6;
          box-shadow: 0 24px 48px -12px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.08);
        }
      }

      .uca-ann-topbar {
        display: flex; align-items: center; justify-content: space-between;
        padding: 16px 20px 10px; gap: 10px; flex-shrink: 0;
      }
      .uca-ann-badge-group { display: flex; align-items: center; gap: 8px; }
      .uca-ann-badge {
        font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;
        padding: 4px 10px; border-radius: 9999px;
        background: #e0e7ff; color: #3730a3;
      }
      @media (prefers-color-scheme: dark) {
        .uca-ann-badge { background: #312e81; color: #c7d2fe; }
      }
      .uca-ann-counter {
        font-size: 12px; font-weight: 600; color: #6b7280;
      }
      @media (prefers-color-scheme: dark) {
        .uca-ann-counter { color: #9ca3af; }
      }

      .uca-ann-close-btn {
        background: rgba(0, 0, 0, 0.06); border: none; cursor: pointer;
        width: 32px; height: 32px; border-radius: 50%;
        display: flex; align-items: center; justify-content: center;
        color: #6b7280; transition: background 0.15s, color 0.15s;
        font-size: 18px; line-height: 1; margin-left: auto;
      }
      .uca-ann-close-btn:hover { background: rgba(0, 0, 0, 0.12); color: #111827; }
      @media (prefers-color-scheme: dark) {
        .uca-ann-close-btn { background: rgba(255, 255, 255, 0.1); color: #9ca3af; }
        .uca-ann-close-btn:hover { background: rgba(255, 255, 255, 0.2); color: #ffffff; }
      }
      .uca-ann-close-btn:disabled {
        opacity: 0.35; cursor: not-allowed;
      }

      .uca-ann-media-wrap {
        width: 100%; max-height: 220px; overflow: hidden; background: rgba(0, 0, 0, 0.03);
        display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        padding: 12px 16px 0; box-sizing: border-box;
      }
      @media (prefers-color-scheme: dark) {
        .uca-ann-media-wrap { background: rgba(255, 255, 255, 0.03); }
      }
      .uca-ann-media-wrap img, .uca-ann-media-wrap video {
        max-width: 100%; max-height: 200px; width: auto; height: auto; object-fit: contain; display: block;
        border-radius: 10px;
      }
      .uca-ann-media-wrap iframe {
        width: 100%; height: 250px; border: none;
      }
      .uca-ann-media-icon {
        font-size: 54px; padding: 18px 0; display: flex; justify-content: center;
      }

      .uca-ann-content {
        padding: 16px 22px 20px; overflow-y: auto; flex: 1 1 auto;
      }
      .uca-ann-content h2 {
        margin: 0 0 6px; font-size: 20px; font-weight: 800; line-height: 1.3; letter-spacing: -0.01em;
      }
      .uca-ann-content h3 {
        margin: 0 0 12px; font-size: 14px; font-weight: 500; color: #4b5563; line-height: 1.4;
      }
      @media (prefers-color-scheme: dark) {
        .uca-ann-content h3 { color: #9ca3af; }
      }
      .uca-ann-body {
        font-size: 14px; line-height: 1.6; color: #374151;
      }
      @media (prefers-color-scheme: dark) {
        .uca-ann-body { color: #d1d5db; }
      }
      .uca-ann-body p { margin: 0 0 10px; }
      .uca-ann-body p:last-child { margin-bottom: 0; }
      .uca-ann-body a { color: #2563eb; text-decoration: underline; font-weight: 600; }

      .uca-ann-countdown {
        background: #fef3c7; color: #92400e; padding: 8px 14px; font-size: 13px; font-weight: 700;
        text-align: center; border-radius: 8px; margin: 12px 0 4px;
        display: flex; align-items: center; justify-content: center; gap: 6px;
      }
      @media (prefers-color-scheme: dark) {
        .uca-ann-countdown { background: #78350f; color: #fde68a; }
      }

      .uca-ann-footer {
        padding: 14px 22px 18px; border-top: 1px solid rgba(0, 0, 0, 0.08);
        display: flex; flex-direction: column; gap: 8px; flex-shrink: 0;
      }
      @media (prefers-color-scheme: dark) {
        .uca-ann-footer { border-top-color: rgba(255, 255, 255, 0.08); }
      }
      .uca-ann-actions {
        display: flex; flex-wrap: wrap; gap: 10px; justify-content: flex-end;
      }
      .uca-ann-btn {
        font: inherit; font-size: 14px; font-weight: 700; padding: 10px 18px; border-radius: 10px;
        cursor: pointer; border: none; transition: transform 0.1s, filter 0.15s, opacity 0.15s;
        text-align: center; text-decoration: none; display: inline-flex; align-items: center; justify-content: center;
        gap: 6px; flex: 1 1 auto; min-width: 130px;
      }
      .uca-ann-btn:hover { filter: brightness(1.08); }
      .uca-ann-btn:active { transform: scale(0.98); }
      .uca-ann-btn:disabled { opacity: 0.45; cursor: not-allowed; }

      .uca-ann-btn-primary { background: #2563eb; color: #ffffff; }
      .uca-ann-btn-secondary { background: #f3f4f6; color: #374151; }
      @media (prefers-color-scheme: dark) {
        .uca-ann-btn-secondary { background: #2e3544; color: #f3f4f6; }
      }
      .uca-ann-btn-success { background: #059669; color: #ffffff; }
      .uca-ann-btn-danger { background: #dc2626; color: #ffffff; }

      .uca-ann-nav-bar {
        display: flex; align-items: center; justify-content: space-between;
        margin-top: 4px; padding-top: 8px;
      }
      .uca-ann-nav-dots { display: flex; gap: 6px; }
      .uca-ann-dot {
        width: 8px; height: 8px; border-radius: 50%; background: #d1d5db;
        transition: width 0.2s, background 0.2s; cursor: pointer;
      }
      .uca-ann-dot.active { width: 22px; border-radius: 9999px; background: #2563eb; }
      @media (prefers-color-scheme: dark) {
        .uca-ann-dot { background: #4b5563; }
        .uca-ann-dot.active { background: #60a5fa; }
      }
      .uca-ann-nav-arrows { display: flex; gap: 6px; }
      .uca-ann-arrow {
        background: none; border: 1px solid rgba(0, 0, 0, 0.15); border-radius: 6px;
        width: 28px; height: 28px; display: flex; align-items: center; justify-content: center;
        cursor: pointer; font-size: 14px; font-weight: bold; color: inherit;
      }
      @media (prefers-color-scheme: dark) {
        .uca-ann-arrow { border-color: rgba(255, 255, 255, 0.15); }
      }
    `;
    document.head.appendChild(style);
  }

  // Exécute une action déclenchée par un bouton.
  async function executeAction(action, ann) {
    if (!action) return;
    const type = action.type_action || "fermer";
    const target = action.cible || "";

    if (type === "lien" && target) {
      if (typeof window !== "undefined" && window.__TAURI__) {
        try {
          if (window.__TAURI__.opener && typeof window.__TAURI__.opener.openUrl === "function") {
            await window.__TAURI__.opener.openUrl(target);
          } else if (window.__TAURI__.core && typeof window.__TAURI__.core.invoke === "function") {
            await window.__TAURI__.core.invoke("plugin:opener|open_url", { url: target });
          } else {
            window.open(target, "_blank", "noopener");
          }
        } catch (_) {
          window.open(target, "_blank", "noopener");
        }
      } else if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url: target });
      } else {
        window.open(target, "_blank", "noopener");
      }
    } else if (type === "maj") {
      // Déclenche la vérification / flux de mise à jour approprié
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ type: "UCA_FORCE_UPDATE_CHECK" });
      }
      if (target) {
        window.open(target, "_blank", "noopener");
      } else {
        window.open("https://kiricoucou.github.io/uca-extension/extension/#maj", "_blank", "noopener");
      }
    } else if (type === "navigation" && target) {
      if (target === "settings") {
        if (typeof window.openToolPanel === "function") window.openToolPanel("settingsPanel");
        else location.href = location.pathname.includes("/app/") ? "settings.html" : "../settings.html";
      } else if (target === "news") {
        location.href = location.pathname.includes("/app/") ? "nouveautes.html" : "../nouveautes.html";
      } else if (target === "agenda") {
        if (typeof window.showTab === "function") window.showTab(0);
      } else {
        location.href = target;
      }
    } else if (type === "application" && target) {
      location.href = target;
    } else if (type === "copier" && target) {
      try {
        await navigator.clipboard.writeText(target);
        alert("Copié dans le presse-papiers !");
      } catch (_) {}
    }

    // Si l'action demande la fermeture ou si c'est une action classique non bloquante
    if (type === "fermer" || !ann.comportement || !ann.comportement.bloquant) {
      await dismissCurrent();
    }
  }

  // Ferme ou passe à l'annonce suivante dans la file.
  async function dismissCurrent() {
    const current = activeQueue[currentIndex];
    if (current) {
      const { uca_annonces_state } = await getStorage(STATE_KEY);
      const st = uca_annonces_state || { dismissed: [] };
      if (!st.dismissed.includes(current.id)) {
        st.dismissed.push(current.id);
        await setStorage({ [STATE_KEY]: st });
      }
    }

    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    if (autoAdvanceTimer) { clearTimeout(autoAdvanceTimer); autoAdvanceTimer = null; }

    if (currentIndex < activeQueue.length - 1) {
      currentIndex++;
      renderCurrentInModal();
    } else {
      closeModal();
    }
  }

  function closeModal() {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    if (autoAdvanceTimer) { clearTimeout(autoAdvanceTimer); autoAdvanceTimer = null; }
    if (currentModalEl && currentModalEl.parentNode) {
      currentModalEl.parentNode.removeChild(currentModalEl);
    }
    currentModalEl = null;
    activeQueue = [];
    currentIndex = 0;
  }

  // Construit et affiche la vue de l'annonce courante.
  function renderCurrentInModal() {
    if (!currentModalEl) return;
    const ann = activeQueue[currentIndex];
    if (!ann) { closeModal(); return; }

    const isBlocking = ann.comportement && ann.comportement.bloquant;
    let countdownLeft = Number(ann.comportement && ann.comportement.compte_a_rebours_secondes) || 0;

    const card = currentModalEl.querySelector(".uca-ann-card");
    if (!card) return;

    // Application des styles configurables de l'annonce
    if (ann.style) {
      if (ann.style.largeur_max) card.style.setProperty("--uca-card-max-w", ann.style.largeur_max);
      if (ann.style.hauteur_max) card.style.setProperty("--uca-card-max-h", ann.style.hauteur_max);
      if (ann.style.rayon_bordure) card.style.setProperty("--uca-card-radius", ann.style.rayon_bordure);
    }

    card.innerHTML = "";

    // Barre supérieure : badge, compteur et bouton fermer
    const topbar = document.createElement("div");
    topbar.className = "uca-ann-topbar";

    const badgeGroup = document.createElement("div");
    badgeGroup.className = "uca-ann-badge-group";
    if (ann.contenu && ann.contenu.badge) {
      const badge = document.createElement("span");
      badge.className = "uca-ann-badge";
      badge.textContent = ann.contenu.badge;
      badgeGroup.appendChild(badge);
    }
    if (activeQueue.length > 1) {
      const counter = document.createElement("span");
      counter.className = "uca-ann-counter";
      counter.textContent = `${currentIndex + 1} / ${activeQueue.length}`;
      badgeGroup.appendChild(counter);
    }
    topbar.appendChild(badgeGroup);

    // Bouton fermeture (croix)
    const closeBtn = document.createElement("button");
    closeBtn.className = "uca-ann-close-btn";
    closeBtn.type = "button";
    closeBtn.innerHTML = "&times;";
    closeBtn.setAttribute("aria-label", "Fermer");

    if (isBlocking) {
      closeBtn.disabled = true;
      closeBtn.style.visibility = countdownLeft > 0 ? "visible" : "hidden";
    }
    closeBtn.onclick = () => dismissCurrent();
    topbar.appendChild(closeBtn);
    card.appendChild(topbar);

    // Média riche (Image, Vidéo, YouTube, Icône)
    if (ann.contenu && ann.contenu.media) {
      const m = ann.contenu.media;
      const mediaWrap = document.createElement("div");
      mediaWrap.className = "uca-ann-media-wrap";

      if (m.type === "image" && m.url) {
        const img = document.createElement("img");
        img.src = m.url;
        img.alt = m.alt || "Annonce";
        img.loading = "lazy";
        mediaWrap.appendChild(img);
        card.appendChild(mediaWrap);
      } else if (m.type === "video" && m.url) {
        const video = document.createElement("video");
        video.src = m.url;
        video.controls = true;
        video.playsInline = true;
        video.autoplay = !!m.autoplay;
        mediaWrap.appendChild(video);
        card.appendChild(mediaWrap);
      } else if (m.type === "youtube" && m.url) {
        const iframe = document.createElement("iframe");
        iframe.src = m.url;
        iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
        iframe.allowFullscreen = true;
        mediaWrap.appendChild(iframe);
        card.appendChild(mediaWrap);
      } else if (m.type === "icon" && m.valeur) {
        const iconWrap = document.createElement("div");
        iconWrap.className = "uca-ann-media-icon";
        iconWrap.textContent = m.valeur;
        card.appendChild(iconWrap);
      }
    }

    // Corps textuel
    const content = document.createElement("div");
    content.className = "uca-ann-content";
    content.setAttribute("tabindex", "0");
    content.setAttribute("role", "region");
    content.setAttribute("aria-label", "Contenu de l'annonce");

    if (ann.contenu && ann.contenu.titre) {
      const h2 = document.createElement("h2");
      h2.id = "ucaAnnTitle";
      h2.textContent = ann.contenu.titre;
      content.appendChild(h2);
      if (currentModalEl) {
        currentModalEl.setAttribute("aria-labelledby", "ucaAnnTitle");
      }
    } else if (currentModalEl) {
      currentModalEl.setAttribute("aria-label", "Annonce");
    }
    if (ann.contenu && ann.contenu.sous_titre) {
      const h3 = document.createElement("h3");
      h3.textContent = ann.contenu.sous_titre;
      content.appendChild(h3);
    }
    if (ann.contenu && ann.contenu.corps_html) {
      const body = document.createElement("div");
      body.className = "uca-ann-body";
      body.innerHTML = ann.contenu.corps_html;
      content.appendChild(body);
    }

    // Affichage d'un compte à rebours si requis
    let countdownEl = null;
    if (countdownLeft > 0) {
      countdownEl = document.createElement("div");
      countdownEl.className = "uca-ann-countdown";
      countdownEl.textContent = `⏳ Déverrouillage dans ${countdownLeft} s...`;
      content.appendChild(countdownEl);

      if (countdownTimer) clearInterval(countdownTimer);
      countdownTimer = setInterval(() => {
        countdownLeft--;
        if (countdownLeft > 0) {
          if (countdownEl) countdownEl.textContent = `⏳ Déverrouillage dans ${countdownLeft} s...`;
        } else {
          clearInterval(countdownTimer);
          countdownTimer = null;
          if (countdownEl && countdownEl.parentNode) countdownEl.parentNode.removeChild(countdownEl);
          if (!isBlocking || !ann.comportement.action_obligatoire) {
            closeBtn.disabled = false;
            closeBtn.style.visibility = "visible";
          }
          // Réactivation des boutons
          card.querySelectorAll(".uca-ann-btn").forEach((b) => (b.disabled = false));
        }
      }, 1000);
    }

    card.appendChild(content);

    // Pied de page : boutons d'actions et navigation carrousel
    const footer = document.createElement("div");
    footer.className = "uca-ann-footer";

    const actionsWrap = document.createElement("div");
    actionsWrap.className = "uca-ann-actions";

    const actionList = Array.isArray(ann.actions) && ann.actions.length ? ann.actions : [
      { id: "fermer_defaut", texte: isBlocking ? "Fermer" : "Compris", style: "primaire", type_action: "fermer" }
    ];

    actionList.forEach((act) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const stClass = act.style === "succes" ? "uca-ann-btn-success" : act.style === "danger" ? "uca-ann-btn-danger" : act.style === "secondaire" ? "uca-ann-btn-secondary" : "uca-ann-btn-primary";
      btn.className = `uca-ann-btn ${stClass}`;
      btn.textContent = act.texte || "Valider";
      if (countdownLeft > 0 && isBlocking) {
        btn.disabled = true;
      }
      btn.onclick = () => executeAction(act, ann);
      actionsWrap.appendChild(btn);
    });
    footer.appendChild(actionsWrap);

    // Navigation Carrousel si plusieurs annonces
    if (activeQueue.length > 1) {
      const navBar = document.createElement("div");
      navBar.className = "uca-ann-nav-bar";

      const dots = document.createElement("div");
      dots.className = "uca-ann-nav-dots";
      for (let i = 0; i < activeQueue.length; i++) {
        const dot = document.createElement("span");
        dot.className = `uca-ann-dot ${i === currentIndex ? "active" : ""}`;
        dot.onclick = () => {
          currentIndex = i;
          renderCurrentInModal();
        };
        dots.appendChild(dot);
      }
      navBar.appendChild(dots);

      const arrows = document.createElement("div");
      arrows.className = "uca-ann-nav-arrows";

      const prev = document.createElement("button");
      prev.className = "uca-ann-arrow";
      prev.type = "button";
      prev.innerHTML = "&lsaquo;";
      prev.disabled = currentIndex === 0;
      prev.onclick = () => {
        if (currentIndex > 0) { currentIndex--; renderCurrentInModal(); }
      };

      const next = document.createElement("button");
      next.className = "uca-ann-arrow";
      next.type = "button";
      next.innerHTML = "&rsaquo;";
      next.disabled = currentIndex === activeQueue.length - 1;
      next.onclick = () => {
        if (currentIndex < activeQueue.length - 1) { currentIndex++; renderCurrentInModal(); }
      };

      arrows.append(prev, next);
      navBar.appendChild(arrows);
      footer.appendChild(navBar);
    }

    card.appendChild(footer);

    // Défilement automatique si configuré
    if (autoAdvanceTimer) clearTimeout(autoAdvanceTimer);
    if (ann.carrousel && ann.carrousel.duree_diapositive_secondes && activeQueue.length > 1) {
      const ms = Math.max(5, Number(ann.carrousel.duree_diapositive_secondes)) * 1000;
      autoAdvanceTimer = setTimeout(() => {
        if (currentIndex < activeQueue.length - 1) {
          currentIndex++;
          renderCurrentInModal();
        }
      }, ms);
    }
  }

  // Ouvre le widget / modale avec une liste d'annonces.
  function displayQueue(queue, startIndex = 0) {
    if (!queue || !queue.length) return;

    // Si nous sommes dans une iframe (ex: agendaFrame dans app/shell.html),
    // on délègue l'affichage à la fenêtre principale pour couvrir tout l'écran de l'application.
    try {
      if (window !== window.top && window.top && window.top.UCA_ANNONCES && typeof window.top.UCA_ANNONCES.showQueue === "function") {
        window.top.UCA_ANNONCES.showQueue(queue, startIndex);
        return;
      }
    } catch (_) {}

    injectStyles();

    if (!currentModalEl) {
      const backdrop = document.createElement("div");
      backdrop.id = "ucaAnnoncesRoot";
      backdrop.className = "uca-ann-backdrop";
      backdrop.setAttribute("role", "dialog");
      backdrop.setAttribute("aria-modal", "true");
      backdrop.setAttribute("aria-label", "Annonces");

      const card = document.createElement("div");
      card.className = "uca-ann-card";
      backdrop.appendChild(card);

      // Support des gestes tactiles swipe gauche/droite
      let touchStartX = 0;
      card.addEventListener("touchstart", (e) => { touchStartX = e.changedTouches[0].clientX; }, { passive: true });
      card.addEventListener("touchend", (e) => {
        const diffX = e.changedTouches[0].clientX - touchStartX;
        if (Math.abs(diffX) > 50) {
          if (diffX < 0 && currentIndex < activeQueue.length - 1) { currentIndex++; renderCurrentInModal(); }
          else if (diffX > 0 && currentIndex > 0) { currentIndex--; renderCurrentInModal(); }
        }
      }, { passive: true });

      // Clavier : flèches gauche/droite et Échap si non bloquant
      window.addEventListener("keydown", (e) => {
        if (!currentModalEl) return;
        const cur = activeQueue[currentIndex];
        const isBlock = cur && cur.comportement && cur.comportement.bloquant;
        if (e.key === "Escape" && !isBlock) {
          dismissCurrent();
        } else if (e.key === "ArrowRight" && currentIndex < activeQueue.length - 1) {
          currentIndex++; renderCurrentInModal();
        } else if (e.key === "ArrowLeft" && currentIndex > 0) {
          currentIndex--; renderCurrentInModal();
        }
      });

      document.body.appendChild(backdrop);
      currentModalEl = backdrop;
    }

    activeQueue = queue;
    currentIndex = Math.max(0, Math.min(startIndex, queue.length - 1));
    renderCurrentInModal();
  }

  // =========================================================================
  // LOGIQUE DE SYNCHRONISATION & ÉVALUATION PÉRIODIQUE
  // =========================================================================

  async function evaluateAndDisplay(forceCheckRemote = false) {
    // Si la fenêtre de mise à jour obligatoire (updategate) est active, elle est strictement prioritaire
    if (document.getElementById("ucaUpdateGate")) return;

    let { uca_annonces, uca_annonces_state } = await getStorage([STORAGE_KEY, STATE_KEY]);
    let annonces = Array.isArray(uca_annonces) ? uca_annonces : [];

    // Téléchargement distant si demandé ou si aucune donnée en cache
    if (forceCheckRemote || !annonces.length) {
      const fresh = await fetchRemoteAnnounces();
      if (fresh && fresh.length) {
        annonces = fresh;
        await setStorage({ [STORAGE_KEY]: fresh });
      }
    }

    const st = uca_annonces_state || { dismissed: [] };
    const now = Date.now();

    // Filtre les annonces actives et ciblant l'environnement
    const valid = annonces.filter((a) => a.active && matchesTarget(a.ciblage, CURRENT_ENV) && isTimeActive(a.diffusion, now));

    // Synchronisation systématique avec le journal d'activité (cloche)
    syncWithActivity(valid);

    // Détermine lesquelles doivent être affichées en premier plan
    const toShow = valid.filter((a) => {
      if (a.comportement && a.comportement.bloquant) return true; // Bloquante : affichage obligatoire
      return !st.dismissed.includes(a.id); // Non bloquante : affichage si pas encore ignorée
    });

    // Tri par priorité décroissante
    toShow.sort((a, b) => (Number(b.priorite) || 0) - (Number(a.priorite) || 0));

    if (toShow.length && !currentModalEl) {
      displayQueue(toShow, 0);
    }
  }

  // Démarre la surveillance automatique
  function startEngine() {
    // Si la page est automatisée par un outil de test (Playwright, Selenium, WebDriver)
    // et qu'aucun test explicite des annonces n'a activé window.__UCA_TEST_ANNONCES__,
    // on ne déclenche ni le téléchargement réseau ni l'ouverture intempestive de modales au chargement.
    if (typeof navigator !== "undefined" && navigator.webdriver && !(typeof window !== "undefined" && window.__UCA_TEST_ANNONCES__)) {
      return;
    }

    evaluateAndDisplay(true);

    // Vérification toutes les 5 minutes
    setInterval(() => {
      evaluateAndDisplay(true);
    }, SYNC_INTERVAL_MS);

    // Vérification au retour sur l'onglet
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") evaluateAndDisplay(true);
    });
    window.addEventListener("focus", () => {
      evaluateAndDisplay(false);
    });

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && (changes[STORAGE_KEY] || changes[STATE_KEY])) {
          evaluateAndDisplay(false);
        }
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startEngine);
  } else {
    startEngine();
  }

  // API publique
  root.UCA_ANNONCES = {
    sync: () => evaluateAndDisplay(true),
    showQueue: (queue, startIndex) => displayQueue(queue, startIndex),
    show: async (id) => {
      let { uca_annonces } = await getStorage(STORAGE_KEY);
      let list = Array.isArray(uca_annonces) ? uca_annonces : [];
      if (!list.length) {
        const fresh = await fetchRemoteAnnounces();
        if (fresh) list = fresh;
      }
      const match = list.find((a) => a.id === id);
      if (match) {
        displayQueue([match], 0);
      } else if (list.length) {
        displayQueue(list, 0);
      }
    },
    getAll: async () => {
      let { uca_annonces } = await getStorage(STORAGE_KEY);
      return Array.isArray(uca_annonces) ? uca_annonces : [];
    },
    getEnv: () => CURRENT_ENV,
    dismiss: dismissCurrent,
    close: closeModal,
  };

})(typeof self !== "undefined" ? self : this);
