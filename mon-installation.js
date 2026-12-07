(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }

  function cmp(a, b) {
    var pa = String(a || "").split(".").map(function (n) { return parseInt(n, 10) || 0; });
    var pb = String(b || "").split(".").map(function (n) { return parseInt(n, 10) || 0; });
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d < 0 ? -1 : 1;
    }
    return 0;
  }

  function detectBrowser() {
    var ua = navigator.userAgent || "";
    if (/Firefox\//.test(ua)) return { name: "Firefox", level: "orange", detail: "Firefox : après une mise à jour, clique « Recharger » dans about:debugging.", fix: "Utilise un navigateur Chromium ou recharge manuellement après mise à jour." };
    if (/Edg\//.test(ua)) return { name: "Edge", level: "green", detail: "Edge : entièrement pris en charge.", fix: "" };
    if (/Vivaldi/i.test(ua)) return { name: "Vivaldi", level: "green", detail: "Vivaldi : entièrement pris en charge.", fix: "" };
    if (navigator.brave) return { name: "Brave", level: "green", detail: "Brave : entièrement pris en charge.", fix: "" };
    if (/Chrome\//.test(ua)) return { name: "Chrome / Chromium", level: "green", detail: "Chrome / Chromium : entièrement pris en charge.", fix: "" };
    return { name: "Navigateur inconnu", level: "red", detail: "Navigateur non reconnu.", fix: "Ouvre l'extension dans Chrome, Edge, Brave, Vivaldi ou Firefox." };
  }

  var TAG = { green: "Vert · OK", orange: "Orange · Attention", red: "Rouge · À corriger" };

  function makeRow(id, title, level, desc, fix) {
    var li = document.createElement("li");
    li.dataset.id = id;
    li.dataset.level = level;
    li.className = "lv-" + level;

    var dot = document.createElement("span");
    dot.className = "mi-dot";
    dot.setAttribute("aria-hidden", "true");

    var body = document.createElement("span");
    var t = document.createElement("span");
    t.className = "mi-title";
    t.textContent = title;
    var d = document.createElement("span");
    d.className = "mi-desc";
    d.textContent = desc;
    body.append(t, d);
    if (fix && level !== "green") {
      var fx = document.createElement("span");
      fx.className = "mi-fix";
      fx.textContent = "Quoi faire : " + fix;
      body.appendChild(fx);
    }

    var tag = document.createElement("span");
    tag.className = "mi-tag";
    tag.textContent = TAG[level] || TAG.orange;

    li.append(dot, body, tag);
    return li;
  }

  function buildItems(version, latest, h) {
    var items = [];
    // 1. Version
    if (!latest) {
      items.push(["version", "Version", "orange", "Installée : " + version + " (dernière version en ligne non vérifiée).", "Vérifie ta connexion Internet et clique « Revérifier »."]);
    } else if (cmp(version, latest) >= 0) {
      items.push(["version", "Version", "green", "Version " + version + " : à jour (dernière : " + latest + ").", ""]);
    } else {
      items.push(["version", "Version", "red", "Installée : " + version + " · Dernière publiée : " + latest + ".", "Clique « Mettre à jour » ou lance le pilote de mise à jour."]);
    }

    // 2. Intégrité des fichiers
    if (h.integrity === "ok") {
      items.push(["integrity", "Intégrité des fichiers", "green", "Tous les fichiers correspondent à la version publiée.", ""]);
    } else if (h.integrity === "skipped" || h.integrity === "unchecked") {
      items.push(["integrity", "Intégrité des fichiers", "orange", h.integrity === "skipped" ? "Contrôle ignoré (copie bêta, dev ou magasin)." : "Contrôle pas encore effectué.", "Laisse l'extension connectée à Internet quelques secondes puis revérifie."]);
    } else {
      items.push(["integrity", "Intégrité des fichiers", "red", "Des fichiers ont été modifiés par rapport à la version officielle.", "Réinstalle avec le pilote de mise à jour."]);
    }

    // 3. Pilote de mise à jour
    if (!h.pilot) {
      items.push(["pilot", "Pilote de mise à jour", "red", "Aucune trace du pilote de mise à jour automatique.", "Télécharge et lance le pilote (.bat / .command / .sh) une fois."]);
    } else if (h.pilotResult && /échec|erreur/i.test(h.pilotResult)) {
      items.push(["pilot", "Pilote de mise à jour", "red", "Dernier essai du pilote en échec (" + h.pilotResult + ").", "Consulte le diagnostic ou relance le pilote."]);
    } else if (h.pilotResult && !/réussi/i.test(h.pilotResult)) {
      items.push(["pilot", "Pilote de mise à jour", "orange", "Pilote installé (dernier essai : " + h.pilotResult + ").", "Relance une mise à jour si besoin."]);
    } else {
      items.push(["pilot", "Pilote de mise à jour", "green", "Pilote connu" + (h.pilotResult ? " (dernier essai : " + h.pilotResult + ")" : "") + ".", ""]);
    }

    // 4. Dossier de l'extension
    var br = detectBrowser();
    if (h.folder) {
      items.push(["folder", "Dossier de l'extension", "green", "Dossier identifié et prêt pour les mises à jour.", ""]);
    } else if (br.name === "Firefox") {
      items.push(["folder", "Dossier de l'extension", "orange", "Dossier non encore écrit par le pilote (Firefox).", "Lance le pilote une fois pour enregistrer le dossier."]);
    } else {
      items.push(["folder", "Dossier de l'extension", "red", "Aucun outil n'a encore identifié le dossier sur le disque.", "Lance le pilote de mise à jour pour retrouver le dossier."]);
    }

    // 5. Navigateur
    items.push(["browser", "Navigateur", br.level, br.detail, br.fix]);

    // 6. Dernière synchronisation
    var ageDays = h.lastSync ? Math.floor((Date.now() - h.lastSync) / 86400000) : null;
    if (!h.lastSync) {
      items.push(["sync", "Dernière synchronisation", "red", "Aucune synchronisation effectuée.", "Ouvre l'agenda et clique « Synchroniser »."]);
    } else if (h.sessionExpired) {
      items.push(["sync", "Dernière synchronisation", "red", "Session Odin expirée.", "Ouvre l'agenda et reconnecte-toi à Odin."]);
    } else if (ageDays >= 7) {
      items.push(["sync", "Dernière synchronisation", "orange", "Dernière synchro il y a " + ageDays + " jours.", "Pense à resynchroniser depuis l'agenda."]);
    } else {
      items.push(["sync", "Dernière synchronisation", "green", "Dernière synchro : " + new Date(h.lastSync).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) + ".", ""]);
    }

    // 7. Autorisations
    if (h.missing && h.missing.length) {
      items.push(["rights", "Autorisations", "red", "Autorisation(s) manquante(s) : " + h.missing.join(", ") + ".", "Ouvre chrome://extensions > Détails et autorise ces sites."]);
    } else {
      items.push(["rights", "Autorisations", "green", "Tous les accès nécessaires sont accordés.", ""]);
    }

    return items;
  }

  function refresh() {
    var list = $("miList"), overall = $("miOverall"), overallTxt = $("miOverallText");
    if (!list) return;
    overall.className = "overall";
    overallTxt.textContent = "Analyse en cours…";

    var curVer = (chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().version) || "?";
    chrome.storage.local.get("uca_latest_version", function (st) {
      var latest = (st && st.uca_latest_version) || "";
      chrome.runtime.sendMessage({ type: "UCA_HEALTH" }, function (res) {
        if (chrome.runtime.lastError || !res || !res.ok || !res.health) {
          overall.className = "overall lv-red";
          overallTxt.textContent = "Impossible de lire l'état de santé depuis background.js.";
          list.innerHTML = "";
          return;
        }
        var items = buildItems(curVer, latest, res.health);
        list.innerHTML = "";
        var hasRed = false, hasOrange = false;
        items.forEach(function (it) {
          if (it[2] === "red") hasRed = true;
          if (it[2] === "orange") hasOrange = true;
          list.appendChild(makeRow(it[0], it[1], it[2], it[3], it[4]));
        });
        if (hasRed) {
          overall.className = "overall lv-red";
          overallTxt.textContent = "Action requise : au moins un point est rouge.";
        } else if (hasOrange) {
          overall.className = "overall lv-orange";
          overallTxt.textContent = "Installation fonctionnelle, avec point(s) d'attention en orange.";
        } else {
          overall.className = "overall lv-green";
          overallTxt.textContent = "Tout est au vert : ton installation est saine.";
        }
      });
    });
  }

  if (typeof UCA_getSettings === "function") {
    UCA_getSettings().then(function (st) {
      if (st && st.theme && st.theme !== "auto") document.documentElement.setAttribute("data-theme", st.theme);
    }).catch(function () {});
  }
  $("miRefreshBtn").addEventListener("click", refresh);
  refresh();
})();
