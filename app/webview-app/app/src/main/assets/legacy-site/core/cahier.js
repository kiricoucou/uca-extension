/* Cahier de cours : une page par matière en Markdown, couleurs par matière, emojis, images, import de fichiers .md.
   Sécurité : le Markdown est transformé en éléments avec textContent (aucun HTML interprété) ; une image n'est gardée que
   si son contenu est vraiment un PNG, JPEG, GIF ou WebP sans fichier caché derrière, puis elle est redessinée : seuls les
   pixels sont conservés. Textes dans chrome.storage.local, images dans IndexedDB (cet appareil seulement). */
(function (root) {
"use strict";
const NOTEBOOK = "uca_notebook", COLORS = "uca_notebook_colors", IMG_DB = "uca_cahier", IMG_STORE = "images";
const MAX_IMAGE = 8 * 1024 * 1024, MAX_SIDE = 1600, MAX_MD = 200 * 1024;

/* 12 couleurs : [nom, trait, fond clair, texte foncé]. */
const PALETTE = [
  ["Bleu", "#1d4ed8", "#dbeafe", "#1e3a8a"], ["Ciel", "#0284c7", "#e0f2fe", "#075985"], ["Turquoise", "#0d9488", "#ccfbf1", "#115e59"],
  ["Vert", "#16a34a", "#dcfce7", "#14532d"], ["Olive", "#65a30d", "#ecfccb", "#3f6212"], ["Jaune", "#ca8a04", "#fef9c3", "#713f12"],
  ["Orange", "#ea580c", "#ffedd5", "#7c2d12"], ["Rouge", "#dc2626", "#fee2e2", "#7f1d1d"], ["Rose", "#db2777", "#fce7f3", "#831843"],
  ["Violet", "#9333ea", "#f3e8ff", "#581c87"], ["Indigo", "#4f46e5", "#e0e7ff", "#312e81"], ["Ardoise", "#475569", "#e2e8f0", "#1e293b"],
];
const TEXT_COLORS = { rouge: "#b91c1c", orange: "#c2410c", jaune: "#854d0e", vert: "#15803d", bleu: "#1d4ed8", violet: "#7e22ce", rose: "#be185d", gris: "#475569" };
const EMOJIS = "😀 😄 😉 🙂 😎 🤔 😅 😢 😡 🥳 👍 👎 👏 🙏 💪 👀 ✅ ❌ ❓ ❗ ⚠️ 💡 🔥 ⭐ 📌 📎 📝 📚 📖 🎓 ✏️ 🖊️ 📅 ⏰ ⌛ 🔔 💻 ⌨️ 🖥️ 🔌 🔒 🔑 🧮 📐 📊 📈 🧪 🔬 ⚙️ 🛠️ 🌐 📡 💾 🐍 ☕ 🚀 🎯 🏆 🧠 ➡️ ⬅️ ⬆️ ⬇️ 🔁 ➕ ➖ 🟢 🟠 🔴 🔵 🟣 🟡".split(" ");

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/* « Archi-Rés1 : TP2 » et « Archi-Rés1 Exam : TP2 » sont la même matière : même couleur. */
function subjectKey(title) { return String(title).split(":")[0].replace(/[\s-]+(exam\w*|cm|td\w*|tp\w*)\s*$/i, "").trim() || String(title); }
function autoColor(title) { let h = 0; for (const c of subjectKey(title)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h % PALETTE.length; }

/* ============================= Contrôle des images ============================= */
function ascii(bytes) { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return s; }
/* -> { ok: true, type } ou { ok: false, reason }. Le type vient du contenu, jamais du nom du fichier. */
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
/* Redessine l'image : le fichier d'origine n'est jamais enregistré, ni ses données cachées, ni son emplacement GPS. */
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

/* ============================= Markdown (éléments seulement, jamais d'HTML) ============================= */
const INLINE = /(`[^`\n]+`)|(!\[[^\]\n]*\]\([^)\s]+\))|(\[[^\]\n]+\]\([^)\s]+\))|(\*\*[^\n]+?\*\*)|(==[^=\n]+==)|(~~[^~\n]+~~)|(\*[^*\n]+\*)|(\{(?:rouge|orange|jaune|vert|bleu|violet|rose|gris):[^{}\n]+\})|(https?:\/\/[^\s<>)]+)/;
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
        const at = i; check.setAttribute("aria-label", m[3]); check.addEventListener("change", () => ctx.toggle(at, check.checked));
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

/* ============================= Fenêtre ============================= */
const CSS = `#uxNotebook .ux-box{max-width:980px}
#uxNotebook .ux-cols{grid-template-columns:minmax(0,240px) minmax(0,1fr)}
@media (max-width:620px){#uxNotebook .ux-cols{grid-template-columns:minmax(0,1fr)}#uxNotebook .ux-list{max-height:22vh}}
#uxNotebook .ux-list button{background:var(--cn-bg);border:1px solid var(--cn-line);border-left:6px solid var(--cn-line);color:var(--cn-ink);overflow-wrap:anywhere}
#uxNotebook .ux-list button[aria-pressed="true"]{background:var(--cn-line);border-color:var(--cn-line);color:#fff;box-shadow:0 0 0 2px #fff,0 0 0 4px var(--cn-line)}
.cn-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:var(--cn-bg);color:var(--cn-ink);border-left:6px solid var(--cn-line);border-radius:9px;padding:8px 10px;margin-bottom:8px}
.cn-title strong{flex:1 1 160px}
#uxNotebook .cn-swatch{width:20px;height:20px;padding:0;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px #64748b}
#uxNotebook .cn-swatch[aria-pressed="true"]{box-shadow:0 0 0 3px #0f172a}
.cn-tools{display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin-bottom:6px}
#uxNotebook .cn-tools button{padding:5px 9px;min-height:30px}
#uxNotebook .cn-tools button[aria-pressed="true"]{background:var(--cn-line);border-color:var(--cn-line);color:#fff}
.cn-gap{flex:1}
.cn-pick{display:flex;flex-wrap:wrap;gap:3px;border:1px solid #cbd5e1;border-radius:9px;padding:6px;margin-bottom:6px;max-height:130px;overflow:auto}
#uxNotebook .cn-pick button{padding:2px 6px;font-size:18px;border-color:transparent}
#uxNotebook .cn-pick button.cn-color{font-size:13px;border-color:currentColor}
.cn-pick[hidden],.cn-msg[hidden]{display:none}
.cn-msg{margin:0 0 6px;border-radius:8px;padding:6px 10px;font-weight:600;background:#dcfce7;color:#14532d}
.cn-msg[data-kind="error"]{background:#fee2e2;color:#7f1d1d}
#uxNotebook textarea{min-height:260px;border-color:var(--cn-line)}
.cn-view{border:1px solid var(--cn-line);border-radius:9px;padding:4px 14px;min-height:260px;max-height:52vh;overflow:auto;overflow-wrap:anywhere}
.cn-view h3,.cn-view h4,.cn-view h5,.cn-view h6{color:var(--cn-ink);margin:12px 0 6px;line-height:1.3}
.cn-view h3{font-size:20px;border-bottom:2px solid var(--cn-line);padding-bottom:3px}
.cn-view h4{font-size:17px}
.cn-view code{background:#f1f5f9;color:#9d174d;border-radius:4px;padding:1px 4px;font-family:Consolas,monospace}
.cn-view pre{background:#0f172a;border-radius:8px;padding:10px;overflow:auto}
.cn-view pre code{background:none;color:#e2e8f0;padding:0}
.cn-view blockquote{margin:8px 0;border-left:4px solid var(--cn-line);background:var(--cn-bg);color:var(--cn-ink);padding:6px 10px;border-radius:0 8px 8px 0}
.cn-view table{border-collapse:collapse;margin:8px 0}
.cn-view th,.cn-view td{border:1px solid #cbd5e1;padding:4px 10px;text-align:left}
.cn-view th{background:var(--cn-bg);color:var(--cn-ink)}
.cn-view mark{background:#fde047;color:#1a1200;border-radius:3px;padding:0 3px}
.cn-view a{color:#1d4ed8}
.cn-view li.cn-task{list-style:none;margin-left:-20px}
#uxNotebook .cn-view input[type="checkbox"]{width:auto;margin:0 8px 0 0}
.cn-view figure{margin:8px 0}
.cn-view img{max-width:100%;border-radius:8px;display:block}`;
function style() { if (!document.getElementById("cnStyle")) { const s = el("style"); s.id = "cnStyle"; s.textContent = CSS; document.head.appendChild(s); } }
function paint(node, index) { const c = PALETTE[index] || PALETTE[0]; node.style.setProperty("--cn-line", c[1]); node.style.setProperty("--cn-bg", c[2]); node.style.setProperty("--cn-ink", c[3]); }

async function openNotebook(subject) {
  style();
  const data = await chrome.storage.local.get([NOTEBOOK, COLORS, "uca_notes", "uca_events"]);
  const pages = Object.assign({}, data[NOTEBOOK]), colors = Object.assign({}, data[COLORS]), past = root.UCA_EXTRAS.pastNotes(data.uca_notes);
  const names = [...new Set([...(data.uca_events || []).map((e) => e.title), ...Object.keys(pages), ...Object.keys(past), ...(subject ? [subject] : [])])].filter(Boolean).sort((a, b) => a.localeCompare(b, "fr"));
  const colorOf = (n) => (Number.isInteger(colors[subjectKey(n)]) ? colors[subjectKey(n)] : autoColor(n));
  const d = root.UCA_EXTRAS.dialog("uxNotebook", "Mon cahier de cours");
  const head = el("div", "ux-head"), close = el("button", "", "✕ Fermer"); close.type = "button"; head.append(el("h2", "", "Mon cahier de cours"), close);
  const search = el("input"); search.type = "search"; search.id = "uxSearch"; search.placeholder = "Chercher dans les matières et les notes…"; search.setAttribute("aria-label", "Chercher dans le cahier");
  const cols = el("div", "ux-cols"), list = el("div", "ux-list"), page = el("div");
  cols.append(list, page); d.box.append(head, search, cols);
  let current = subject || names.find((n) => pages[n] || past[n]) || names[0] || "", timer = null, reading = false;
  const save = () => { clearTimeout(timer); timer = null; return chrome.storage.local.set({ [NOTEBOOK]: pages }); };
  const put = (name, text) => { if (text.trim()) pages[name] = text; else delete pages[name]; clearTimeout(timer); timer = setTimeout(save, 400); };
  d.onClose = () => { if (timer) save(); };
  close.addEventListener("click", () => d.close());

  const showPage = () => {
    page.innerHTML = "";
    if (!current) { page.textContent = "Aucune matière pour l'instant : synchronise ton emploi du temps."; return; }
    const name = current;
    paint(page, colorOf(name));
    const title = el("div", "cn-title"); title.appendChild(el("strong", "", name));
    PALETTE.forEach((c, i) => {
      const b = el("button", "cn-swatch"); b.type = "button"; b.title = c[0]; b.setAttribute("aria-label", "Couleur " + c[0]); b.setAttribute("aria-pressed", String(colorOf(name) === i));
      b.style.background = c[1];
      b.addEventListener("click", () => { colors[subjectKey(name)] = i; chrome.storage.local.set({ [COLORS]: colors }); showList(); showPage(); });
      title.appendChild(b);
    });
    const tools = el("div", "cn-tools"), pick = el("div", "cn-pick"), msg = el("div", "cn-msg");
    pick.hidden = msg.hidden = true; msg.setAttribute("role", "status");
    const say = (text, kind) => { msg.textContent = text; msg.dataset.kind = kind || ""; msg.hidden = false; };
    const area = el("textarea"); area.id = "uxPage"; area.value = pages[name] || ""; area.setAttribute("aria-label", "Page de la matière " + name);
    area.placeholder = "Écris en Markdown : # Titre, **gras**, - liste, - [ ] à faire, ==surligné==, {vert:texte}…\nColle ou glisse une image ici.";
    const view = el("div", "cn-view"); view.id = "uxView"; view.tabIndex = 0; view.setAttribute("aria-label", "Aperçu de la page " + name);

    const ctx = {
      toggle(line, on) { const l = (pages[name] || "").split(/\r?\n/); l[line] = l[line].replace(/\[[ xX]\]/, on ? "[x]" : "[ ]"); area.value = l.join("\n"); put(name, area.value); },
      image(alt, src) {
        const m = /^img:([a-z0-9]+)$/.exec(src);
        if (!m) return link(src, "🖼 " + (alt || src));   // image d'un autre site : un lien, jamais chargée toute seule
        const fig = el("figure"), img = el("img"), drop = el("button", "", "Retirer l'image"); drop.type = "button"; img.alt = alt || "Image";
        idb("readonly", (s) => s.get(m[1])).then((url) => { if (url) img.src = url; else fig.replaceChildren(el("em", "", "Image absente de cet appareil : " + (alt || m[1]))); });
        drop.addEventListener("click", () => {
          area.value = area.value.split("![" + alt + "](" + src + ")").join(""); put(name, area.value);
          if (!Object.values(pages).some((t) => t.includes("(" + src + ")"))) idb("readwrite", (s) => s.delete(m[1]));
          show();
        });
        fig.append(img, drop); return fig;
      },
    };
    const show = () => {
      area.hidden = reading; view.hidden = !reading;
      write.setAttribute("aria-pressed", String(!reading)); read.setAttribute("aria-pressed", String(reading));
      if (reading) view.replaceChildren(area.value.trim() ? render(area.value, ctx) : el("p", "", "Page vide."));
    };
    const insert = (before, after, sample) => {
      reading = false; show();
      const a = area.selectionStart, b = area.selectionEnd, picked = area.value.slice(a, b) || sample || "";
      area.setRangeText(before + picked + (after || ""), a, b, "end"); area.focus(); put(name, area.value);
    };
    const lineStart = (mark, sample) => insert((area.selectionStart && area.value[area.selectionStart - 1] !== "\n" ? "\n" : "") + mark, "", sample);
    const tool = (label, hint, run) => { const b = el("button", "", label); b.type = "button"; b.title = hint; b.setAttribute("aria-label", hint); b.addEventListener("click", run); tools.appendChild(b); return b; };
    const openPick = (kind) => {
      if (!pick.hidden && pick.dataset.kind === kind) { pick.hidden = true; return; }
      pick.dataset.kind = kind; pick.replaceChildren(); pick.hidden = false;
      const add = (label, cls, run, color) => { const b = el("button", cls, label); b.type = "button"; if (color) b.style.color = color; b.addEventListener("click", () => { pick.hidden = true; run(); }); pick.appendChild(b); };
      if (kind === "emoji") EMOJIS.forEach((e) => add(e, "", () => insert(e)));
      else { Object.keys(TEXT_COLORS).forEach((c) => add(c, "cn-color", () => insert("{" + c + ":", "}", "texte"), TEXT_COLORS[c])); add("surligné", "cn-color", () => insert("==", "==", "texte")); }
    };
    const addImages = async (files) => {
      for (const f of files) {
        try {
          const url = await cleanImage(f), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          await idb("readwrite", (s) => s.put(url, id));
          const label = (f.name || "image").replace(/[\[\]()\n]/g, "").slice(0, 40);
          insert("\n![" + label + "](img:" + id + ")\n");
          say("✅ « " + label + " » vérifiée et ajoutée.");
        } catch (e) { say(String((e && e.message) || e), "error"); }
      }
    };
    const chooser = (accept, run) => { const i = el("input"); i.type = "file"; i.accept = accept; i.hidden = true; i.addEventListener("change", () => { run([...i.files]); i.value = ""; }); tools.appendChild(i); return i; };

    const write = tool("✏️ Écrire", "Écrire la page", () => { reading = false; show(); area.focus(); });
    const read = tool("👁 Lire", "Lire la page mise en forme", () => { reading = true; pick.hidden = true; show(); });
    tools.appendChild(el("span", "cn-gap"));
    tool("T", "Titre", () => lineStart("## ", "Titre"));
    tool("G", "Gras", () => insert("**", "**", "texte"));
    tool("•", "Liste", () => lineStart("- ", "élément"));
    tool("☑", "Case à cocher", () => lineStart("- [ ] ", "à faire"));
    tool("🎨", "Couleur du texte", () => openPick("color"));
    tool("😀", "Emoji", () => openPick("emoji"));
    const images = chooser("image/png,image/jpeg,image/gif,image/webp", addImages); images.id = "cnImage";
    tool("🖼 Image", "Ajouter une image (vérifiée avant d'être gardée)", () => images.click());
    const md = chooser(".md,.markdown,.txt,text/markdown,text/plain", async (files) => {
      const f = files[0]; if (!f) return;
      if (f.size > MAX_MD || !/\.(md|markdown|txt)$/i.test(f.name)) { say("Fichier refusé : un fichier .md ou .txt de 200 Ko au plus.", "error"); return; }
      const text = await f.text();
      if (/\x00/.test(text)) { say("Fichier refusé : ce n'est pas du texte.", "error"); return; }
      area.value = (area.value.trim() ? area.value.replace(/\s+$/, "") + "\n\n" : "") + text; put(name, area.value); reading = true; show();
      say("✅ « " + f.name + " » ajouté à la page.");
    });
    md.id = "cnMd";
    tool("📄 .md", "Importer un fichier Markdown", () => md.click());

    area.addEventListener("input", () => put(name, area.value));
    area.addEventListener("paste", (e) => { const f = [...(e.clipboardData ? e.clipboardData.files : [])]; if (f.length) { e.preventDefault(); addImages(f); } });
    area.addEventListener("dragover", (e) => e.preventDefault());
    area.addEventListener("drop", (e) => { const f = [...(e.dataTransfer ? e.dataTransfer.files : [])]; if (f.length) { e.preventDefault(); addImages(f); } });
    page.append(title, tools, pick, msg, area, view);
    show();
    (past[name] || []).forEach((n) => page.appendChild(el("div", "ux-past", "Séance du " + n.date.split("-").reverse().join("/") + " à " + n.time + "\n" + n.text)));
  };
  const showList = () => {
    list.innerHTML = "";
    const q = fold(search.value.trim());
    const found = names.filter((n) => !q || fold(n + " " + (pages[n] || "") + " " + (past[n] || []).map((p) => p.text).join(" ")).includes(q));
    found.forEach((n) => {
      const b = el("button", "", (pages[n] || past[n] ? "📝 " : "") + n); b.type = "button"; b.setAttribute("aria-pressed", String(n === current));
      paint(b, colorOf(n));
      b.addEventListener("click", () => { if (timer) save(); current = n; reading = !!pages[n]; showList(); showPage(); });
      list.appendChild(b);
    });
    if (!found.length) list.appendChild(el("div", "", "Rien trouvé."));
  };
  search.addEventListener("input", showList);
  showList(); showPage(); search.focus();
}

root.UCA_NOTEBOOK = { checkImage, cleanImage, render, subjectKey, autoColor, PALETTE };
if (root.UCA_EXTRAS) root.UCA_EXTRAS.openNotebook = openNotebook;
})(window);
