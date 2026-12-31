/* Langue de l'application : français, anglais, espagnol ou ukrainien. Les textes sont écrits en français dans le code ; ce fichier les
   traduit à l'affichage avec le dictionnaire de la langue (core/lang-xx.js, chargé seulement s'il sert).
   Fichier fabriqué par tools/lang_app.py à partir de demo-lang.js, i18n/demo.json et i18n/app.json : ne pas le modifier ici. */
(function () {
"use strict";
const DAYS = { lundi: 0, mardi: 1, mercredi: 2, jeudi: 3, vendredi: 4, samedi: 5, dimanche: 6, lun: 0, mar: 1, mer: 2, jeu: 3, ven: 4, sam: 5, dim: 6 };
const MONTHS = { janvier: 0, "février": 1, mars: 2, avril: 3, mai: 4, juin: 5, juillet: 6, "août": 7, septembre: 8, octobre: 9, novembre: 10, "décembre": 11, janv: 0, "févr": 1, avr: 3, juil: 6, sept: 8, oct: 9, nov: 10, "déc": 11 };
const W = (s) => s.split(" ");
const CAL = {
  en: { d: W("Monday Tuesday Wednesday Thursday Friday Saturday Sunday"), ds: W("Mon Tue Wed Thu Fri Sat Sun"), m: W("January February March April May June July August September October November December"), ms: W("Jan Feb Mar Apr May Jun Jul Aug Sept Oct Nov Dec") },
  es: { d: W("lunes martes miércoles jueves viernes sábado domingo"), ds: W("lun mar mié jue vie sáb dom"), m: W("enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre"), ms: W("ene feb mar abr may jun jul ago sept oct nov dic") },
  uk: { d: W("понеділок вівторок середа четвер п'ятниця субота неділя"), ds: W("пн вт ср чт пт сб нд"), m: W("січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня"), ms: W("січ лют бер квіт трав черв лип серп вер жовт лист груд"), n: W("січень лютий березень квітень травень червень липень серпень вересень жовтень листопад грудень") },
};
const TITLES = { en: ["Mr", "Ms", "Ms"], es: ["Sr.", "Sra.", "Sra."], uk: ["п.", "п.", "п."] };
const DOW = "lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|lun|mar|mer|jeu|ven|sam|dim", MON = "janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|janv|févr|avr|juil|sept|oct|nov|déc";
const DATE = new RegExp(`(?<![\\p{L}\\d])(?:(${DOW})\\.?(?:,)? +)?(?:(\\d{1,2})(?:er)? +)?(${MON})(?![\\p{L}])\\.?(?: +(\\d{4}))?|(?<![\\p{L}\\d])(${DOW})\\.? +(\\d{1,2})(?![\\d:hj])|(?<![\\p{L}\\d])(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?![\\p{L}])`, "giu");
const NUM = /\d+(?:[.,]\d+)?/g;
const ATTRS = ["title", "aria-label", "placeholder", "alt", "data-tip", "data-tooltip", "aria-roledescription", "aria-valuetext"];
const PAGES = /\/(?:index|installer|mise-a-jour|campus|aide|synchro-moodle|confidentialite|don|merci|transport|nouveautes)\.html$/;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1), low = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const upper = (s) => /^\p{Lu}/u.test(s);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const plain = (s) => s.replace(/[\s\u00a0\u202f]+/g, " ").replace(/’/g, "'").trim();

// strict (application réelle) : dans un texte inconnu, seules les expressions d'au moins trois mots sont traduites ; un intitulé, un nom ou une
// note personnelle restent tels quels.
function make(lang, dict, strict) {
  const cal = CAL[lang], exact = new Map(), rules = [], cache = new Map();
  let longest = 1;
  for (const [k, v] of Object.entries(dict)) {
    const key = plain(k);
    if (key.includes("¤")) {
      const lit = key.split("¤").sort((a, b) => b.length - a.length)[0].trim();
      // Un morceau capté ne traverse jamais une autre phrase entière : bornes au début et à la fin du texte.
      rules.push({ lit, n: key.replace(/¤/g, "").length, re: new RegExp("^" + esc(key).replace(/#/g, "(\\d+(?:[.,]\\d+)?)").replace(/¤/g, "(.*?)") + "$", "u"), v, key });
    } else { exact.set(key, v); longest = Math.max(longest, key.split(" ").length); }
  }
  rules.sort((a, b) => b.n - a.n);
  // « {un|plusieurs} » (ukrainien : « {1|2-4|5 et plus} ») : la forme suit le nombre écrit juste avant.
  const plural = (s) => s.replace(/(\d+(?:[.,]\d+)?)([^\d{}]*)\{([^{}]*)\}/g, (m, n, mid, forms) => {
    const f = forms.split("|"), x = Number(n.replace(",", ".")), a = x % 10, b = x % 100;
    const i = !Number.isInteger(x) ? 1 : lang !== "uk" ? (x === 1 ? 0 : 1) : a === 1 && b !== 11 ? 0 : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 1 : 2;
    return n + mid + (f[i] ?? f[f.length - 1]);
  }).replace(/\{([^{}|]*)\|(?:[^{}|]*\|)?([^{}|]*)\}/g, "$2");
  const nums = (v, list) => { let i = 0; return v.replace(/#(\d)?/g, (m, k) => { const x = k ? list[k - 1] : list[i++]; return x === undefined ? m : x; }); };

  function find(s) {   // texte entier connu, aux nombres et à la majuscule près
    const list = s.match(NUM) || [], key = s.replace(NUM, "#");
    let v = exact.get(s); if (v !== undefined) return v;
    v = exact.get(key); if (v !== undefined) return nums(v, list);
    v = exact.get(low(key)); if (v !== undefined) return cap(nums(v, list));
    v = exact.get(cap(key)); if (v !== undefined) return low(nums(v, list));
    if (key.length > 3 && key === key.toUpperCase()) { v = exact.get(cap(key.toLowerCase())); if (v !== undefined) return nums(v, list).toUpperCase(); }
    return undefined;
  }
  function date(m, d1, n1, mo, y, d2, n2, d3) {
    const key = (x) => x.toLowerCase(), C = upper(m) || lang === "en" ? cap : (x) => x;
    const day = d1 || d2 || d3, num = n1 || n2;
    const dn = day ? (day.length > 3 ? cal.d : cal.ds)[DAYS[key(day)]] : "";
    if (!mo) return C(num ? `${dn} ${num}` : dn);
    const short = !/^(?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)$/i.test(mo) || (day && day.length <= 3), i = MONTHS[key(mo)];
    const mn = short ? cal.ms[i] : !num && cal.n ? cal.n[i] : cal.m[i];
    if (lang === "es" && !short) return C([dn, num, num ? "de " + mn : mn, y ? "de " + y : ""].filter(Boolean).join(" "));
    return C([dn && lang === "uk" ? dn + "," : dn, num, mn, y].filter(Boolean).join(" "));
  }
  function times(s) {
    s = s.replace(/(^|[\s(])à (\d{1,2})h(\d\d)(?!\d)/g, (m, a, h, mi) => a + { en: "at ", es: "a las ", uk: "о " }[lang] + h + ":" + mi)
      .replace(/(?<!\d)(\d{1,2})h(\d\d)(?!\d)/g, "$1:$2").replace(/(?<!\d)(\d{1,2})h(?![\p{L}\d])/gu, "$1:00")
      .replace(/(?<!\p{L})(M|Mme|Mrs)\.? (?=\p{Lu})/gu, (m, t) => strict ? m : TITLES[lang][t === "M" ? 0 : 1] + " ");
    if (lang === "uk") s = s.replace(/(\d) h(?= \d|$|[^\p{L}])/gu, "$1 год").replace(/(\d) min(?!\p{L})/gu, "$1 хв");
    return s;
  }
  function phrases(s) {   // suite de mots : la plus longue expression connue à chaque position
    const t = s.split(/( )/), out = []; let known = 0, words = 0;
    for (let i = 0; i < t.length; i++) {
      if (t[i] === " " || !/[\p{L}]/u.test(t[i])) { out.push(t[i]); continue; }
      words++;
      let hit = null, end = i;
      for (let n = Math.min(longest, (t.length - i + 1) >> 1); n > (strict ? 2 : 0) && hit === null; n--) {
        const part = t.slice(i, i + 2 * n - 1).join(""), m = part.match(/^([("«“]*)(.*?)([)"»”.,;:!?…]*)$/u);
        const v = m && m[2] && find(m[2]);
        if (v !== undefined && v !== null && v !== "") { hit = m[1] + v + m[3]; end = i + 2 * n - 2; }
      }
      if (hit !== null) { const n = (end - i) / 2; known += n + 1; words += n; }
      out.push(hit === null ? t[i] : hit); i = end;
    }
    return strict && known < words * 0.6 ? s : out.join("");   // une phrase à moitié traduite se lit moins bien que l'original
  }
  function rule(s, depth) {   // modèles à morceaux variables, du plus précis au plus large
    for (const r of rules) {
      if (r.lit && !r.lit.includes("#") && !s.includes(r.lit)) continue;
      const g = s.match(r.re); if (!g) continue;
      let i = 0;
      const kinds = r.key.match(/[#¤]/g), parts = [], list = [];
      kinds.forEach((k, j) => (k === "#" ? list : parts).push(g[j + 1]));
      return nums(r.v, list).replace(/¤(\d)?/g, (x, k) => { const p = parts[k ? k - 1 : i++]; return p === undefined ? "" : /^\s*$/.test(p) ? p : p.match(/^\s*/)[0] + core(p.trim(), depth + 1) + p.match(/\s*$/)[0]; });
    }
    return undefined;
  }
  function core(s, depth) {
    if (!s || !/\p{L}/u.test(s)) return s;
    let v = find(s); if (v !== undefined) return v;
    if (depth > 7) return s;
    if (/^(?:lun|mar|mer|jeu|ven|sam|dim)\.?$/i.test(s)) return (upper(s) || lang === "en" ? cap : (x) => x)(cal.ds[DAYS[s.slice(0, 3).toLowerCase()]]);
    let m = s.match(/^([^\p{L}\p{N}(«“"#]+)(.+)$/u); if (m) return m[1] + core(m[2], depth + 1);
    m = s.match(/^(.+?)(\s*[:.…!?›↗✓☰*]+|\s*\(\?\))$/u);
    if (m) { v = find(m[1]); if (v !== undefined) return v + m[2].replace(/^ (?=[:!?])/, ""); }
    v = rule(s, depth); if (v !== undefined) return v;
    if (m && (v = rule(m[1], depth)) !== undefined) return v + m[2].replace(/^ (?=[:!?])/, "");
    const kept = [];
    const s2 = s.replace(DATE, (...a) => { if (!/\p{L}/u.test(a[0])) return a[0]; kept.push(date(...a.slice(0, 8))); return String.fromCharCode(0xE000 + kept.length - 1); });
    const back = (x) => x.replace(/[\uE000-\uE8FF]/g, (c) => kept[c.charCodeAt(0) - 0xE000] ?? c);
    if (kept.length && !/\p{L}/u.test(s2)) return back(times(s2));
    for (const sep of [/(\s*:\s+|\s+[·—→–|⇄]\s+|\n)/u, /(\s*\(|\)\s*|\[|\]\s*|«\s*|\s*»|\s+[/+]\s+|;\s+|,\s+|\.\s+(?=\p{Lu}))/u]) {   // du découpage le plus large au plus fin
      const cut = s2.split(sep);
      if (cut.length > 1) return back(cut.map((p, i) => i % 2 ? p.replace(/^ :/, ":") : core(p, depth + 1)).join(""));
    }
    return back(phrases(times(s2)));
  }
  return function tr(text) {
    if (!text || !/\p{L}/u.test(text)) return text;
    let out = cache.get(text);
    if (out === undefined) {
      const a = text.match(/^\s*/)[0], b = text.match(/\s*$/)[0];
      out = a + plural(times(core(plain(text), 0))) + b;
      if (cache.size > 6000) cache.clear();
      cache.set(text, out);
    }
    return out;
  };
}

// Adresse de la page traduite pour une page française du site, sinon "" ; page = la page traduite qui contient la démo (…/en/).
function localized(href, page) {
  let u; try { u = new URL(href); } catch (e) { return ""; }
  const base = new URL("./", page), root = base.pathname.replace(/[a-z]{2}\/$/, ""), file = u.pathname.slice(root.length);
  return u.origin === base.origin && root !== base.pathname && u.pathname.startsWith(root) && PAGES.test("/" + file) && !file.includes("/") ? base.origin + base.pathname + file + u.search + u.hash : "";
}

// Page du site ouverte depuis l'application : la version dans la langue choisie.
function siteIn(href, lang) {
  const m = /^(https:\/\/kiricoucou\.github\.io\/uca-extension\/)(?!(?:en|es|uk)\/)([^/?#]*)([?#].*)?$/.exec(href);
  return m && (!m[2] || PAGES.test("/" + m[2])) ? m[1] + lang + "/" + m[2] + (m[3] || "") : "";
}

function apply(win, dict, lang, strict) {
  const doc = win.document;
  if (doc.__ucaLang) return doc.__ucaLang;
  const tr = make(lang, dict, strict), texts = new WeakMap(), props = new WeakMap();
  const text = (n) => {
    const p = n.parentNode, v = n.nodeValue;
    if (!p || /^(?:SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/.test(p.nodeName) || texts.get(n) === v || (p.closest && p.closest("[contenteditable=true],[data-notr]"))) return;
    const out = tr(v); texts.set(n, out);
    if (out !== v) n.nodeValue = out;
  };
  const attr = (e, a) => {
    const v = e.getAttribute(a); if (!v) return;
    let seen = props.get(e); if (!seen) props.set(e, seen = {});
    if (seen[a] === v) return;
    const out = tr(v); seen[a] = out;
    if (out !== v) e.setAttribute(a, out);
  };
  const walk = (n) => {
    if (n.nodeType === 3) return text(n);
    if (n.nodeType !== 1 && n.nodeType !== 9 && n.nodeType !== 11) return;
    if (n.nodeType === 1) {
      for (const a of ATTRS) if (n.hasAttribute(a)) attr(n, a);
      if (n.nodeName === "INPUT" && /^(?:button|submit|reset)$/.test(n.type)) attr(n, "value");
      if (n.nodeName === "A" && n.href) link(n);
    }
    for (let c = n.firstChild; c; c = c.nextSibling) walk(c);
  };
  const link = (a) => { const t = strict ? siteIn(a.href, lang) : localized(a.href, win.parent.location.href); if (t && t !== a.href) a.href = t; };   // les pages du site s'ouvrent dans la même langue
  for (const k of ["alert", "confirm", "prompt"]) { const f = win[k].bind(win); win[k] = (s, ...r) => f(tr(String(s ?? "")), ...r); }
  const C = win.CanvasRenderingContext2D && win.CanvasRenderingContext2D.prototype;
  if (C) for (const k of ["fillText", "strokeText", "measureText"]) { const f = C[k]; C[k] = function (s, ...r) { return f.call(this, tr(String(s)), ...r); }; }
  doc.documentElement.lang = lang;
  walk(doc);
  new win.MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "childList") m.addedNodes.forEach(walk);
      else if (m.type === "characterData") text(m.target);
      else attr(m.target, m.attributeName);
    }
  }).observe(doc, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  return doc.__ucaLang = { tr };
}

/* Langue choisie (réglage « Langue ») : "auto" = celle de l'appareil si elle est connue, sinon français. Le choix est recopié
   dans localStorage pour être lu avant le premier affichage. Les pages pilotées par un test automatique restent en français. */
const KEY = "uca_lang", LANGS = ["fr", "en", "es", "uk"], DICT = {};
const scope = typeof window !== "undefined" ? window : self;
function device() {
  if (navigator.webdriver) return "fr";
  try { const l = localStorage.getItem("uca-site-lang"); if (LANGS.includes(l)) return l; } catch (e) { /* pas de localStorage (service worker) */ }
  for (const l of navigator.languages || [navigator.language || ""]) { const c = String(l).slice(0, 2).toLowerCase(); if (LANGS.includes(c)) return c; }
  return "fr";
}
const resolve = (v) => (LANGS.includes(v) ? v : device());
const LANG = { langs: LANGS, lang: "fr", choice: "auto", tr: (s) => s, resolve, make: (l) => make(l, DICT[l], true),
  add(l, dict) { DICT[l] = dict; if (l === this.lang) this.tr = make(l, dict, true); } };
scope.UCA_LANG = LANG;

if (typeof document === "undefined") {   // service worker : dictionnaire lu seulement quand une notification part
  let ready = null, last = "";
  LANG.ready = async function () {
    const d = await chrome.storage.local.get("uca_settings"), l = resolve((d.uca_settings || {}).language);
    if (l === last) return ready;
    last = l; LANG.lang = l;
    ready = l === "fr" ? Promise.resolve(LANG.tr = (s) => s) : fetch(chrome.runtime.getURL("core/lang-" + l + ".js")).then((r) => r.text())
      .then((t) => LANG.add(l, JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)))).catch(() => { LANG.tr = (s) => s; last = ""; });
    return ready;
  };
  return;
}

const here = document.currentScript.src;
if (scope.top !== scope && /[?&]demo=1(?:&|$)/.test(location.search)) return;   // démo du site : traduite par la page qui la contient
if (/^https?:$/.test(location.protocol) && /\/transport\.html$/.test(location.pathname) && !scope.AndroidUCA) return;   // page du site : elle a sa version par langue
try { LANG.choice = localStorage.getItem(KEY) || "auto"; } catch (e) { /* stockage refusé : langue de l'appareil */ }
const native = scope.AndroidUCA && typeof scope.AndroidUCA.language === "function" ? String(scope.AndroidUCA.language() || "") : "";
if (native) LANG.choice = native;
LANG.lang = resolve(LANG.choice);
if (scope.AndroidUCA && typeof scope.AndroidUCA.shownLanguage === "function") scope.AndroidUCA.shownLanguage(LANG.lang);
LANG.set = function (v) {   // enregistre le choix, puis recharge la page dans la langue
  v = LANGS.includes(v) ? v : "auto";
  try { localStorage.setItem(KEY, v); } catch (e) { /* le réglage enregistré suffira */ }
  return v;
};
// Choix de la langue : un bouton par langue, avec son drapeau (dessiné : Windows n'affiche pas les drapeaux en émoji).
const FLAGS = {
  auto: '<g fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="8" r="6.8"/><path d="M5.2 8h13.6M12 1.2c-4 4-4 9.6 0 13.6M12 1.2c4 4 4 9.6 0 13.6"/></g>',
  fr: '<path fill="#fff" d="M0 0h24v16H0z"/><path fill="#0b3fa8" d="M0 0h8v16H0z"/><path fill="#e1000f" d="M16 0h8v16h-8z"/>',
  en: '<path fill="#012169" d="M0 0h24v16H0z"/><path stroke="#fff" stroke-width="3.2" d="M0 0l24 16M24 0L0 16"/><path stroke="#c8102e" stroke-width="1.4" d="M0 0l24 16M24 0L0 16"/><path stroke="#fff" stroke-width="5.2" d="M12 0v16M0 8h24"/><path stroke="#c8102e" stroke-width="3" d="M12 0v16M0 8h24"/>',
  es: '<path fill="#aa151b" d="M0 0h24v16H0z"/><path fill="#f1bf00" d="M0 4h24v8H0z"/>',
  uk: '<path fill="#0057b7" d="M0 0h24v8H0z"/><path fill="#ffd700" d="M0 8h24v8H0z"/>'
};
const NAMES = [["auto", "Automatique"], ["fr", "Français"], ["en", "English"], ["es", "Español"], ["uk", "Українська"]];
const PICK_CSS = ".uca-langs{display:flex;flex-wrap:wrap;gap:8px}" +
  ".uca-langs button{display:inline-flex;align-items:center;gap:9px;min-height:44px;padding:8px 14px;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:var(--text);font:inherit;font-size:14px;cursor:pointer}" +
  ".uca-langs button:hover{border-color:currentColor}" +
  ".uca-langs button[aria-pressed=true]{border-color:var(--focus,var(--accent2));box-shadow:inset 0 0 0 1px var(--focus,var(--accent2));font-weight:600}" +
  ".uca-langs button:focus-visible{outline:2px solid var(--focus,var(--accent2));outline-offset:2px}" +
  ".uca-langs svg{width:27px;height:18px;flex:none;border-radius:3px}.uca-langs svg.fl{box-shadow:0 0 0 1px rgba(128,128,128,.45)}";
LANG.picker = function (value, onPick) {
  if (!document.getElementById("ucaLangCss")) { const st = document.createElement("style"); st.id = "ucaLangCss"; st.textContent = PICK_CSS; document.head.appendChild(st); }
  const box = document.createElement("div"); box.className = "uca-langs"; box.setAttribute("role", "group"); box.setAttribute("aria-label", "Langue");
  NAMES.forEach(([v, name]) => {
    const b = document.createElement("button"); b.type = "button"; b.dataset.lang = v; b.setAttribute("aria-pressed", String(v === value));
    if (v !== "auto") b.lang = v;
    b.innerHTML = '<svg viewBox="0 0 24 16" aria-hidden="true"' + (v === "auto" ? "" : ' class="fl"') + ">" + FLAGS[v] + "</svg><span></span>";
    b.lastChild.textContent = name;
    b.addEventListener("click", () => {
      box.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      onPick(v);
    });
    box.appendChild(b);
  });
  return box;
};
// Le réglage enregistré fait foi : s'il diffère de la copie, la page se recharge une fois.
if (!native && typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
  const follow = (s) => {
    const v = s && s.language; if (!v || v === LANG.choice) return;
    const before = LANG.lang; LANG.choice = LANG.set(v);
    if (resolve(v) !== before) location.reload();
  };
  chrome.storage.local.get("uca_settings", (d) => follow(d && d.uca_settings));
  if (chrome.storage.onChanged) chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.uca_settings) follow(c.uca_settings.newValue); });
}
if (LANG.lang === "fr") return;
LANG.add = function (l, dict) { DICT[l] = dict; if (l === LANG.lang) LANG.tr = apply(scope, dict, l, true).tr; };
document.write('<script src="' + here.replace(/lang\.js(?:\?.*)?$/, "lang-" + LANG.lang + ".js") + '"><\/script>');
})();
