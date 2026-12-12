/* Déconnexion : une seule fenêtre à questions pour l'extension, le site, l'application web (PWA) et les pages de l'APK.
   Trois choix, tous par boutons :
     1. Me déconnecter et GARDER mes données : la connexion à l'ENT (CAS) est toujours fermée dans l'extension et l'application,
        sinon la synchronisation suivante revenait toute seule sur le même compte. Seul le site pose encore la question.
     2. Me déconnecter et TOUT SUPPRIMER -> confirmation, avec un fichier de sauvegarde proposé avant ; connexion à l'ENT fermée.
     3. Annuler.
   Ce que « se déconnecter » veut dire dépend de l'endroit :
     - extension : suppression des cookies de connexion (ent.uca.fr, odin.iut.uca.fr, Moodle) par background.js ;
     - application Android : fait côté natif (MainActivity.logout), pas par cette page ;
     - site / application web : une page web ne peut ni lire ni supprimer les cookies d'un autre site, donc aucune session
       UCA n'y est gardée ; « avec A2F » ouvre la page de déconnexion de l'ENT dans un nouvel onglet.
   Aucune donnée n'est envoyée nulle part. UCA_LOGOUT.open({ wipe, afterWipe }) : wipe() efface les données de la page
   qui l'appelle (chaque page sait lesquelles), afterWipe() la renvoie ensuite à son écran d'accueil. */
(function (root) {
  "use strict";
  if (root.UCA_LOGOUT) return;
  const CAS_LOGOUT_URL = "https://ent.uca.fr/cas/logout";

  function platform() {
    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id) return "extension";
    if (root.AndroidUCA && typeof root.AndroidUCA.requestLogout === "function") return "android";
    return "web";
  }

  function askExtension(mode) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "UCA_LOGOUT_REQUEST", mode }, (res) => { void chrome.runtime.lastError; resolve(res || { ok: false }); });
      } catch (e) { resolve({ ok: false, error: String((e && e.message) || e) }); }
    });
  }

  /* Exécute la déconnexion. opts : { wipe, a2f } ; hooks : { wipe() } (efface les données de la page). Tout effacement
     ferme aussi la connexion à l'ENT : on ne laisse pas une session ouverte sur un appareil dont on vide les données. */
  async function perform(opts, hooks) {
    opts = opts || {};
    const wipe = !!opts.wipe, where = platform(), a2f = where !== "web" || wipe || !!opts.a2f;   // jamais de connexion gardée
    const out = { platform: where, wipe, a2f, loggedOut: false, casPage: false, wiped: false };
    if (where === "extension") {
      out.loggedOut = !!(await askExtension("full")).ok;
    } else if (where === "android") {
      try { root.AndroidUCA.requestLogout(JSON.stringify({ wipe, a2f })); out.loggedOut = true; } catch (e) { /* pont indisponible */ }
    } else {
      // Aucune session UCA à fermer ici. Appelé dans le geste de l'utilisateur (avant tout await) : l'onglet n'est pas bloqué.
      if (a2f) { try { root.open(CAS_LOGOUT_URL, "_blank", "noopener"); out.casPage = true; } catch (e) { /* bloqué par le navigateur */ } }
      out.loggedOut = true;
    }
    try { await chrome.storage.local.set({ uca_session_expired: true }); } catch (e) { /* stockage indisponible */ }
    if (wipe && hooks && typeof hooks.wipe === "function") { await hooks.wipe(); out.wiped = true; }
    if (wipe) { try { root.indexedDB.deleteDatabase("uca_cahier"); } catch (e) { /* stockage indisponible */ } }   // images du cahier
    return out;
  }

  function injectStyles() {
    if (document.getElementById("ucaLogoutStyles")) return;
    const st = document.createElement("style"); st.id = "ucaLogoutStyles";
    st.textContent = `
.uca-lo-backdrop{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.6);box-sizing:border-box;}
.uca-lo-card{box-sizing:border-box;width:100%;max-width:460px;max-height:calc(100vh - 32px);overflow:auto;padding:20px;border-radius:18px;background:var(--surface,Canvas);color:var(--text,CanvasText);border:1px solid var(--border,rgba(127,127,127,.5));box-shadow:0 18px 50px rgba(0,0,0,.45);font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;}
.uca-lo-card h2{margin:0 0 8px;font-size:19px;font-weight:700;}
.uca-lo-card p{margin:0 0 14px;}
.uca-lo-note{font-size:13px;opacity:.85;}
.uca-lo-btn{display:block;width:100%;box-sizing:border-box;margin:0 0 10px;padding:11px 16px;min-height:46px;text-align:left;font:inherit;font-weight:600;border-radius:14px;cursor:pointer;background:var(--surface,Canvas);color:var(--text,CanvasText);border:1.5px solid var(--border,rgba(127,127,127,.6));}
.uca-lo-btn:hover:not(:disabled){border-color:var(--focus,var(--accent2,#0b57d0));}
.uca-lo-btn:focus-visible{outline:3px solid var(--focus,var(--accent2,#0b57d0));outline-offset:2px;}
.uca-lo-btn:disabled{opacity:.55;cursor:default;}
.uca-lo-btn.primary{background:var(--focus,var(--accent,#0b57d0));color:var(--on-focus,var(--on-accent,#fff));border-color:transparent;}
.uca-lo-btn.danger{background:var(--danger,#b3261e);color:var(--on-danger,var(--on-accent,#fff));border-color:transparent;}
.uca-lo-btn.ghost{font-weight:500;text-align:center;}
.uca-lo-hint{display:block;margin-top:2px;font-size:12.5px;font-weight:400;opacity:.92;}
.uca-lo-status{min-height:1.3em;margin:0 0 10px;font-weight:600;}
@media (prefers-reduced-motion:no-preference){.uca-lo-card{animation:uca-lo-in .16s ease-out;}@keyframes uca-lo-in{from{transform:translateY(8px)}to{transform:none}}}`;
    document.head.appendChild(st);
  }

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

  function open(opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      injectStyles();
      const opener = document.activeElement, where = platform();
      const back = el("div", "uca-lo-backdrop"), card = el("div", "uca-lo-card");
      card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true");
      card.setAttribute("aria-labelledby", "ucaLoTitle"); card.setAttribute("aria-describedby", "ucaLoBody");
      back.appendChild(card);
      let busy = false, result = { done: false };

      function close() {
        document.removeEventListener("keydown", onKey, true); back.remove();
        if (opener && typeof opener.focus === "function") { try { opener.focus(); } catch (e) { /* élément parti */ } }
        resolve(result);
      }
      function onKey(e) {
        if (e.key === "Escape" && !busy) { e.preventDefault(); close(); return; }
        if (e.key !== "Tab") return;
        const items = [...card.querySelectorAll("button:not(:disabled)")];
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
      function btn(label, kind, onClick, hint) {
        const b = el("button", "uca-lo-btn" + (kind ? " " + kind : "")); b.type = "button";
        b.appendChild(document.createTextNode(label));
        if (hint) b.appendChild(el("span", "uca-lo-hint", hint));
        b.addEventListener("click", onClick);
        return b;
      }
      function screen(title, body, note, buttons, status) {
        card.textContent = "";
        const h = el("h2", "", title); h.id = "ucaLoTitle";
        const p = el("p", "", body); p.id = "ucaLoBody";
        card.append(h, p);
        if (note) card.appendChild(el("p", "uca-lo-note", note));
        if (status) { const s = el("p", "uca-lo-status", status); s.setAttribute("role", "status"); card.appendChild(s); }
        buttons.forEach((b) => card.appendChild(b));
        const f = card.querySelector("button"); if (f) f.focus();
      }
      function setBusy(on, text) {
        busy = on;
        card.querySelectorAll("button").forEach((b) => { b.disabled = on; });
        let s = card.querySelector(".uca-lo-status");
        if (!s) { s = el("p", "uca-lo-status"); s.setAttribute("role", "status"); card.insertBefore(s, card.querySelector(".uca-lo-btn")); }
        s.textContent = on ? text : "";
      }

      function stepChoice() {
        screen("Se déconnecter",
          "Que veux-tu faire de tes données sur cet appareil (emploi du temps, notes, absences, devoirs, réglages) ?",
          where === "web" ? "Ici, aucune connexion UCA n'est gardée par l'application : seule la page de déconnexion de l'ENT peut fermer ta connexion à l'université." : "",
          [btn("Me déconnecter et garder mes données", "primary", () => { if (where === "web") stepA2f(); else run(false, true); },
              where === "web" ? "" : "La connexion est oubliée : identifiant, mot de passe et code seront redemandés."),
           btn("Me déconnecter et tout supprimer", "danger", stepWipe),
           btn("Annuler", "ghost", close)]);
      }
      function stepA2f() {
        screen("À ta prochaine connexion",
          "Veux-tu que la double authentification (A2F) te soit redemandée ?", "",
          [btn("Oui, redemander l'A2F", "primary", () => run(false, true),
              where === "web" ? "Ouvre la page de déconnexion de l'ENT dans un nouvel onglet : mot de passe et code seront redemandés."
                              : "Ferme aussi ta connexion à l'ENT : mot de passe et code seront redemandés."),
           btn("Non, sans l'A2F", "", () => run(false, false),
              where === "web" ? "Aucune connexion UCA n'est modifiée ; l'application se marque simplement comme déconnectée."
                              : "Garde ta connexion à l'ENT tant qu'elle est valable : tu te reconnectes sans retaper de code (à éviter sur un appareil partagé)."),
           btn("Retour", "ghost", stepChoice)]);
      }
      function stepWipe() {
        const buttons = [];
        const T = root.UCA_TRANSFER;
        if (T && typeof T.snapshot === "function" && typeof T.exportFile === "function") {
          buttons.push(btn("Enregistrer d'abord un fichier de sauvegarde", "", async (e) => {
            const b = e.currentTarget; b.disabled = true;
            try { await T.exportFile(await T.snapshot()); b.firstChild.textContent = "Sauvegarde enregistrée (téléchargements)"; } catch (err) { b.firstChild.textContent = "Sauvegarde impossible"; }
            b.disabled = false;
          }));
        }
        buttons.push(btn("Oui, tout supprimer", "danger", () => run(true, true)));
        buttons.push(btn("Retour", "ghost", stepChoice));
        screen("Tout supprimer ?",
          "Cours, notes, évolution de la moyenne, commentaires, devoirs, absences et réglages seront effacés de cet appareil, et ta connexion à l'ENT sera fermée (mot de passe et double authentification redemandés). Cette action est définitive.",
          "Pour les garder, enregistre d'abord un fichier de sauvegarde.", buttons);
      }
      function stepDone(r) {
        const text = r.wipe ? "Toutes tes données ont été supprimées de cet appareil et ta connexion à l'ENT est fermée."
          : r.a2f ? (r.casPage ? "Tu es déconnecté, tes données sont gardées. La page de déconnexion de l'ENT s'est ouverte dans un nouvel onglet : mot de passe et double authentification seront redemandés."
                              : "Tu es déconnecté, tes données sont gardées. Mot de passe et double authentification seront redemandés à ta prochaine connexion.")
          : (where === "web" ? "Tu es déconnecté, tes données sont gardées. Aucune connexion UCA n'a été modifiée."
                             : "Tu es déconnecté, tes données sont gardées. Ta connexion à l'ENT est conservée : la reconnexion se fera sans double authentification tant qu'elle est valable.");
        screen(r.wipe ? "Données supprimées" : "Déconnecté", text, r.loggedOut ? "" : "La session n'a pas pu être fermée automatiquement : ferme-la sur le site de l'université.",
          [btn("Fermer", "primary", () => { result = Object.assign({ done: true }, r); close(); if (typeof opts.afterDone === "function") opts.afterDone(r); })]);
      }
      async function run(wipe, a2f) {
        setBusy(true, wipe ? "Suppression en cours…" : "Déconnexion en cours…");
        let r;
        try { r = await perform({ wipe, a2f }, { wipe: opts.wipe }); } catch (e) { setBusy(false); screen("Échec", "L'opération n'a pas abouti : " + String((e && e.message) || e), "", [btn("Retour", "", stepChoice)]); return; }
        busy = false; result = Object.assign({ done: true }, r);
        if (wipe && typeof opts.afterWipe === "function") { opts.afterWipe(r); return; }
        stepDone(r);
      }

      document.addEventListener("keydown", onKey, true);
      back.addEventListener("mousedown", (e) => { if (e.target === back && !busy) close(); });
      document.body.appendChild(back);
      stepChoice();
    });
  }

  root.UCA_LOGOUT = { open, perform, platform, casLogoutUrl: CAS_LOGOUT_URL };
})(typeof window !== "undefined" ? window : this);
