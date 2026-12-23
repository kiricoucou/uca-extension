/* Recherche globale de l'agenda : cours, notes, devoirs, cahier et actions, dans une seule fenêtre (Ctrl+K, « / », ou le menu).
   Tout se passe sur l'appareil. Une rubrique verrouillée par code n'apparaît jamais dans les résultats. */
(function () {
"use strict";
window.UCA_AG_PARTS = window.UCA_AG_PARTS || {};
window.UCA_AG_PARTS.search = function (ag) {
  const { pad, eventKey, isMobileUI } = ag;
  const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const startMs = (e) => new Date(e.year, e.month, e.day, e.startH, e.startM).getTime();
  const endMs = (e) => new Date(e.year, e.month, e.day, e.endH, e.endM).getTime();
  const fmtDay = (d) => d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const plain = (html) => new DOMParser().parseFromString(String(html || ""), "text/html").body.textContent || "";
  const CSS = `
.gs-box{display:flex;flex-direction:column;gap:10px;max-height:min(80vh,680px)}
.gs-box input{font:inherit;font-size:16px;width:100%;box-sizing:border-box;padding:11px 14px;border-radius:10px;border:1px solid var(--border,#8a8f98);background:transparent;color:inherit}
.gs-list{overflow:auto;min-height:60px}
.gs-h{font-size:12.5px;font-weight:700;margin:10px 4px 4px}
.ux-box .gs-item{display:block;width:100%;height:auto;min-height:44px;text-align:left;font:inherit;line-height:1.35;white-space:normal;color:inherit;background:transparent;border:0;border-radius:8px;padding:8px 10px;cursor:pointer}
.ux-box .gs-item[aria-selected="true"]{background:rgba(128,128,128,.2);outline:2px solid currentColor;outline-offset:-2px}
.gs-t{display:block;font-weight:600;overflow-wrap:anywhere}
.gs-s{display:block;font-size:13px;overflow-wrap:anywhere}
.gs-empty{font-size:14px;margin:8px 4px}`;

  function lockedKinds() {
    const V = window.UCA_VERROU, out = new Set();
    if (V && V.locked) ["notes", "tasks", "absences"].forEach((k) => { if (V.locked(k)) out.add(k); });
    return out;
  }

  /* Résultats par rubrique : [{ title, items: [{ title, sub, run }] }]. Tous les mots tapés doivent être trouvés. */
  function find(query, data, locks, now) {
    const words = norm(query).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const has = (...parts) => { const t = norm(parts.filter(Boolean).join(" ")); return words.every((w) => t.includes(w)); };
    const groups = [], add = (title, items) => { if (items.length) groups.push({ title, items }); };
    const course = (e) => {
      const d = new Date(e.year, e.month, e.day);
      return { title: e.title + (e.cancelled ? " (annulé)" : ""), sub: [`${fmtDay(d)}, ${pad(e.startH)}:${pad(e.startM)}`, e.room, e.teacher].filter(Boolean).join(" · "), key: eventKey(e), run: () => ag.goToEvent(e) };
    };
    const hits = (data.events || []).filter((e) => has(e.title, e.room, e.teacher, fmtDay(new Date(e.year, e.month, e.day))));
    add("Cours à venir", hits.filter((e) => endMs(e) > now).sort((a, b) => startMs(a) - startMs(b)).slice(0, 12).map(course));
    if (!locks.has("notes")) {
      const seen = new Set(), items = [];
      ((data.releve && data.releve.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
        if (seen.has(m.label)) return; seen.add(m.label);
        const val = (n) => String(n).replace(".", ",");
        if (m.note != null && has(m.label, "note")) items.push({ title: `${m.label} : ${val(m.note)}`, sub: "Note de la matière", run: () => window.UCA_FOCUS_GRADES([m.label + "|"]) });
        (m.evals || []).forEach((e) => { if (e.note != null && has(m.label, e.label, "note")) items.push({ title: `${e.label} : ${val(e.note)}`, sub: m.label, run: () => window.UCA_FOCUS_GRADES([m.label + "|" + (e.key || e.label)]) }); });
      }));
      add("Notes", items.slice(0, 8));
    }
    if (!locks.has("tasks")) {
      add("Devoirs", (data.tasks || []).filter((t) => t && has(t.title, t.subject, "devoir")).slice(0, 8).map((t) => ({ title: t.title + (t.done ? " (fait)" : ""), sub: [t.subject, t.due].filter(Boolean).join(" · ") || "Sans date",
        run: () => ag.openToolPanel("tasksPanel", isMobileUI()) })));
      const pages = Object.keys(data.notebook || {}).map((name) => ({ name, text: plain(data.notebook[name]).replace(/\s+/g, " ").trim() })).filter((p) => p.text && has(p.name, p.text));
      add("Cahier de cours", pages.slice(0, 8).map((p) => {
        const i = Math.max(0, norm(p.text).indexOf(words[0]) - 30);
        return { title: p.name, sub: (i ? "…" : "") + p.text.slice(i, i + 110) + (p.text.length > i + 110 ? "…" : ""), run: () => window.UCA_EXTRAS.openNotebook(p.name) };
      }));
    }
    add("Cours passés", hits.filter((e) => endMs(e) <= now).sort((a, b) => startMs(b) - startMs(a)).slice(0, 6).map(course));
    return groups;
  }

  function open() {
    if (document.getElementById("ucaSearch")) return;
    if (!document.getElementById("gsStyle")) { const s = document.createElement("style"); s.id = "gsStyle"; s.textContent = CSS; document.head.appendChild(s); }
    chrome.storage.local.get("uca_notebook", (d) => {
      if (document.getElementById("ucaSearch")) return;
      const dlg = window.UCA_EXTRAS.dialog("ucaSearch", "Recherche");
      const box = document.createElement("div"); box.className = "gs-box";
      const input = document.createElement("input"); input.type = "search"; input.id = "gsInput"; input.autocomplete = "off"; input.maxLength = 80;
      input.placeholder = "Cours, salle, enseignant, date, note, devoir…"; input.setAttribute("aria-label", "Rechercher");
      input.setAttribute("role", "combobox"); input.setAttribute("aria-expanded", "true"); input.setAttribute("aria-controls", "gsList"); input.setAttribute("aria-autocomplete", "list");
      const list = document.createElement("div"); list.className = "gs-list"; list.id = "gsList"; list.setAttribute("role", "listbox"); list.setAttribute("aria-label", "Résultats");
      const info = document.createElement("div"); info.className = "gs-empty"; info.setAttribute("role", "status");
      box.append(input, info, list); dlg.box.appendChild(box);
      const locks = lockedKinds();
      let nodes = [], cur = 0;
      const select = (i) => {
        if (!nodes.length) { input.removeAttribute("aria-activedescendant"); return; }
        cur = (i + nodes.length) % nodes.length;
        nodes.forEach((n, k) => n.setAttribute("aria-selected", String(k === cur)));
        input.setAttribute("aria-activedescendant", nodes[cur].id); nodes[cur].scrollIntoView({ block: "nearest" });
      };
      const draw = () => {
        const q = input.value.trim();
        const groups = find(q, { events: ag.events, releve: ag.releveNotes, tasks: ag.tasks, notebook: d && d.uca_notebook }, locks, Date.now());
        list.textContent = ""; nodes = [];
        groups.forEach((g) => {
          const sec = document.createElement("div"); sec.setAttribute("role", "group"); sec.setAttribute("aria-label", g.title);
          const h = document.createElement("div"); h.className = "gs-h"; h.textContent = g.title; h.setAttribute("aria-hidden", "true"); sec.appendChild(h);
          g.items.forEach((it) => {
            const b = document.createElement("button"); b.type = "button"; b.className = "gs-item"; b.id = "gs-" + nodes.length; b.tabIndex = -1; b.setAttribute("role", "option");
            const t = document.createElement("span"); t.className = "gs-t"; t.textContent = it.title;
            const s = document.createElement("span"); s.className = "gs-s"; s.textContent = it.sub;
            b.append(t, s); b.addEventListener("click", () => { dlg.close(); it.run(); });
            nodes.push(b); sec.appendChild(b);
          });
          list.appendChild(sec);
        });
        const hidden = locks.size ? " Les rubriques verrouillées par ton code ne sont pas cherchées." : "";
        info.textContent = !q ? "Exemples : « Amphi A », « mardi 5 janvier », « DS »." + hidden : nodes.length ? `${nodes.length} résultat${nodes.length > 1 ? "s" : ""}.` + hidden : `Rien pour « ${q} ». Essaie un mot plus court.` + hidden;
        select(0);
      };
      input.addEventListener("input", draw);
      input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); select(cur + 1); }
        else if (e.key === "ArrowUp") { e.preventDefault(); select(cur - 1); }
        else if (e.key === "Enter") { e.preventDefault(); if (nodes[cur]) nodes[cur].click(); }
      });
      draw(); input.focus();
    });
  }

  document.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase(), t = e.target;
    const typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    const ctrlK = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === "k", slash = k === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !typing;
    if (!(ctrlK || slash) || e.defaultPrevented) return;
    if (typing && t.closest("#uxNotebook")) return;   // le cahier garde ses propres raccourcis
    if (document.querySelector("#uxTip, #uxNotebook, #verrouOverlay, #ucaAnnoncesRoot, #ucaUpdateGate, .help-modal-back")) return;
    e.preventDefault(); open();
  });
  window.UCA_SEARCH = { open, find };
  ag.openSearch = open;
};
})();
