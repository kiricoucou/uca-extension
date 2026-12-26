/* Injecté par background.js uniquement lorsque le verrou par code est activé et le site ciblé. */
(function () {
"use strict";
if (document.getElementById("ucaVerrouSiteOverlay")) return;

const ov = document.createElement("div");
ov.id = "ucaVerrouSiteOverlay";
ov.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#0f172a;color:#f8fafc;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;font:16px/1.5 system-ui,-apple-system,sans-serif;";

const card = document.createElement("div");
card.style.cssText = "background:#1e293b;border:1px solid #334155;border-radius:18px;padding:28px 24px;max-width:440px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.6);";

const h = document.createElement("h1");
h.textContent = "🔒 Accès bloqué par le propriétaire";
h.style.cssText = "margin:0 0 10px;font-size:21px;color:#fff;";

const p = document.createElement("p");
p.textContent = "L'accès à ce site est verrouillé depuis l'extension Emploi du temps UCA. Saisis le code de sécurité pour déverrouiller cet onglet.";
p.style.cssText = "margin:0 0 16px;color:#cbd5e1;font-size:14px;";

const form = document.createElement("form");
const inp = document.createElement("input");
inp.type = "password"; inp.id = "ucaVerrouSiteInput"; inp.placeholder = "Code de sécurité"; inp.autocomplete = "off";
inp.style.cssText = "width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid #475569;background:#0f172a;color:#fff;font:inherit;";

const err = document.createElement("div");
err.id = "ucaVerrouSiteErr";
err.style.cssText = "color:#fca5a5;font-size:13px;font-weight:700;min-height:18px;margin-top:8px;";

const btn = document.createElement("button");
btn.type = "submit"; btn.textContent = "Déverrouiller cet onglet";
btn.style.cssText = "margin-top:10px;width:100%;padding:10px 14px;border:none;border-radius:10px;background:#2563eb;color:#fff;font:inherit;font-weight:700;cursor:pointer;";

form.append(inp, err, btn);
card.append(h, p, form);
ov.appendChild(card);

form.addEventListener("submit", (e) => {
  e.preventDefault();
  chrome.runtime.sendMessage({ type: "UCA_VERROU_UNLOCK_SITE", code: inp.value }, (res) => {
    if (res && res.ok) { ov.remove(); document.documentElement.style.overflow = ""; }
    else { err.textContent = (res && res.error) || "Code incorrect."; inp.select(); }
  });
});

(document.documentElement || document.body).appendChild(ov);
document.documentElement.style.overflow = "hidden";
inp.focus();
chrome.runtime.sendMessage({ type: "UCA_TR", texts: [h.textContent, p.textContent, inp.placeholder, btn.textContent] }, (r) => {   // dans la langue choisie
  if (chrome.runtime.lastError || !r || !r.texts) return;
  [h.textContent, p.textContent, inp.placeholder, btn.textContent] = r.texts;
});
})();
