"""Traductions du site : fabrique une copie complète de chaque page dans en/, es/ et uk/ à partir des pages françaises.

Les pages françaises restent la source. Les textes traduits vivent dans i18n/en.json, es.json et uk.json : { texte français : traduction }.
Dans les clés, les attributs des balises et les numéros de version sont remplacés par des repères (<a1>, {v1}) : une nouvelle version
ou un lien modifié ne casse pas la traduction. Un texte sans traduction reste en français et --check le signale.

Usage : python -I -X utf8 tools/site_i18n.py             fabrique tout (et l'index de recherche)
        python -I -X utf8 tools/site_i18n.py --check     vérifie que tout est à jour et traduit
        python -I -X utf8 tools/site_i18n.py --manque en liste les textes à traduire
"""
import html
import json
import re
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lang_app  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://kiricoucou.github.io/uca-extension/"
LANGS = {"en": "en_GB", "es": "es_ES", "uk": "uk_UA"}
PAGES = ["index.html", "installer.html", "mise-a-jour.html", "campus.html", "aide.html", "synchro-moodle.html", "confidentialite.html", "don.html", "merci.html", "transport.html", "nouveautes.html"]
# Scripts dont les textes s'affichent : copiés traduits à côté des pages.
SCRIPTS = {"site-nav.js": "site-nav.js", "site-parts.js": "site-parts.js", "site-fx.js": "site-fx.js", "site-demo.js": "site-demo.js", "campus/campus.js": "campus.js", "core/transport-page.js": "transport-page.js"}
SEARCH = [p for p in PAGES if p not in ("transport.html", "merci.html", "nouveautes.html")]
INLINE = {"b", "strong", "i", "em", "a", "code", "kbd", "small", "span", "mark", "br", "abbr", "sub", "sup", "u", "wbr", "time", "s", "var"}
ATTRS = ("alt", "title", "aria-label", "placeholder", "data-part", "data-cap", "data-label", "content", "label", "value")
ASSET = re.compile(r"^(?:(?:app|core|campus|icons|aide-install|designs|onboarding|vendor|telecharger|extension)/|(?:manifest|version|news-dates|stats)\.json|(?:app\.webmanifest|site\.css|site-theme\.css|simuler\.html|choose\.html|settings\.html|raccourcis\.html|lieux-map\.html|bureau\.html))")
PIECE = re.compile(r"<!--[\s\S]*?-->|<(script|style|svg)\b[^>]*>[\s\S]*?</\1>|<[^>]+>|[^<]+")
VERSION = re.compile(r"\d+\.\d+\.\d+|\b\d+(?:,\d+)?\s?[KM]o\b")
WORD = re.compile(r"[A-Za-zÀ-ÿœŒ]{2}")
TOKEN = re.compile(r"//[^\n]*|/\*[\s\S]*?\*/|'(?:[^'\\\n]|\\.)*'|\"(?:[^\"\\\n]|\\.)*\"|`(?:[^`\\]|\\.)*`|(?<=[(,=:\[!&|?{};\n])\s*/(?![/*])(?:[^/\\\n\[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+/[gimsuy]*")
SAME = re.compile(r"^(?:https?:|mailto:|[#./]|--)\S*$|^[\w./:#?=&%-]+$")


def tag_name(t):
    m = re.match(r"</?\s*([\w-]+)", t)
    return m[1].lower() if m else ""


def pack(text):
    """Texte source -> (clé stable, repères à remettre)."""
    slots, n = {}, 0

    def tag(m):
        nonlocal n
        t = m[0]
        if t.startswith("</") or re.fullmatch(r"<[\w-]+\s*/?>", t) or not re.fullmatch(r"<[\w-]+\s[^>]*>", t):
            return t
        n += 1; k = f"<{tag_name(t)}{n}>"; slots[k] = t
        return k
    key = re.sub(r"<[^>]+>", tag, text)
    n = 0

    def ver(m):
        nonlocal n
        n += 1; k = "{v%d}" % n; slots[k] = m[0]
        return k
    return re.sub(r"\s+", " ", VERSION.sub(ver, key)).strip(), slots


def unpack(text, slots):
    for k, v in slots.items():
        text = text.replace(k, v)
    return text


DATED = re.compile(r"(\d{1,2})(?:er)? (janv\.|févr\.|mars|avr\.|mai|juin|juil\.|août|sept\.|oct\.|nov\.|déc\.) (\d{4})(?: à (\d{1,2}:\d{2}))?")
MONTHS = {"en": "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec", "es": "ene. feb. mar. abr. may. jun. jul. ago. sept. oct. nov. dic.", "uk": "січ. лют. бер. квіт. трав. черв. лип. серп. вер. жовт. лист. груд."}
FR_MONTHS = "janv. févr. mars avr. mai juin juil. août sept. oct. nov. déc.".split()
KINDS = {"en": {"App": "App", "Extension": "Extension", "Site": "Site", "Bureau": "Desktop"}, "es": {"App": "App", "Extension": "Extensión", "Site": "Sitio", "Bureau": "Escritorio"}, "uk": {"App": "Застосунок", "Extension": "Розширення", "Site": "Сайт", "Bureau": "Комп'ютер"}}


def dated(key, lang):
    """Ligne « version, date, étiquettes » du journal : traduite sans table. None si elle contient autre chose."""
    rest = re.sub(r"<[^>]+>|\{v\d+\}", " ", DATED.sub("", key)).split()
    if any(w not in KINDS[lang] and w not in ("v", "·") for w in rest):
        return None
    out = DATED.sub(lambda m: f"{m[1]} {MONTHS[lang].split()[FR_MONTHS.index(m[2])]} {m[3]}" + ({"en": " at ", "es": " a las ", "uk": " о "}[lang] + m[4] if m[4] else ""), key)
    return re.sub(r">(App|Extension|Site|Bureau)<", lambda m: ">" + KINDS[lang][m[1]] + "<", out)


class Translator:
    def __init__(self, lang, table):
        self.lang, self.table, self.missing, self.used = lang, table, {}, set()
        self.names = lang_app.app_names(lang) if lang != "fr" else []

    def get(self, text, where, quote=None):
        key, slots = pack(text)
        self.used.add(key)
        got = self.table.get(key)
        if got is None and DATED.search(key):
            got = dated(key, self.lang)
        if got == "=":   # texte laissé en français exprès (nom propre, fenêtre du pilote, commande)
            return text if text[:1] != "<" else re.sub(r"<[^>]+>", lambda m: attrs(m[0], self, where), text)
        if got is None:
            self.missing.setdefault(key, where)
            return text
        got = lang_app.ui_names(key, got, self.lang, self.names)   # boutons et rubriques cités : leur nom dans l'application traduite
        if quote:   # texte d'un script : la traduction ne doit pas fermer la chaîne
            got = re.sub(r"(?<!\\)" + re.escape(quote), lambda m: "\\" + m[0], got)
        for k, v in list(slots.items()):   # une balise peut elle-même porter un texte (bulle, description d'image)
            if k[0] == "<":
                slots[k] = attrs(v, self, where)
        return unpack(got, slots)


def wanted(t):
    bare = re.sub(r'<a [^>]*data-lang=[^>]*>[^<]*</a>|<code[^>]*>[^<]*</code>|<kbd[^>]*>[^<]*</kbd>|<[^>]+>|&#?\w+;', " ", t)
    if bare.strip() in SKIP:
        return False
    return bool(WORD.search(bare))


def attrs(tag, tr, where):
    """Attributs lisibles d'une balise, et chemins relatifs."""
    name = tag_name(tag)

    def one(m):
        k, q, v = m[1], m[2], m[3]
        if k in ("href", "src", "poster", "srcset", "data-full"):
            return m[0] if tr.lang == "fr" else f' {k}={q}{path(v, tr.lang)}{q}'
        if k not in ATTRS or (k == "content" and not re.search(r'(?:name|property)="(?:description|og:title|og:description|og:site_name|twitter:title|twitter:description)"', tag)) or (k == "value" and name != "input"):
            return m[0]
        return f' {k}={q}{tr.get(v, where)}{q}' if re.search(r"[A-Za-zÀ-ÿ]{3}", v) and not v.startswith("http") else m[0]
    return re.sub(r'\s([\w-]+)=(["\'])(.*?)\2', one, tag, flags=re.S)


def path(v, lang):
    if re.match(r"^(?:[a-z]+:|#|//|\$|'|$)", v) or "${" in v:
        return v
    if v in ("en/", "es/", "uk/"):
        return "../" + v
    bare = re.split(r"[?#]", v)[0]
    if bare in PAGES or bare == "":
        return v
    if bare in SCRIPTS:
        return SCRIPTS[bare] + v[len(bare):]
    m = re.fullmatch(r"(?:aide-install/img|telecharger/shots|extension/tuto)/([\w-]+\.webp)", bare)
    if m and (ROOT / lang / "img" / m[1]).exists():   # capture refaite dans la langue (tools/gen_captures_*.py)
        return "img/" + m[1]
    return "../" + v


# Tailles de fichier : « 4,2 Mo » -> « 4.2 MB », « 4,2 MB », « 4,2 МБ ».
SIZE = re.compile(r"(\d+)(?:,(\d+))?(\s|&nbsp;)?([KM])o\b")


def sizes(html_, lang):
    return SIZE.sub(lambda m: m[1] + ({"en": "."}.get(lang, ",") + m[2] if m[2] else "") + (m[3] or " ") + (m[4] + "B" if lang != "uk" else {"K": "КБ", "M": "МБ"}[m[4]]), html_)


def script(js, tr, where):
    def one(m):
        t = m[0]
        if t[0] not in "'\"`":
            return t
        q, body = t[0], t[1:-1]
        if ASSET.match(body) and tr.lang != "fr" and where != "site-nav.js":   # site-nav.js part déjà de la racine du site (root)
            return q + "../" + body + q
        if body == "fr-FR" and tr.lang != "fr":
            return q + {"en": "en-GB", "es": "es-ES", "uk": "uk-UA"}[tr.lang] + q
        if not js_text(body):
            return t
        if q == "`":   # gabarit : les ${…} sont des repères
            code = []
            body2 = re.sub(r"\$\{(?:[^{}`]|\{[^{}]*\}|`[^`]*`)*\}", lambda x: (code.append(x[0]), "{c%d}" % len(code))[1], body)
            out = tr.get(body2, where, q)
            for i, c in enumerate(code):
                out = out.replace("{c%d}" % (i + 1), c)
        else:
            out = tr.get(body, where, q)
        a, b = re.match(r"\s*", body)[0], re.search(r"\s*$", body)[0]
        if out != body:
            out = a + out.strip() + b
        return q + out + q
    out = TOKEN.sub(one, js)
    if tr.lang != "fr":   # liens écrits dans un morceau de HTML : les fichiers communs restent à la racine du site
        out = re.sub(r'((?:href|src)=\\?["\'])(?=(?:extension|app|core|campus|icons|aide-install|designs|vendor)/)', r"\1../", out)
    return out


SKIP = {"Enter", "Escape", "Tab", "Windows", "Linux", "macOS", "Mac", "Android", "Chrome", "Edge", "Firefox", "Brave", "Opera", "Vivaldi", "Chromium", "Google Maps", "Waze", "Downloads", "header button", "use strict", "noopener noreferrer", "AbortError", "English", "Español", "Українська"}


# Petits morceaux de phrase, reconnus à leurs espaces (« dans » + « min »).
BITS = {" avec ", "lignes ", "ligne ", " le ", "dans ", " · direction ", " sur ", "du "}


def js_text(s):
    if s in BITS:
        return True
    if s.strip() in SKIP or re.match(r"main a\[|(?:badge|btn) [a-z-]+$|<[a-z]+[^>]*>$|</div><div[^>]*>$", s.strip()) and not re.search(r'(?:aria-label|title|placeholder|alt)="[^"]{3,}"', s):
        return False
    if SAME.match(s) and not re.fullmatch(r"[A-ZÉÀÇ][a-zà-ÿ]{2,}|[a-z]*[à-ÿ][a-zà-ÿ]*", s):
        return False
    if re.search(r"[{};]\s*[\w.#-]+\s*[:{]|:\s*[\w#(-]+;|^\s*[.#@][\w-]+[\s{.,:>]|^@|\bvar\(--|^\[|^[\w-]+\[|querySelector|^(?:M|m)[\d ]", s) and not re.search(r"[à-ÿ]", s):
        return False
    bare = re.sub(r"<[^>]*>?|&#?\w+;|\{c\d+\}|\$\{[^}]*\}", " ", s)
    lab = re.search(r'(?:aria-label|title|placeholder|alt)="[^"]{3,}"', s)
    if not lab and not re.search(r"[A-Za-zÀ-ÿ]{2,}", bare):
        return False
    return bool(lab or re.search(r"[à-ÿœ’«»…]|[A-Za-z]{2,} [a-zA-Z]|^[^A-Za-zÀ-ÿ]*[A-ZÉÀ][a-zà-ÿ]{2,}[^A-Za-zÀ-ÿ]*$", bare))


def trim(run):
    """Enlève du bord les balises qui n'entourent rien ou qui entourent tout : le texte à traduire reste court."""
    a, b = 0, len(run)
    while a < b:
        if not run[a].startswith("<"):
            if run[a].strip():
                break
            a += 1; continue
        if run[a].startswith("</") or tag_name(run[a]) in ("br", "wbr"):
            a += 1; continue
        depth, close = 0, None
        for i in range(a, b):
            if tag_name(run[i]) == tag_name(run[a]):
                depth += -1 if run[i].startswith("</") else 1
                if depth == 0:
                    close = i; break
        if close is None or not "".join(run[close + 1:b]).strip():
            a += 1; b = close if close is not None else b
            continue
        break
    while b > a and (not run[b - 1].strip() or (run[b - 1].startswith("<") and (tag_name(run[b - 1]) in ("br", "wbr") or not run[b - 1].startswith("</")))):
        b -= 1
    return a, b


def page(src, tr, where):
    out, run = [], []

    def flush():
        if not run:
            return
        a, b = trim(run)
        text = "".join(run[a:b])
        head, tail = "".join(attrs(x, tr, where) if x.startswith("<") else x for x in run[:a]), "".join(attrs(x, tr, where) if x.startswith("<") else x for x in run[b:])
        if wanted(text) and not no[0]:
            l, r = re.match(r"\s*", text)[0], re.search(r"\s*$", text)[0]
            before = tr.get(text.strip(), where)
            body = l + (before if before != text.strip() else "".join(attrs(x, tr, where) if x.startswith("<") else x for x in run[a:b]).strip()) + r
        else:
            body = "".join(attrs(x, tr, where) if x.startswith("<") else x for x in run[a:b])
        out.append(head + body + tail); run.clear()
    no = [False]
    for m in PIECE.finditer(src):
        t = m[0]
        if m[1]:
            if m[1] == "svg":
                flush(); out.append(t); continue
            flush()
            if m[1] == "script":
                o, body, c = re.match(r"(<script[^>]*>)([\s\S]*)(</script>)", t).groups()
                body = ld(body, tr, where) if "ld+json" in o else script(body, tr, where)
                t = attrs(o, tr, where) + body + c
            out.append(t)
        elif t.startswith("<!--"):
            flush(); out.append(t)
        elif t.startswith("<"):
            if tag_name(t) in INLINE:
                run.append(t)
            else:
                flush()
                if tag_name(t) == "pre":
                    no[0] = not t.startswith("</")
                out.append(attrs(t, tr, where))
        else:
            run.append(t)
    flush()
    return "".join(out)


def ld(body, tr, where):
    try:
        data = json.loads(body)
    except ValueError:
        return body

    def walk(x, k=None):
        if isinstance(x, dict):
            return {a: walk(b, a) for a, b in x.items()}
        if isinstance(x, list):
            return [walk(a, k) for a in x]
        if k == "inLanguage":
            return tr.lang
        return tr.get(x, where) if isinstance(x, str) and k in ("name", "text", "description", "headline") and wanted(x) and " " in x else x
    return "\n" + json.dumps(walk(data), ensure_ascii=False, indent=1) + "\n"


def alternates(name):
    p = "" if name == "index.html" else name
    rows = [f'<link rel="alternate" hreflang="fr" href="{SITE}{p}">'] + [f'<link rel="alternate" hreflang="{l}" href="{SITE}{l}/{p}">' for l in LANGS] + [f'<link rel="alternate" hreflang="x-default" href="{SITE}{p}">']
    return "\n".join(rows) + "\n"


def slug(t):
    t = unicodedata.normalize("NFD", html.unescape(re.sub(r"<[^>]+>", "", t))).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:48].strip("-")


def with_ids(src):
    """Chaque question et chaque titre a une adresse : la recherche y mène directement."""
    seen = set(re.findall(r'\sid="([^"]+)"', src))

    def new(t):
        k = base = "q-" + slug(t); i = 2
        while k in seen:
            k = f"{base}-{i}"; i += 1
        seen.add(k)
        return k
    src = re.sub(r'<details((?:(?!\sid=)[^>])*)>(\s*<summary[^>]*>)([\s\S]*?)(</summary>)', lambda m: f'<details{m[1]} id="{new(m[3])}">{m[2]}{m[3]}{m[4]}', src)
    return re.sub(r'<(h[23])((?:(?!\sid=)[^>])*)>([\s\S]*?)</\1>', lambda m: f'<{m[1]}{m[2]} id="{new(m[3])}">{m[3]}</{m[1]}>', src)


def index_of(pages):
    """Index de recherche : [page, ancre, titre, début du texte]."""
    rows = []
    for name, src in pages.items():
        if name not in SEARCH:
            continue
        body = re.sub(r"<!--[\s\S]*?-->|<(script|style|svg|pre)\b[^>]*>[\s\S]*?</\1>", "", src.split("<main", 1)[-1])
        hits = list(re.finditer(r'<(details)\b[^>]*?\sid="([^"]+)"[^>]*>\s*<summary[^>]*>([\s\S]*?)</summary>([\s\S]*?)</details>|<(h[23])\b[^>]*?\sid="([^"]+)"[^>]*>([\s\S]*?)</\5>', body))
        for i, m in enumerate(hits):
            anchor, title = (m[2], m[3]) if m[1] else (m[6], m[7])
            text = m[4] if m[1] else body[m.end():hits[i + 1].start() if i + 1 < len(hits) else m.end() + 900]
            clean = lambda x: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>?", " ", x))).strip()
            if len(clean(title)) > 2:
                rows.append([name, anchor, clean(title), clean(text)[:260]])
    return "/* Fabriqué par tools/site_i18n.py : index de la recherche (touche /). Ne pas modifier à la main. */\nwindow.UCA_INDEX = [\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n];\n"


def read(p):
    return (ROOT / p).read_text(encoding="utf-8").replace("\r\n", "\n")


def build(lang, table):
    tr, files, pages = Translator(lang, table), {}, {}
    for name in PAGES:
        src = read(name)
        out = page(src, tr, name)
        out = re.sub(r'<html[^>]*\blang="fr"', lambda m: m[0].replace('lang="fr"', f'lang="{lang}"'), out, count=1)
        out = re.sub(r'(<link rel="canonical" href="|<meta property="og:url" content=")' + re.escape(SITE), lambda m: m[1] + SITE + lang + "/", out)
        out = re.sub(r'(property="og:locale" content=")[^"]*', lambda m: m[1] + LANGS[lang], out)
        out = re.sub(r'(<[^>]*\sid="demo")', r'\1 data-prefix="../"', out)
        out = out.replace("<head>", "<head>\n<!-- Page fabriquée par tools/site_i18n.py à partir de ../" + name + " : modifier la page française et i18n/" + lang + ".json. -->", 1)
        name_l = {"en": "English", "es": "Español", "uk": "Українська"}[lang]
        out = out.replace(f'<a href="../{lang}/" hreflang="{lang}" lang="{lang}" data-lang="{lang}">{name_l}</a>', '<a href="../" hreflang="fr" lang="fr" data-lang="fr">Français</a>')
        if (ROOT / lang / "img" / "og-image.png").exists():
            out = out.replace(SITE + "app/icons/og-image.png", SITE + lang + "/img/og-image.png")
        out = sizes(out, lang)
        pages[name] = files[f"{lang}/{name}"] = out
    for src, dst in SCRIPTS.items():
        out = script(read(src), tr, src)
        if lang == "uk" and dst == "transport-page.js":   # le pluriel ukrainien ne se fait pas avec un « s »
            a = 'const plural = (n, word) => n + " " + word + (n > 1 ? "s" : "");'
            assert a in out
            out = out.replace(a, 'const plural = (n, word) => n + " " + (n % 10 === 1 && n % 100 !== 11 ? word : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? "зупинки" : "зупинок");')
        files[f"{lang}/{dst}"] = f"/* Fabriqué par tools/site_i18n.py à partir de {src}. Ne pas modifier à la main. */\n" + out
    files[f"{lang}/site-index.js"] = index_of(pages)
    # Textes de la démo interactive (demo-lang.js) : une colonne par langue dans i18n/demo.json.
    demo, i = json.loads(read("i18n/demo.json")), list(LANGS).index(lang)
    files[f"{lang}/demo.json"] = json.dumps({k: v[i] for k, v in demo.items()}, ensure_ascii=False, separators=(",", ":")) + "\n"
    return files, tr


def french():
    files = {}
    for name in PAGES:
        s = read(name)
        if name != "transport.html":
            if name != "nouveautes.html":   # le journal et le bloc des dernières versions appartiennent à tests/gen_news.py
                a, z = (s.find("<!--news:start-->"), s.find("<!--news:end-->")) if name == "index.html" else (-1, -1)
                s = with_ids(s[:a]) + s[a:z] + with_ids(s[z:]) if a > 0 else with_ids(s)
            s = re.sub(r'<link rel="alternate" hreflang="[^"]*"[^>]*>\n?', "", s)
            s = re.sub(r'(<link rel="canonical"[^>]*>\n?)', lambda m: m[1].rstrip("\n") + "\n" + alternates(name), s, count=1)
        files[name] = s
    files["site-index.js"] = index_of(files)
    rows = []   # plan du site : chaque page et ses traductions
    for name in PAGES:
        if name in ("transport.html", "merci.html"):
            continue
        p = "" if name == "index.html" else name
        alt = "".join(f'<xhtml:link rel="alternate" hreflang="{h}" href="{SITE}{d}{p}"/>' for h, d in [("fr", "")] + [(x, x + "/") for x in LANGS] + [("x-default", "")])
        rows += [f"  <url><loc>{SITE}{d}{p}</loc>{alt}</url>" for d in ["", *(x + "/" for x in LANGS)]]
    files["sitemap.xml"] = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' + "\n".join(rows) + "\n</urlset>\n"
    return files


def main():
    check, manque = "--check" in sys.argv, "--manque" in sys.argv
    bad = 0

    def put(files):
        nonlocal bad
        for p, want in files.items():
            f = ROOT / p
            have = f.read_text(encoding="utf-8").replace("\r\n", "\n") if f.exists() else None
            if have == want:
                continue
            if check:
                bad += 1; print("ERR à refaire :", p)
            elif not manque:
                f.parent.mkdir(exist_ok=True)
                nl = "\r\n" if f.exists() and b"\r\n" in f.read_bytes() else "\n"
                f.write_bytes(want.replace("\n", nl).encode("utf-8"))
    put(french())
    for lang in LANGS:
        f = ROOT / "i18n" / f"{lang}.json"
        table = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
        files, tr = build(lang, table)
        put(files)
        if manque and lang in sys.argv:
            print(json.dumps(tr.missing, ensure_ascii=False, indent=0)); return
        if tr.missing:
            bad += 1
        if not manque:
            print(f"{'ERR' if tr.missing else 'OK '} {lang} : {len(files)} fichiers, {len(tr.used)} textes, {len(tr.missing)} à traduire" + "".join(f"\n      {w} : {k[:110]}" for k, w in list(tr.missing.items())[:5]))
    sys.exit(1 if check and bad else 0)


if __name__ == "__main__":
    main()
