/* Cahier de cours façon petit traitement de texte : édition directe (gras, italique, souligné, police système,
   taille, couleur, surligné, titres, listes, cases à cocher, emojis, images vérifiées), liste blanche stricte à la
   lecture et au collage, conversion paresseuse des pages Markdown existantes, Ctrl+Z/Ctrl+Y/Ctrl+S, plein écran,
   export PDF et .md, import .md. Textes dans chrome.storage.local, images dans IndexedDB (cet appareil seulement). */
(function (root) {
"use strict";
const NOTEBOOK = "uca_notebook", COLORS = "uca_notebook_colors", IMG_DB = "uca_cahier", IMG_STORE = "images";
const RT_PREFIX = "<!--uca-rt-->";
const MAX_IMAGE = 8 * 1024 * 1024, MAX_SIDE = 1600, MAX_MD = 200 * 1024;

/* 12 couleurs : [nom, trait, fond clair, texte foncé]. */
const PALETTE = [
  ["Bleu", "#1d4ed8", "#dbeafe", "#1e3a8a"], ["Ciel", "#0284c7", "#e0f2fe", "#075985"], ["Turquoise", "#0d9488", "#ccfbf1", "#115e59"],
  ["Vert", "#16a34a", "#dcfce7", "#14532d"], ["Olive", "#65a30d", "#ecfccb", "#3f6212"], ["Jaune", "#ca8a04", "#fef9c3", "#713f12"],
  ["Orange", "#ea580c", "#ffedd5", "#7c2d12"], ["Rouge", "#dc2626", "#fee2e2", "#7f1d1d"], ["Rose", "#db2777", "#fce7f3", "#831843"],
  ["Violet", "#9333ea", "#f3e8ff", "#581c87"], ["Indigo", "#4f46e5", "#e0e7ff", "#312e81"], ["Ardoise", "#475569", "#e2e8f0", "#1e293b"],
];
const TEXT_COLORS = { noir: "#141a26", rouge: "#b91c1c", orange: "#c2410c", jaune: "#854d0e", vert: "#15803d", bleu: "#1d4ed8", violet: "#7e22ce", rose: "#be185d", gris: "#475569" };
const HIGHLIGHT_COLORS = { jaune: "#fde047", vert: "#bbf7d0", bleu: "#bfdbfe", rose: "#fbcfe8", orange: "#fed7aa" };
const SYSTEM_FONTS = [
  { label: "Police par défaut", value: "" },
  { label: "Sans-serif (Système)", value: "system-ui, -apple-system, sans-serif" },
  { label: "Arial", value: "Arial, Helvetica, sans-serif" },
  { label: "Segoe UI", value: "\"Segoe UI\", sans-serif" },
  { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
  { label: "Georgia (Serif)", value: "Georgia, serif" },
  { label: "Times New Roman", value: "\"Times New Roman\", Times, serif" },
  { label: "Trebuchet MS", value: "\"Trebuchet MS\", sans-serif" },
  { label: "Consolas (Code)", value: "Consolas, monospace" },
];
const ALLOWED_FONTS = new Set(SYSTEM_FONTS.map((f) => f.value.toLowerCase()).filter(Boolean));
const FONT_SIZES = ["12px", "14px", "16px", "18px", "22px", "26px"];
const EMOJIS = "😀 😄 😉 🙂 😎 🤔 😅 😢 😡 🥳 👍 👎 👏 🙏 💪 👀 ✅ ❌ ❓ ❗ ⚠️ 💡 🔥 ⭐ 📌 📎 📝 📚 📖 🎓 ✏️ 🖊️ 📅 ⏰ ⌛ 🔔 💻 ⌨️ 🖥️ 🔌 🔒 🔑 🧮 📐 📊 📈 🧪 🔬 ⚙️ 🛠️ 🌐 📡 💾 🐍 ☕ 🚀 🎯 🏆 🧠 ➡️ ⬅️ ⬆️ ⬇️ 🔁 ➕ ➖ 🟢 🟠 🔴 🔵 🟣 🟡".split(" ");

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function subjectKey(title) { return String(title).split(":")[0].replace(/[\s-]+(exam\w*|cm|td\w*|tp\w*)\s*$/i, "").trim() || String(title); }
function autoColor(title) { let h = 0; for (const c of subjectKey(title)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h % PALETTE.length; }

/* ============================= Contrôle des images ============================= */
function ascii(bytes) { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return s; }
function checkImage(bytes) {
  const refuse = (reason) => ({ ok: false, reason });
  if (!bytes || bytes.length < 16) return refuse("fichier vide ou trop court.");
  if (bytes.length > MAX_IMAGE) return refuse("image de plus de 8 Mo.");
  const s = ascii(bytes);
  let type = "", end = bytes.length;
  if (s.startsWith("\x89PNG\r\n\x1a\n")) { type = "image/png"; const i = s.indexOf("IEND"); if (i < 0) return refuse("PNG incomplet."); end = i + 8; }
  else if (s.startsWith("\xff\xd8\xff")) { type = "image/jpeg"; const i = s.lastIndexOf("\xff\xd9"); if (i < 0) return refuse("JPEG incomplet."); end = i + 2; }
  else if (s.startsWith("GIF87a") || s.startsWith("GIF89a")) { type = "image/gif"; const i = s.lastIndexOf("\x3b"); end = i < 0 ? bytes.length : i + 1; }
  else if (s.startsWith("RIFF") && s.slice(8, 12) === "WEBP") { type = "image/webp"; end = 8 + (bytes[4] | (bytes[5] << 8) | (bytes[6] << 16)) + bytes[7] * 16777216; }
  else return refuse("ce n'est pas une image PNG, JPEG, GIF ou WebP (le SVG est refusé : il peut contenir du code).");
  if (/<script[\s>]|<\?php|<iframe[\s>]|javascript:/i.test(s)) return refuse("du code est caché dans le fichier.");
  const tail = s.slice(end);
  if (/^(MZ|\x7fELF|#!)/.test(tail) || /PK\x03\x04|Rar!\x1a|7z\xbc\xaf\x27\x1c|%PDF-/.test(tail)) return refuse("un autre fichier (programme ou archive) est caché après l'image.");
  return { ok: true, type };
}
async function cleanImage(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()), verdict = checkImage(bytes);
  if (!verdict.ok) throw new Error("Image refusée : " + verdict.reason);
  let bitmap;
  try { bitmap = await createImageBitmap(new Blob([bytes], { type: verdict.type })); } catch (e) { throw new Error("Image refusée : elle est illisible ou abîmée."); }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = el("canvas"); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/webp", 0.88);
}
function idb(mode, work) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(IMG_DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(IMG_STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction(IMG_STORE, mode), req = work(tx.objectStore(IMG_STORE));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}

/* ============================= Markdown -> DOM ============================= */
const INLINE = /(`[^`\n]+`)|(!\[[^\]\n]*\]\([^)\s]+\))|(\[[^\]\n]+\]\([^)\s]+\))|(\*\*[^\n]+?\*\*)|(==[^=\n]+==)|(~~[^~\n]+~~)|(\*[^*\n]+\*)|(\{(?:noir|rouge|orange|jaune|vert|bleu|violet|rose|gris):[^{}\n]+\})|(https?:\/\/[^\s<>)]+)/;
function link(href, text) {
  if (!/^https?:\/\//i.test(href)) return document.createTextNode(text);
  const a = el("a", "", text); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.title = href; return a;
}
function inline(parent, text, ctx) {
  let rest = text, m;
  while ((m = INLINE.exec(rest))) {
    parent.appendChild(document.createTextNode(rest.slice(0, m.index)));
    const t = m[0];
    if (m[1]) parent.appendChild(el("code", "", t.slice(1, -1)));
    else if (m[2]) { const x = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(t); parent.appendChild(ctx.image(x[1], x[2])); }
    else if (m[3]) { const x = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t); parent.appendChild(link(x[2], x[1])); }
    else if (m[4] || m[5] || m[6]) { const n = el(m[4] ? "strong" : m[5] ? "mark" : "del"); inline(n, t.slice(2, -2), ctx); parent.appendChild(n); }
    else if (m[7]) { const n = el("em"); inline(n, t.slice(1, -1), ctx); parent.appendChild(n); }
    else if (m[8]) { const i = t.indexOf(":"), n = el("span"); n.style.color = TEXT_COLORS[t.slice(1, i)]; inline(n, t.slice(i + 1, -1), ctx); parent.appendChild(n); }
    else parent.appendChild(link(t, t));
    rest = rest.slice(m.index + t.length);
  }
  parent.appendChild(document.createTextNode(rest));
}
function render(source, ctx) {
  const box = el("div"), lines = String(source).replace(/\r\n?/g, "\n").split("\n");
  const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  let list = null, quote = null, para = null;
  const flush = () => { list = quote = para = null; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if (/^\s*```/.test(line)) {
      flush();
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      const pre = el("pre"); pre.appendChild(el("code", "", code.join("\n"))); box.appendChild(pre);
    } else if (!line.trim()) flush();
    else if ((m = /^(#{1,4})\s+(.*)$/.exec(line))) { flush(); const h = el("h" + (m[1].length + 2)); inline(h, m[2], ctx); box.appendChild(h); }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); box.appendChild(el("hr")); }
    else if (line.includes("|") && /^\s*\|?\s*:?-{3,}[\s:|-]*$/.test(lines[i + 1] || "")) {
      flush();
      const table = el("table"), row = (values, tag) => { const tr = el("tr"); values.forEach((v) => { const c = el(tag); inline(c, v, ctx); tr.appendChild(c); }); table.appendChild(tr); };
      row(cells(line), "th");
      for (i += 2; i < lines.length && lines[i].includes("|"); i++) row(cells(lines[i]), "td");
      i--; box.appendChild(table);
    } else if ((m = /^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?(.*)$/.exec(line))) {
      quote = para = null;
      const ordered = /\d/.test(m[1]);
      if (!list || list.tagName !== (ordered ? "OL" : "UL")) { list = el(ordered ? "ol" : "ul"); box.appendChild(list); }
      const li = el("li");
      if (m[2]) {
        const check = el("input"); check.type = "checkbox"; check.checked = /x/i.test(m[2]); li.className = "cn-task";
        const at = i; check.setAttribute("aria-label", m[3]);
        if (ctx.toggle) check.addEventListener("change", () => ctx.toggle(at, check.checked));
        li.appendChild(check);
      }
      inline(li, m[3], ctx); list.appendChild(li);
    } else if ((m = /^\s*>\s?(.*)$/.exec(line))) {
      list = para = null;
      if (!quote) { quote = el("blockquote"); box.appendChild(quote); } else quote.appendChild(el("br"));
      inline(quote, m[1], ctx);
    } else {
      list = quote = null;
      if (!para) { para = el("p"); box.appendChild(para); } else para.appendChild(el("br"));
      inline(para, line, ctx);
    }
  }
  return box;
}

/* ============================= Liste blanche HTML (lecture & collage) ============================= */
const ALLOWED_TAGS = new Set(["P", "DIV", "BR", "H1", "H2", "H3", "H4", "H5", "H6", "STRONG", "B", "EM", "I", "U", "S", "DEL", "MARK", "CODE", "PRE", "BLOCKQUOTE", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "HR", "SPAN", "FONT", "A", "INPUT", "FIGURE"]);
const DROP_TAGS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "LINK", "META", "BASE", "FORM", "TEXTAREA", "SELECT", "NOSCRIPT"]);
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|[a-z]{3,20})$/i;

function safeFont(raw) {
  const clean = String(raw || "").replace(/;.*$/, "").trim();
  if (!clean) return "";
  if (ALLOWED_FONTS.has(clean.toLowerCase())) return clean;
  const match = SYSTEM_FONTS.find((f) => f.value && f.value.toLowerCase().includes(clean.toLowerCase()));
  return match ? match.value : "";
}
function safeSize(raw) {
  const v = String(raw || "").trim();
  if (FONT_SIZES.includes(v)) return v;
  const n = parseInt(v, 10);
  if (/^[1-7]$/.test(v)) return FONT_SIZES[Math.min(FONT_SIZES.length - 1, Math.max(0, n - 1))];
  if (Number.isFinite(n) && n >= 10 && n <= 36) return n + "px";
  return "";
}
function applySafeStyles(src, dst) {
  const st = src.style;
  if (!st) return;
  if (st.color && SAFE_COLOR.test(st.color.trim())) dst.style.color = st.color.trim();
  if (st.backgroundColor && SAFE_COLOR.test(st.backgroundColor.trim()) && st.backgroundColor.trim() !== "transparent") dst.style.backgroundColor = st.backgroundColor.trim();
  if (st.fontFamily) { const f = safeFont(st.fontFamily); if (f) dst.style.fontFamily = f; }
  if (st.fontSize) { const sz = safeSize(st.fontSize); if (sz) dst.style.fontSize = sz; }
  if (st.fontWeight === "bold" || Number(st.fontWeight) >= 600) dst.style.fontWeight = "700";
  if (st.fontStyle === "italic") dst.style.fontStyle = "italic";
  if (st.textDecoration && /underline|line-through/i.test(st.textDecoration)) dst.style.textDecoration = /underline/i.test(st.textDecoration) ? "underline" : "line-through";
}
function buildSafeImageFigure(id, alt, ctx) {
  const fig = el("figure");
  fig.setAttribute("contenteditable", "false");
  fig.dataset.cnImg = id;
  fig.dataset.cnAlt = alt || "Image";
  const img = el("img");
  img.alt = alt || "Image";
  img.dataset.cnImg = id;
  idb("readonly", (s) => s.get(id)).then((url) => {
    if (url) img.src = url;
    else fig.replaceChildren(el("em", "", "Image absente de cet appareil : " + (alt || id)));
  });
  fig.appendChild(img);
  if (ctx && ctx.onRemoveImage) {
    const drop = el("button", "cn-img-drop", "Retirer l'image");
    drop.type = "button";
    drop.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); ctx.onRemoveImage(fig, id); });
    fig.appendChild(drop);
  }
  return fig;
}
function sanitizeNode(node, ctx) {
  if (node.nodeType === 3) return document.createTextNode(node.textContent);
  if (node.nodeType !== 1) return null;
  const tag = node.tagName.toUpperCase();
  if (DROP_TAGS.has(tag)) return null;
  if (tag === "IMG") {
    const id = node.dataset && node.dataset.cnImg;
    if (id && /^[a-z0-9]+$/i.test(id)) return buildSafeImageFigure(id, node.alt || "", ctx);
    const src = node.getAttribute("src") || "";
    if (/^https?:\/\//i.test(src)) return link(src, "🖼 " + (node.alt || src));
    return null;
  }
  if (tag === "FIGURE" && node.dataset && /^[a-z0-9]+$/i.test(node.dataset.cnImg || "")) {
    return buildSafeImageFigure(node.dataset.cnImg, node.dataset.cnAlt || "", ctx);
  }
  if (tag === "BUTTON" && node.classList && node.classList.contains("cn-img-drop")) return null;
  if (!ALLOWED_TAGS.has(tag)) {
    const frag = document.createDocumentFragment();
    node.childNodes.forEach((c) => { const k = sanitizeNode(c, ctx); if (k) frag.appendChild(k); });
    return frag;
  }
  let outTag = tag.toLowerCase();
  if (tag === "FONT") outTag = "span";
  const out = document.createElement(outTag);
  if (tag === "FONT") {
    if (node.getAttribute("face")) { const f = safeFont(node.getAttribute("face")); if (f) out.style.fontFamily = f; }
    if (node.getAttribute("size")) { const sz = safeSize(node.getAttribute("size")); if (sz) out.style.fontSize = sz; }
    if (node.getAttribute("color") && SAFE_COLOR.test(node.getAttribute("color"))) out.style.color = node.getAttribute("color");
  }
  if (tag === "A") {
    const href = node.getAttribute("href") || "";
    if (!/^https?:\/\//i.test(href)) {
      const frag = document.createDocumentFragment();
      node.childNodes.forEach((c) => { const k = sanitizeNode(c, ctx); if (k) frag.appendChild(k); });
      return frag;
    }
    out.href = href; out.target = "_blank"; out.rel = "noopener noreferrer";
  } else if (tag === "INPUT") {
    if ((node.getAttribute("type") || "").toLowerCase() !== "checkbox") return null;
    out.type = "checkbox";
    out.checked = node.checked || node.hasAttribute("checked");
    if (out.checked) out.setAttribute("checked", "");
    if (node.getAttribute("aria-label")) out.setAttribute("aria-label", node.getAttribute("aria-label"));
  } else if (tag === "LI" && node.classList && node.classList.contains("cn-task")) {
    out.className = "cn-task";
  }
  applySafeStyles(node, out);
  node.childNodes.forEach((c) => { const k = sanitizeNode(c, ctx); if (k) out.appendChild(k); });
  return out;
}
function sanitizeHtml(html, ctx) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  const frag = document.createDocumentFragment();
  doc.body.childNodes.forEach((c) => { const k = sanitizeNode(c, ctx); if (k) frag.appendChild(k); });
  return frag;
}
function serializeEditor(editor) {
  const clone = editor.cloneNode(true);
  clone.querySelectorAll(".cn-img-drop").forEach((b) => b.remove());
  clone.querySelectorAll("figure[data-cn-img]").forEach((fig) => {
    fig.replaceChildren();
    fig.removeAttribute("contenteditable");
  });
  clone.querySelectorAll("input[type='checkbox']").forEach((cb) => {
    if (cb.checked) cb.setAttribute("checked", "");
    else cb.removeAttribute("checked");
  });
  const frag = sanitizeHtml(clone.innerHTML, {});
  const box = el("div");
  box.appendChild(frag);
  const html = box.innerHTML.trim();
  if (!html) return "";
  // Texte brut sans aucune mise en forme : on garde le texte simple (compatible avec l'ancien format).
  const hasRich = box.querySelector("b,strong,i,em,u,s,del,mark,h1,h2,h3,h4,h5,h6,ul,ol,li,table,blockquote,pre,code,hr,a,figure,input,span[style]");
  if (!hasRich) {
    return [...box.childNodes].map((c) => c.nodeType === 1 ? (c.tagName === "BR" ? "" : c.textContent) : c.textContent).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  return RT_PREFIX + html;
}

/* ============================= Export Markdown & PDF ============================= */
function htmlToMarkdown(rootNode) {
  const walkInline = (node) => {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1) return "";
    const tag = node.tagName.toUpperCase();
    if (tag === "BR") return "\n";
    if (tag === "INPUT" && node.type === "checkbox") return node.checked ? "[x] " : "[ ] ";
    if (tag === "FIGURE" && node.dataset.cnImg) return `![${node.dataset.cnAlt || "image"}](img:${node.dataset.cnImg})`;
    if (tag === "IMG") return node.dataset.cnImg ? `![${node.alt || "image"}](img:${node.dataset.cnImg})` : "";
    const inner = [...node.childNodes].map(walkInline).join("");
    if (tag === "STRONG" || tag === "B") return `**${inner}**`;
    if (tag === "EM" || tag === "I") return `*${inner}*`;
    if (tag === "U") return `<u>${inner}</u>`;
    if (tag === "S" || tag === "DEL") return `~~${inner}~~`;
    if (tag === "MARK") return `==${inner}==`;
    if (tag === "CODE") return `\`${inner}\``;
    if (tag === "A") return `[${inner}](${node.getAttribute("href") || ""})`;
    return inner;
  };
  const blocks = [];
  rootNode.childNodes.forEach((node) => {
    if (node.nodeType === 3) { const t = node.textContent.trim(); if (t) blocks.push(t); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toUpperCase();
    if (/^H([1-6])$/.test(tag)) { const lvl = Math.max(1, Math.min(4, Number(tag[1]) - 2 || 1)); blocks.push("#".repeat(lvl) + " " + walkInline(node).trim()); }
    else if (tag === "HR") blocks.push("---");
    else if (tag === "PRE") blocks.push("```\n" + node.textContent.replace(/\n+$/, "") + "\n```");
    else if (tag === "BLOCKQUOTE") blocks.push(walkInline(node).split("\n").map((l) => "> " + l).join("\n"));
    else if (tag === "UL" || tag === "OL") {
      const lines = [];
      let idx = 1;
      node.querySelectorAll(":scope > li").forEach((li) => {
        const prefix = tag === "OL" ? `${idx++}. ` : "- ";
        lines.push(prefix + walkInline(li).trim());
      });
      blocks.push(lines.join("\n"));
    } else if (tag === "TABLE") {
      const rows = [...node.querySelectorAll("tr")].map((tr) => [...tr.children].map((c) => walkInline(c).trim()));
      if (rows.length) {
        blocks.push("| " + rows[0].join(" | ") + " |");
        blocks.push("| " + rows[0].map(() => "---").join(" | ") + " |");
        rows.slice(1).forEach((r) => blocks.push("| " + r.join(" | ") + " |"));
      }
    } else if (tag === "FIGURE" && node.dataset.cnImg) {
      blocks.push(`![${node.dataset.cnAlt || "image"}](img:${node.dataset.cnImg})`);
    } else {
      const t = walkInline(node).trim();
      if (t) blocks.push(t);
    }
  });
  return blocks.join("\n\n").trim();
}
function downloadFile(filename, text, mime) {
  const blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = el("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function exportPdf(title, editorNode) {
  const clone = editorNode.cloneNode(true);
  clone.querySelectorAll(".cn-img-drop").forEach((b) => b.remove());
  const w = window.open("", "_blank", "width=860,height=720");
  if (!w) { window.print(); return; }
  const doc = w.document;
  doc.open();
  doc.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>${title.replace(/[<>&]/g, "")}</title><style>body{font:15px/1.6 system-ui,sans-serif;color:#111;max-width:740px;margin:32px auto;padding:0 20px}h1,h2,h3,h4{margin:14px 0 6px}img{max-width:100%;border-radius:8px}blockquote{border-left:4px solid #1d4ed8;padding:4px 12px;background:#f1f5f9;margin:8px 0}pre{background:#0f172a;color:#e2e8f0;padding:10px;border-radius:8px;overflow:auto}table{border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:4px 10px}</style></head><body></body></html>`);
  doc.close();
  const h = doc.createElement("h1"); h.textContent = title; doc.body.appendChild(h);
  doc.body.appendChild(doc.importNode(sanitizeHtml(clone.innerHTML, {}), true));
  // Remplacer les figures vides par les images déjà chargées dans l'éditeur.
  const srcImgs = [...editorNode.querySelectorAll("img[data-cn-img]")];
  doc.querySelectorAll("figure[data-cn-img]").forEach((fig) => {
    const match = srcImgs.find((im) => im.dataset.cnImg === fig.dataset.cnImg && im.src);
    if (match) { const im = doc.createElement("img"); im.src = match.src; im.alt = match.alt || ""; fig.replaceChildren(im); }
  });
  setTimeout(() => { try { w.focus(); w.print(); } catch (_) { /* rien */ } }, 120);
}

/* ============================= Fenêtre ============================= */
const CSS = `#uxNotebook .ux-box{max-width:1020px;transition:all .15s ease}
#uxNotebook .ux-box.cn-fullscreen{width:100vw!important;max-width:100vw!important;height:100vh!important;max-height:100vh!important;border-radius:0!important;margin:0!important}
#uxNotebook .ux-cols{grid-template-columns:minmax(0,240px) minmax(0,1fr)}
@media (max-width:620px){#uxNotebook .ux-cols{grid-template-columns:minmax(0,1fr)}#uxNotebook .ux-list{max-height:22vh}}
#uxNotebook .ux-list button{background:var(--cn-bg);border:1px solid var(--cn-line);border-left:6px solid var(--cn-line);color:var(--cn-ink);overflow-wrap:anywhere}
#uxNotebook .ux-list button[aria-pressed="true"]{background:var(--cn-line);border-color:var(--cn-line);color:#fff;box-shadow:0 0 0 2px #fff,0 0 0 4px var(--cn-line)}
.cn-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:var(--cn-bg);color:var(--cn-ink);border-left:6px solid var(--cn-line);border-radius:9px;padding:8px 10px;margin-bottom:8px}
.cn-title strong{flex:1 1 160px}
#uxNotebook .cn-swatch{width:20px;height:20px;padding:0;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px #64748b}
#uxNotebook .cn-swatch[aria-pressed="true"]{box-shadow:0 0 0 3px #0f172a}
.cn-tools{display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin-bottom:6px;padding:4px 0;border-bottom:1px solid #e2e8f0}
#uxNotebook .cn-tools button,#uxNotebook .cn-tools select{padding:4px 8px;min-height:30px;font:600 12.5px system-ui,sans-serif;border-radius:7px;border:1px solid #cbd5e1;background:#fff;color:#141a26;cursor:pointer}
#uxNotebook .cn-tools button[aria-pressed="true"]{background:var(--cn-line);border-color:var(--cn-line);color:#fff}
.cn-gap{flex:1}
.cn-pick{display:flex;flex-wrap:wrap;gap:3px;border:1px solid #cbd5e1;border-radius:9px;padding:6px;margin-bottom:6px;max-height:130px;overflow:auto}
#uxNotebook .cn-pick button{padding:2px 6px;font-size:18px;border-color:transparent}
#uxNotebook .cn-pick button.cn-color{font-size:13px;border-color:currentColor}
.cn-pick[hidden],.cn-msg[hidden]{display:none}
.cn-msg{margin:0 0 6px;border-radius:8px;padding:6px 10px;font-weight:600;background:#dcfce7;color:#14532d}
.cn-msg[data-kind="error"]{background:#fee2e2;color:#7f1d1d}
.cn-editor{border:2px solid var(--cn-line);border-radius:10px;padding:12px 14px;min-height:280px;max-height:54vh;overflow:auto;overflow-wrap:anywhere;background:#fff;color:#141a26;outline:none;line-height:1.55}
#uxNotebook .ux-box.cn-fullscreen .cn-editor{max-height:66vh}
.cn-editor:empty::before{content:attr(data-placeholder);color:#64748b;pointer-events:none}
.cn-editor h1,.cn-editor h2,.cn-editor h3,.cn-editor h4,.cn-editor h5,.cn-editor h6{color:var(--cn-ink);margin:10px 0 6px;line-height:1.3}
.cn-editor h3{font-size:20px;border-bottom:2px solid var(--cn-line);padding-bottom:3px}
.cn-editor h4{font-size:17px}
.cn-editor code{background:#f1f5f9;color:#9d174d;border-radius:4px;padding:1px 4px;font-family:Consolas,monospace}
.cn-editor pre{background:#0f172a;color:#e2e8f0;border-radius:8px;padding:10px;overflow:auto}
.cn-editor pre code{background:none;color:#e2e8f0;padding:0}
.cn-editor blockquote{margin:8px 0;border-left:4px solid var(--cn-line);background:var(--cn-bg);color:var(--cn-ink);padding:6px 10px;border-radius:0 8px 8px 0}
.cn-editor table{border-collapse:collapse;margin:8px 0}
.cn-editor th,.cn-editor td{border:1px solid #cbd5e1;padding:4px 10px;text-align:left}
.cn-editor th{background:var(--cn-bg);color:var(--cn-ink)}
.cn-editor mark{background:#fde047;color:#1a1200;border-radius:3px;padding:0 3px}
.cn-editor a{color:#1d4ed8}
.cn-editor li.cn-task{list-style:none;margin-left:-20px}
#uxNotebook .cn-editor input[type="checkbox"]{width:auto;margin:0 8px 0 0;cursor:pointer}
.cn-editor figure{margin:8px 0}
.cn-editor img{max-width:100%;border-radius:8px;display:block}
.cn-img-drop{margin-top:4px;font-size:12px!important}
#uxNotebook .cn-back,#uxNotebook .cn-more{display:none}
/* Téléphone, façon application de notes : la liste, puis la page en plein écran avec une seule barre d'outils au-dessus du clavier. */
@media (max-width:620px){
body #uxNotebook.ux-back,body.uca-has-mtabs #uxNotebook.ux-back{padding:0 0 calc(60px + env(safe-area-inset-bottom,0px))!important;align-items:stretch}
body.cn-typing #uxNotebook.ux-back{padding-bottom:0!important}
body.cn-typing #ucaMobileTabs{display:none!important}
body #uxNotebook .ux-box,body.uca-has-mtabs #uxNotebook .ux-box{width:100%!important;max-width:100%!important;height:100%!important;max-height:100%!important;margin:0!important;border-radius:0!important;padding:8px!important;display:flex;flex-direction:column;overflow:hidden}
#uxNotebook #cnFullscreenBtn{display:none}
#uxNotebook .ux-cols{display:flex;flex-direction:column;flex:1;min-height:0}
#uxNotebook .ux-list{max-height:none;flex:1;min-height:0;overflow:auto}
#uxNotebook .ux-cols>div:last-child{display:none;flex:1;min-height:0;flex-direction:column}
#uxNotebook .ux-box.cn-editing .ux-head,#uxNotebook .ux-box.cn-editing #uxSearch,#uxNotebook .ux-box.cn-editing .ux-list{display:none}
#uxNotebook .ux-box.cn-editing .ux-cols>div:last-child{display:flex}
#uxNotebook .cn-title{order:0;flex-wrap:wrap;gap:6px;padding:2px 6px;margin-bottom:6px}
#uxNotebook .cn-title strong{flex:1 1 0;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:15px}
#uxNotebook .cn-back,#uxNotebook .cn-more{display:inline-flex;align-items:center;justify-content:center;min-width:40px;min-height:40px;padding:0;border:0;background:transparent;color:inherit;font:700 22px system-ui,sans-serif;cursor:pointer}
#uxNotebook .cn-swatch{display:none;width:28px;height:28px}
#uxNotebook .cn-title.open .cn-swatch{display:inline-block}
#uxNotebook .cn-msg{order:1}
#uxNotebook .cn-editor{order:2;flex:1;min-height:0;max-height:none!important;font-size:16px;line-height:1.45;padding:10px 12px;border-width:1px}
#uxNotebook .ux-past{order:3;max-height:18vh;overflow:auto;flex:none}
body.cn-typing #uxNotebook .ux-past{display:none}
#uxNotebook .cn-pick{order:4;flex:none;margin:6px 0 0}
#uxNotebook .cn-tools{order:5;flex:none;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:6px 0 0;padding:4px 0 0;border-bottom:0;border-top:1px solid #e2e8f0}
#uxNotebook .cn-tools::-webkit-scrollbar{display:none}
#uxNotebook .cn-tools button,#uxNotebook .cn-tools select{flex:none;min-width:40px;min-height:40px;font-size:15px}
#uxNotebook .cn-tools select{width:auto;max-width:112px}
}`;

function style() { if (!document.getElementById("cnStyle")) { const s = el("style"); s.id = "cnStyle"; s.textContent = CSS; document.head.appendChild(s); } }
function paint(node, index) { const c = PALETTE[index] || PALETTE[0]; node.style.setProperty("--cn-line", c[1]); node.style.setProperty("--cn-bg", c[2]); node.style.setProperty("--cn-ink", c[3]); }

async function openNotebook(subject) {
  style();
  const data = await chrome.storage.local.get([NOTEBOOK, COLORS, "uca_notes", "uca_events"]);
  const pages = Object.assign({}, data[NOTEBOOK]), colors = Object.assign({}, data[COLORS]), past = root.UCA_EXTRAS.pastNotes(data.uca_notes);
  const names = [...new Set([...(data.uca_events || []).map((e) => e.title), ...Object.keys(pages), ...Object.keys(past), ...(subject ? [subject] : [])])].filter(Boolean).sort((a, b) => a.localeCompare(b, "fr"));
  const colorOf = (n) => (Number.isInteger(colors[subjectKey(n)]) ? colors[subjectKey(n)] : autoColor(n));
  const d = root.UCA_EXTRAS.dialog("uxNotebook", "Mon cahier de cours");
  const head = el("div", "ux-head"), headBtns = el("div", ""); headBtns.style.cssText = "display:flex;gap:6px;";
  const fsBtn = el("button", "", "⛶ Plein écran"); fsBtn.type = "button"; fsBtn.id = "cnFullscreenBtn";
  fsBtn.addEventListener("click", () => {
    const on = d.box.classList.toggle("cn-fullscreen");
    fsBtn.textContent = on ? "🗗 Quitter plein écran" : "⛶ Plein écran";
  });
  const close = el("button", "", "✕ Fermer"); close.type = "button";
  headBtns.append(fsBtn, close);
  head.append(el("h2", "", "Mon cahier de cours"), headBtns);
  const search = el("input"); search.type = "search"; search.id = "uxSearch"; search.placeholder = "Chercher dans les matières et les notes…"; search.setAttribute("aria-label", "Chercher dans le cahier");
  const cols = el("div", "ux-cols"), list = el("div", "ux-list"), page = el("div");
  cols.append(list, page); d.box.append(head, search, cols);
  // Téléphone : la matière demandée s'ouvre directement ; sinon la liste d'abord.
  const phone = () => window.matchMedia("(max-width:620px)").matches;
  const edit = (on) => d.box.classList.toggle("cn-editing", on);
  edit(!!subject);
  // Clavier ouvert : les onglets du bas et les anciennes séances laissent leur place au texte.
  const tall = () => (window.visualViewport ? visualViewport.height : window.innerHeight);
  const full = Math.max(tall(), window.screen && window.screen.height ? window.screen.height * 0.8 : 0);
  const typing = () => {
    document.body.classList.toggle("cn-typing", phone() && tall() < full * 0.8);
    if (phone() && window.visualViewport) d.back.style.height = visualViewport.height + "px";
    else d.back.style.height = "";
  };
  if (window.visualViewport) visualViewport.addEventListener("resize", typing);
  let current = subject || names.find((n) => pages[n] || past[n]) || names[0] || "", timer = null, dirty = false;
  const saveNow = () => { clearTimeout(timer); timer = null; return chrome.storage.local.set({ [NOTEBOOK]: pages }); };
  const put = (name, val) => { dirty = true; if (val && val.trim()) pages[name] = val; else delete pages[name]; clearTimeout(timer); timer = setTimeout(saveNow, 350); };
  d.onClose = () => {
    if (timer) saveNow();
    document.body.classList.remove("cn-typing");
    if (window.visualViewport) visualViewport.removeEventListener("resize", typing);
  };
  close.addEventListener("click", () => d.close());

  const showPage = () => {
    page.innerHTML = "";
    if (!current) { page.textContent = "Aucune matière pour l'instant : synchronise ton emploi du temps."; return; }
    const name = current;
    dirty = false;
    paint(page, colorOf(name));
    const title = el("div", "cn-title");
    const back = el("button", "cn-back", "‹"); back.type = "button"; back.setAttribute("aria-label", "Retour à la liste des matières");
    back.addEventListener("click", () => { if (timer) saveNow(); edit(false); showList(); });
    const more = el("button", "cn-more", "⋮"); more.type = "button"; more.setAttribute("aria-label", "Couleur de la matière"); more.setAttribute("aria-expanded", "false");
    more.addEventListener("click", () => more.setAttribute("aria-expanded", String(title.classList.toggle("open"))));
    title.append(back, el("strong", "", name), more);
    PALETTE.forEach((c, i) => {
      const b = el("button", "cn-swatch"); b.type = "button"; b.title = c[0]; b.setAttribute("aria-label", "Couleur " + c[0]); b.setAttribute("aria-pressed", String(colorOf(name) === i));
      b.style.background = c[1];
      b.addEventListener("click", () => { colors[subjectKey(name)] = i; chrome.storage.local.set({ [COLORS]: colors }); showList(); showPage(); });
      title.appendChild(b);
    });
    const tools = el("div", "cn-tools"), pick = el("div", "cn-pick"), msg = el("div", "cn-msg");
    pick.hidden = msg.hidden = true; msg.setAttribute("role", "status");
    const say = (text, kind) => { msg.textContent = text; msg.dataset.kind = kind || ""; msg.hidden = false; };

    const editor = el("div", "cn-editor");
    editor.id = "uxPage";
    editor.contentEditable = "true";
    editor.setAttribute("role", "textbox");
    editor.setAttribute("aria-multiline", "true");
    editor.setAttribute("aria-label", "Page de la matière " + name);
    editor.dataset.placeholder = "Écris directement ton cours ici : gras, italique, polices, couleurs, titres, listes, cases, images…";

    const ctx = {
      onRemoveImage(fig, id) {
        fig.remove();
        onEdit();
        if (!Object.values(pages).some((t) => String(t).includes(id))) idb("readwrite", (s) => s.delete(id));
      },
      image(alt, src) {
        const m = /^img:([a-z0-9]+)$/i.exec(src);
        if (!m) return link(src, "🖼 " + (alt || src));
        return buildSafeImageFigure(m[1], alt, ctx);
      },
    };

    const loadStored = (raw) => {
      if (!raw) return;
      if (String(raw).startsWith(RT_PREFIX)) {
        editor.replaceChildren(sanitizeHtml(String(raw).slice(RT_PREFIX.length), ctx));
      } else {
        const rendered = render(raw, ctx);
        editor.replaceChildren(...rendered.childNodes);
      }
    };
    loadStored(pages[name] || "");

    const undoStack = [editor.innerHTML], redoStack = [];
    let snapTimer = null;
    const pushSnap = () => {
      const html = editor.innerHTML;
      if (undoStack[undoStack.length - 1] !== html) {
        undoStack.push(html);
        if (undoStack.length > 60) undoStack.shift();
        redoStack.length = 0;
      }
    };
    const onEdit = (immediateSnap) => {
      const val = serializeEditor(editor);
      put(name, val);
      if (immediateSnap) pushSnap();
      else { clearTimeout(snapTimer); snapTimer = setTimeout(pushSnap, 300); }
    };
    const undo = () => {
      if (undoStack.length <= 1) return;
      redoStack.push(undoStack.pop());
      editor.replaceChildren(sanitizeHtml(undoStack[undoStack.length - 1], ctx));
      put(name, serializeEditor(editor));
    };
    const redo = () => {
      if (!redoStack.length) return;
      const next = redoStack.pop();
      undoStack.push(next);
      editor.replaceChildren(sanitizeHtml(next, ctx));
      put(name, serializeEditor(editor));
    };

    const exec = (cmd, val) => {
      editor.focus();
      try { document.execCommand(cmd, false, val); } catch (_) { /* rien */ }
      onEdit(true);
    };
    const wrapSelectionSpan = (applyStyle) => {
      editor.focus();
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !editor.contains(sel.anchorNode)) return;
      const range = sel.getRangeAt(0);
      const span = el("span");
      applyStyle(span);
      if (range.collapsed) {
        span.textContent = "texte";
        range.insertNode(span);
        const nr = document.createRange(); nr.selectNodeContents(span); sel.removeAllRanges(); sel.addRange(nr);
      } else {
        const frag = range.extractContents();
        span.appendChild(frag);
        range.insertNode(span);
        const nr = document.createRange(); nr.selectNodeContents(span); sel.removeAllRanges(); sel.addRange(nr);
      }
      onEdit(true);
    };

    const tool = (label, hint, run) => { const b = el("button", "", label); b.type = "button"; b.title = hint; b.setAttribute("aria-label", hint); b.addEventListener("click", run); tools.appendChild(b); return b; };
    const openPick = (kind) => {
      if (!pick.hidden && pick.dataset.kind === kind) { pick.hidden = true; return; }
      pick.dataset.kind = kind; pick.replaceChildren(); pick.hidden = false;
      const add = (label, cls, run, color, bg) => {
        const b = el("button", cls, label); b.type = "button";
        if (color) b.style.color = color;
        if (bg) b.style.backgroundColor = bg;
        b.addEventListener("click", () => { pick.hidden = true; run(); });
        pick.appendChild(b);
      };
      if (kind === "emoji") {
        EMOJIS.forEach((e) => add(e, "", () => exec("insertText", e)));
      } else if (kind === "highlight") {
        Object.keys(HIGHLIGHT_COLORS).forEach((c) => add(c, "cn-color", () => wrapSelectionSpan((s) => { s.style.backgroundColor = HIGHLIGHT_COLORS[c]; }), "#141a26", HIGHLIGHT_COLORS[c]));
        add("aucun", "cn-color", () => wrapSelectionSpan((s) => { s.style.backgroundColor = ""; }));
      } else {
        Object.keys(TEXT_COLORS).forEach((c) => add(c, "cn-color", () => wrapSelectionSpan((s) => { s.style.color = TEXT_COLORS[c]; }), TEXT_COLORS[c]));
      }
    };

    const addImages = async (files) => {
      for (const f of files) {
        try {
          const url = await cleanImage(f), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          await idb("readwrite", (s) => s.put(url, id));
          const label = (f.name || "image").replace(/[\[\]()\n]/g, "").slice(0, 40);
          const fig = buildSafeImageFigure(id, label, ctx);
          editor.appendChild(fig);
          editor.appendChild(el("p", "", ""));
          onEdit(true);
          say("✅ « " + label + " » vérifiée et ajoutée.");
        } catch (e) { say(String((e && e.message) || e), "error"); }
      }
    };
    const chooser = (accept, run) => { const i = el("input"); i.type = "file"; i.accept = accept; i.hidden = true; i.addEventListener("change", () => { run([...i.files]); i.value = ""; }); tools.appendChild(i); return i; };

    tool("↶", "Annuler (Ctrl+Z)", undo);
    tool("↷", "Rétablir (Ctrl+Y)", redo);

    const fontSel = el("select"); fontSel.id = "cnFont"; fontSel.setAttribute("aria-label", "Police du texte");
    SYSTEM_FONTS.forEach((f) => { const o = el("option", "", f.label); o.value = f.value; fontSel.appendChild(o); });
    fontSel.addEventListener("change", () => { if (fontSel.value) wrapSelectionSpan((s) => { s.style.fontFamily = fontSel.value; }); fontSel.selectedIndex = 0; });
    tools.appendChild(fontSel);

    const sizeSel = el("select"); sizeSel.id = "cnSize"; sizeSel.setAttribute("aria-label", "Taille du texte");
    const sizeDef = el("option", "", "Taille"); sizeDef.value = ""; sizeSel.appendChild(sizeDef);
    FONT_SIZES.forEach((sz) => { const o = el("option", "", sz.replace("px", " pt")); o.value = sz; sizeSel.appendChild(o); });
    sizeSel.addEventListener("change", () => { if (sizeSel.value) wrapSelectionSpan((s) => { s.style.fontSize = sizeSel.value; }); sizeSel.selectedIndex = 0; });
    tools.appendChild(sizeSel);

    tool("G", "Gras (Ctrl+B)", () => exec("bold"));
    tool("I", "Italique (Ctrl+I)", () => exec("italic"));
    tool("S", "Souligné (Ctrl+U)", () => exec("underline"));
    tool("H1", "Grand titre", () => exec("formatBlock", "H3"));
    tool("H2", "Sous-titre", () => exec("formatBlock", "H4"));
    tool("•", "Liste à puces", () => exec("insertUnorderedList"));
    tool("1.", "Liste numérotée", () => exec("insertOrderedList"));
    tool("☑", "Case à cocher", () => {
      editor.focus();
      const ul = el("ul"), li = el("li", "cn-task"), cb = el("input");
      cb.type = "checkbox";
      li.append(cb, document.createTextNode("À faire"));
      ul.appendChild(li);
      const sel = window.getSelection();
      if (sel && sel.rangeCount && editor.contains(sel.anchorNode)) { const r = sel.getRangeAt(0); r.deleteContents(); r.insertNode(ul); }
      else editor.appendChild(ul);
      onEdit(true);
    });
    tool("🎨", "Couleur du texte", () => openPick("color"));
    tool("🖍", "Surligner le texte", () => openPick("highlight"));
    tool("😀", "Emoji", () => openPick("emoji"));

    const images = chooser("image/png,image/jpeg,image/gif,image/webp", addImages); images.id = "cnImage";
    tool("🖼", "Ajouter une image (vérifiée avant d'être gardée)", () => images.click());

    const md = chooser(".md,.markdown,.txt,text/markdown,text/plain", async (files) => {
      const f = files[0]; if (!f) return;
      if (f.size > MAX_MD || !/\.(md|markdown|txt)$/i.test(f.name)) { say("Fichier refusé : un fichier .md ou .txt de 200 Ko au plus.", "error"); return; }
      const text = await f.text();
      if (/\x00/.test(text)) { say("Fichier refusé : ce n'est pas du texte.", "error"); return; }
      const rendered = render(text, ctx);
      editor.append(...rendered.childNodes);
      onEdit(true);
      say("✅ « " + f.name + " » importé et converti.");
    });
    md.id = "cnMd";
    tool("📥 .md", "Importer un fichier Markdown", () => md.click());
    tool("📤 .md", "Exporter la page en Markdown (.md)", () => {
      const mdText = htmlToMarkdown(editor);
      const safeName = subjectKey(name).replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "_") || "cahier";
      downloadFile(safeName + ".md", mdText, "text/markdown;charset=utf-8");
      say("📤 Export Markdown téléchargé.");
    });
    tool("🖨 PDF", "Exporter en PDF (Enregistrer au format PDF)", () => exportPdf(name, editor));
    tool("💾", "Enregistrer (Ctrl+S)", async () => {
      put(name, serializeEditor(editor));
      await saveNow();
      say("Enregistré ✓");
    });

    editor.addEventListener("input", () => onEdit(false));
    editor.addEventListener("change", (e) => {
      if (e.target && e.target.type === "checkbox") {
        if (e.target.checked) e.target.setAttribute("checked", "");
        else e.target.removeAttribute("checked");
        onEdit(true);
      }
    });
    editor.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
        else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
        else if (k === "s") { e.preventDefault(); put(name, serializeEditor(editor)); saveNow().then(() => say("Enregistré ✓")); }
      }
    });
    editor.addEventListener("paste", (e) => {
      const files = [...(e.clipboardData ? e.clipboardData.files : [])];
      if (files.length) { e.preventDefault(); addImages(files); return; }
      const html = e.clipboardData ? e.clipboardData.getData("text/html") : "";
      if (html) {
        e.preventDefault();
        const frag = sanitizeHtml(html, ctx);
        const sel = window.getSelection();
        if (sel && sel.rangeCount && editor.contains(sel.anchorNode)) {
          const r = sel.getRangeAt(0); r.deleteContents(); r.insertNode(frag); r.collapse(false);
        } else editor.appendChild(frag);
        onEdit(true);
      }
    });
    editor.addEventListener("dragover", (e) => e.preventDefault());
    editor.addEventListener("drop", (e) => { const f = [...(e.dataTransfer ? e.dataTransfer.files : [])]; if (f.length) { e.preventDefault(); addImages(f); } });

    page.append(title, tools, pick, msg, editor);
    (past[name] || []).forEach((n) => page.appendChild(el("div", "ux-past", "Séance du " + UCA_when(n.date + "T" + n.time) + "\n" + n.text)));
  };
  const showList = () => {
    list.innerHTML = "";
    const q = fold(search.value.trim());
    const found = names.filter((n) => !q || fold(n + " " + (pages[n] || "") + " " + (past[n] || []).map((p) => p.text).join(" ")).includes(q));
    found.forEach((n) => {
      const b = el("button", "", (pages[n] || past[n] ? "📝 " : "") + n); b.type = "button"; b.setAttribute("aria-pressed", String(n === current));
      paint(b, colorOf(n));
      b.addEventListener("click", () => { if (timer) saveNow(); current = n; edit(true); showList(); showPage(); });
      list.appendChild(b);
    });
    if (!found.length) list.appendChild(el("div", "", "Rien trouvé."));
  };
  search.addEventListener("input", showList);
  showList(); showPage();
  if (!phone()) search.focus();   // au téléphone, pas de clavier avant d'avoir choisi
}

root.UCA_NOTEBOOK = { checkImage, cleanImage, render, sanitizeHtml, htmlToMarkdown, subjectKey, autoColor, PALETTE };
if (root.UCA_EXTRAS) root.UCA_EXTRAS.openNotebook = openNotebook;
})(window);
