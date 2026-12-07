(function () {
"use strict";
const $ = (id) => document.getElementById(id);
const TB = window.UCA_TOOLBAR;
const KEY = TB.SHORTCUTS_KEY;

let cfg = TB.sanitize({});
let shortcuts = {};
let selectedId = null;
let pendingCombo = "";
let conflictId = null;

function visibleActions() {
  return TB.allActions(cfg).filter((a) => TB.placeOf(cfg, a) !== "off");
}
function saveShortcuts() {
  return new Promise((res) => chrome.storage.local.set({ [KEY]: shortcuts }, res));
}
function setMsg(text, kind) {
  const m = $("scMsg");
  m.textContent = text || "";
  m.className = "sc-msg" + (kind ? " " + kind : "");
}

function renderAll() {
  const preview = $("scPreview");
  const listBody = $("scList");
  preview.innerHTML = "";
  listBody.innerHTML = "";
  const acts = visibleActions();
  const seps = new Set(cfg.seps || []);
  acts.forEach((a) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "sc-btn-chip";
    chip.dataset.actionId = a.id;
    chip.setAttribute("aria-pressed", String(a.id === selectedId));
    const ico = document.createElement("span"); ico.textContent = a.icon; ico.setAttribute("aria-hidden", "true");
    const lbl = document.createElement("span"); lbl.textContent = a.label;
    chip.append(ico, lbl);
    if (shortcuts[a.id]) {
      const k = document.createElement("span"); k.className = "sc-kbd"; k.textContent = shortcuts[a.id];
      chip.appendChild(k);
    }
    chip.addEventListener("click", () => selectAction(a.id));
    preview.appendChild(chip);
    if (seps.has(a.id)) {
      const dot = document.createElement("span"); dot.className = "sc-sep-dot"; dot.setAttribute("aria-hidden", "true");
      preview.appendChild(dot);
    }
  });

  const savedIds = Object.keys(shortcuts);
  if (!savedIds.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td"); td.colSpan = 3; td.textContent = "Aucun raccourci configuré pour l'instant.";
    tr.appendChild(td); listBody.appendChild(tr);
  } else {
    savedIds.forEach((id) => {
      const a = TB.allActions(cfg).find((x) => x.id === id) || { id, icon: "⌨️", label: id };
      const tr = document.createElement("tr");
      const td1 = document.createElement("td"); td1.textContent = `${a.icon} ${a.label}`;
      const td2 = document.createElement("td"); const k = document.createElement("span"); k.className = "sc-kbd"; k.textContent = shortcuts[id]; td2.appendChild(k);
      const td3 = document.createElement("td");
      const del = document.createElement("button"); del.type = "button"; del.className = "btn"; del.textContent = "Supprimer";
      del.addEventListener("click", async () => { delete shortcuts[id]; await saveShortcuts(); renderAll(); });
      td3.appendChild(del);
      tr.append(td1, td2, td3);
      listBody.appendChild(tr);
    });
  }
}

function selectAction(id) {
  selectedId = id;
  pendingCombo = "";
  conflictId = null;
  const a = TB.allActions(cfg).find((x) => x.id === id);
  $("scSelectedInfo").textContent = a ? `Bouton sélectionné : ${a.icon} ${a.label}` : "";
  $("scCaptureRow").hidden = false;
  $("scCaptureBox").textContent = shortcuts[id] ? `Actuel : ${shortcuts[id]} (appuie sur de nouvelles touches…)` : "Appuie sur 2 à 5 touches…";
  $("scSaveBtn").disabled = true;
  setMsg("", "");
  renderAll();
  $("scCaptureBox").focus();
}

$("scCaptureBox").addEventListener("keydown", (e) => {
  if (e.key === "Tab") return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === "Escape") { pendingCombo = ""; $("scSaveBtn").disabled = true; $("scCaptureBox").textContent = "Annulé — appuie sur 2 à 5 touches…"; setMsg("", ""); return; }
  const combo = TB.comboFromEvent(e);
  const parts = combo.split("+").filter(Boolean);
  const hasNonMod = parts.some((p) => !["Ctrl", "Alt", "Shift", "Meta"].includes(p));
  if (parts.length < 2 || !hasNonMod) {
    pendingCombo = "";
    $("scSaveBtn").disabled = true;
    $("scCaptureBox").textContent = combo ? combo + " + …" : "Appuie sur 2 à 5 touches…";
    setMsg("Utilise au moins 2 touches (une touche modificatrice + une touche, jusqu'à 5 touches).", "warn");
    return;
  }
  if (parts.length > 5) {
    pendingCombo = "";
    $("scSaveBtn").disabled = true;
    setMsg("Maximum 5 touches par raccourci.", "err");
    return;
  }
  if (TB.isReservedShortcut(combo)) {
    pendingCombo = "";
    $("scSaveBtn").disabled = true;
    $("scCaptureBox").textContent = combo + " (refusé)";
    setMsg(`⛔ « ${combo} » est réservé par le navigateur et ne peut pas être utilisé.`, "err");
    return;
  }
  pendingCombo = combo;
  conflictId = Object.keys(shortcuts).find((id) => id !== selectedId && shortcuts[id] === combo) || null;
  $("scCaptureBox").textContent = combo;
  $("scSaveBtn").disabled = false;
  if (conflictId) {
    const other = TB.allActions(cfg).find((x) => x.id === conflictId);
    setMsg(`⚠ Conflit : « ${combo} » est déjà utilisé par « ${other ? other.label : conflictId} ». Enregistrer le remplacera.`, "warn");
  } else {
    setMsg(`✓ « ${combo} » disponible.`, "ok");
  }
});

$("scSaveBtn").addEventListener("click", async () => {
  if (!selectedId || !pendingCombo) return;
  if (conflictId) delete shortcuts[conflictId];
  shortcuts[selectedId] = pendingCombo;
  await saveShortcuts();
  setMsg(`✓ Raccourci « ${pendingCombo} » enregistré !`, "ok");
  pendingCombo = "";
  conflictId = null;
  $("scSaveBtn").disabled = true;
  renderAll();
});

$("scClearBtn").addEventListener("click", async () => {
  if (!selectedId) return;
  delete shortcuts[selectedId];
  await saveShortcuts();
  $("scCaptureBox").textContent = "Raccourci retiré.";
  setMsg("Raccourci supprimé.", "ok");
  renderAll();
});

$("scResetAllBtn").addEventListener("click", async () => {
  shortcuts = {};
  await saveShortcuts();
  setMsg("Tous les raccourcis ont été supprimés.", "ok");
  renderAll();
});

chrome.storage.local.get([TB.KEY, KEY], (d) => {
  cfg = TB.sanitize(d && d[TB.KEY]);
  shortcuts = TB.sanitizeShortcuts(d && d[KEY]);
  renderAll();
});
})();
