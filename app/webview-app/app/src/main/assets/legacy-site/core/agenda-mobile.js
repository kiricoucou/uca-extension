/* Onglets bas d'écran téléphone et tirer-pour-synchroniser. */
(function () {
"use strict";
window.UCA_AG_PARTS = window.UCA_AG_PARTS || {};
window.UCA_AG_PARTS.mobile = function (ag) {
  const { $, isMobileUI, closeAllSheets, clearCalArrow, triggerSync } = ag;

/* ============================= Lot F : téléphone (4 onglets Agenda, tirer pour synchro) ============================= */
(function initMobileTabsAndPull() {
  if (/[?&]apercu=1/.test(location.search)) return;
  const st = document.createElement("style");
  st.textContent = `#ucaMobileTabs{display:none}
#ucaPullIndicator{position:fixed;top:-54px;left:50%;transform:translateX(-50%);z-index:2147483100;padding:8px 16px;border-radius:999px;background:var(--surface,#fff);color:var(--text,#16181d);border:1px solid var(--border,#ccc);box-shadow:0 4px 16px rgba(0,0,0,.18);font:700 13px/1.2 system-ui,sans-serif;transition:top .15s,opacity .15s;opacity:0;pointer-events:none;white-space:nowrap}
@media (max-width:820px){
  body.uca-has-mtabs main{padding-bottom:68px!important}
  body.uca-has-mtabs #toast-wrap{bottom:calc(68px + env(safe-area-inset-bottom,0px))!important}
  body.uca-has-mtabs header .view-tabs{bottom:calc(64px + env(safe-area-inset-bottom,0px))!important}
  body.uca-has-mtabs .tool-panel.as-sheet,body.uca-has-mtabs .notes-panel.as-sheet,body.uca-has-mtabs #moodleSide{bottom:calc(56px + env(safe-area-inset-bottom,0px))!important;max-height:calc(100dvh - 104px)!important;padding-bottom:64px!important;scroll-padding-bottom:72px}
  body.uca-has-mtabs #tasksPanel.as-sheet{top:calc(env(safe-area-inset-top,0px) + 52px)!important;bottom:calc(64px + env(safe-area-inset-bottom,0px))!important;left:16px!important;right:16px!important;width:auto!important;max-width:460px!important;margin:0 auto!important;transform:none!important;max-height:none!important;padding-bottom:16px!important}
  body.uca-has-mtabs .ux-back{padding-bottom:calc(68px + env(safe-area-inset-bottom,0px))!important}
  body.uca-has-mtabs .ux-back .ux-box{max-height:calc(100dvh - 84px)!important}
  #ucaMobileTabs{display:block;position:fixed;left:0;right:0;bottom:0;z-index:2147483001;padding:4px 6px calc(4px + env(safe-area-inset-bottom,0px));height:calc(56px + env(safe-area-inset-bottom,0px));box-sizing:border-box;background:var(--surface,#fff);border-top:1px solid var(--border,#ddd);box-shadow:0 -2px 10px rgba(0,0,0,.08)}
  #ucaMobileTabs .uca-mtabs-row{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;height:100%}
  #ucaMobileTabs .uca-mtab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;border:0;border-radius:10px;background:transparent;color:var(--text,#16181d);font:600 11.5px/1.1 system-ui,sans-serif;padding:4px 2px;cursor:pointer;min-width:0}
  #ucaMobileTabs .uca-mtab span.ic{font-size:16px;line-height:1}
  #ucaMobileTabs .uca-mtab.active{background:var(--accent,#0b57d0);color:var(--on-accent,#fff);font-weight:700}
}`;
  document.head.appendChild(st);

  const nav = document.createElement("nav");
  nav.id = "ucaMobileTabs";
  nav.setAttribute("aria-label", "Navigation Agenda");
  const list = document.createElement("div");
  list.className = "uca-mtabs-row";
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", "Onglets Agenda");
  const tabs = [
    ["agenda", "📅", "Agenda"],
    ["notes", "🎓", "Notes"],
    ["tasks", "📝", "Devoirs"],
    ["cahier", "📓", "Cahier"],
  ];
  tabs.forEach(([id, ic, label]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "uca-mtab" + (id === "agenda" ? " active" : "");
    b.dataset.mtab = id;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", id === "agenda" ? "true" : "false");
    b.innerHTML = `<span class="ic" aria-hidden="true">${ic}</span><span>${label}</span>`;
    list.appendChild(b);
  });
  nav.appendChild(list);
  document.body.appendChild(nav);
  document.body.classList.add("uca-has-mtabs");

  const closeNotebookIfOpen = () => {
    const nb = $("uxNotebook");
    if (!nb) return;
    const cls = nb.querySelector(".ux-head button:last-child");
    if (cls) cls.click();
    else nb.remove();
  };

  const syncMobileTabs = () => {
    let active = "agenda";
    if ($("uxNotebook")) active = "cahier";
    else if ($("notesPanel") && $("notesPanel").classList.contains("open")) active = "notes";
    else if ($("tasksPanel") && $("tasksPanel").classList.contains("open")) active = "tasks";
    nav.querySelectorAll(".uca-mtab").forEach((b) => {
      const on = b.dataset.mtab === active;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
  };

  nav.addEventListener("click", (e) => {
    const btn = e.target.closest(".uca-mtab");
    if (!btn) return;
    e.stopPropagation();
    const id = btn.dataset.mtab;
    clearCalArrow();
    if (id === "agenda") {
      closeNotebookIfOpen();
      closeAllSheets();
    } else if (id === "notes") {
      closeNotebookIfOpen();
      if ($("notesPanel") && !$("notesPanel").classList.contains("open")) ag.openToolPanel("notesPanel", true);
    } else if (id === "tasks") {
      closeNotebookIfOpen();
      if ($("tasksPanel") && !$("tasksPanel").classList.contains("open")) ag.openToolPanel("tasksPanel", true);
    } else if (id === "cahier") {
      closeAllSheets();
      if (!$("uxNotebook") && window.UCA_EXTRAS && UCA_EXTRAS.openNotebook) UCA_EXTRAS.openNotebook();
    }
    setTimeout(syncMobileTabs, 20);
  });

  ["notesPanel", "tasksPanel"].forEach((id) => {
    const p = $(id);
    if (p) new MutationObserver(syncMobileTabs).observe(p, { attributes: true, attributeFilter: ["class"] });
  });
  new MutationObserver(syncMobileTabs).observe(document.body, { childList: true });
  syncMobileTabs();

  // Tirer vers le bas pour synchroniser (téléphone, hors démo / simulation)
  if ((window.UCA_APP && (window.UCA_APP.demo || window.UCA_APP.simulation)) || /[?&]demo=1/.test(location.search)) return;
  const pill = document.createElement("div");
  pill.id = "ucaPullIndicator";
  pill.setAttribute("role", "status");
  pill.textContent = "↓ Tirer pour synchroniser";
  document.body.appendChild(pill);

  let pullStart = null;
  let pullReady = false;
  const atTop = (target) => {
    if ((document.scrollingElement && document.scrollingElement.scrollTop > 2) || window.scrollY > 2) return false;
    for (let n = target; n && n !== document.body && n.nodeType === 1; n = n.parentElement) {
      if (n.scrollTop > 2) return false;
    }
    return true;
  };
  const anyOverlayOpen = () => !!(
    ($("notesPanel") && $("notesPanel").classList.contains("open")) ||
    ($("tasksPanel") && $("tasksPanel").classList.contains("open")) ||
    ($("absencesPanel") && $("absencesPanel").classList.contains("open")) ||
    ($("detailOverlay") && $("detailOverlay").classList.contains("open")) ||
    ($("mobileMenu") && $("mobileMenu").classList.contains("open")) ||
    $("uxNotebook") || $("roomBigOverlay") || $("verrouOverlay")
  );
  const resetPill = () => { pill.style.top = "-54px"; pill.style.opacity = "0"; pullStart = null; pullReady = false; };

  document.addEventListener("touchstart", (e) => {
    if (!isMobileUI() || e.touches.length !== 1 || anyOverlayOpen()) { pullStart = null; return; }
    if (!atTop(e.target)) { pullStart = null; return; }
    pullStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    pullReady = false;
  }, { passive: true });

  document.addEventListener("touchmove", (e) => {
    if (!pullStart || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - pullStart.x;
    const dy = e.touches[0].clientY - pullStart.y;
    if (dy <= 14 || dy <= Math.abs(dx) * 1.4) {
      if (dy < -10) resetPill();
      return;
    }
    pullReady = dy >= 72;
    pill.textContent = pullReady ? "🔄 Relâcher pour synchroniser" : "↓ Tirer pour synchroniser";
    pill.style.top = Math.min(20, Math.round(-36 + dy * 0.65)) + "px";
    pill.style.opacity = "1";
  }, { passive: true });

  document.addEventListener("touchend", () => {
    if (!pullStart) return;
    const doPullSync = pullReady;
    if (doPullSync) {
      pill.textContent = "🔄 Synchronisation…";
      pill.style.top = "16px";
      pill.style.opacity = "1";
      pullStart = null; pullReady = false;
      triggerSync();
      setTimeout(resetPill, 900);
    } else {
      resetPill();
    }
  }, { passive: true });
  document.addEventListener("touchcancel", resetPill, { passive: true });
})();
};
})();
