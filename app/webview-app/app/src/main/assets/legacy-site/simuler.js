/* Page autonome de simulation de moyenne et compétences (extension + APK). */
(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const fmt = (v) => (v == null || Number.isNaN(Number(v)) ? "—" : Number(v).toLocaleString("fr-FR", { maximumFractionDigits: 2 }));

  // Couleur de note : <= 5 rouge, < 10 orange, < 14 jaune, >= 14 vert.
  function barColor(v) {
    if (v == null || Number.isNaN(Number(v))) return "#888";
    if (v <= 5) return "#ef4444";
    if (v < 10) return "#f59e0b";
    if (v < 14) return "#eab308";
    return "#22c55e";
  }

  // Palettes contrastées (fond + texte lisible garanti, jamais blanc sur jaune).
  const UE_PALETTE = [
    { bg: "#1d4ed8", fg: "#ffffff" },
    { bg: "#6d28d9", fg: "#ffffff" },
    { bg: "#0f766e", fg: "#ffffff" },
    { bg: "#b45309", fg: "#ffffff" },
    { bg: "#be185d", fg: "#ffffff" },
  ];
  const MAT_PALETTE = [
    { bg: "#dbeafe", fg: "#1e3a8a", bar: "#2563eb" },
    { bg: "#dcfce7", fg: "#14532d", bar: "#16a34a" },
    { bg: "#fef3c7", fg: "#78350f", bar: "#d97706" },
    { bg: "#fce7f3", fg: "#831843", bar: "#db2777" },
    { bg: "#ede9fe", fg: "#4c1d95", bar: "#7c3aed" },
    { bg: "#ccfbf1", fg: "#134e4a", bar: "#0d9488" },
    { bg: "#fee2e2", fg: "#7f1d1d", bar: "#dc2626" },
    { bg: "#e0f2fe", fg: "#0c4a6e", bar: "#0284c7" },
  ];

  let baseReleve = null;
  let notesHistory = [];
  let simAdded = []; // [{ id, matiere, label, desc, note, coeff }]
  let nextSimId = 1;
  const simRemoved = new Set(); // contrôles réels supprimés dans la simulation (jamais enregistré)
  const evalId = (m, e, i) => m.label + "|" + (e.key || e.label) + "|" + i;
  const matColorMap = new Map();
  const ueColorMap = new Map();

  function assignColors(rel) {
    matColorMap.clear();
    ueColorMap.clear();
    ((rel && rel.ue) || []).forEach((ue, ui) => {
      ueColorMap.set(ue.label, UE_PALETTE[ui % UE_PALETTE.length]);
      (ue.matieres || []).forEach((m, mi) => {
        if (!matColorMap.has(m.label)) matColorMap.set(m.label, MAT_PALETTE[(ui * 3 + mi) % MAT_PALETTE.length]);
      });
    });
  }

  function focusRow(attr, val) {
    const row = Array.from(document.querySelectorAll(`tr[${attr}]`)).find((r) => r.getAttribute(attr) === val);
    if (!row) return;
    row.scrollIntoView({ behavior: "smooth", block: "center" });
    row.classList.add("sim-flash");
    setTimeout(() => row.classList.remove("sim-flash"), 1400);
  }

  function svgEl(tag, attrs) {
    const e = document.createElementNS(SVG_NS, tag);
    Object.keys(attrs || {}).forEach((k) => e.setAttribute(k, String(attrs[k])));
    return e;
  }

  function cloneReleveWithSims() {
    if (!baseReleve || !Array.isArray(baseReleve.ue)) return { ue: [] };
    const changed = (m) => simAdded.some((s) => s.matiere === m.label) || (m.evals || []).some((e, i) => simRemoved.has(evalId(m, e, i)));
    return {
      ue: baseReleve.ue.map((ue) => ({
        ...ue,
        note: (ue.matieres || []).some(changed) ? null : ue.note,
        matieres: (ue.matieres || []).map((m) => {
          const extras = simAdded.filter((s) => s.matiere === m.label).map((s) => ({
            label: s.label,
            desc: s.desc,
            key: "sim_" + s.id,
            coeff: s.coeff,
            note: s.note,
            moy: null,
            maxi: null,
            mini: null,
            _simId: s.id,
          }));
          const evals = (m.evals || []).map((e, i) => {
            const id = evalId(m, e, i);
            if (!simRemoved.has(id)) return { ...e, _rid: id };
            return { ...e, _rid: id, removed: true, shownNote: e.note, shownCoeff: e.coeff, shownMoy: e.moy, note: null, coeff: null, moy: null };
          }).concat(extras);
          return changed(m) ? { ...m, note: null, evals } : { ...m, evals };
        }),
      })),
    };
  }

  function matiereList(rel) {
    const out = [], seen = new Set();
    ((rel && rel.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
      if (!seen.has(m.label)) { seen.add(m.label); out.push(m.label); }
    }));
    return out;
  }

  function renderMatieresChart(rel) {
    const wrap = $("chartMatieres");
    wrap.innerHTML = "";
    const mats = [];
    ((rel && rel.ue) || []).forEach((ue) => (ue.matieres || []).forEach((m) => {
      const avg = UCA_GRADES.matiereNote(m);
      const classVals = (m.evals || []).filter((e) => e.moy != null).map((e) => Number(e.moy));
      const classAvg = classVals.length ? classVals.reduce((a, b) => a + b, 0) / classVals.length : null;
      if (avg != null) mats.push({ label: m.label, avg, classAvg });
    }));
    if (!mats.length) { wrap.innerHTML = '<div class="sim-empty">Aucune matière notée.</div>'; return; }

    // Pleine largeur sans scroll inutile : s'adapte à la largeur disponible.
    const w = Math.max(620, wrap.clientWidth || 900);
    const padL = 32, padR = 12, padB = 34, h = 210, top = 18;
    const slot = (w - padL - padR) / mats.length;
    const barW = Math.max(16, Math.min(48, slot * 0.72));
    const svg = svgEl("svg", { viewBox: `0 0 ${w} ${h}`, width: "100%", height: h, role: "img", "aria-label": "Moyennes par matière" });
    const yOf = (v) => top + (h - top - padB) * (1 - Math.max(0, Math.min(20, v)) / 20);
    [0, 5, 10, 15, 20].forEach((v) => {
      const y = yOf(v);
      svg.appendChild(svgEl("line", { x1: padL, y1: y, x2: w - padR, y2: y, stroke: "currentColor", "stroke-opacity": v === 10 ? 0.45 : 0.14, "stroke-dasharray": v === 10 ? "4 3" : "" }));
      const t = svgEl("text", { x: padL - 4, y: y + 3, "font-size": 10, "text-anchor": "end", fill: "currentColor", opacity: 0.7 });
      t.textContent = String(v);
      svg.appendChild(t);
    });
    mats.forEach((m, i) => {
      const cx = padL + slot * i + slot / 2;
      const x = cx - barW / 2;
      const y = yOf(m.avg);
      const bh = Math.max(2, yOf(0) - y);
      const mc = matColorMap.get(m.label);
      const g = svgEl("g", { class: "sim-click" });
      g.addEventListener("click", () => focusRow("data-mat", m.label));
      const rect = svgEl("rect", { x, y, width: barW * 0.62, height: bh, rx: 4, fill: barColor(m.avg), stroke: mc ? mc.bar : "none", "stroke-width": mc ? 2 : 0 });
      const tt = svgEl("title"); tt.textContent = `${m.label} : ${fmt(m.avg)} / 20` + (m.classAvg != null ? ` (classe ${fmt(m.classAvg)})` : "") + " — cliquer pour voir";
      g.appendChild(tt);
      g.appendChild(rect);
      if (m.classAvg != null) {
        const cy = yOf(m.classAvg);
        g.appendChild(svgEl("rect", { x: x + barW * 0.66, y: cy, width: barW * 0.3, height: Math.max(2, yOf(0) - cy), rx: 3, fill: "currentColor", opacity: 0.3 }));
      }
      const lbl = svgEl("text", { x: cx, y: h - 14, "font-size": 10, "text-anchor": "middle", fill: "currentColor" });
      lbl.textContent = m.label.split(/[:\s]/)[0].slice(0, 7);
      const val = svgEl("text", { x: x + barW * 0.31, y: Math.max(12, y - 4), "font-size": 10, "font-weight": 700, "text-anchor": "middle", fill: "currentColor" });
      val.textContent = fmt(m.avg);
      g.append(lbl, val);
      svg.appendChild(g);
    });
    wrap.appendChild(svg);
  }

  function renderCompetencesChart(rel) {
    const wrap = $("chartCompetences");
    wrap.innerHTML = "";
    const ues = (rel && rel.ue) || [];
    if (!ues.length) { wrap.innerHTML = '<div class="sim-empty">Aucune UE disponible.</div>'; return; }
    const items = ues.map((u) => ({ label: u.label, avg: UCA_GRADES.ueNote(u) })).filter((x) => x.avg != null);
    if (!items.length) { wrap.innerHTML = "<div class=\"sim-empty\">Aucune moyenne d'UE calculable.</div>"; return; }
    const ueMean = items.reduce((s, x) => s + x.avg, 0) / items.length;
    items.push({ label: "Moy. UE", avg: ueMean, mean: true });

    const barW = 42, gap = 14, padL = 32, padB = 34, h = 190, top = 16;
    const w = Math.max(300, padL + items.length * (barW + gap) + 16);
    const svg = svgEl("svg", { viewBox: `0 0 ${w} ${h}`, width: "100%", height: h, role: "img", "aria-label": "Moyennes des UE et moyenne des UE" });
    const yOf = (v) => top + (h - top - padB) * (1 - Math.max(0, Math.min(20, v)) / 20);
    [0, 10, 20].forEach((v) => {
      const y = yOf(v);
      svg.appendChild(svgEl("line", { x1: padL, y1: y, x2: w - 8, y2: y, stroke: "currentColor", "stroke-opacity": v === 10 ? 0.55 : 0.15, "stroke-dasharray": v === 10 ? "4 3" : "" }));
      const t = svgEl("text", { x: padL - 4, y: y + 3, "font-size": 10, "text-anchor": "end", fill: "currentColor", opacity: 0.7 });
      t.textContent = String(v);
      svg.appendChild(t);
    });
    items.forEach((it, i) => {
      const x = padL + i * (barW + gap);
      const y = yOf(it.avg);
      const uc = ueColorMap.get(it.label);
      const g = svgEl("g", { class: it.mean ? "" : "sim-click" });
      if (!it.mean) g.addEventListener("click", () => focusRow("data-ue", it.label));
      const rect = svgEl("rect", { x, y, width: barW, height: Math.max(2, yOf(0) - y), rx: 5, fill: it.mean ? "#4d9fff" : (uc ? uc.bg : barColor(it.avg)) });
      const tt = svgEl("title"); tt.textContent = `${it.label} : ${fmt(it.avg)} / 20`;
      const lbl = svgEl("text", { x: x + barW / 2, y: h - 14, "font-size": 10, "text-anchor": "middle", fill: "currentColor" });
      lbl.textContent = it.mean ? "Moy. UE" : it.label.replace(/^UE\s*/i, "").slice(0, 7);
      const val = svgEl("text", { x: x + barW / 2, y: Math.max(11, y - 3), "font-size": 10, "font-weight": 700, "text-anchor": "middle", fill: "currentColor" });
      val.textContent = fmt(it.avg);
      g.append(tt, rect, lbl, val);
      svg.appendChild(g);
    });
    wrap.appendChild(svg);
  }

  function renderHistoryChart(simAvg) {
    const wrap = $("chartHistory");
    wrap.innerHTML = "";
    const pts = (notesHistory || []).slice(-20).map((p) => ({ avg: p.avg }));
    if (simAvg != null) pts.push({ avg: simAvg, sim: true });
    if (!pts.length) { wrap.innerHTML = '<div class="sim-empty">Aucun historique disponible.</div>'; return; }
    const w = 320, h = 190, padL = 32, padR = 14, top = 16, padB = 26;
    const svg = svgEl("svg", { viewBox: `0 0 ${w} ${h}`, width: "100%", height: h, role: "img", "aria-label": "Évolution de la moyenne générale" });
    const yOf = (v) => top + (h - top - padB) * (1 - Math.max(0, Math.min(20, v)) / 20);
    const xOf = (i) => pts.length === 1 ? (padL + w - padR) / 2 : padL + (i / (pts.length - 1)) * (w - padL - padR);
    [0, 10, 20].forEach((v) => {
      const y = yOf(v);
      svg.appendChild(svgEl("line", { x1: padL, y1: y, x2: w - padR, y2: y, stroke: "currentColor", "stroke-opacity": v === 10 ? 0.45 : 0.15, "stroke-dasharray": v === 10 ? "4 3" : "" }));
    });
    if (pts.length > 1) {
      const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.avg).toFixed(1)}`).join(" ");
      svg.appendChild(svgEl("path", { d, fill: "none", stroke: "#4d9fff", "stroke-width": 2.5 }));
    }
    pts.forEach((p, i) => {
      const c = svgEl("circle", { cx: xOf(i), cy: yOf(p.avg), r: p.sim ? 5.5 : 3.5, fill: p.sim ? barColor(p.avg) : "#4d9fff", class: "sim-click" });
      const tt = svgEl("title"); tt.textContent = (p.sim ? "Simulation : " : "Point : ") + fmt(p.avg) + " / 20";
      c.appendChild(tt);
      svg.appendChild(c);
    });
    wrap.appendChild(svg);
  }

  function renderAll() {
    const simRel = cloneReleveWithSims();
    assignColors(simRel);
    const realAvg = UCA_GRADES.generalAvg(baseReleve);
    const simAvg = UCA_GRADES.generalAvg(simRel);
    const ueV = UCA_GRADES.ueValidation(simRel);

    $("kpiAvg").textContent = simAvg != null ? fmt(simAvg) + " / 20" : "—";
    if (simAvg != null && realAvg != null && (simAdded.length || simRemoved.size)) {
      const diff = simAvg - realAvg;
      $("kpiAvgDiff").textContent = `${diff >= 0 ? "+" : ""}${fmt(diff)} pts par rapport au relevé réel (${fmt(realAvg)})`;
    } else {
      $("kpiAvgDiff").textContent = "Aucune modification simulée";
    }
    $("kpiUe").innerHTML = `<span class="ue-ok">✓ ${ueV.ok}</span> · <span class="ue-ko">✗ ${ueV.ko}</span>`;
    $("kpiUeSub").textContent = `${ueV.ok} validée(s) sur ${ueV.total} UE notée(s)`;
    $("kpiAdded").textContent = String(simAdded.length);
    $("kpiRemoved").textContent = String(simRemoved.size);

    renderMatieresChart(simRel);
    renderCompetencesChart(simRel);
    renderHistoryChart(simAvg);

    const wrap = $("simTableWrap");
    if (!simRel.ue.length) {
      wrap.innerHTML = '<div class="sim-empty">Synchronise tes notes depuis l\'agenda pour simuler sur ton relevé.</div>';
      return;
    }
    const tbl = document.createElement("table");
    tbl.className = "sim-tbl";
    tbl.innerHTML = "<thead><tr><th>UE / Matière / Évaluation</th><th class='num'>Coeff</th><th class='num'>Note</th><th class='num'>Moy. promo</th></tr></thead>";
    const tbody = document.createElement("tbody");

    simRel.ue.forEach((ue) => {
      const uNote = UCA_GRADES.ueNote(ue);
      const uc = ueColorMap.get(ue.label);
      const uTr = document.createElement("tr");
      uTr.className = "ue-row";
      uTr.setAttribute("data-ue", ue.label);
      const badge = uNote == null ? "" : uNote >= 10 ? " (Validée)" : ` (Manque ${fmt(10 - uNote)})`;
      const uLbl = document.createElement("td"); uLbl.textContent = ue.label + badge;
      const uCoeff = document.createElement("td"); uCoeff.className = "num"; uCoeff.textContent = fmt(ue.coeff);
      const uNoteTd = document.createElement("td"); uNoteTd.className = "num"; uNoteTd.textContent = fmt(uNote);
      const uMoyTd = document.createElement("td"); uMoyTd.className = "num"; uMoyTd.textContent = "—";
      uTr.append(uLbl, uCoeff, uNoteTd, uMoyTd);
      if (uc) Array.from(uTr.children).forEach((td) => { td.style.background = uc.bg; td.style.color = uc.fg; td.style.fontWeight = "800"; });
      tbody.appendChild(uTr);

      (ue.matieres || []).forEach((m) => {
        const mNote = UCA_GRADES.matiereNote(m);
        const mc = matColorMap.get(m.label);
        const mTr = document.createElement("tr");
        mTr.className = "mat-row";
        mTr.setAttribute("data-mat", m.label);
        const mTd = document.createElement("td");
        mTd.textContent = m.label + " ";
        const addBtn = document.createElement("button");
        addBtn.type = "button"; addBtn.className = "sim-btn";
        addBtn.style.cssText = "padding:2px 8px;font-size:12px;border-radius:7px;margin-left:6px;";
        addBtn.textContent = "+"; addBtn.title = "Ajouter un contrôle simulé dans cette matière";
        addBtn.setAttribute("aria-label", "Ajouter un contrôle simulé dans " + m.label);
        addBtn.addEventListener("click", () => {
          simAdded.push({ id: nextSimId++, matiere: m.label, label: "Contrôle simulé", desc: "", note: 15, coeff: 2 });
          renderAll();
        });
        mTd.appendChild(addBtn);
        mTr.appendChild(mTd);
        const mcTd = document.createElement("td"); mcTd.className = "num"; mcTd.textContent = fmt(m.coeff);
        const mnTd = document.createElement("td"); mnTd.className = "num"; mnTd.textContent = fmt(mNote);
        const mmTd = document.createElement("td"); mmTd.className = "num"; mmTd.textContent = "—";
        mTr.append(mcTd, mnTd, mmTd);
        if (mc) Array.from(mTr.children).forEach((td) => { td.style.background = mc.bg; td.style.color = mc.fg; td.style.fontWeight = "700"; });
        tbody.appendChild(mTr);

        (m.evals || []).forEach((ev) => {
          const eTr = document.createElement("tr");
          eTr.className = "eval-row" + (ev._simId ? " sim-row" : "") + (ev.removed ? " sim-removed" : "");
          const tdLbl = document.createElement("td"); tdLbl.className = "lbl";
          if (ev._simId) {
            const titleIn = document.createElement("input"); titleIn.type = "text"; titleIn.className = "sim-inline-txt"; titleIn.value = ev.label; titleIn.placeholder = "Titre"; titleIn.style.width = "160px";
            titleIn.addEventListener("change", () => { const it = simAdded.find((s) => s.id === ev._simId); if (it) { it.label = titleIn.value.trim() || "Contrôle simulé"; } });
            const descIn = document.createElement("input"); descIn.type = "text"; descIn.className = "sim-inline-txt"; descIn.value = ev.desc || ""; descIn.placeholder = "Description…"; descIn.style.cssText = "width:180px;margin-left:6px;";
            descIn.addEventListener("change", () => { const it = simAdded.find((s) => s.id === ev._simId); if (it) { it.desc = descIn.value.trim(); } });
            const p = document.createElement("span"); p.className = "sim-pill"; p.textContent = "Simulé";
            const del = document.createElement("button"); del.type = "button"; del.className = "sim-del"; del.textContent = "✕";
            del.setAttribute("aria-label", "Supprimer ce contrôle simulé");
            del.addEventListener("click", () => { simAdded = simAdded.filter((s) => s.id !== ev._simId); renderAll(); });
            tdLbl.append(titleIn, descIn, p, del);
          } else {
            const name = document.createElement("span"); name.className = "sim-lbl-txt"; name.textContent = ev.label;
            const act = document.createElement("button"); act.type = "button";
            act.className = ev.removed ? "sim-del sim-restore" : "sim-del";
            act.textContent = ev.removed ? "↺ Rétablir" : "✕ Supprimer";
            act.setAttribute("aria-label", (ev.removed ? "Rétablir " : "Supprimer ") + ev.label + " dans la simulation");
            act.addEventListener("click", () => { if (!simRemoved.delete(ev._rid)) simRemoved.add(ev._rid); renderAll(); });
            tdLbl.append(name, act);
          }
          const tdCoeff = document.createElement("td"); tdCoeff.className = "num";
          const tdNote = document.createElement("td"); tdNote.className = "num";
          if (ev._simId) {
            const cIn = document.createElement("input"); cIn.type = "number"; cIn.className = "sim-inline-in"; cIn.min = "0.5"; cIn.max = "20"; cIn.step = "0.5"; cIn.value = String(ev.coeff);
            cIn.addEventListener("change", () => { const it = simAdded.find((s) => s.id === ev._simId); if (it) { it.coeff = Math.max(0.5, parseFloat(cIn.value) || 1); renderAll(); } });
            const nIn = document.createElement("input"); nIn.type = "number"; nIn.className = "sim-inline-in"; nIn.min = "0"; nIn.max = "20"; nIn.step = "0.25"; nIn.value = String(ev.note);
            nIn.addEventListener("change", () => { const it = simAdded.find((s) => s.id === ev._simId); if (it) { it.note = Math.max(0, Math.min(20, parseFloat(nIn.value) || 0)); renderAll(); } });
            tdCoeff.appendChild(cIn);
            tdNote.appendChild(nIn);
          } else {
            tdCoeff.textContent = fmt(ev.removed ? ev.shownCoeff : ev.coeff);
            tdNote.textContent = fmt(ev.removed ? ev.shownNote : ev.note);
          }
          const tdMoy = document.createElement("td"); tdMoy.className = "num"; tdMoy.textContent = fmt(ev.removed ? ev.shownMoy : ev.moy);
          eTr.append(tdLbl, tdCoeff, tdNote, tdMoy);
          tbody.appendChild(eTr);
        });
      });
    });

    tbl.appendChild(tbody);
    wrap.innerHTML = "";
    wrap.appendChild(tbl);
  }

  const burgerBtn = $("simBurgerBtn");
  const menu = $("simMenu");
  burgerBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = menu.classList.toggle("open");
    burgerBtn.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", (e) => {
    if (!menu.contains(e.target) && e.target !== burgerBtn) {
      menu.classList.remove("open");
      burgerBtn.setAttribute("aria-expanded", "false");
    }
  });

  $("simResetBtn").addEventListener("click", () => {
    simAdded = [];
    simRemoved.clear();
    renderAll();
  });

  $("simAddForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const matiere = $("simMatSelect").value;
    if (!matiere) return;
    const label = ($("simEvalName").value || "").trim() || "Contrôle simulé";
    const desc = ($("simEvalDesc") ? $("simEvalDesc").value : "").trim();
    const note = Math.max(0, Math.min(20, parseFloat($("simEvalNote").value) || 0));
    const coeff = Math.max(0.5, Math.min(20, parseFloat($("simEvalCoeff").value) || 1));
    simAdded.push({ id: nextSimId++, matiere, label, desc, note, coeff });
    $("simEvalName").value = "";
    if ($("simEvalDesc")) $("simEvalDesc").value = "";
    renderAll();
  });

  /* Notes verrouillées par code : rien n'est lu ni affiché avant le code. */
  function load() { chrome.storage.local.get(["uca_releve_notes", "uca_scales", "uca_moodle", "uca_notes_history", "uca_design"], (d) => {
    const raw = d.uca_releve_notes || null;
    const merged = typeof UCA_MOODLE !== "undefined" ? UCA_MOODLE.mergeReleve(raw, d.uca_moodle || null) : raw;
    baseReleve = typeof UCA_GRADES !== "undefined" ? UCA_GRADES.applyScales(merged, d.uca_scales || {}) : merged;
    notesHistory = Array.isArray(d.uca_notes_history) ? d.uca_notes_history : [];
    const folder = d.uca_design ? `designs/${d.uca_design}/agenda.html` : "choose.html";
    $("navAgenda").href = folder;

    const sel = $("simMatSelect");
    sel.innerHTML = "";
    matiereList(baseReleve).forEach((m) => {
      const o = document.createElement("option");
      o.value = m; o.textContent = m;
      sel.appendChild(o);
    });
    renderAll();
  }); }
  function askCode() {
    if (!window.UCA_VERROU) { load(); return; }
    window.UCA_VERROU.requireUnlock(["notes"]).then(load, () => {
      if ($("simLockedMsg")) return;
      const b = document.createElement("button");
      b.id = "simLockedMsg"; b.type = "button"; b.textContent = "🔒 Notes verrouillées : saisir le code";
      b.style.cssText = "display:block;margin:16px auto;padding:10px 16px;font:inherit;font-weight:700;cursor:pointer;";
      b.addEventListener("click", () => { b.remove(); askCode(); });
      document.body.prepend(b);
    });
  }
  askCode();
})();
