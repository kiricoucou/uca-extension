/* Paramètres, ordinateur seulement : menu ☰ en haut à gauche avec le sommaire cliquable et une recherche.
   Menu ouvert, la page est décalée vers la droite (rien ne se chevauche) ; le bouton ☰ devient une croix animée pour fermer.
   Le sommaire est lu dans les <h2> de la page : les sections ajoutées plus tard par settings.js y entrent aussi. */
(function () {
  "use strict";
  const WIDE = window.matchMedia("(min-width: 821px)");
  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)");
  const PANEL_W = 290;
  let btn, panel, search, list, open = false, built = false, entries = [];


  /* Icônes (traits, 24×24) : la première règle dont le motif correspond au titre de la section l'emporte. */
  const P = (d) => d.map((x) => x.startsWith("<") ? x : '<path d="' + x + '"/>').join("");
  const ICONS = [
    [/statut|etat des sites/, P(["M22 12h-4l-3 9L9 3l-3 9H2"])],
    [/actualit|annonce/, P(["M4 5h13a1 1 0 011 1v13a2 2 0 002 2H6a2 2 0 01-2-2V5z", "M18 9h2a1 1 0 011 1v9a2 2 0 01-2 2", "M8 9h6M8 13h6M8 17h4"])],
    [/page principale|boutons|barre/, P(["M3 4h18v5H3z", "M3 13h8v7H3z", "M15 13h6v7h-6z"])],
    [/design automatique|theme auto/, P(["M12 3v18", "M12 3a9 9 0 010 18", "M12 3a9 9 0 000 18"])],
    [/affichage|apparence|vue/, P(["M2 4h20v13H2z", "M8 21h8M12 17v4"])],
    [/design|couleur|palette/, P(["M12 3a9 9 0 100 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.3A3.7 3.7 0 0022 11 9 9 0 0012 3z", '<circle cx="7.5" cy="11" r="1"/>', '<circle cx="11" cy="7" r="1"/>', '<circle cx="16" cy="8" r="1"/>'])],
    [/coeff|note|moyenne|moodle/, P(["M4 20V11", "M10 20V4", "M16 20v-9", "M22 20H2"])],
    [/comptes?\s*&|session|ami/, P(["M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2", '<circle cx="9" cy="7" r="4"/>', "M23 21v-2a4 4 0 00-3-3.87", "M16 3.13a4 4 0 010 7.75"])],
    [/comptes$/, P(["M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2", '<circle cx="9" cy="7" r="4"/>', "M23 21v-2a4 4 0 00-3-3.87", "M16 3.13a4 4 0 010 7.75"])],
    [/^compte|profil|deconnexion/, P(["M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2", '<circle cx="12" cy="7" r="4"/>'])],
    [/partage|telephone|mobile/, P(["M7 2h10a2 2 0 012 2v16a2 2 0 01-2 2H7a2 2 0 01-2-2V4a2 2 0 012-2z", "M12 18h.01", "M9 8l3-3 3 3M12 5v8"])],
    [/rappel|synchro|cloche|notification/, P(["M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9", "M13.7 21a2 2 0 01-3.4 0"])],
    [/alerte|absence|avert/, P(["M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z", "M12 9v4M12 17h.01"])],
    [/mise.? a jour|version|nouveaute/, P(["M21 12a9 9 0 11-3-6.7", "M21 3v6h-6"])],
    [/diagnostic|depann|erreur|probleme/, P(["M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z"])],
    [/donnee|sauvegarde|export|import|stockage/, P(["M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3z", "M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5", "M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"])],
    [/confidential|securite|vie privee/, P(["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z", "M9 12l2 2 4-4"])],
    [/langue|region/, P(['<circle cx="12" cy="12" r="10"/>', "M2 12h20", "M12 2a15 15 0 010 20", "M12 2a15 15 0 000 20"])],
    [/lien|aide|a propos/, P(["M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7", "M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7"])],
  ];
  const FALLBACK = P(["M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z", "M14 2v6h6", "M8 13h8M8 17h5"]);
  const SEARCH = P(['<circle cx="11" cy="11" r="7"/>', "M21 21l-4.3-4.3"]);
  const LIST = P(["M8 6h13M8 12h13M8 18h13", "M3 6h.01M3 12h.01M3 18h.01"]);
  const svg = (inner) => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + inner + "</svg>";
  const plain = (t) => String(t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const iconFor = (label) => { const k = plain(label); const hit = ICONS.find(([re]) => re.test(k)); return svg(hit ? hit[1] : FALLBACK); };

  const css = `
#snavBtn{position:fixed;top:14px;left:14px;z-index:70;width:44px;height:44px;border-radius:12px;border:1px solid var(--border);background:var(--surface);color:var(--text);cursor:pointer;display:none;align-items:center;justify-content:center;padding:0;box-shadow:0 2px 8px rgba(0,0,0,.15);}
#snavBtn:focus-visible,#snavSearch:focus-visible,#snavList a:focus-visible{outline:2px solid var(--focus);outline-offset:2px;}
#snavBtn .bars{position:relative;width:20px;height:14px;display:block;}
#snavBtn .bars i{position:absolute;left:0;width:20px;height:2.5px;border-radius:2px;background:currentColor;transition:transform .3s ease,opacity .2s ease,top .3s ease;}
#snavBtn .bars i:nth-child(1){top:0}#snavBtn .bars i:nth-child(2){top:5.75px}#snavBtn .bars i:nth-child(3){top:11.5px}
#snavBtn[aria-expanded="true"] .bars i:nth-child(1){top:5.75px;transform:rotate(45deg)}
#snavBtn[aria-expanded="true"] .bars i:nth-child(2){opacity:0;transform:scaleX(0)}
#snavBtn[aria-expanded="true"] .bars i:nth-child(3){top:5.75px;transform:rotate(-45deg)}
#snavBtn[aria-expanded="true"]{transform:rotate(90deg);transition:transform .3s ease;}
#snavBtn[aria-expanded="false"]{transition:transform .3s ease;}
#snav{position:fixed;top:0;left:0;bottom:0;width:${PANEL_W}px;z-index:60;display:none;flex-direction:column;background:var(--surface);color:var(--text);border-right:1px solid var(--border);box-shadow:4px 0 18px rgba(0,0,0,.12);padding:70px 14px 14px;transform:translateX(-100%);transition:transform .3s ease;}
#snav.open{transform:none;}
#snav h2{margin:0 0 10px;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--text-dim);}
#snavSearch{font:inherit;width:100%;color:var(--text);background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:9px 12px;margin:0 0 10px;}
#snavList{list-style:none;margin:0;padding:0;overflow-y:auto;flex:1;}
#snavList li{margin:0}
#snavList a{display:flex;align-items:center;gap:11px;padding:9px 12px;border-radius:10px;color:var(--text);text-decoration:none;font-weight:500;overflow-wrap:anywhere;}
#snavList a:hover{background:var(--bg);}
#snavList a svg{flex:none;color:var(--text-dim);transition:color .15s,transform .2s;}
#snavList a:hover svg{color:var(--focus);transform:scale(1.12);}
#snavList a.cur svg{color:var(--focus);}
#snavList a .t{min-width:0;}
#snav h2{display:flex;align-items:center;gap:8px;}
#snavSearchWrap{position:relative;margin:0 0 10px;}
#snavSearchWrap svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);color:var(--text-dim);pointer-events:none;}
#snavSearchWrap #snavSearch{margin:0;padding-left:38px;}
#snavEmpty{display:flex;align-items:center;gap:8px;}
#snavEmpty[hidden]{display:none;}
#snavList a.cur{background:var(--bg);color:var(--focus);font-weight:700;}
#snavEmpty{color:var(--text-dim);padding:8px 12px;margin:0;}
body.snav-on{transition:padding-left .3s ease;}
body.snav-open{padding-left:${PANEL_W}px;}
body.snav-open .tb-savebar{right:16px;}
@media (min-width:821px){#snavBtn,#snav{display:flex;}}
@media (max-width:820px){#snavBtn,#snav{display:none!important;}body.snav-open{padding-left:0;}}
@media (prefers-reduced-motion:reduce){#snavBtn .bars i,#snav,body.snav-on,#snavBtn{transition:none!important;}}
`;

  function slug(i) { return "snav-sec-" + i; }

  function collect() {
    const heads = Array.from(document.querySelectorAll("main section > h2"));
    entries = heads.map((h, i) => {
      const sec = h.parentElement;
      if (!sec.id) sec.id = slug(i);
      return { id: sec.id, label: (h.textContent || "").replace(/\s+/g, " ").trim(), sec };
    }).filter((e) => e.label && !e.sec.hidden && e.sec.offsetParent !== null);
  }

  function render() {
    if (!list) return;
    collect();
    const q = (search.value || "").trim().toLowerCase();
    const shown = entries.filter((e) => !q || e.label.toLowerCase().includes(q));
    list.textContent = "";
    shown.forEach((e) => {
      const li = document.createElement("li"), a = document.createElement("a");
      a.href = "#" + e.id; a.dataset.target = e.id;
      a.insertAdjacentHTML("afterbegin", iconFor(e.label));   // SVG interne, jamais issu de la page
      const tx = document.createElement("span"); tx.className = "t"; tx.textContent = e.label; a.appendChild(tx);
      a.addEventListener("click", (ev) => { ev.preventDefault(); go(e.id); });
      li.appendChild(a); list.appendChild(li);
    });
    const empty = document.getElementById("snavEmpty");
    empty.hidden = shown.length > 0;
    markCurrent();
  }

  function go(id) {
    const t = document.getElementById(id);
    if (!t) return;
    t.scrollIntoView({ behavior: REDUCED.matches ? "auto" : "smooth", block: "start" });
    try { history.replaceState(null, "", "#" + id); } catch (e) { /* page d'extension : sans effet */ }
    t.setAttribute("tabindex", "-1"); t.focus({ preventScroll: true });
  }

  function markCurrent() {
    if (!open || !list) return;
    let cur = null;
    for (const e of entries) { if (e.sec.getBoundingClientRect().top <= 120) cur = e.id; }
    list.querySelectorAll("a").forEach((a) => a.classList.toggle("cur", a.dataset.target === cur));
  }

  function setOpen(v) {
    open = !!v && WIDE.matches;
    btn.setAttribute("aria-expanded", String(open));
    btn.setAttribute("aria-label", open ? "Fermer le sommaire" : "Ouvrir le sommaire");
    btn.title = open ? "Fermer le sommaire" : "Sommaire des paramètres";
    panel.classList.toggle("open", open);
    panel.setAttribute("aria-hidden", String(!open));
    if (open) panel.removeAttribute("inert"); else panel.setAttribute("inert", "");
    document.body.classList.toggle("snav-open", open);
    if (open) { render(); setTimeout(() => search.focus({ preventScroll: true }), 50); } else if (panel.contains(document.activeElement)) btn.focus();
    try { sessionStorage.setItem("uca_snav_open", open ? "1" : "0"); } catch (e) { /* ignoré */ }
  }

  function build() {
    if (built || !document.body) return;
    built = true;
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    document.body.classList.add("snav-on");

    btn = document.createElement("button");
    btn.id = "snavBtn"; btn.type = "button"; btn.setAttribute("aria-controls", "snav"); btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", "Ouvrir le sommaire"); btn.title = "Sommaire des paramètres";
    btn.innerHTML = '<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>';
    btn.addEventListener("click", () => setOpen(!open));

    panel = document.createElement("nav");
    panel.id = "snav"; panel.setAttribute("aria-label", "Sommaire des paramètres"); panel.setAttribute("inert", "");
    const h = document.createElement("h2"); h.insertAdjacentHTML("afterbegin", svg(LIST)); h.appendChild(document.createTextNode("Sommaire"));
    search = document.createElement("input");
    search.id = "snavSearch"; search.type = "search"; search.placeholder = "Rechercher un réglage…"; search.setAttribute("aria-label", "Rechercher dans le sommaire"); search.autocomplete = "off";
    list = document.createElement("ul"); list.id = "snavList";
    const empty = document.createElement("p"); empty.id = "snavEmpty"; empty.hidden = true; empty.textContent = "Aucune section trouvée.";
    const sw = document.createElement("div"); sw.id = "snavSearchWrap"; sw.insertAdjacentHTML("afterbegin", svg(SEARCH)); sw.appendChild(search);
    panel.append(h, sw, list, empty);
    document.body.append(btn, panel);

    search.addEventListener("input", render);
    search.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { const a = list.querySelector("a"); if (a) { e.preventDefault(); go(a.dataset.target); } }
      if (e.key === "ArrowDown") { const a = list.querySelector("a"); if (a) { e.preventDefault(); a.focus(); } }
    });
    panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } });
    window.addEventListener("scroll", markCurrent, { passive: true });
    WIDE.addEventListener("change", () => { if (!WIDE.matches) setOpen(false); });
    // sections ajoutées ou masquées après coup (comptes, annonces, barre…)
    let t = null;
    new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { if (open) render(); }, 200); }).observe(document.querySelector("main") || document.body, { childList: true, subtree: true });

    let was = false; try { was = sessionStorage.getItem("uca_snav_open") === "1"; } catch (e) { /* ignoré */ }
    if (was && WIDE.matches) setOpen(true); else setOpen(false);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
