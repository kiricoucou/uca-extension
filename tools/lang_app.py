"""Traductions des applications (extension, APK, application native, app web).

Fabrique core/lang.js (moteur, tiré de demo-lang.js, et choix de la langue) et core/lang-en.js, -es.js, -uk.js (dictionnaires)
à partir de i18n/demo.json et i18n/app.json. Les noms de matières de la démo n'y vont pas : dans l'application, l'intitulé
d'un cours, un nom ou une note personnelle viennent d'Odin ou de l'étudiant et ne se traduisent pas.

Usage : python -I -X utf8 tools/lang_app.py           fabrique les fichiers
        python -I -X utf8 tools/lang_app.py --check   vérifie qu'ils sont à jour
"""
import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LANGS = ["en", "es", "uk"]
# Modèles trop larges pour un texte quelconque (« 3 sur 5 » : le nombre doit être écrit).
LOOSE = {"¤ jour¤", "¤ sur ¤", "dans ¤"}
KOTLIN = ROOT / "app/webview-app/app/src/main/assets"
# Données inventées de la démo : jamais traduites dans l'application.
DATA = ("Anglais professionnel", "Réaliser un développement")
DATA_WORDS = {"Labo Unix", "Projet objet", "Projet shell (sur #)", "Projet objet (sur #)", "Tutorat & Méthodologie", "TOEIC blanc", "Amphi", "Labo", "Communication", "R# DS# : #", "Contrôle #", "Livrable #",
              "Conférence cybersécurité", "Conférence cybersécurité (intervenant extérieur)", "intervenant extérieur", "Rendre le compte-rendu SAE#", "Réviser le DS# de Mathématiques R#", "Pousser le projet objet sur le dépôt", "Préparer l'oral d'anglais (TOEIC)"}


PIECE = re.compile(r"<(script|style|svg)\b[\s\S]*?</\1>|<!--[\s\S]*?-->|<[^>]*>|[^<]+")
STRING = re.compile(r"//[^\n]*|/\*[\s\S]*?\*/|'(?:[^'\\\n]|\\.)*'|\"(?:[^\"\\\n]|\\.)*\"|`(?:[^`\\]|\\.)*`")
ATTR = re.compile(r'\b(?:title|aria-label|placeholder|alt)="([^"]*)"')
clean = lambda s: re.sub(r"\s+", " ", html.unescape(s)).replace("’", "'").strip()


# Écrits en français dans les fichiers que l'étudiant voit vraiment (installateurs, pilote, nom de l'extension dans le navigateur).
KEEP_NAMES = {"Suivant", "Installer", "Valider", "Ouvrir le dossier", "Annuler", "Terminé", "Emploi du temps UCA", "Extension", "Version", "Licence Ouverte", "Mon planning", "Installation", "Questions", "Sommaire", "Étapes"}


KEPT = re.compile(r"Emploi du temps UCA|Mode Test Démo|Copier le chemin|Ouvrir le dossier|Autre dossier…|Examen dans \d|· Examen dans|Données de l['’]ordinateur du|Site en maintenance\.[^»”]*")


def ui_names(fr, text, l, names):
    """Noms de boutons et de rubriques cités en français dans une traduction : remplacés par ceux de l'application traduite."""
    kept = []   # noms des fenêtres restées en français (installateur, pilote) et exemples de textes d'Odin
    text = KEPT.sub(lambda m: kept.append(m[0]) or f"\x02{len(kept) - 1}\x03", text)
    for name, value in names:
        if name not in text or name not in fr:
            continue
        # « Nom » (traduction) : la parenthèse disparaît, sauf si le texte français en a déjà une à cet endroit.
        own = re.search(re.escape(name) + r"(?:</?\w+>|[\s\u00a0\u202f]|&nbsp;|[»”])*\(", fr)
        gloss = "" if own else r"(?: \((?!http)[^()<>]{2,60}\))?"
        text = re.sub(r"(?<![\w'’])" + re.escape(name) + r"((?:</?\w+>|[»”])*)" + gloss + r"(?![\w'’]| written)", lambda m: value + m[1], text)
    text = re.sub(r"(?i)(?<!\w)([^\W\d][\w'’ ]{3,60}?)((?:</?\w+>|[»”])*) \(\1\)", r"\1\2", text)
    text = re.sub(r"\x02(\d+)\x03", lambda m: kept[int(m[1])], text)
    return re.sub(r"\b([УВув]) (<b>)?Налаштування\b", r"\1 \2налаштуваннях", text) if l == "uk" else text


def name_list(d, i):
    """Noms utilisables par ui_names, du plus long au plus court."""
    out = [(k, v[i]) for k, v in d.items() if k not in KEEP_NAMES and k != v[i] and 4 < len(k) < 60 and k[0].isupper() and not re.search(r"[#¤{}]", k + v[i]) and not k.endswith((".", "…", "!"))]
    return sorted(out, key=lambda x: -len(x[0]))


def app_names(l):
    """Pour tools/site_i18n.py : les pages d'aide citent les boutons dans la langue du lecteur, comme l'application traduite."""
    d = {k: v for f in ("demo", "app") for k, v in json.loads((ROOT / f"i18n/{f}.json").read_text(encoding="utf-8")).items()}
    d = {k: v for k, v in d.items() if k not in DATA_WORDS}
    out = name_list(d, LANGS.index(l))
    return sorted(out + [(html.escape(a, quote=False), html.escape(b, quote=False)) for a, b in out if "&" in a], key=lambda x: -len(x[0]))


def site_pairs(l):
    """Pages communes au site et aux applications (Transports, confidentialité) : textes déjà traduits pour le site."""
    out = {}

    def add(a, b):
        a, b = clean(a), clean(b)
        if a and a != b and re.search(r"[A-Za-zÀ-ÿ]{2}", a) and "${" not in a:
            out[a] = b
    for page in ("transport.html", "confidentialite.html"):
        fr, tr = ((ROOT / p).read_text(encoding="utf-8") for p in (page, f"{l}/{page}"))
        a, b = ([m[0] for m in PIECE.finditer(x[x.index("<main"):x.index("</main>")])] for x in (fr, tr))
        if len(a) != len(b):
            continue
        for x, y in zip(a, b):
            if not x.startswith("<"): add(x, y)
            for u, v in zip(ATTR.findall(x), ATTR.findall(y)): add(u, v)
    a, b = ([m[0] for m in STRING.finditer((ROOT / p).read_text(encoding="utf-8")) if m[0][0] in "'\"`"] for p in ("core/transport-page.js", f"{l}/transport-page.js"))
    if len(a) == len(b):
        for x, y in zip(a, b):
            if "<" not in x: add(x[1:-1].replace("\\'", "'"), y[1:-1].replace("\\'", "'"))
    return out


def dictionary():
    demo = json.loads((ROOT / "i18n/demo.json").read_text(encoding="utf-8"))
    keys = list(demo)
    a, b = keys.index(DATA[0]), keys.index(DATA[1])
    drop = set(keys[a:b + 1]) | DATA_WORDS
    out = {k: v for k, v in demo.items() if k not in drop}
    out.update(json.loads((ROOT / "i18n/app.json").read_text(encoding="utf-8")))
    site = [site_pairs(l) for l in LANGS]
    names = [name_list(out, i) for i in range(3)]
    for k in site[0]:
        if k not in out and all(k in s for s in site):
            out[k] = [ui_names(k, s[k], l, names[i]) for i, (l, s) in enumerate(zip(LANGS, site))]
    for k in [k for k in out if k in LOOSE]:
        del out[k]
    return out


RUNTIME = r'''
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
'''


def engine():
    src = (ROOT / "demo-lang.js").read_text(encoding="utf-8")
    body = src[src.index('"use strict";') + len('"use strict";'):src.rindex("window.UcaLang = ")]
    head = ("/* Langue de l'application : français, anglais, espagnol ou ukrainien. Les textes sont écrits en français dans le code ; ce fichier les\n"
            "   traduit à l'affichage avec le dictionnaire de la langue (core/lang-xx.js, chargé seulement s'il sert).\n"
            "   Fichier fabriqué par tools/lang_app.py à partir de demo-lang.js, i18n/demo.json et i18n/app.json : ne pas le modifier ici. */\n")
    return head + "(function () {\n\"use strict\";" + body.rstrip() + "\n" + RUNTIME.rstrip() + "\n})();\n"


def android_strings(d, i):
    """Noms des widgets et canaux, lus par Android lui-même : res/values-xx/strings.xml (langue du téléphone)."""
    src = (KOTLIN.parent / "res/values/strings.xml").read_text(encoding="utf-8")
    low = {k.lower(): v for k, v in d.items()}

    def one(m):
        fr = html.unescape(m[2]).replace("\\'", "'")
        v = low.get(clean(fr).lower())
        return m[1] + html.escape(v[i], quote=False).replace("'", "\\'") + m[3] if v and "#" not in v[i] else m[0]
    return re.sub(r"(<(?:string|item)[^>]*>)([^<]*)(</)", one, src)


def files():
    d = dictionary()
    out = {ROOT / "core/lang.js": engine()}
    for i, l in enumerate(LANGS):
        body = json.dumps({k: v[i] for k, v in d.items()}, ensure_ascii=False, indent=0, separators=(",", ":"))
        out[ROOT / f"core/lang-{l}.js"] = f'UCA_LANG.add("{l}", {body});\n'
        if KOTLIN.exists():
            out[KOTLIN / f"lang/{l}.json"] = body + "\n"
            out[KOTLIN.parent / f"res/values-{l}/strings.xml"] = android_strings(d, i)
    return out


def main():
    check, late = "--check" in sys.argv, []
    for p, text in files().items():
        now = p.read_text(encoding="utf-8") if p.exists() else ""
        if now == text:
            continue
        late.append(p.relative_to(ROOT).as_posix())
        if not check:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text, encoding="utf-8", newline="\n")
    print(("à refaire : " if check else "fabriqué : ") + (", ".join(late) or "rien") + f" ({len(dictionary())} textes)")
    sys.exit(1 if check and late else 0)


if __name__ == "__main__":
    main()
