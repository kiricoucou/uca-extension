/* Graphique de l'évolution des absences. Un point = une synchronisation (core/absence-track.js : UCA_ABSTRACK.series).
   - sparkline(track) : petit aperçu (SVG) placé au-dessus du bouton « Voir le graphique ».
   - open(track)      : grand graphique en fenêtre. Chaque point donne la date et l'heure de la synchro, les compteurs (déclarées,
     justifiées, non justifiées, motif présenté, journées non justifiées), la variation depuis la synchro précédente et, quand
     il y en a, les déclarations apparues, disparues ou dont le statut a changé. Les séries se masquent à la demande ; tout se
     parcourt aussi au clavier (flèches gauche/droite). Aucune donnée n'est envoyée nulle part : tout vient de uca_absence_track. */
(function (root) {
"use strict";

const NS = "http://www.w3.org/2000/svg";
/* Couleurs et traits distincts : lisibles aussi sans voir les couleurs. */
const SERIES = [
  { key: "nonJustifiees", label: "Non justifiées", color: "#d93025", dash: "" },
  { key: "justifiees", label: "Justifiées", color: "#188038", dash: "" },
  { key: "declarees", label: "Déclarées", color: "#1a73e8", dash: "7 4" },
  { key: "avecMotifs", label: "Motif présenté", color: "#f29900", dash: "2 4" },
  { key: "journeesNonJustifiees", label: "Journées non justifiées", color: "#8e24aa", dash: "10 3 2 3" },
];
const DEFAULT_ON = ["nonJustifiees", "justifiees", "declarees"];
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const pad = (n) => String(n).padStart(2, "0");

function el(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  Object.keys(attrs || {}).forEach((k) => e.setAttribute(k, attrs[k]));
  if (text != null) e.textContent = text;
  return e;
}
function h(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
const fullWhen = (ms) => UCA_ABSTRACK.fmtDate(ms);
const upper = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const shortDay = (ms) => new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
const shortTime = (ms) => { const d = new Date(ms); return d.getHours() + "h" + pad(d.getMinutes()); };
const signed = (n) => (n > 0 ? "+" + n : n < 0 ? "−" + Math.abs(n) : "0");

/* Échelle : valeurs entières de 0 au maximum observé (au moins 4 graduations utiles). */
function scaleOf(points, keys) {
  let max = 0;
  points.forEach((p) => keys.forEach((k) => { const v = p.counts && p.counts[k]; if (isNum(v) && v > max) max = v; }));
  max = Math.max(max, 3);
  const step = max <= 6 ? 1 : max <= 14 ? 2 : max <= 30 ? 5 : Math.ceil(max / 6 / 5) * 5;
  return { max: Math.ceil(max / step) * step, step };
}

/* Abscisse : le temps réel, avec un écart minimal entre deux points (plusieurs synchros le même jour restent distinctes). */
function xPositions(points, width) {
  const n = points.length;
  if (n === 1) return [width / 2];
  const t0 = points[0].at, t1 = points[n - 1].at, span = Math.max(1, t1 - t0);
  const raw = points.map((p) => (p.at - t0) / span * width);
  const min = Math.min(18, width / (n - 1) * 0.6);
  const out = raw.slice();
  for (let i = 1; i < n; i++) if (out[i] - out[i - 1] < min) out[i] = out[i - 1] + min;
  const over = out[n - 1] - width;
  if (over > 0) { const k = width / out[n - 1]; for (let i = 0; i < n; i++) out[i] *= k; }
  return out;
}

/* Aperçu : non justifiées + justifiées, sans axes, avec les dernières valeurs. */
function sparkline(track) {
  const points = UCA_ABSTRACK.series(track).filter((p) => p && p.counts);
  const box = h("div", "abc-spark");
  if (points.length < 1) { box.appendChild(h("div", "abc-empty", "Le graphique apparaîtra après la prochaine synchronisation.")); return box; }
  const W = 300, H = 64, padX = 6, padY = 8;
  const keys = ["nonJustifiees", "justifiees"];
  const sc = scaleOf(points, keys);
  const xs = xPositions(points, W - 2 * padX).map((x) => x + padX);
  const y = (v) => H - padY - (v / sc.max) * (H - 2 * padY);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "abc-spark-svg", role: "img", preserveAspectRatio: "none" });
  const last = points[points.length - 1].counts;
  svg.setAttribute("aria-label", `Aperçu de l'évolution : ${points.length} synchronisation${points.length > 1 ? "s" : ""}, ${isNum(last.nonJustifiees) ? last.nonJustifiees : "?"} non justifiée(s) et ${isNum(last.justifiees) ? last.justifiees : "?"} justifiée(s) au dernier relevé.`);
  svg.appendChild(el("line", { x1: padX, y1: y(0), x2: W - padX, y2: y(0), stroke: "currentColor", "stroke-opacity": ".25", "stroke-width": "1" }));
  SERIES.filter((s) => keys.includes(s.key)).forEach((s) => {
    const pts = points.map((p, i) => ({ x: xs[i], v: p.counts[s.key] })).filter((q) => isNum(q.v));
    if (!pts.length) return;
    if (pts.length > 1) svg.appendChild(el("polyline", { points: pts.map((q) => q.x.toFixed(1) + "," + y(q.v).toFixed(1)).join(" "), fill: "none", stroke: s.color, "stroke-width": "2", "stroke-linejoin": "round", "stroke-dasharray": s.dash }));
    pts.forEach((q) => svg.appendChild(el("circle", { cx: q.x.toFixed(1), cy: y(q.v).toFixed(1), r: "2.6", fill: s.color })));
  });
  box.appendChild(svg);
  const cap = h("div", "abc-spark-cap");
  cap.appendChild(h("span", "", points.length + " synchro" + (points.length > 1 ? "s" : "") + " · du " + shortDay(points[0].at) + " au " + shortDay(points[points.length - 1].at)));
  const leg = h("span", "abc-spark-leg");
  SERIES.filter((s) => keys.includes(s.key)).forEach((s) => {
    const v = last[s.key]; const chip = h("span", "abc-dot"); chip.style.setProperty("--c", s.color);
    chip.textContent = s.label + " " + (isNum(v) ? v : "—"); leg.appendChild(chip);
  });
  cap.appendChild(leg);
  box.appendChild(cap);
  return box;
}

/* Détails d'un point : compteurs, variation depuis le point précédent, événements (déclarations) notés par le suivi. */
function detailNode(track, points, i) {
  const p = points[i], prev = points[i - 1];
  const node = h("div", "abc-detail");
  node.appendChild(h("div", "abc-d-when", upper(fullWhen(p.at))));
  node.appendChild(h("div", "abc-d-sub", "Synchronisation n° " + (i + 1) + " sur " + points.length + (i === 0 ? " · point de départ du suivi" : "")));
  const grid = h("div", "abc-grid");
  SERIES.forEach((s) => {
    const v = p.counts && p.counts[s.key], pv = prev && prev.counts ? prev.counts[s.key] : null;
    const cell = h("div", "abc-cell"); cell.style.setProperty("--c", s.color);
    cell.appendChild(h("div", "abc-c-label", s.label));
    cell.appendChild(h("div", "abc-c-val", isNum(v) ? String(v) : "—"));
    const d = isNum(v) && isNum(pv) ? v - pv : null;
    cell.appendChild(h("div", "abc-c-delta" + (d ? (d > 0 ? " up" : " down") : ""), prev ? (d === null ? "variation inconnue" : d === 0 ? "inchangé" : signed(d) + " depuis la synchro précédente") : "relevé initial"));
    grid.appendChild(cell);
  });
  node.appendChild(grid);
  if (isNum(p.decl)) node.appendChild(h("div", "abc-d-line", "Déclarations listées par Odin : " + p.decl));
  const entry = ((track && track.entries) || []).find((e) => e && e.to === p.at);
  if (entry) {
    if (prev) node.appendChild(h("div", "abc-d-line strong", "Changement détecté entre le " + fullWhen(entry.from) + " et le " + fullWhen(entry.to)));
    (entry.notes || []).forEach((t) => node.appendChild(h("div", "abc-d-note", t)));
    const decl = (d) => (d.motif ? " · " + d.motif : "");
    const day = (ms) => fullWhen(ms);
    (entry.added || []).forEach((d) => node.appendChild(h("div", "abc-d-line", "Déclaration apparue : " + day(d.debut) + " → " + day(d.fin) + decl(d))));
    (entry.removed || []).forEach((d) => node.appendChild(h("div", "abc-d-line", "Déclaration disparue : " + day(d.debut) + " → " + day(d.fin) + decl(d))));
    (entry.changed || []).forEach((d) => node.appendChild(h("div", "abc-d-line", "Statut modifié : " + day(d.debut) + " → " + day(d.fin) + " (" + (d.from || "?") + " → " + (d.to || "?") + ")")));
  } else if (prev) node.appendChild(h("div", "abc-d-line muted", "Aucun changement depuis la synchronisation précédente (" + fullWhen(prev.at) + ")."));
  return node;
}

const CSS = `
.abc-spark{margin:0 0 8px;padding:8px 10px;border:1px solid var(--border,rgba(128,128,128,.35));border-radius:10px;background:var(--bg,transparent)}
.abc-spark-svg{display:block;width:100%;height:64px;color:var(--text-dim,#888)}
.abc-spark-cap{display:flex;flex-wrap:wrap;gap:4px 10px;justify-content:space-between;margin-top:4px;font-size:11.5px;color:var(--text-dim,#888)}
.abc-spark-leg{display:flex;gap:10px;flex-wrap:wrap}
.abc-dot::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--c);margin-right:4px}
.abc-empty{font-size:12.5px;color:var(--text-dim,#888)}
.abc-open{display:block;width:100%;margin:0 0 10px;padding:9px 12px;border-radius:10px;border:1.5px solid var(--accent,#00bfa5);background:transparent;color:var(--accent,#00bfa5);font:700 13px system-ui,sans-serif;cursor:pointer}
.abc-open:hover,.abc-open:focus-visible{background:var(--accent-tint,rgba(0,191,165,.12))}
.abc-back{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:12px;background:rgba(0,0,0,.6)}
.abc-box{width:min(960px,100%);max-height:100%;overflow:auto;border-radius:16px;background:var(--surface,var(--bg,#fff));color:var(--text,#222);border:1px solid var(--border,rgba(128,128,128,.4));box-shadow:0 16px 48px rgba(0,0,0,.5);padding:16px 18px;font:14px/1.45 system-ui,sans-serif}
.abc-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px}
.abc-title{font-size:18px;font-weight:800;margin:0}
.abc-x{border:0;background:transparent;color:inherit;font-size:22px;line-height:1;cursor:pointer;padding:4px 8px;border-radius:8px}
.abc-x:hover,.abc-x:focus-visible{background:rgba(128,128,128,.2)}
.abc-sub{font-size:12.5px;color:var(--text-dim,#888);margin-bottom:8px}
.abc-legend{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 8px}
.abc-tog{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;border:1.5px solid var(--c);background:transparent;color:inherit;font:600 12.5px system-ui,sans-serif;cursor:pointer}
.abc-tog{min-height:36px}
.abc-tog[aria-pressed="true"]{background:var(--c);color:#fff}
.abc-tog[aria-pressed="true"]::before{content:"✓"}
.abc-tog[aria-pressed="false"]{border-style:dashed;opacity:.75}
.abc-tog[aria-pressed="false"]::after{content:"(masquée)";font-weight:400;font-size:11px}
.abc-all{min-height:36px;padding:5px 14px;border-radius:999px;border:1.5px solid currentColor;background:transparent;color:inherit;font:700 12.5px system-ui,sans-serif;cursor:pointer}
body.uca-has-mtabs .abc-back{padding-bottom:68px}
.abc-hist h3{margin:16px 0 6px;font-size:15px}
.abc-h{display:block;width:100%;text-align:left;margin:0 0 6px;padding:9px 12px;border-radius:10px;border:1px solid var(--border,rgba(128,128,128,.35));background:transparent;color:inherit;font:13.5px/1.45 system-ui,sans-serif;cursor:pointer}
.abc-h b{display:block}
.abc-h.same{color:var(--text-dim,#888)}
.abc-svgwrap{overflow:hidden;border:1px solid var(--border,rgba(128,128,128,.3));border-radius:12px;padding:6px 4px}
.abc-svg{display:block;width:100%;height:auto;color:var(--text,#222)}
.abc-pt{cursor:pointer;outline:none}
.abc-pt:focus-visible circle.abc-ring{stroke:currentColor;stroke-width:3}
.abc-detail{margin-top:10px;padding:12px 14px;border:1px solid var(--border,rgba(128,128,128,.35));border-radius:12px}
.abc-d-when{font-weight:800;font-size:15px}
.abc-d-sub{font-size:12px;color:var(--text-dim,#888);margin-bottom:8px}
.abc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:6px 0}
.abc-cell{position:relative;padding:4px 10px 4px 22px;border-radius:6px;background:rgba(128,128,128,.08)}
.abc-cell::before{content:"";position:absolute;left:8px;top:11px;width:8px;height:8px;border-radius:50%;background:var(--c)}
.abc-c-label{font-size:12px;color:var(--text-dim,#888)}
.abc-c-val{font-size:22px;font-weight:800;line-height:1.1}
.abc-c-delta{font-size:11.5px;color:var(--text-dim,#888)}
.abc-c-delta.up{color:#d93025;font-weight:700}.abc-c-delta.down{color:#188038;font-weight:700}
.abc-d-line{font-size:13px;margin-top:4px}.abc-d-line.strong{font-weight:700}.abc-d-line.muted{color:var(--text-dim,#888)}
.abc-d-note{font-size:13px;margin-top:4px;padding-left:8px;border-left:3px solid var(--accent,#00bfa5)}
.abc-hint{font-size:12px;color:var(--text-dim,#888);margin-top:6px}
`;
function ensureStyle() { if (document.getElementById("abcStyle")) return; const st = document.createElement("style"); st.id = "abcStyle"; st.textContent = CSS; document.head.appendChild(st); }

/* Grand graphique en fenêtre. */
function open(track) {
  ensureStyle();
  const old = document.getElementById("absChartOverlay"); if (old) old.remove();
  const points = UCA_ABSTRACK.series(track).filter((p) => p && p.counts).slice().sort((a, b) => a.at - b.at);
  const back = h("div", "abc-back"); back.id = "absChartOverlay";
  const box = h("div", "abc-box"); box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-labelledby", "abcTitle");
  const top = h("div", "abc-top"); const title = h("h2", "abc-title", "Évolution de mes absences"); title.id = "abcTitle";
  const close = h("button", "abc-x", "✕"); close.type = "button"; close.setAttribute("aria-label", "Fermer le graphique");
  top.append(title, close); box.appendChild(top);
  let observer = null;
  const shut = () => { back.remove(); document.removeEventListener("keydown", onKey, true); if (observer) observer.disconnect(); };
  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); shut(); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {   // le graphique se redessine à chaque choix : on écoute au niveau du document
      e.preventDefault(); select(sel + (e.key === "ArrowRight" ? 1 : -1));
      const g = wrap.querySelectorAll(".abc-pt")[sel]; if (g) g.focus();
    }
  };
  close.addEventListener("click", shut);
  back.addEventListener("click", (e) => { if (e.target === back) shut(); });
  document.addEventListener("keydown", onKey, true);

  if (!points.length) {
    box.appendChild(h("div", "abc-empty", "Pas encore de données : le graphique se remplit à chaque synchronisation."));
    back.appendChild(box); document.body.appendChild(back); close.focus(); return;
  }
  box.appendChild(h("div", "abc-sub", points.length + " synchronisation" + (points.length > 1 ? "s" : "") + " · du " + fullWhen(points[0].at) + " au " + fullWhen(points[points.length - 1].at) + ". Chaque point est une synchronisation : touche-le pour voir le détail."));

  let on = DEFAULT_ON.filter((k) => points.some((p) => isNum(p.counts[k])));
  if (!on.length) on = SERIES.filter((s) => points.some((p) => isNum(p.counts[s.key]))).map((s) => s.key).slice(0, 3);
  let sel = points.length - 1;
  const legend = h("div", "abc-legend"); legend.setAttribute("role", "group"); legend.setAttribute("aria-label", "Séries affichées");
  const wrap = h("div", "abc-svgwrap");
  const detailHost = h("div", "");
  const history = h("div", "abc-hist");
  box.append(legend, wrap, detailHost, history);

  let W = 880, H = 330;
  const L = 34, R = 14, T = 14, B = 46;
  function draw() {
    // À la largeur réelle de la fenêtre : aucun défilement horizontal, texte à sa vraie taille.
    W = Math.max(260, (wrap.clientWidth || 880) - 8);
    H = W < 520 ? 270 : 330;
    wrap.innerHTML = "";
    const keys = on;
    if (!keys.length) { wrap.appendChild(h("div", "abc-empty", "Aucune série affichée : touche « Tout » ou une légende.")); return; }
    const sc = scaleOf(points, keys);
    const xs = xPositions(points, W - L - R).map((x) => x + L);
    const y = (v) => T + (1 - v / sc.max) * (H - T - B);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "abc-svg", role: "group" });
    svg.setAttribute("aria-label", "Graphique de l'évolution des absences, un point par synchronisation");
    for (let v = 0; v <= sc.max; v += sc.step) {
      svg.appendChild(el("line", { x1: L, y1: y(v), x2: W - R, y2: y(v), stroke: "currentColor", "stroke-opacity": v === 0 ? ".5" : ".15" }));
      svg.appendChild(el("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end", "font-size": "12", fill: "currentColor", "fill-opacity": ".75" }, String(v)));
    }
    // graduations du temps : au plus une dizaine, jour + heure
    const nT = Math.min(points.length, 8, Math.max(2, Math.floor((W - L - R) / 64)));
    for (let k = 0; k < nT; k++) {
      const i = nT === 1 ? 0 : Math.round(k * (points.length - 1) / (nT - 1));
      svg.appendChild(el("text", { x: xs[i], y: H - 24, "text-anchor": "middle", "font-size": "11", fill: "currentColor", "fill-opacity": ".75" }, shortDay(points[i].at)));
      svg.appendChild(el("text", { x: xs[i], y: H - 10, "text-anchor": "middle", "font-size": "10", fill: "currentColor", "fill-opacity": ".6" }, shortTime(points[i].at)));
    }
    // trait vertical du point choisi
    svg.appendChild(el("line", { x1: xs[sel], y1: T, x2: xs[sel], y2: H - B, stroke: "currentColor", "stroke-opacity": ".35", "stroke-dasharray": "3 3" }));
    SERIES.filter((s) => keys.includes(s.key)).forEach((s) => {
      const pts = points.map((p, i) => ({ i, x: xs[i], v: p.counts[s.key] })).filter((q) => isNum(q.v));
      if (pts.length > 1) svg.appendChild(el("polyline", { points: pts.map((q) => q.x.toFixed(1) + "," + y(q.v).toFixed(1)).join(" "), fill: "none", stroke: s.color, "stroke-width": "2.5", "stroke-linejoin": "round", "stroke-dasharray": s.dash }));
    });
    // un point par synchronisation et par série (cible tactile agrandie par un cercle invisible)
    points.forEach((p, i) => {
      const g = el("g", { class: "abc-pt", tabindex: "0", role: "button" });
      g.setAttribute("aria-label", "Synchronisation du " + fullWhen(p.at) + " : " + SERIES.filter((s) => keys.includes(s.key)).map((s) => s.label + " " + (isNum(p.counts[s.key]) ? p.counts[s.key] : "inconnu")).join(", "));
      g.appendChild(el("rect", { x: xs[i] - 9, y: T, width: 18, height: H - T - B, fill: "transparent" }));
      SERIES.filter((s) => keys.includes(s.key)).forEach((s) => {
        const v = p.counts[s.key]; if (!isNum(v)) return;
        const c = el("circle", { cx: xs[i].toFixed(1), cy: y(v).toFixed(1), r: i === sel ? "6.5" : "4.2", fill: s.color, stroke: "var(--surface,#fff)", "stroke-width": "1.5", class: "abc-ring" });
        c.appendChild(el("title", {}, fullWhen(p.at) + " — " + s.label + " : " + v));
        g.appendChild(c);
      });
      g.addEventListener("click", () => select(i));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(i); } });
      svg.appendChild(g);
    });
    wrap.appendChild(svg);
  }
  const available = SERIES.filter((s) => points.some((p) => isNum(p.counts[s.key]))).map((s) => s.key);
  function drawLegend() {
    legend.innerHTML = "";
    [["Tout", () => available.slice()], ["Aucun", () => []]].forEach(([label, next]) => {
      const b = h("button", "abc-all", label); b.type = "button"; b.dataset.all = label;
      b.setAttribute("aria-label", label === "Tout" ? "Afficher toutes les séries" : "Masquer toutes les séries");
      b.addEventListener("click", () => { on = next(); drawLegend(); draw(); });
      legend.appendChild(b);
    });
    SERIES.forEach((s) => {
      if (!points.some((p) => isNum(p.counts[s.key]))) return;
      const b = h("button", "abc-tog", s.label); b.type = "button"; b.style.setProperty("--c", s.color); b.dataset.key = s.key;
      b.setAttribute("aria-pressed", String(on.includes(s.key)));
      b.addEventListener("click", () => { on = on.includes(s.key) ? on.filter((k) => k !== s.key) : on.concat(s.key); drawLegend(); draw(); });
      legend.appendChild(b);
    });
  }
  function select(i) {
    sel = Math.max(0, Math.min(points.length - 1, i));
    draw(); detailHost.innerHTML = ""; detailHost.appendChild(detailNode(track, points, sel));
  }
  // Historique : une ligne par synchronisation, de la plus récente à la plus ancienne, en phrases.
  let shown = 20;
  const counts = (c) => (isNum(c.nonJustifiees) ? c.nonJustifiees : "?") + " non justifiée(s), " + (isNum(c.justifiees) ? c.justifiees : "?") + " justifiée(s)";
  const sentence = (i) => {
    const entry = ((track && track.entries) || []).find((e) => e && e.to === points[i].at);
    if (entry && entry.notes && entry.notes.length) return entry.notes.join(" ");
    if (i === 0) return "Début du suivi : " + counts(points[i].counts) + ".";
    return "Rien n'a changé : " + counts(points[i].counts) + ".";
  };
  function drawHistory() {
    history.innerHTML = "";
    history.appendChild(h("h3", "", "Historique de mes synchronisations"));
    for (let i = points.length - 1; i >= Math.max(0, points.length - shown); i--) {
      const text = sentence(i), row = h("button", "abc-h" + (text.startsWith("Rien") ? " same" : "")); row.type = "button";
      row.appendChild(h("b", "", upper(fullWhen(points[i].at))));
      row.appendChild(document.createTextNode(text));
      row.addEventListener("click", () => { select(i); detailHost.scrollIntoView({ block: "nearest" }); });
      history.appendChild(row);
    }
    if (points.length > shown) {
      const more = h("button", "abc-all", "Voir plus (" + (points.length - shown) + " de plus)"); more.type = "button";
      more.addEventListener("click", () => { shown += 20; drawHistory(); });
      history.appendChild(more);
    }
  }
  back.appendChild(box); document.body.appendChild(back); close.focus();
  drawLegend(); select(sel); drawHistory();   // après l'ajout à la page : la largeur est connue
  if (typeof ResizeObserver !== "undefined") {
    let width = wrap.clientWidth;
    observer = new ResizeObserver(() => { if (wrap.clientWidth !== width) { width = wrap.clientWidth; draw(); } });
    observer.observe(wrap);
  }
}

/* Bloc du panneau des absences : aperçu + bouton, dans cet ordre (l'aperçu juste au-dessus du bouton). */
function block(track) {
  ensureStyle();
  const wrap = h("div", "ap-graph");
  wrap.appendChild(sparkline(track));
  const b = h("button", "abc-open", "📈 Voir le graphique de l'évolution"); b.type = "button"; b.id = "absChartBtn";
  b.addEventListener("click", (e) => { e.stopPropagation(); open(track); });
  wrap.appendChild(b);
  return wrap;
}

root.UCA_ABSCHART = { sparkline, open, block, SERIES };
})(typeof self !== "undefined" ? self : window);
