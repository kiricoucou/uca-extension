/* Télémétrie anonyme et privée pour l'extension et l'application mobile UCA.
   Envoie des diagnostics statistiques légers vers le Cloudflare Worker :
   - Taux de disponibilité et temps de réponse d'Odin/Moodle
   - Versions utilisées et design actif
   - Détection d'erreurs ou pannes côté serveur

   CONFIDENTIALITÉ ABSOLUE (ZÉRO FUITE) :
   - Aucun identifiant étudiant (pas de login CAS, pas de mot de passe, pas de cookie)
   - Aucune note, absence ou nom de cours
   - Aucune adresse IP n'est collectée ni enregistrée
*/
(function (root) {
  "use strict";

  const WORKER_ENDPOINT = "https://edt-uca-sync.kiriku-discord.workers.dev/api/report";
  let lastReportTime = 0;
  const MIN_INTERVAL_MS = 15000; // Pas plus d'un rapport toutes les 15 secondes

  function getPlatform() {
    if (typeof root.UCA_APP !== "undefined" && root.UCA_APP) return "android_apk";
    if (typeof navigator !== "undefined" && navigator.userAgent) {
      if (/Android.*wv/i.test(navigator.userAgent)) return "android_webview";
      if (/Firefox/i.test(navigator.userAgent)) return "firefox_extension";
      if (/Edg/i.test(navigator.userAgent)) return "edge_extension";
      if (/Chrome/i.test(navigator.userAgent)) return "chrome_extension";
    }
    return "web_extension";
  }

  function getVersion() {
    try {
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getManifest) {
        return chrome.runtime.getManifest().version || "1.47.8";
      }
    } catch (_) {}
    return "1.47.8";
  }

  async function getActiveDesign() {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
          chrome.storage.local.get("uca_design", (d) => resolve(d && d.uca_design ? d.uca_design : "anime"));
        } else {
          resolve(localStorage.getItem("uca_design") || "anime");
        }
      } catch (_) {
        resolve("anime");
      }
    });
  }

  /**
   * Envoie un rapport statistique 100% anonyme au Cloudflare Worker.
   * @param {string} eventName - Nom de l'événement (ex: "sync_success", "sync_error", "app_start")
   * @param {object} meta - Données statistiques facultatives (latencyMs, status, details)
   */
  async function report(eventName, meta = {}) {
    const now = Date.now();
    // Évite le spam de requêtes
    if (now - lastReportTime < MIN_INTERVAL_MS && eventName !== "sync_error") {
      return false;
    }
    lastReportTime = now;

    try {
      const design = await getActiveDesign();
      const payload = {
        event: String(eventName || "event").slice(0, 32),
        version: getVersion(),
        platform: getPlatform(),
        design: String(design).slice(0, 20),
        latencyMs: typeof meta.latencyMs === "number" ? Math.round(meta.latencyMs) : null,
        status: typeof meta.status === "number" ? meta.status : 200,
        details: String(meta.details || "").slice(0, 150).replace(/[<>"'&]/g, "")
      };

      const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timeout = setTimeout(() => { if (ctl) ctl.abort(); }, 4000);

      const res = await fetch(WORKER_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "X-UCA-Client": "telemetry-1.0"
        },
        body: JSON.stringify(payload),
        mode: "cors",
        credentials: "omit",
        signal: ctl ? ctl.signal : undefined
      }).catch(() => null);

      clearTimeout(timeout);
      return res && res.ok;
    } catch (_) {
      // Échec silencieux garanti : la télémétrie ne doit jamais impacter l'utilisateur
      return false;
    }
  }

  root.UCA_TELEMETRY = {
    report,
    getPlatform,
    getVersion
  };

})(typeof self !== "undefined" ? self : this);
