// © 2026 kiricoucou — tous droits réservés. Copie, réutilisation et entraînement d'IA interdits sans accord écrit : voir NOTICE.md.
/* Barre de boutons de l'agenda, configurable pour TOUS les designs (même identifiants de boutons partout).
   Deux styles, chacun avec ses propres emplacements :
   - « deux lignes » : la barre habituelle ; on peut masquer, déplacer, renommer, changer le logo, ajouter des boutons ;
   - « menu burger » : la deuxième ligne disparaît, un bouton ☰ en haut à droite ouvre la liste de tout ce qui n'est pas gardé dans la
     barre (Notes, Paramètres et Notifications par défaut), avec une recherche et une description par bouton.
   Réglage enregistré dans chrome.storage.local.uca_toolbar (jamais envoyé nulle part). Les boutons d'origine restent dans la page :
   le menu les déclenche, rien de leur logique n'est dupliqué. Dans les pages sans barre (réglages), seul l'éditeur est utilisé.
   Aucun innerHTML sur du texte saisi : nœuds DOM et textContent uniquement. */
(function (root) {
"use strict";

const KEY = "uca_toolbar";
const DRAFT = "uca_toolbar_draft";   // changements pas encore enregistrés
const SHORTCUTS_KEY = "uca_shortcuts";
const MOBILE = "(max-width: 820px)";   // en dessous, le menu du téléphone existant prend le relais

/* Actions connues. sel = élément à placer ou masquer, btn = ce qu'on clique ; url = simple lien (jamais lié à la barre). */
const ACTIONS = [
  { id: "today", sel: "#todayBtn", btn: "#todayBtn", label: "Aujourd'hui", icon: "📅", desc: "Revenir à la date du jour dans l'agenda", fixed: true },
  { id: "absences", sel: "#absencesWrap", btn: "#absencesBtn", label: "Absences", icon: "📊", desc: "Voir mes absences : déclarées, justifiées, non justifiées" },
  { id: "links", sel: "#linksWrap", btn: "#linksBtn", label: "Liens", icon: "🔗", desc: "Pages publiées : accueil, aide, installation, mise à jour" },
  { id: "notes", sel: "#notesWrap", btn: "#notesBtn", label: "Notes", icon: "🎓", desc: "Relevé de notes, moyennes par UE, simulateur d'objectif" },
  { id: "tasks", sel: "#tasksWrap", btn: "#tasksBtn", label: "Devoirs", icon: "📝", desc: "Devoirs et examens à venir, avec le lien de chaque devoir" },
  { id: "search", run: () => window.UCA_SEARCH && window.UCA_SEARCH.open(), label: "Rechercher partout", icon: "🔍", desc: "Cours, salle, enseignant ou date (Ctrl+K)" },
  { id: "notebook", run: () => window.UCA_EXTRAS && window.UCA_EXTRAS.openNotebook(), label: "Mon cahier de cours", icon: "📓", desc: "Une page de notes par matière, avec recherche" },
  { id: "moodle", sel: "header > a[href*='moodle.uca.fr']:not(.tb-custom)", btn: "header > a[href*='moodle.uca.fr']:not(.tb-custom)", label: "Moodle", icon: "📚", desc: "Ouvrir Moodle dans un nouvel onglet", url: "https://moodle.uca.fr/", ext: true },
  { id: "mail", sel: "header > a[href*='zimbra']:not(.tb-custom), header > a[href*='mail.uca']:not(.tb-custom)", btn: "header > a[href*='zimbra']:not(.tb-custom), header > a[href*='mail.uca']:not(.tb-custom)", label: "Mail", icon: "✉️", desc: "Messagerie UCA (Zimbra)", url: "https://mail.uca.fr/zimbra/", ext: true },
  { id: "filters", sel: "#filterWrap", btn: "#filterBtn", label: "Filtres", icon: "🔎", desc: "Filtrer les cours par type, matière, enseignant ou salle" },
  { id: "export", sel: "#exportWrap", btn: "#exportBtn", label: "Exporter", icon: "📤", desc: "Exporter vers un agenda (.ics), copier un lien, QR code, image" },
  { id: "help", sel: "header > #helpBtn, header > a.hdr-link.icon[href*='aide']:not(.tb-custom)", btn: "header > #helpBtn, header > a.hdr-link.icon[href*='aide']:not(.tb-custom)", label: "Aide rapide", icon: "❓", desc: "Guide d'aide et questions fréquentes", url: "aide.html" },
  { id: "settings", sel: "#settingsBtn", btn: "#settingsBtn", label: "Paramètres", icon: "⚙️", desc: "Réglages de l'agenda, notifications, apparence" },
  { id: "design", sel: "#designBtn", btn: "#designBtn", label: "Changer de design", icon: "🎨", desc: "Choisir un autre design de l'agenda" },
  { id: "account", sel: "#sessionSwitcherWrap", btn: "#sessionSwitcherBtn", label: "Changer de compte", icon: "👥", desc: "Passer au compte d'un ami ou à un autre compte" },
  { id: "bell", sel: "#bellWrap", btn: "#bellBtn", label: "Notifications", icon: "🔔", desc: "Ce qui a changé à chaque synchronisation" },
  { id: "import", sel: "#appImportBtn", btn: "#appImportBtn", label: "Importer mes données", icon: "📥", desc: "Importer un lien, un QR ou un fichier de sauvegarde" },
  { id: "sync", sel: "#syncBtn", btn: "#syncBtn", label: "Synchroniser", icon: "🔄", desc: "Synchroniser avec Odin", fixed: true },
  { id: "install-app", url: "app/install.html", label: "Installer l'application", icon: "📱", desc: "Guide d'installation de l'application" },
  { id: "update", url: "mise-a-jour.html", label: "Mettre à jour l'application", icon: "⬆️", desc: "Page de mise à jour : un clic, ou les pilotes Windows, macOS et Linux" },
  { id: "auto-installer", url: "extension/#installateurs", label: "Installateur automatique", icon: "🤖", desc: "Installateurs automatiques Windows, macOS et Linux" },
  { id: "home", url: "index.html", label: "Accueil du site", icon: "🏠", desc: "Page d'accueil de My UCA" },
  { id: "news", url: "nouveautes.html", label: "Nouveautés", icon: "✨", desc: "Ce qui a changé dans chaque version" },
  { id: "privacy", url: "confidentialite.html", label: "Confidentialité", icon: "🔒", desc: "Protection des données" },
  { id: "status", url: "statut.html", label: "État du service", icon: "🩺", desc: "Version installée et état des services" },
];
const SITE_ROOT = "https://kiricoucou.github.io/uca-extension/";
const BURGER_KEEP = ["notes", "settings", "bell"];

/* Modèles prêts à l'emploi. rows : emplacements du style « deux lignes » ; burger : du style « menu burger ». */
const PRESETS = [
  { id: "classic", label: "Classique : deux lignes comme d'habitude", cfg: { burger: false } },
  { id: "burger-mini", label: "Burger minimal : Notes, Paramètres, Notifications dans la barre", cfg: { burger: true, burger_places: {} } },
  { id: "burger-full", label: "Burger complet : tout dans le menu sauf Notes", cfg: { burger: true, burger_places: { settings: "menu", bell: "menu" } } },
  { id: "burger-pro", label: "Burger pro : Notes, Devoirs, Filtres, Synchroniser dans la barre", cfg: { burger: true, burger_places: { tasks: "bar", filters: "bar", sync: "bar", settings: "menu", bell: "menu" } } },
  { id: "burger-sync", label: "Burger pratique : Notes, Synchroniser, Notifications dans la barre", cfg: { burger: true, burger_places: { sync: "bar", settings: "menu" } } },
  { id: "rows-light", label: "Deux lignes allégées : sans Liens, Moodle, Mail, Exporter", cfg: { burger: false, rows_places: { links: "off", moodle: "off", mail: "off", export: "off" } } },
  { id: "rows-student", label: "Deux lignes étudiant : Notes, Devoirs, Moodle, Mail, Filtres", cfg: { burger: false, rows_places: { links: "off", absences: "off", export: "off", design: "off", help: "off", import: "off" } } },
  { id: "rows-minimal", label: "Deux lignes minimales : Notes, Paramètres, Synchroniser", cfg: { burger: false, rows_places: { absences: "off", links: "off", tasks: "off", moodle: "off", mail: "off", filters: "off", export: "off", help: "off", design: "off", account: "off", import: "off" } } },
  { id: "rows-links", label: "Deux lignes + liens utiles dans la barre", cfg: { burger: false, rows_places: { "install-app": "bar", update: "bar", "auto-installer": "bar" } } },
  { id: "burger-search", label: "Burger recherche : barre épurée, tout est cherchable", cfg: { burger: true, burger_places: { notes: "menu", settings: "menu", bell: "menu" } } },
];

function movedOrder(cfg, id, target, before) {
  const ids = allActions(cfg).map((a) => a.id).filter((x) => x !== id);
  ids.splice(ids.indexOf(target) + (before ? 0 : 1), 0, id);
  return ids;
}
function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
function cleanText(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n); }
function safeUrl(u) {
  const s = String(u || "").trim();
  if (!s || s.length > 500) return "";
  try { const x = new URL(s, SITE_ROOT); return x.protocol === "https:" || x.protocol === "http:" ? x.href : ""; } catch (e) { return ""; }
}

/* Contrôles internes d'un lien ajouté par l'utilisateur (hors ligne, rien n'est envoyé) : refuse ce qui ressemble à une arnaque,
   avertit pour ce qui est douteux. Renvoie { level: "ok" | "warn" | "block", reasons: [texte…] }. */
const LC_SHORTENERS = /^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|is\.gd|cutt\.ly|rb\.gy|ow\.ly|shorturl\.at|buff\.ly|tiny\.cc|lnkd\.in|s\.id|v\.gd|t\.ly|rebrand\.ly|bl\.ink|qr\.net|urlz\.fr|zpr\.io)$/;
const LC_BAD_TLD = /\.(zip|mov|tk|ml|ga|cf|gq|top|xyz|click|work|loan|icu|rest|cyou|cfd|sbs|buzz|monster|quest|support|country|stream|download|racing|win|bid|men|date|review|party|science|trade|accountant|webcam)$/;
const LC_TWO_LEVEL = /\.(co|com|org|net|gov|gouv|ac|edu|asso)\.[a-z]{2}$/;
const LC_TRUSTED = ["uca.fr", "univ-cotedazur.fr", "github.com", "github.io", "wikipedia.org", "google.com", "youtube.com", "microsoft.com", "office.com", "notion.so", "discord.com", "gouv.fr", "service-public.fr", "crous-nice.fr", "lemonde.fr"];
const LC_BRANDS = { uca: ["uca.fr", "univ-cotedazur.fr"], cotedazur: ["univ-cotedazur.fr"], paypal: ["paypal.com", "paypal.fr"], google: ["google.com", "google.fr", "googleapis.com"], microsoft: ["microsoft.com", "office.com", "live.com"], apple: ["apple.com"], icloud: ["apple.com", "icloud.com"],
  amazon: ["amazon.com", "amazon.fr"], netflix: ["netflix.com"], instagram: ["instagram.com"], facebook: ["facebook.com"], whatsapp: ["whatsapp.com"], discord: ["discord.com", "discord.gg"], steam: ["steampowered.com", "steamcommunity.com"],
  ameli: ["ameli.fr"], impots: ["impots.gouv.fr"], caf: ["caf.fr"], crous: ["crous-nice.fr", "etudiant.gouv.fr", "lescrous.fr"], lydia: ["lydia-app.com"], revolut: ["revolut.com"], binance: ["binance.com"], coinbase: ["coinbase.com"],
  boursorama: ["boursorama.com"], bnp: ["bnpparibas.com", "bnpparibas.net"], creditagricole: ["credit-agricole.fr"], societegenerale: ["societegenerale.fr"], laposte: ["laposte.fr"], colissimo: ["colissimo.fr"], chronopost: ["chronopost.fr"] };
const LC_WORDS = /(login|log-in|signin|sign-in|verify|verif|secure|security|account|compte|update|confirm|wallet|airdrop|claim|giveaway|gift|prize|bonus|free|gratuit|crypto|invest|password|motdepasse|bank|paiement|payment|urgent|suspend|unlock)/;
function registrable(host) { const l = host.split("."); return LC_TWO_LEVEL.test(host) ? l.slice(-3).join(".") : l.slice(-2).join("."); }
function linkCheck(u) {
  const reasons = [], warn = [];
  let x;
  try { x = new URL(String(u || "").trim()); } catch (e) { return { level: "block", reasons: ["Ce lien n'est pas une adresse valide."] }; }
  const raw = String(u || "").trim(), host = x.hostname.toLowerCase().replace(/\.$/, "");
  if (x.protocol !== "https:") reasons.push(x.protocol === "http:" ? "Le lien n'est pas chiffré (http) : utilise une adresse en https://." : "Seuls les liens https:// sont acceptés.");
  if (x.username || x.password) reasons.push("L'adresse contient un identifiant avant « @ » : c'est un procédé classique pour cacher le vrai site.");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\[.*\]$/.test(host) || /^(0x[0-9a-f]+|\d{8,10})$/i.test(host)) reasons.push("L'adresse est une suite de chiffres (adresse IP) et non un nom de site.");
  if (host === "localhost" || /\.(local|internal|lan)$/.test(host)) reasons.push("Adresse locale : elle ne marcherait que chez toi.");
  if (host.split(".").some((l) => l.startsWith("xn--")) || /[^\x00-\x7f]/.test(x.hostname) || /[^\x00-\x7f]/.test(raw.split("/")[2] || "")) reasons.push("Le nom du site contient des caractères déguisés (lettres d'un autre alphabet) : technique de faux site.");
  if (LC_SHORTENERS.test(host)) reasons.push("Lien raccourci : impossible de savoir où il mène. Colle l'adresse complète du site.");
  if (!host.includes(".")) reasons.push("Nom de site incomplet.");
  const dom = registrable(host), trusted = LC_TRUSTED.some((d) => dom === d || host === d || host.endsWith("." + d));
  if (!trusted) {
    if (LC_BAD_TLD.test(host)) warn.push("Cette fin d'adresse (« ." + host.split(".").pop() + " ») est très utilisée pour des sites frauduleux.");
    // Imite une marque connue : le nom de la marque (ou une version avec des chiffres à la place des lettres) dans un site qui n'est pas le sien.
    const flat = host.replace(/[^a-z0-9]/g, "").replace(/0/g, "o").replace(/1/g, "l").replace(/3/g, "e").replace(/5/g, "s").replace(/4/g, "a").replace(/rn/g, "m").replace(/vv/g, "w");
    Object.keys(LC_BRANDS).forEach((b) => { if (flat.includes(b) && !LC_BRANDS[b].some((d) => dom === d || host.endsWith("." + d))) reasons.push("Le nom « " + b + " » apparaît dans l'adresse, mais ce n'est pas le site officiel (" + LC_BRANDS[b][0] + ").");});
    if (LC_WORDS.test(host)) warn.push("L'adresse contient un mot souvent utilisé par les arnaques (connexion, vérification, gain, cadeau…).");
    if (host.split(".").length > 4) warn.push("Trop de sous-domaines : l'adresse est faite pour ressembler à un autre site.");
    if ((host.match(/-/g) || []).length >= 3) warn.push("Beaucoup de tirets dans le nom du site.");
    if (/(^|[?&])(url|redirect|redir|next|goto|return|continue|link|dest|target)=https?(:|%3a)/i.test(x.search)) warn.push("Le lien renvoie vers un autre site caché dans ses paramètres.");
    if (/%(00|0a|0d|20)/i.test(x.pathname) || /\.(exe|msi|apk|bat|cmd|scr|jar|vbs|ps1|dmg|pkg)$/i.test(x.pathname)) warn.push("Le lien télécharge un fichier exécutable.");
  }
  if (x.port && x.port !== "443") warn.push("Le lien utilise un port inhabituel (" + x.port + ").");
  if (LC_WORDS.test(x.pathname.toLowerCase()) && /(password|motdepasse|login|signin|verify|wallet|airdrop|claim)/.test(x.pathname.toLowerCase()) && !trusted) warn.push("Le chemin de la page parle de mot de passe / connexion / gain.");
  if (/[‪-‮⁦-⁩​-‏]/.test(raw)) reasons.push("Le lien contient des caractères invisibles.");
  return { level: reasons.length ? "block" : warn.length ? "warn" : "ok", reasons: reasons.concat(warn) };
}

/* État par défaut et nettoyage d'un réglage lu du stockage (données venues d'une sauvegarde ou d'un lien : on ne garde que la bonne forme). */
function sanitize(cfg) {
  const c = cfg && typeof cfg === "object" ? cfg : {};
  const places = (o, allowed) => { const out = {}; if (o && typeof o === "object") Object.keys(o).slice(0, 80).forEach((k) => { if (/^[a-z0-9-]{1,40}$/.test(k) && allowed.includes(o[k])) out[k] = o[k]; }); return out; };
  const items = {};
  if (c.items && typeof c.items === "object") Object.keys(c.items).slice(0, 80).forEach((k) => {
    if (!/^[a-z0-9-]{1,40}$/.test(k)) return;
    const it = c.items[k] || {};
    const label = cleanText(it.label, 40), icon = cleanText(it.icon, 6);
    if (label || icon) items[k] = { label, icon };
  });
  const custom = (Array.isArray(c.custom) ? c.custom : []).slice(0, 30).map((x, i) => ({
    id: /^c-[a-z0-9]{1,12}$/.test(String(x && x.id)) ? x.id : "c-" + Date.now().toString(36) + i,
    label: cleanText(x && x.label, 40), icon: cleanText(x && x.icon, 6) || "⭐", desc: cleanText(x && x.desc, 160), url: safeUrl(x && x.url),
  })).filter((x) => x.label && x.url && linkCheck(x.url).level !== "block");
  const order = (Array.isArray(c.order) ? c.order : []).filter((k) => typeof k === "string" && /^[a-z0-9-]{1,40}$/.test(k)).slice(0, 80);
  const seps = [...new Set((Array.isArray(c.seps) ? c.seps : []).filter((k) => typeof k === "string" && /^[a-z0-9-]{1,40}$/.test(k)))].slice(0, 20);
  return {
    burger: !!c.burger,
    icons: c.icons !== false,   // afficher les icônes (« stickers ») des boutons
    iconStyle: c.iconStyle === "emoji" ? "emoji" : "design",   // dessins SVG du design, ou emojis
    rows_places: places(c.rows_places, ["bar", "off"]),
    burger_places: places(c.burger_places, ["bar", "menu", "off"]),
    items, custom, order, seps,
    firstRow: Math.max(0, Math.min(12, parseInt(c.firstRow, 10) || 2)),
  };
}

function allActions(cfg) {
  const base = ACTIONS.map((a) => ({ ...a }));
  (cfg.custom || []).forEach((c) => base.push({ id: c.id, url: c.url, label: c.label, icon: c.icon, desc: c.desc || c.url, custom: true }));
  base.forEach((a) => { const o = (cfg.items || {})[a.id]; if (o && o.label) a.label = o.label; if (o && o.icon) a.icon = o.icon; });
  const pos = new Map(); (cfg.order || []).forEach((k, i) => pos.set(k, i));
  return base.map((a, i) => ({ a, k: pos.has(a.id) ? pos.get(a.id) : 1000 + i })).sort((x, y) => x.k - y.k).map((x) => x.a);
}
function placeOf(cfg, a) {
  const burger = !!cfg.burger, table = burger ? cfg.burger_places : cfg.rows_places;
  if (table && table[a.id]) return table[a.id];
  if (burger) return BURGER_KEEP.includes(a.id) || a.fixed && a.id === "today" ? "bar" : "menu";
  return (a.url || a.run) && !a.sel ? "off" : "bar";   // lien ou action sans bouton d'origine : seulement si on le demande
}

/* ================================ Application dans l'agenda ================================ */
const CSS = `
.tb-gone{display:none!important;}
.tb-off{position:fixed!important;top:64px;right:16px;width:1px!important;height:1px!important;overflow:visible!important;margin:0!important;padding:0!important;z-index:2147482000;visibility:hidden!important;}
.tb-off .open{visibility:visible!important;}
.tb-burger{margin-left:auto;display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 12px;border-radius:10px;border:1px solid var(--border,#ccc);background:var(--surface,#fff);color:var(--text,#111);font:inherit;font-weight:700;cursor:pointer;}
.tb-burger:focus-visible,.tb-burger:hover{outline:2px solid var(--accent,#0b57d0);outline-offset:1px;}
.tb-menu{position:fixed;right:12px;width:min(430px,94vw);max-height:min(76vh,640px);display:none;flex-direction:column;background:var(--surface,#fff);color:var(--text,#111);border:1px solid var(--border,#ccc);border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.28);z-index:2147482500;overflow:hidden;font:14px/1.4 system-ui,sans-serif;}
.tb-menu.open{display:flex;}
.tb-menu .tb-q{margin:12px 12px 8px;height:40px;border-radius:10px;border:1px solid var(--border,#ccc);background:var(--bg,#fff);color:inherit;font:inherit;padding:0 12px;}
.tb-menu ul{list-style:none;margin:0;padding:0 6px 6px;overflow-y:auto;overflow-x:hidden;}
.tb-menu li button>span{min-width:0;white-space:normal;overflow-wrap:anywhere;}
/* Lignes du menu : les designs stylent TOUS les <button> (hauteur fixe, contenu centré, pilule) ; on repart de zéro. */
#tbMenu li button{all:unset;box-sizing:border-box!important;display:grid!important;grid-template-columns:26px minmax(0,1fr);column-gap:10px;align-items:center!important;justify-content:stretch!important;width:100%!important;height:auto!important;min-height:44px!important;margin:0!important;padding:4px 10px!important;border-radius:10px!important;text-align:left!important;font:14px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif!important;letter-spacing:0!important;text-transform:none!important;color:inherit!important;cursor:pointer;transform:none!important;}
#tbMenu li button:hover,#tbMenu li button:focus-visible{background:var(--accent-light,rgba(127,127,127,.18))!important;}
#tbMenu li button:focus-visible{outline:2px solid var(--accent,#0b57d0)!important;outline-offset:-2px;}
#tbMenu .tb-i{width:26px;text-align:center;font-size:17px;line-height:1.2;}
#tbMenu .tb-t{display:block;min-width:0;}
#tbMenu .tb-n,#tbMenu .tb-d{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#tbMenu .tb-n{font-weight:700;font-size:14px;line-height:18px;}
#tbMenu .tb-d{font-weight:400;font-size:11.5px;line-height:15px;color:var(--text-dim,#666);}
.tb-menu .tb-empty{padding:14px 16px;color:var(--text-dim,#666);}
.tb-menu .tb-foot{border-top:1px solid var(--border,#ddd);padding:8px 12px;display:flex;justify-content:space-between;gap:8px;}
.tb-menu .tb-foot button{border:none;background:none;color:var(--accent,#0b57d0);font:inherit;font-weight:600;cursor:pointer;padding:6px 4px;}
.tb-custom{display:inline-flex;align-items:center;gap:6px;}
.tb-sep{display:inline-block;width:2px;height:22px;background:var(--border,rgba(127,127,127,.45));border-radius:2px;margin:0 4px;flex:none;align-self:center;}
.tb-menu li.tb-edit-row{display:flex;align-items:center;gap:4px;}
#tbMenu li.tb-edit-row > button:first-child{flex:1 1 auto;width:auto!important;min-width:0;cursor:grab;touch-action:none;user-select:none;}
#tbMenu li.tb-edit-row > button.tb-mv{flex:none;display:flex!important;justify-content:center!important;width:30px!important;min-height:30px!important;height:30px!important;padding:0!important;border:1px solid var(--border,#ccc)!important;border-radius:8px!important;}
#tbMenu li.tb-edit-row > button.tb-mv:disabled{opacity:.35;cursor:default;}
.tb-menu li.tb-dragging{opacity:.4;}
.tb-menu li.tb-over-before{box-shadow:inset 0 3px 0 var(--accent,#0b57d0);}
.tb-menu li.tb-over-after{box-shadow:inset 0 -3px 0 var(--accent,#0b57d0);}
header[data-icons="off"] :is(#absencesBtn,#notesBtn,#tasksBtn,#filterBtn,#exportBtn,#settingsBtn,#designBtn,#syncBtn,#appImportBtn,a[href*='moodle.uca.fr'],a[href*='mail.uca'],.tb-custom) > :is(svg,img,.ic,.gi,.tb-ico){display:none!important}
header[data-icons="off"]:not([data-fit="2"]):not([data-fit="3"]):not([data-fit="4"]):not([data-fit="5"]):not([data-fit="6"]):not([data-fit="7"]) #linksBtn > :is(svg,img,.ic,.gi){display:none!important}
header[data-icons="off"] .tb-custom > span[aria-hidden],header[data-icons="off"] #sessionSwitcherBtn > span:first-child{display:none!important}
`;

let cfgNow = sanitize({});
let applyTimer = null, menuEl = null, burgerEl = null, observer = null;

function qs(sel) { try { return document.querySelector(sel); } catch (e) { return null; } }
function header() { return document.querySelector("header"); }
function desktop() { return !window.matchMedia(MOBILE).matches; }

function setLabel(el, a) {
  // Renomme / change le logo d'un bouton de la barre sans toucher à ses écouteurs : on ne change que le texte et l'icône affichés.
  if (!el || a.fixed && a.id === "today" && !a.renamed) return;
  const target = el.matches("button, a") ? el : el.querySelector("button, a");
  if (!target) return;
  if (!target.dataset.tbOrig) target.dataset.tbOrig = JSON.stringify({ title: target.title || "" });
  const wantIcon = a.iconSet, wantLabel = a.labelSet;
  const pictures = () => target.querySelectorAll(":scope > svg, :scope > img");
  let ico = target.querySelector(":scope > .tb-ico");
  if (wantIcon) {
    if (!ico) { ico = document.createElement("span"); ico.className = "tb-ico"; ico.setAttribute("aria-hidden", "true"); ico.style.marginRight = "6px"; target.insertBefore(ico, target.firstChild); }
    ico.textContent = a.icon;
    pictures().forEach((p) => { p.style.display = "none"; });
  } else if (ico) { ico.remove(); pictures().forEach((p) => { p.style.display = ""; }); }
  const textNode = () => target.querySelector(":scope > span:not(.tb-ico):not(.notes-avg-badge):not(.uca-new-badge):not(.notes-avg-inline)") || Array.from(target.childNodes).find((n) => n.nodeType === 3 && n.textContent.trim());
  if (!wantLabel && target.dataset.tbText !== undefined) {
    const added = target.querySelector(":scope > .tb-lbl"); if (added) added.remove(); else { const n = textNode(); if (n) n.textContent = target.dataset.tbText; }
    delete target.dataset.tbText; target.title = JSON.parse(target.dataset.tbOrig).title;
  }
  if (wantLabel) {
    if (target.dataset.tbText === undefined) { const n = textNode(); target.dataset.tbText = n ? n.textContent : ""; }
    const span = target.querySelector(":scope > span:not(.tb-ico):not(.notes-avg-badge):not(.uca-new-badge):not(.notes-avg-inline)");
    if (span) span.textContent = a.label;
    else {
      const t = Array.from(target.childNodes).find((n) => n.nodeType === 3 && n.textContent.trim());
      if (t) t.textContent = a.label;
      else { const s = document.createElement("span"); s.className = "tb-lbl"; s.textContent = a.label; target.appendChild(s); }
    }
    target.title = a.desc || a.label;
  }
}

function invoke(a) {
  const own = a.btn ? qs(a.btn) : null;
  if (own) { setTimeout(() => own.click(), 0); return; }
  if (a.run) { setTimeout(a.run, 0); return; }
  if (a.url) { const u = a.custom || a.ext ? a.url : (a.url.startsWith("http") ? a.url : null); const href = u || (window.UCA_APP ? chrome.runtime.getURL(a.url) : SITE_ROOT + a.url); window.open(href, "_blank", "noopener"); return; }
  const el = qs(a.btn);
  if (el) setTimeout(() => el.click(), 0);   // après le clic sur l'entrée : le clic « à l'extérieur » ne referme pas aussitôt le panneau ouvert
}

function closeMenu() { if (menuEl) menuEl.classList.remove("open"); if (burgerEl) burgerEl.setAttribute("aria-expanded", "false"); }
/* Copie du dessin (SVG ou image) que le design met sur ce bouton ; null s'il n'en a pas. */
function designIcon(a) {
  const host = a.sel ? qs(a.sel) : null; if (!host) return null;
  const b = host.matches("button, a") ? host : host.querySelector("button, a"); if (!b) return null;
  const src = b.querySelector(":scope > svg, :scope > img"); if (!src) return null;
  const copy = src.cloneNode(true); copy.removeAttribute("id"); copy.style.cssText = "width:18px;height:18px;display:inline-block;vertical-align:-3px;margin:0;";
  return copy;
}
function renderMenu(items, query) {
  const ul = menuEl.querySelector("ul"); ul.textContent = "";
  const q = norm(query).split(/\s+/).filter(Boolean);
  const shown = items.filter((a) => { const hay = norm(a.label + " " + (a.desc || "")); return q.every((w) => hay.includes(w)); });
  shown.forEach((a) => {
    const li = document.createElement("li"), b = document.createElement("button"); b.type = "button";
    const i = document.createElement("span"); i.className = "tb-i"; i.setAttribute("aria-hidden", "true");
    const drawing = cfgNow.iconStyle === "design" && !((cfgNow.items || {})[a.id] || {}).icon ? designIcon(a) : null;
    if (drawing) i.appendChild(drawing); else i.textContent = a.icon;
    i.hidden = !cfgNow.icons;
    const t = document.createElement("span"), n = document.createElement("span"), d = document.createElement("span");
    t.className = "tb-t"; b.title = a.desc ? a.label + " : " + a.desc : a.label;
    n.className = "tb-n"; n.textContent = a.label; d.className = "tb-d"; d.textContent = a.desc || "";
    t.append(n, d); b.append(i, t);
    li.appendChild(b); li.dataset.menuId = a.id;
    if (mode === "edition" && !q.length) editableEntry(li, b, a, shown);
    else b.addEventListener("click", () => { closeMenu(); invoke(a); });
    ul.appendChild(li);
  });
  if (!shown.length) { const e = document.createElement("li"); e.className = "tb-empty"; e.textContent = "Aucun bouton ne correspond à « " + query + " »."; ul.appendChild(e); }
}
function moveEntry(id, target, before) {
  const next = sanitize(cfgNow); next.order = movedOrder(next, id, target, before); change(next);
}
/* En édition en direct, une ligne du menu ne lance rien : on la monte, la descend ou la glisse ; double-clic pour la modifier. */
function editableEntry(li, button, a, shown) {
  li.className = "tb-edit-row"; li.dataset.tbId = a.id;
  const at = shown.indexOf(a);
  const arrow = (text, label, other, before) => {
    const x = document.createElement("button"); x.type = "button"; x.className = "tb-mv"; x.textContent = text; x.setAttribute("aria-label", label + " " + a.label + " dans le menu"); x.title = label;
    x.disabled = !other;
    // stopPropagation : le menu est redessiné, sinon le clic « à l'extérieur » le refermerait
    x.addEventListener("click", (e) => { e.stopPropagation(); moveEntry(a.id, other.id, before); const again = menuEl.querySelector('li[data-menu-id="' + a.id + '"] .tb-mv[title="' + label + '"]'); if (again && !again.disabled) again.focus(); });
    return x;
  };
  li.append(arrow("↑", "Monter", shown[at - 1], true), arrow("↓", "Descendre", shown[at + 1], false));
  button.addEventListener("click", (e) => e.stopPropagation());
  button.addEventListener("dblclick", (e) => { e.stopPropagation(); openPop(li); });
  const rowAt = (y) => Array.from(menuEl.querySelectorAll("li.tb-edit-row")).filter((x) => x !== li)
    .map((x) => ({ x, r: x.getBoundingClientRect() })).find((o) => y >= o.r.top && y <= o.r.bottom);
  const clear = () => menuEl.querySelectorAll(".tb-over-before,.tb-over-after").forEach((x) => x.classList.remove("tb-over-before", "tb-over-after"));
  button.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const y0 = e.clientY; let moved = false;
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientY - y0) < 6) return;
      moved = true; li.classList.add("tb-dragging"); clear();
      const o = rowAt(ev.clientY); if (o) o.x.classList.add(ev.clientY < o.r.top + o.r.height / 2 ? "tb-over-before" : "tb-over-after");
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", move, true); window.removeEventListener("pointerup", up, true); window.removeEventListener("pointercancel", up, true);
      li.classList.remove("tb-dragging"); clear();
      const o = moved && ev.type === "pointerup" ? rowAt(ev.clientY) : null;
      if (o) moveEntry(a.id, o.x.dataset.menuId, ev.clientY < o.r.top + o.r.height / 2);
    };
    window.addEventListener("pointermove", move, true); window.addEventListener("pointerup", up, true); window.addEventListener("pointercancel", up, true);
  });
}
/* Liste « ordre des boutons » (flèches et glisser), la même dans les Réglages et dans le panneau d'édition en direct.
   onMove(id, cible, avant, titreDuBouton) applique le déplacement et redessine. */
function orderList(listId, where, items, onMove) {
  const ol = el("ol", "tb-order"); ol.id = listId;
  let held = null;
  items.forEach((a, i) => {
    const li = el("li"); li.dataset.id = a.id; li.draggable = true;
    const grip = el("span", "tb-grip", "⠿"); grip.setAttribute("aria-hidden", "true");
    const arrow = (text, title, other, before) => {
      const x = el("button", "tb-b", text); x.type = "button"; x.title = title; x.setAttribute("aria-label", title + " " + a.label + " " + where); x.disabled = !other;
      if (other) x.addEventListener("click", (e) => { e.stopPropagation(); onMove(a.id, other.id, before, title); });
      return x;
    };
    li.append(grip, el("span", "tb-order-name", a.icon + " " + a.label), arrow("↑", "Monter", items[i - 1], true), arrow("↓", "Descendre", items[i + 1], false));
    li.addEventListener("dragstart", (e) => { held = a.id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", a.id); });
    li.addEventListener("dragover", (e) => { if (held && held !== a.id) e.preventDefault(); });
    li.addEventListener("drop", (e) => { e.preventDefault(); if (!held || held === a.id) return; const r = li.getBoundingClientRect(), id = held; held = null; onMove(id, a.id, e.clientY < r.top + r.height / 2); });
    ol.appendChild(li);
  });
  return ol;
}
function refocus(root, listId, id, title) {
  const x = title && root.querySelector("#" + listId + ' li[data-id="' + id + '"] button[title="' + title + '"]'); if (x && !x.disabled) x.focus();
}
function buildMenu(items) {
  if (!menuEl) {
    menuEl = document.createElement("div"); menuEl.id = "tbMenu"; menuEl.className = "tb-menu"; menuEl.setAttribute("role", "dialog"); menuEl.setAttribute("aria-label", "Boutons et liens");
    const q = document.createElement("input"); q.type = "search"; q.className = "tb-q"; q.placeholder = "Rechercher un bouton ou un lien…"; q.setAttribute("aria-label", "Rechercher un bouton ou un lien");
    const ul = document.createElement("ul"); ul.setAttribute("role", "list");
    const foot = document.createElement("div"); foot.className = "tb-foot";
    const conf = document.createElement("button"); conf.type = "button"; conf.textContent = "⚙️ Configurer ma page principale";
    conf.addEventListener("click", () => { closeMenu(); window.open(chrome.runtime.getURL("settings.html#barre"), "_blank", "noopener"); });
    foot.appendChild(conf);
    menuEl.append(q, ul, foot);
    q.addEventListener("input", () => renderMenu(menuEl._items || [], q.value));
    q.addEventListener("keydown", (e) => { if (e.key === "Enter") { const f = menuEl.querySelector("li button"); if (f) f.click(); } if (e.key === "Escape") { closeMenu(); burgerEl && burgerEl.focus(); } });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && menuEl.classList.contains("open")) { closeMenu(); burgerEl && burgerEl.focus(); } });
    document.addEventListener("click", (e) => { if (menuEl.classList.contains("open") && !menuEl.contains(e.target) && !(burgerEl && burgerEl.contains(e.target))) closeMenu(); });
    document.body.appendChild(menuEl);
  }
  menuEl._items = items; renderMenu(items, menuEl.querySelector(".tb-q").value);
}

/* Case « icônes » : le CSS masque les dessins ; les emojis écrits dans le texte (⚙️ Paramètres…) sont retirés puis remis. */
const EMOJI_SKIP = ["today", "bell", "account"];   // ont déjà leur propre signe
/* Bouton dont tout le texte est un emoji (❓) : y ajouter le nôtre le doublerait. */
function emojiOnly(node) {
  const t = Array.from(node.childNodes).filter((n) => !(n.classList && n.classList.contains("tb-ico"))).map((n) => n.textContent).join("").trim();
  return !!t && /^(?:\p{Extended_Pictographic}|\uFE0F|\u200D)+$/u.test(t);
}
const EMOJI_FIRST = /^\s*(?:\p{Extended_Pictographic}|\uFE0F|\u200D)+\s*/u;
function applyIcons(hdr, on, emoji) {
  hdr.dataset.icons = on ? "on" : "off";
  hdr.dataset.iconStyle = emoji ? "emoji" : "design";
  hdr.querySelectorAll("#absencesBtn,#notesBtn,#tasksBtn,#filterBtn,#exportBtn,#settingsBtn,#designBtn,#syncBtn,#appImportBtn").forEach((b) => {
    const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement && n.parentElement.classList.contains("tb-ico")) continue;
      if (on && !emoji) { if (n.ucaEmoji !== undefined) { n.textContent = n.ucaEmoji + n.textContent; delete n.ucaEmoji; } continue; }
      const m = EMOJI_FIRST.exec(n.textContent);
      if (m && m[0].length < n.textContent.length) { n.ucaEmoji = m[0]; n.textContent = n.textContent.slice(m[0].length); }
    }
  });
}
function apply() {
  const hdr = header(); if (!hdr) return;
  if (!document.getElementById("tbStyle")) { const s = document.createElement("style"); s.id = "tbStyle"; s.textContent = CSS; document.head.appendChild(s); }
  const cfg = cfgNow, list = allActions(cfg), burger = cfg.burger && desktop();
  const menuItems = [];
  let n = 10;
  const custom = (cfg.order || []).length > 0 || cfg.firstRow !== 2 || (cfg.seps || []).length > 0;   // réglage par défaut : on ne touche pas à l'ordre d'origine du design
  const known = new Set();
  hdr.querySelectorAll(".tb-custom, .tb-sep").forEach((e) => e.remove());
  const addSep = (afterEl, id) => {
    if (!(cfg.seps || []).includes(id) || !afterEl) return;
    const sep = document.createElement("span"); sep.className = "tb-sep"; sep.dataset.tbSep = id; sep.setAttribute("aria-hidden", "true");
    if (afterEl.style.order) sep.style.order = String(Number(afterEl.style.order) + 1);
    afterEl.after(sep);
  };
  list.forEach((a) => {
    const o = (cfg.items || {})[a.id] || {};
    a.iconSet = !!o.icon; a.labelSet = !!o.label; a.renamed = !!o.label;
    let place = placeOf(cfg, a);
    const el = a.sel ? qs(a.sel) : null;
    if (a.sel && !el) { const tb = burger ? cfg.burger_places : cfg.rows_places; place = (tb && tb[a.id]) || (burger ? "menu" : "off"); }   // pas de bouton dans ce design : simple lien, seulement si on le demande
    if (a.run && !desktop()) return;   // téléphone : l'action est déjà dans le menu de l'agenda
    if (!desktop() && !a.url) place = "bar";   // téléphone : la barre d'origine et son menu sont inchangés
    if (a.sel && !el && !a.url) return;   // bouton absent de cette page ou de ce design (sans lien de remplacement)
    known.add(a.id);
    if (el) {
      el.classList.remove("tb-gone", "tb-off"); el.dataset.tbId = a.id;
      if (place === "off") el.classList.add("tb-gone");
      else if (place === "menu" && burger) el.classList.add("tb-off");
      else if (place === "menu") el.classList.add("tb-gone");
      else {
        const own = el.matches("button, a") ? el : el.querySelector("button, a");
        if (cfg.iconStyle === "emoji" && cfg.icons && own && !EMOJI_SKIP.includes(a.id) && !emojiOnly(own)) a.iconSet = true;
        if (custom && (!a.fixed || a.id === "sync")) el.style.order = String(n += 4); else el.style.order = "";
        setLabel(el, a);
        addSep(el, a.id);
      }
      if (place === "menu" && burger) menuItems.push(a);
      return;
    }
    // simple lien (ou bouton ajouté) : dans la barre il devient un bouton, dans le menu une ligne
    if (place === "menu" && burger) menuItems.push(a);
    else if (place === "bar" && a.run) {
      const b = document.createElement("button"); b.type = "button"; b.className = "tb-custom"; b.title = a.desc || a.label; b.dataset.tbId = a.id;
      const i = document.createElement("span"); i.className = "tb-ico"; i.textContent = a.icon; i.setAttribute("aria-hidden", "true"); i.style.marginRight = "6px";
      const t = document.createElement("span"); t.textContent = a.label; b.append(i, t); b.style.order = String(n += 4);
      i.hidden = cfg.icons === false;
      b.addEventListener("click", () => setTimeout(a.run, 0));
      hdr.appendChild(b);
      addSep(b, a.id);
    }
    else if (place === "bar") {
      const link = document.createElement("a"); link.className = "hdr-link tb-custom"; link.target = "_blank"; link.rel = "noopener noreferrer";
      link.href = a.custom || a.ext ? a.url : (window.UCA_APP ? chrome.runtime.getURL(a.url) : SITE_ROOT + a.url); link.title = a.desc || a.label;
      const i = document.createElement("span"); i.textContent = a.icon; i.setAttribute("aria-hidden", "true");
      const t = document.createElement("span"); t.textContent = a.label; link.append(i, t); link.style.order = String(n += 4); link.dataset.tbId = a.id;
      hdr.appendChild(link);
      addSep(link, a.id);
    }
  });
  // saut de ligne : style deux lignes = après les `firstRow` premiers boutons ; menu burger = une seule ligne
  const br = hdr.querySelector(".hdr-break");
  if (br) {
    if (burger) br.classList.add("tb-gone");
    else {
      br.classList.remove("tb-gone"); br.style.order = "";
      if (custom) {   // après le `firstRow`-ième bouton VISIBLE (un bouton caché par la page ne compte pas) ; « order » n'accepte que des entiers
        const shown = Array.from(hdr.querySelectorAll("[data-tb-id]")).filter((e) => e.style.order && e.offsetWidth > 0).map((e) => Number(e.style.order)).sort((x, y) => x - y);
        br.style.order = String(cfg.firstRow > 0 && shown.length ? shown[Math.min(cfg.firstRow, shown.length) - 1] + 2 : 11);
      }
    }
  }
  if (burger && (menuItems.length || mode === "edition")) {
    if (!burgerEl) {
      burgerEl = document.createElement("button"); burgerEl.type = "button"; burgerEl.id = "tbBurger"; burgerEl.className = "tb-burger";
      burgerEl.setAttribute("aria-haspopup", "dialog"); burgerEl.setAttribute("aria-expanded", "false"); burgerEl.setAttribute("aria-label", "Menu : tous les boutons et liens");
      const ic = document.createElement("span"); ic.textContent = "☰"; ic.setAttribute("aria-hidden", "true"); ic.style.fontSize = "18px";
      const tx = document.createElement("span"); tx.textContent = "Menu"; burgerEl.append(ic, tx);
      burgerEl.addEventListener("click", () => {
        const open = !menuEl.classList.contains("open");
        closeMenu();
        if (open) {
          menuEl.style.top = Math.round(hdr.getBoundingClientRect().bottom + 6) + "px"; menuEl.classList.add("open"); burgerEl.setAttribute("aria-expanded", "true");
          const q = menuEl.querySelector(".tb-q"); q.value = ""; renderMenu(menuEl._items || [], ""); q.focus();
        }
      });
    }
    burgerEl.style.order = "9999"; hdr.appendChild(burgerEl);
    buildMenu(menuItems);
  } else {
    if (burgerEl) { burgerEl.remove(); burgerEl = null; }
    if (menuEl) { closeMenu(); }
  }
  applyIcons(hdr, cfg.icons, cfg.iconStyle === "emoji");
  document.dispatchEvent(new Event("uca-header-changed"));   // les lignes ont pu changer : on remesure
}
function scheduleApply() { clearTimeout(applyTimer); applyTimer = setTimeout(apply, 60); }

/* ================================ Aperçu et édition en direct (agenda ouvert depuis les Paramètres) ================================ */
/* ?barre=apercu | edition : la barre suit le brouillon (uca_toolbar_draft) ; rien n'est enregistré avant « Enregistrer ». */
let mode = null, draft = null, panelEl = null, popEl = null, drag = null;
const liveHistory = [];
const openSections = {}, scrolls = {};

const LIVE_CSS = `
html.tb-editing header [data-tb-id]:not([data-tb-id="today"]){outline:2px dashed var(--accent,#0b57d0);outline-offset:2px;cursor:grab;user-select:none;touch-action:none;}
html.tb-editing header [data-tb-id]:not([data-tb-id="today"]) *{cursor:grab;-webkit-user-drag:none;}
html.tb-editing header .tb-dragging{opacity:.35;}
html.tb-editing header .tb-drop-before{box-shadow:-5px 0 0 var(--accent,#0b57d0);}
html.tb-editing header .tb-drop-after{box-shadow:5px 0 0 var(--accent,#0b57d0);}
html.tb-editing .tb-menu{z-index:2147483050;}
html.tb-editing header #tbBurger{outline:2px dashed var(--accent,#0b57d0);outline-offset:2px;}
html.tb-editing header #tbBurger.tb-drop-menu{outline-style:solid;outline-width:4px;}
.tb-live{position:fixed;right:16px;bottom:16px;z-index:2147483000;width:min(360px,calc(100vw - 32px));box-sizing:border-box;background:var(--surface,#fff);color:var(--text,#111);border:2px solid var(--accent,#0b57d0);border-radius:14px;box-shadow:0 14px 40px rgba(0,0,0,.35);padding:12px 14px;font:13.5px/1.4 system-ui,sans-serif;}
.tb-live{max-height:calc(100vh - 32px);overflow-y:auto;}
html.tb-live-left .tb-live{right:auto;left:16px;}
.tb-live h2{margin:0 0 4px;font-size:14.5px;}
.tb-live > .tb-acts{position:sticky;bottom:-12px;margin:0 -14px -12px;padding:8px 14px 12px;background:var(--surface,#fff);}
.tb-live .tb-sec{margin:0 0 8px;}
.tb-live .tb-sec summary{cursor:pointer;font-weight:700;padding:4px 0;}
.tb-live .tb-order{list-style:none;margin:4px 0 0;padding:0;max-height:26vh;overflow-y:auto;border:1px solid var(--border,#ccc);border-radius:10px;}
.tb-live .tb-order li{display:flex;align-items:center;gap:8px;padding:3px 8px;border-top:1px solid var(--border,#ccc);cursor:grab;}
.tb-live .tb-order li:first-child{border-top:none;}
.tb-live .tb-order-name{flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.tb-live .tb-order button{min-height:30px;width:32px;padding:0;}
.tb-live .tb-order button:disabled{opacity:.35;cursor:default;}
.tb-live p{margin:0 0 8px;color:var(--text-dim,#666);}
.tb-live .tb-acts{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;}
.tb-live button,.tb-pop button{min-height:36px;padding:0 12px;border:1px solid var(--border,#ccc);border-radius:9px;background:var(--bg,#fff);color:inherit;font:inherit;font-weight:700;cursor:pointer;}
.tb-live button.tb-main,.tb-pop button.tb-main{background:var(--accent,#0b57d0);border-color:var(--accent,#0b57d0);color:#fff;}
.tb-live select,.tb-pop select,.tb-pop input{width:100%;box-sizing:border-box;min-height:36px;border:1px solid var(--border,#ccc);border-radius:8px;background:var(--bg,#fff);color:inherit;font:inherit;padding:0 8px;margin:0 0 8px;}
.tb-pop{position:fixed;z-index:2147483100;width:260px;max-width:calc(100vw - 24px);box-sizing:border-box;background:var(--surface,#fff);color:var(--text,#111);border:1px solid var(--border,#ccc);border-radius:12px;box-shadow:0 14px 40px rgba(0,0,0,.35);padding:12px;font:13.5px/1.4 system-ui,sans-serif;}
.tb-pop label{display:block;font-weight:700;margin:0 0 2px;}
.tb-pop .tb-acts{display:flex;gap:8px;justify-content:flex-end;}
`;

function readMode() { const m = /[?&]barre=(apercu|edition)(?:&|$)/.exec(location.search); return m ? m[1] : null; }
function writeUrl() {
  const q = new URLSearchParams(location.search);
  if (mode) q.set("barre", mode); else q.delete("barre");
  const s = q.toString(); history.replaceState(null, "", location.pathname + (s ? "?" + s : "") + location.hash);
}
function change(next, opts) {
  if (!(opts && opts.noHist) && draft) {
    liveHistory.push(JSON.stringify(draft));
    if (liveHistory.length > 40) liveHistory.shift();
  }
  draft = sanitize(next); cfgNow = draft; apply();
  chrome.storage.local.set({ [DRAFT]: draft });
  renderPanel();
}
function undoLive() {
  if (!liveHistory.length) return;
  const prev = JSON.parse(liveHistory.pop());
  change(prev, { noHist: true });
}
function targetOf(e) { const t = e.target && e.target.closest ? e.target.closest("header [data-tb-id]") : null; return t || null; }
function actionOf(id) { return allActions(cfgNow).find((a) => a.id === id); }

function closePop() { if (popEl) { popEl.remove(); popEl = null; } }
function openPop(elm) {
  closePop();
  const id = elm.dataset.tbId, a = actionOf(id); if (!a) return;
  popEl = el("div", "tb-pop"); popEl.id = "tbPop"; popEl.setAttribute("role", "dialog"); popEl.setAttribute("aria-label", "Modifier le bouton " + a.label);
  const field = (text, node, nodeId) => { const l = el("label", "", text); node.id = nodeId; l.htmlFor = nodeId; popEl.append(l, node); return node; };
  const name = field("Nom", el("input"), "tbPopName"); name.maxLength = 40; name.value = a.label;
  const icon = field("Logo (un emoji)", el("input"), "tbPopIcon"); icon.maxLength = 6; icon.value = (cfgNow.items[id] || {}).icon || (a.custom ? a.icon : ""); icon.placeholder = "laisser vide = logo du design";
  const place = field("Emplacement", el("select"), "tbPopPlace");
  (cfgNow.burger ? [["bar", "Dans la barre"], ["menu", "Dans le menu ☰"], ["off", "Masqué"]] : [["bar", "Dans la barre"], ["off", "Masqué"]]).forEach(([v, t]) => place.appendChild(Object.assign(el("option", "", t), { value: v })));
  place.value = placeOf(cfgNow, a);
  const sepLab = el("label"); sepLab.style.cssText = "display:flex;align-items:center;gap:8px;margin:2px 0 8px;font-weight:700;";
  const sepCb = el("input"); sepCb.type = "checkbox"; sepCb.id = "tbPopSep"; sepCb.checked = (cfgNow.seps || []).includes(id); sepCb.style.cssText = "width:auto;min-height:0;margin:0;";
  sepLab.append(sepCb, document.createTextNode("Séparateur après ce bouton"));
  popEl.appendChild(sepLab);
  const ok = el("button", "tb-main", "Appliquer"); ok.type = "button"; ok.id = "tbPopOk";
  const no = el("button", "", "Fermer"); no.type = "button"; no.addEventListener("click", closePop);
  const submit = () => {
    const next = sanitize(cfgNow), label = cleanText(name.value, 40), ico = cleanText(icon.value, 6);
    const c = next.custom.find((x) => x.id === id);
    if (c) { c.label = label || c.label; c.icon = ico || c.icon; }
    else next.items[id] = { label: label === (ACTIONS.find((x) => x.id === id) || {}).label ? "" : label, icon: ico };
    const key = next.burger ? "burger_places" : "rows_places";
    if (place.value !== placeOf(cfgNow, a)) next[key] = { ...next[key], [id]: place.value };
    next.seps = sepCb.checked ? [...new Set((next.seps || []).concat(id))] : (next.seps || []).filter((x) => x !== id);
    closePop(); change(next); renderPanel();
  };
  ok.addEventListener("click", submit);
  popEl.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") submit(); if (e.key === "Escape") closePop(); });
  const acts = el("div", "tb-acts"); acts.append(no, ok); popEl.appendChild(acts);
  document.body.appendChild(popEl);
  const r = elm.getBoundingClientRect();
  popEl.style.left = Math.max(12, Math.min(r.left, window.innerWidth - popEl.offsetWidth - 12)) + "px";
  popEl.style.top = Math.max(12, Math.min(r.bottom + 8, window.innerHeight - popEl.offsetHeight - 12)) + "px";
  name.focus(); name.select();
}

/* Boutons de la barre qu'on peut déplacer, avec leur ligne (0 : au-dessus du saut de ligne, 1 : en dessous). */
function movable() {
  const br = header().querySelector(".hdr-break:not(.tb-gone)"), cut = br ? br.getBoundingClientRect().top : null;
  return Array.from(header().querySelectorAll("[data-tb-id]")).filter((e) => e.dataset.tbId !== "today" && e.offsetWidth > 0 && !e.classList.contains("tb-off"))   // tb-off : rangé dans le menu ☰
    .map((e) => { const r = e.getBoundingClientRect(); return { e, r, id: e.dataset.tbId, row: cut === null || r.top + r.height / 2 < cut ? 0 : 1 }; });
}
function clearMarks() { document.querySelectorAll(".tb-drop-before,.tb-drop-after,.tb-drop-menu").forEach((e) => e.classList.remove("tb-drop-before", "tb-drop-after", "tb-drop-menu")); }
function setPlace(id, value) {
  const next = sanitize(cfgNow), key = next.burger ? "burger_places" : "rows_places"; next[key] = { ...next[key], [id]: value }; change(next); renderPanel();
}
function dropAt(x, y) {
  if (cfgNow.burger && burgerEl) {
    const r = burgerEl.getBoundingClientRect();
    if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8) return { e: burgerEl, menu: true };
  }
  let best = null, score = Infinity;
  movable().filter((m) => m.id !== drag.id).forEach((m) => {
    const dx = x - (m.r.left + m.r.width / 2), dy = Math.max(0, m.r.top - y, y - m.r.bottom);
    const s = dy * 20 + Math.abs(dx);
    if (s < score) { score = s; best = Object.assign({ before: dx < 0 }, m); }
  });
  return best;
}
function drop(target) {
  if (target.menu) { setPlace(drag.id, "menu"); return; }
  const all = movable(), source = all.find((m) => m.id === drag.id);
  const ids = allActions(cfgNow).map((a) => a.id).filter((id) => id !== drag.id);
  ids.splice(ids.indexOf(target.id) + (target.before ? 0 : 1), 0, drag.id);
  const next = sanitize(cfgNow); next.order = ids;
  if (!next.burger && source) {
    let first = all.filter((m) => m.row === 0).length;
    if (source.row !== target.row) first += target.row === 0 ? 1 : -1;
    next.firstRow = Math.max(0, Math.min(12, first));
  }
  change(next);
}
function liveEvents() {
  const editing = () => mode === "edition";
  window.addEventListener("click", (e) => { if (editing() && targetOf(e)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  window.addEventListener("auxclick", (e) => { if (editing() && targetOf(e)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  window.addEventListener("dblclick", (e) => { const t = editing() && targetOf(e); if (t) { e.preventDefault(); e.stopImmediatePropagation(); openPop(t); } }, true);
  window.addEventListener("dragstart", (e) => { if (editing() && targetOf(e)) e.preventDefault(); }, true);
  window.addEventListener("pointerdown", (e) => {
    if (popEl && !popEl.contains(e.target)) closePop();
    const t = editing() && e.button === 0 && targetOf(e);
    if (t && t.dataset.tbId !== "today") drag = { id: t.dataset.tbId, el: t, x: e.clientX, y: e.clientY, moved: false };
  }, true);
  window.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    drag.moved = true; drag.el.classList.add("tb-dragging"); e.preventDefault(); clearMarks();
    const t = dropAt(e.clientX, e.clientY); if (t) t.e.classList.add(t.menu ? "tb-drop-menu" : t.before ? "tb-drop-before" : "tb-drop-after");
  }, true);
  const end = (e) => {
    if (!drag) return;
    const t = drag.moved && e.type === "pointerup" ? dropAt(e.clientX, e.clientY) : null;
    drag.el.classList.remove("tb-dragging"); clearMarks();
    if (t) drop(t);
    drag = null;
  };
  window.addEventListener("pointerup", end, true);
  window.addEventListener("pointercancel", end, true);
}

/* Panneau « Édition en direct » : on peut le déplacer où l'on veut en glissant son titre ; la place est retenue. */
const LIVE_POS_KEY = "uca_tb_livepos";
let livePos = null;
try { const v = JSON.parse(localStorage.getItem(LIVE_POS_KEY) || "null"); if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) livePos = v; } catch (e) {}
function applyLivePos() {
  if (!panelEl) return;
  if (!livePos) { ["left", "top", "right", "bottom"].forEach((k) => { panelEl.style[k] = ""; }); return; }
  const w = panelEl.offsetWidth || 360, h = Math.min(panelEl.offsetHeight || 300, window.innerHeight);
  const x = Math.max(0, Math.min(window.innerWidth - Math.min(w, window.innerWidth), livePos.x)), y = Math.max(0, Math.min(window.innerHeight - 60, livePos.y));
  panelEl.style.left = x + "px"; panelEl.style.top = y + "px"; panelEl.style.right = "auto"; panelEl.style.bottom = "auto";
  panelEl.style.maxHeight = Math.max(200, window.innerHeight - y - 12) + "px";
}
function startPanelMove(e) {
  if (e.button !== undefined && e.button !== 0) return;
  e.preventDefault();
  const r = panelEl.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
  const move = (ev) => { livePos = { x: ev.clientX - dx, y: ev.clientY - dy }; applyLivePos(); };
  const end = () => {
    window.removeEventListener("pointermove", move, true); window.removeEventListener("pointerup", end, true); window.removeEventListener("pointercancel", end, true);
    try { if (livePos) localStorage.setItem(LIVE_POS_KEY, JSON.stringify(livePos)); } catch (er) {}
  };
  window.addEventListener("pointermove", move, true); window.addEventListener("pointerup", end, true); window.addEventListener("pointercancel", end, true);
}

function leave(message) {
  mode = null; draft = null; drag = null; closePop(); writeUrl();
  document.documentElement.classList.remove("tb-editing", "tb-live-left");
  panelEl.textContent = "";
  const t = el("h2", "", message); t.setAttribute("role", "status");
  const acts = el("div", "tb-acts"), back = el("button", "", "⚙️ Retour aux paramètres"), close = el("button", "tb-main", "Fermer");
  back.type = close.type = "button";
  back.addEventListener("click", () => { location.href = chrome.runtime.getURL("settings.html#barre"); });
  close.addEventListener("click", () => { panelEl.remove(); panelEl = null; });
  acts.append(back, close); panelEl.append(t, acts);
}
function renderPanel() {
  if (!mode) return;
  if (!panelEl) { panelEl = el("div", "tb-live"); panelEl.id = "tbLive"; panelEl.setAttribute("role", "region"); panelEl.setAttribute("aria-label", "Aperçu de la barre, non enregistré"); document.body.appendChild(panelEl); }
  panelEl.textContent = "";
  const bottom = header() ? Math.max(0, header().getBoundingClientRect().bottom) : 0;
  panelEl.style.maxHeight = Math.max(260, window.innerHeight - bottom - 28) + "px";
  document.documentElement.classList.toggle("tb-editing", mode === "edition" && desktop());
  // Style menu ☰ : le menu s'ouvre en haut à droite et recouvrirait ce panneau, qui passe donc à gauche.
  document.documentElement.classList.toggle("tb-live-left", !!cfgNow.burger && desktop());
  const livTitle = el("h2", "", "");
  livTitle.textContent = (mode === "edition" ? "✏️ Édition en direct : pas encore enregistré" : "👁 Aperçu : pas encore enregistré");
  livTitle.title = "Glisse ici pour déplacer ce panneau où tu veux (double-clic : le remettre à sa place)";
  livTitle.style.cssText = "cursor:move;touch-action:none;user-select:none;";
  livTitle.addEventListener("pointerdown", startPanelMove);
  livTitle.addEventListener("dblclick", () => { livePos = null; try { localStorage.removeItem(LIVE_POS_KEY); } catch (e) {} applyLivePos(); });
  panelEl.appendChild(livTitle);
  applyLivePos();
  panelEl.appendChild(el("p", "", !desktop() ? "Sur petit écran, la barre du téléphone ne change pas. Élargis la fenêtre pour voir le résultat." :
    mode === "edition" ? "Glisse un bouton pour le déplacer" + (cfgNow.burger ? ", ou sur le ☰ pour le ranger dans le menu (ouvre le ☰ pour changer l'ordre : flèches ou glisser)" : "") + ". Double-clique dessus pour le renommer, changer son logo ou le placer ailleurs." : "Voici le résultat possible. Rien n'est enregistré tant que tu ne cliques pas sur « Enregistrer »."));
  if (mode === "edition" && desktop()) {
    const style = el("select"); style.id = "tbLiveStyleChoice"; style.setAttribute("aria-label", "Style de la barre");
    [["rows", "Style : deux lignes"], ["burger", "Style : menu burger ☰"]].forEach(([v, t]) => style.appendChild(Object.assign(el("option", "", t), { value: v })));
    style.value = cfgNow.burger ? "burger" : "rows";
    style.addEventListener("change", () => { const next = sanitize(cfgNow); next.burger = style.value === "burger"; closePop(); change(next); renderPanel(); });
    panelEl.appendChild(style);
    const icLab = el("label"), ic = el("input"); ic.type = "checkbox"; ic.id = "tbLiveIcons"; ic.checked = cfgNow.icons; ic.style.cssText = "width:auto;min-height:0;margin:0 8px 0 0;vertical-align:middle;";
    icLab.style.cssText = "display:block;margin:0 0 8px;font-weight:700;"; icLab.append(ic, document.createTextNode("Afficher les icônes (stickers)"));
    ic.addEventListener("change", () => { const next = sanitize(cfgNow); next.icons = ic.checked; closePop(); change(next); });
    panelEl.appendChild(icLab);
    const kind = iconStyleSelect("tbLiveIconStyle", cfgNow.iconStyle, (v) => { const next = sanitize(cfgNow); next.iconStyle = v; closePop(); change(next); });
    kind.disabled = !cfgNow.icons; panelEl.appendChild(kind);
    const here = allActions(cfgNow).filter((a) => !a.sel || qs(a.sel) || a.url);
    const picker = (id, title, items, value) => {
      if (!items.length) return;
      const sel = el("select"); sel.id = id; sel.setAttribute("aria-label", title);
      sel.appendChild(Object.assign(el("option", "", title + "…"), { value: "" }));
      items.forEach((a) => sel.appendChild(Object.assign(el("option", "", a.icon + " " + a.label), { value: a.id })));
      sel.addEventListener("change", () => { if (sel.value) setPlace(sel.value, value); });
      panelEl.appendChild(sel);
    };
    if (cfgNow.burger) picker("tbLiveMenu", "☰ Ranger un bouton dans le menu", here.filter((a) => placeOf(cfgNow, a) === "bar"), "menu");
    picker("tbLiveAdd", "➕ Mettre un bouton dans la barre", here.filter((a) => placeOf(cfgNow, a) !== "bar"), "bar");
    const barBtns = here.filter((a) => placeOf(cfgNow, a) === "bar");
    if (barBtns.length) {
      const sepSel = el("select"); sepSel.id = "tbLiveSep"; sepSel.setAttribute("aria-label", "Ajouter ou retirer un séparateur");
      sepSel.appendChild(Object.assign(el("option", "", "| Ajouter / retirer un séparateur après…"), { value: "" }));
      barBtns.forEach((a) => {
        const has = (cfgNow.seps || []).includes(a.id);
        sepSel.appendChild(Object.assign(el("option", "", `${has ? "✓ Retirer après : " : "+ Ajouter après : "}${a.label}`), { value: a.id }));
      });
      sepSel.addEventListener("change", () => {
        const id = sepSel.value; if (!id) return;
        const next = sanitize(cfgNow);
        next.seps = next.seps.includes(id) ? next.seps.filter((x) => x !== id) : next.seps.concat(id);
        change(next);
      });
      panelEl.appendChild(sepSel);
    }
  }
  if (mode === "edition" && desktop()) {
    const present = allActions(cfgNow).filter((a) => !a.sel || qs(a.sel) || a.url).filter((a) => !(a.id === "import" && !window.UCA_APP));
    const section = (listId, title, where, items) => {
      if (items.length < 2) return;
      const box = el("details", "tb-sec"); box.open = openSections[listId] !== false;
      box.appendChild(el("summary", "", title));
      box.addEventListener("toggle", () => { openSections[listId] = box.open; });
      const list = orderList(listId, where, items, (id, target, before, label) => {
        const next = sanitize(cfgNow); next.order = movedOrder(next, id, target, before); change(next); refocus(panelEl, listId, id, label);
      });
      box.appendChild(list); panelEl.appendChild(box);
      list.scrollTop = scrolls[listId] || 0; list.addEventListener("scroll", () => { scrolls[listId] = list.scrollTop; });
    };
    if (cfgNow.burger) section("tbLiveMenuOrder", "Ordre dans le menu ☰", "dans le menu", present.filter((a) => placeOf(cfgNow, a) === "menu"));
    section("tbLiveBarOrder", "Ordre dans la barre", "dans la barre", present.filter((a) => placeOf(cfgNow, a) === "bar" && a.id !== "today"));
  }
  const acts = el("div", "tb-acts");
  const button = (id, text, cls, fn) => { const b = el("button", cls, text); b.type = "button"; b.id = id; b.addEventListener("click", fn); acts.appendChild(b); return b; };
  const undoBtn = button("tbLiveUndo", "↶ Annuler la dernière action", "", undoLive);
  undoBtn.disabled = !liveHistory.length;
  button("tbLiveReset", "↺ Remettre d'origine", "", () => change(sanitize({})));
  button("tbLiveMode", mode === "edition" ? "👁 Aperçu" : "✏️ Modifier", "", () => { mode = mode === "edition" ? "apercu" : "edition"; closePop(); writeUrl(); renderPanel(); });
  button("tbLiveBack", "⚙️ Paramètres", "", () => { location.href = chrome.runtime.getURL("settings.html#barre"); });   // le brouillon est gardé
  button("tbLiveCancel", "✕ Quitter sans enregistrer", "", () => chrome.storage.local.remove(DRAFT, () => chrome.storage.local.get(KEY, (d) => { cfgNow = sanitize(d && d[KEY]); apply(); leave("Changements abandonnés"); })));
  button("tbLiveSave", "💾 Enregistrer", "tb-main", () => { const done = cfgNow; save(done, () => chrome.storage.local.remove(DRAFT, () => leave("Enregistré ✓"))); });
  panelEl.appendChild(acts);
}
function startLive() {
  if (!document.getElementById("tbLiveStyle")) { const s = document.createElement("style"); s.id = "tbLiveStyle"; s.textContent = LIVE_CSS; document.head.appendChild(s); }
  ["notesPanel", "filterPanel", "exportPanel", "linksPanel", "absencesPanel"].forEach((id) => { const p = document.getElementById(id); if (p) p.classList.remove("open"); });
  liveEvents(); renderPanel();
  window.matchMedia(MOBILE).addEventListener("change", renderPanel);
}

const MOD_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph", "OS"]);
const RESERVED_COMBOS = new Set([
  "Ctrl+W", "Ctrl+T", "Ctrl+N", "Ctrl+Shift+N", "Ctrl+Shift+T", "Ctrl+Tab", "Ctrl+Shift+Tab",
  "Ctrl+Q", "Ctrl+R", "Ctrl+Shift+R", "Ctrl+F4", "Ctrl+L", "Ctrl+D", "Ctrl+H", "Ctrl+J",
  "Ctrl+P", "Ctrl+S", "Ctrl+F", "Ctrl+U", "Ctrl+O", "Ctrl+G",
  "Ctrl+1", "Ctrl+2", "Ctrl+3", "Ctrl+4", "Ctrl+5", "Ctrl+6", "Ctrl+7", "Ctrl+8", "Ctrl+9",
  "Alt+F4", "Alt+ArrowLeft", "Alt+ArrowRight", "Alt+D",
  "Meta+W", "Meta+T", "Meta+N", "Meta+Q", "Meta+R", "Meta+L",
]);
function normKeyName(k) {
  if (!k) return "";
  if (k === " ") return "Space";
  if (k.length === 1) return k.toUpperCase();
  return k;
}
function comboFromEvent(e) {
  const parts = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Meta");
  const k = normKeyName(e.key);
  if (k && !MOD_KEYS.has(e.key)) parts.push(k);
  return parts.join("+");
}
function isReservedShortcut(combo) {
  if (!combo) return true;
  const parts = combo.split("+").filter(Boolean);
  if (parts.length < 2 || parts.length > 5) return false;
  return RESERVED_COMBOS.has(combo);
}
function sanitizeShortcuts(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  Object.keys(raw).slice(0, 60).forEach((id) => {
    if (!/^[a-z0-9-]{1,40}$/.test(id)) return;
    const val = String(raw[id] || "").trim();
    const parts = val.split("+").filter(Boolean);
    if (parts.length >= 2 && parts.length <= 5 && !isReservedShortcut(val)) out[id] = val;
  });
  return out;
}
let shortcutsNow = {};

function init() {
  if (!header() || !(window.chrome && chrome.storage && chrome.storage.local)) return;
  mode = readMode();
  chrome.storage.local.get([KEY, DRAFT, SHORTCUTS_KEY], (d) => {
    if (mode) draft = sanitize((d && d[DRAFT]) || (d && d[KEY]));
    cfgNow = mode ? draft : sanitize(d && d[KEY]); apply();
    shortcutsNow = sanitizeShortcuts(d && d[SHORTCUTS_KEY]);
    if (mode) startLive();
    // Les boutons Devoirs, Notifications et Compte sont ajoutés après coup par l'agenda : on réapplique quand la barre change.
    observer = new MutationObserver((muts) => { if (muts.some((m) => Array.from(m.addedNodes).some((x) => x.nodeType === 1 && !(x.id === "tbBurger" || x.classList.contains("tb-custom"))))) scheduleApply(); });
    observer.observe(header(), { childList: true });
    window.matchMedia(MOBILE).addEventListener("change", scheduleApply);
  });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== "local") return;
    if (c[KEY] && !mode) { cfgNow = sanitize(c[KEY].newValue); apply(); }
    if (c[SHORTCUTS_KEY]) shortcutsNow = sanitizeShortcuts(c[SHORTCUTS_KEY].newValue);
  });
  window.addEventListener("keydown", (e) => {
    if (mode || document.hidden) return;
    if (e.target && e.target.closest && e.target.closest("input,textarea,select,[contenteditable='true']")) return;
    if (document.querySelector("#uxTip, #uxNotebook, #verrouOverlay, .help-modal-back")) return;
    const combo = comboFromEvent(e);
    if (!combo || combo.split("+").length < 2) return;
    const actionId = Object.keys(shortcutsNow).find((id) => shortcutsNow[id] === combo);
    if (!actionId) return;
    const action = allActions(cfgNow).find((a) => a.id === actionId);
    if (!action) return;
    e.preventDefault(); e.stopPropagation();
    invoke(action);
  }, true);
}

/* ================================ Éditeur (page Réglages) ================================ */
function save(cfg, cb) { chrome.storage.local.set({ [KEY]: sanitize(cfg) }, cb); }
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

function iconStyleSelect(id, value, onChange) {
  const sel = el("select"); sel.id = id; sel.setAttribute("aria-label", "Style des icônes");
  [["design", "Icônes : dessins du design (SVG)"], ["emoji", "Icônes : emojis"]].forEach(([v, t]) => sel.appendChild(Object.assign(el("option", "", t), { value: v })));
  sel.value = value; sel.addEventListener("change", () => onChange(sel.value));
  return sel;
}
function buildEditor(box) {
  box.textContent = "";
  chrome.storage.local.get([KEY, DRAFT], (d) => {
    let saved = sanitize(d && d[KEY]), cfg = sanitize((d && d[DRAFT]) || (d && d[KEY]));
    const stable = (v) => JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, y) => { o[y] = x[y]; return o; }, {}) : x);
    const dirty = () => stable(sanitize(cfg)) !== stable(saved);
    const bar = el("div", "tb-savebar"); bar.id = "tbSaveBar"; bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "Changements de la barre non enregistrés");
    const paintBar = () => { bar.hidden = !dirty(); };
    const commit = () => { if (dirty()) chrome.storage.local.set({ [DRAFT]: sanitize(cfg) }); else chrome.storage.local.remove(DRAFT); paintBar(); };
    const open = (how) => {   // l'agenda normal, avec le brouillon appliqué : rien n'est enregistré
      Promise.all([fetch(chrome.runtime.getURL("designs/designs.json")).then((r) => r.json()), chrome.storage.local.get("uca_design"), chrome.storage.local.set({ [DRAFT]: sanitize(cfg) })])
        .then(([designs, s]) => {
          const design = designs.find((x) => x.id === s.uca_design) || designs[0];
          location.href = chrome.runtime.getURL(design.folder + "/agenda.html") + "?barre=" + how;
        });
    };
    const btn = (id, text, cls, fn) => { const b = el("button", cls, text); b.type = "button"; b.id = id; b.addEventListener("click", fn); return b; };
    bar.append(el("span", "", "Non enregistré"),
      btn("tbDiscard", "Annuler", "tb-b", () => { cfg = sanitize(saved); commit(); render(); }),
      btn("tbSave", "💾 Enregistrer", "tb-b tb-main", () => { saved = sanitize(cfg); save(cfg, () => chrome.storage.local.remove(DRAFT)); paintBar(); }));
    const old = document.getElementById("tbSaveBar"); if (old) old.remove();
    document.body.appendChild(bar);
    const render = () => {
      box.textContent = "";
      const top = el("div", "tb-top");
      top.append(btn("tbPreview", "👁 Voir l'aperçu", "tb-b", () => open("apercu")), btn("tbLiveEdit", "✏️ Édition en direct", "tb-b tb-main", () => open("edition")));
      box.appendChild(top);
      box.appendChild(el("p", "tb-help", "Choisis le style, place chaque bouton où tu veux, renomme-les, change leur logo, retire ceux dont tu n'as pas besoin ou ajoute les tiens. Ici, rien n'est appliqué avant « Enregistrer » (en bas à droite). « Voir l'aperçu » montre le résultat ; « Édition en direct » permet de modifier la barre à la souris."));
      paintBar();
      // style
      const styleRow = el("div", "tb-row"); styleRow.setAttribute("role", "radiogroup"); styleRow.setAttribute("aria-label", "Style de la page principale");
      [[false, "Deux lignes (barre habituelle)"], [true, "Menu burger (☰ en haut à droite, avec recherche)"]].forEach(([v, t]) => {
        const lab = el("label", "tb-radio"), r = el("input"); r.type = "radio"; r.name = "tbStyle"; r.checked = cfg.burger === v;
        r.addEventListener("change", () => { cfg.burger = v; commit(); render(); });
        lab.append(r, document.createTextNode(" " + t)); styleRow.appendChild(lab);
      });
      box.appendChild(styleRow);
      const icRow = el("div", "tb-row"), icLab = el("label", "tb-radio"), ic = el("input"); ic.type = "checkbox"; ic.id = "tbIcons"; ic.checked = cfg.icons;
      ic.addEventListener("change", () => { cfg.icons = ic.checked; commit(); });
      icLab.append(ic, document.createTextNode(" Afficher les icônes (stickers) sur les boutons")); icRow.appendChild(icLab);
      const kind = iconStyleSelect("tbIconStyle", cfg.iconStyle, (v) => { cfg.iconStyle = v; commit(); });
      kind.disabled = !cfg.icons; ic.addEventListener("change", () => { kind.disabled = !ic.checked; });
      icRow.appendChild(kind); box.appendChild(icRow);
      // modèles
      const tpl = el("div", "tb-row"), sel = el("select"); sel.setAttribute("aria-label", "Modèle prêt à l'emploi");
      sel.appendChild(Object.assign(el("option", "", "Appliquer un modèle prêt à l'emploi…"), { value: "" }));
      PRESETS.forEach((p) => sel.appendChild(Object.assign(el("option", "", p.label), { value: p.id })));
      sel.addEventListener("change", () => {
        const p = PRESETS.find((x) => x.id === sel.value); if (!p) return;
        cfg = sanitize({ ...cfg, burger: p.cfg.burger, rows_places: p.cfg.rows_places || {}, burger_places: p.cfg.burger_places || {} }); commit(); render();
      });
      tpl.appendChild(sel); box.appendChild(tpl);
      if (!cfg.burger) {
        const fr = el("div", "tb-row"), lab = el("label", "", "Boutons sur la première ligne : "), n = el("input"); n.type = "number"; n.min = "0"; n.max = "12"; n.value = String(cfg.firstRow); n.style.width = "70px";
        n.addEventListener("change", () => { cfg.firstRow = parseInt(n.value, 10) || 0; commit(); });
        lab.appendChild(n); fr.appendChild(lab); box.appendChild(fr);
      }
      if (cfg.burger) {   // l'ordre du menu ☰, à part : de haut en bas comme dans le menu
        const inMenu = allActions(cfg).filter((a) => placeOf(cfg, a) === "menu" && !(a.id === "import" && !window.UCA_APP));
        box.appendChild(el("h3", "tb-h3", "Ordre dans le menu ☰ (de haut en bas)"));
        if (!inMenu.length) box.appendChild(el("p", "tb-help", "Aucun bouton dans le menu pour le moment : choisis « Dans le menu ☰ » ci-dessous."));
        box.appendChild(orderList("tbMenuOrder", "dans le menu", inMenu, (id, target, before, title) => {
          cfg.order = movedOrder(cfg, id, target, before); commit(); render(); refocus(box, "tbMenuOrder", id, title);
        }));
      }
      // liste des boutons
      const list = allActions(cfg), ul = el("ul", "tb-list"); ul.setAttribute("aria-label", "Boutons et liens");
      list.forEach((a, idx) => {
        const li = el("li", "tb-item");
        const o = (cfg.items[a.id] = cfg.items[a.id] || { label: "", icon: "" });
        const ic = el("input", "tb-ic"); ic.maxLength = 6; ic.value = (cfg.items[a.id] && cfg.items[a.id].icon) || a.icon; ic.setAttribute("aria-label", "Logo (emoji) de " + a.label); ic.title = "Logo (un emoji)";
        const lb = el("input", "tb-lb"); lb.maxLength = 40; lb.value = a.label; lb.setAttribute("aria-label", "Nom du bouton " + a.label);
        const pl = el("select", "tb-pl"); pl.setAttribute("aria-label", "Emplacement de " + a.label);
        const opts = cfg.burger ? [["bar", "Dans la barre"], ["menu", "Dans le menu ☰"], ["off", "Masqué"]] : [["bar", "Dans la barre"], ["off", "Masqué"]];
        opts.forEach(([v, t]) => pl.appendChild(Object.assign(el("option", "", t), { value: v })));
        pl.value = placeOf(cfg, a);
        const upd = () => { o.icon = ic.value.trim() === ACTIONS.concat(cfg.custom).find((x) => x.id === a.id).icon ? "" : cleanText(ic.value, 6); o.label = lb.value.trim() === (ACTIONS.find((x) => x.id === a.id) || {}).label ? "" : cleanText(lb.value, 40); if (a.custom) { const c = cfg.custom.find((x) => x.id === a.id); c.label = cleanText(lb.value, 40) || c.label; c.icon = cleanText(ic.value, 6) || c.icon; } commit(); };
        ic.addEventListener("change", upd); lb.addEventListener("change", upd);
        pl.addEventListener("change", () => { const k = cfg.burger ? "burger_places" : "rows_places"; cfg[k] = { ...cfg[k], [a.id]: pl.value }; commit(); });
        const mv = (dir) => { const ids = list.map((x) => x.id); const j = idx + dir; if (j < 0 || j >= ids.length) return; [ids[idx], ids[j]] = [ids[j], ids[idx]]; cfg.order = ids; commit(); render(); };
        const up = el("button", "tb-b", "↑"); up.type = "button"; up.setAttribute("aria-label", "Monter " + a.label); up.addEventListener("click", () => mv(-1));
        const dn = el("button", "tb-b", "↓"); dn.type = "button"; dn.setAttribute("aria-label", "Descendre " + a.label); dn.addEventListener("click", () => mv(1));
        li.append(ic, lb, pl, up, dn);
        if (a.custom) {
          const del = el("button", "tb-b tb-del", "Supprimer"); del.type = "button"; del.setAttribute("aria-label", "Supprimer " + a.label);
          del.addEventListener("click", () => { cfg.custom = cfg.custom.filter((x) => x.id !== a.id); commit(); render(); });
          li.appendChild(del);
        }
        const desc = el("div", "tb-desc", a.desc || ""); li.appendChild(desc);
        ul.appendChild(li);
      });
      box.appendChild(ul);
      // ajout d'un bouton
      box.appendChild(el("h3", "tb-h3", "Ajouter un bouton"));
      const f = el("form", "tb-add");
      const fi = el("input"); fi.placeholder = "Logo"; fi.maxLength = 6; fi.style.width = "70px"; fi.setAttribute("aria-label", "Logo (emoji) du nouveau bouton");
      const fl = el("input"); fl.placeholder = "Nom du bouton"; fl.maxLength = 40; fl.required = true; fl.setAttribute("aria-label", "Nom du nouveau bouton");
      const fd = el("input"); fd.placeholder = "Description (affichée dans le menu)"; fd.maxLength = 160; fd.setAttribute("aria-label", "Description du nouveau bouton");
      const fu = el("input"); fu.type = "url"; fu.placeholder = "Lien (https://…)"; fu.required = true; fu.maxLength = 500; fu.setAttribute("aria-label", "Lien du nouveau bouton");
      const fb = el("button", "tb-b", "Ajouter"); fb.type = "submit";
      f.append(fi, fl, fd, fu, fb);
      let warned = "";
      const verdict = el("p", "tb-help"); verdict.id = "tbLinkVerdict"; verdict.setAttribute("role", "alert"); verdict.hidden = true;
      const showCheck = (chk) => {
        verdict.hidden = chk.level === "ok"; verdict.textContent = "";
        const t = el("strong", "", chk.level === "block" ? "⛔ Lien refusé, il ressemble à une arnaque :" : "⚠ Lien douteux, vérifie-le bien :"); verdict.appendChild(t);
        const ul2 = el("ul"); chk.reasons.forEach((r) => ul2.appendChild(el("li", "", r))); verdict.appendChild(ul2);
        if (chk.level === "warn") verdict.appendChild(el("span", "", "Si tu es sûr de toi, clique sur « Ajouter quand même »."));
      };
      fu.addEventListener("input", () => { warned = ""; fb.textContent = "Ajouter"; fu.setCustomValidity(""); verdict.hidden = true; });
      f.addEventListener("submit", (e) => {
        e.preventDefault();
        const url = safeUrl(fu.value);
        if (!url) { fu.setCustomValidity("Lien http(s) uniquement"); fu.reportValidity(); return; }
        const chk = linkCheck(url);
        if (chk.level === "block") { fu.setCustomValidity("Lien refusé : " + chk.reasons[0]); fu.reportValidity(); showCheck(chk); return; }
        if (chk.level === "warn" && warned !== url) { warned = url; showCheck(chk); fb.textContent = "Ajouter quand même"; return; }
        fu.setCustomValidity("");
        cfg.custom = (cfg.custom || []).concat({ id: "c-" + Date.now().toString(36), label: fl.value, icon: fi.value || "⭐", desc: fd.value, url });
        cfg = sanitize(cfg); commit(); render();
      });
      box.appendChild(f); box.appendChild(verdict);
      const reset = el("button", "tb-b", "Tout remettre par défaut"); reset.type = "button";
      reset.addEventListener("click", () => { cfg = sanitize({}); commit(); render(); });
      box.appendChild(reset);
    };
    render();
  });
}

if (typeof document !== "undefined" && document.getElementById) {   // page Réglages : l'éditeur
  const startEditor = () => { const box = document.getElementById("toolbarEditor"); if (box && window.chrome && chrome.storage) buildEditor(box); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startEditor); else startEditor();
}
root.UCA_TOOLBAR = { KEY, SHORTCUTS_KEY, ACTIONS, PRESETS, sanitize, sanitizeShortcuts, comboFromEvent, isReservedShortcut, allActions, placeOf, safeUrl, linkCheck, buildEditor, apply: () => { apply(); }, _cfg: () => cfgNow };
if (typeof document !== "undefined" && document.getElementById && document.getElementById("periodLabel") && document.querySelector("header")) {   // seulement dans l'agenda
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
}
})(typeof self !== "undefined" ? self : window);
