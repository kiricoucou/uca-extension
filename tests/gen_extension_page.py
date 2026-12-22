"""Génère extension/index.html (page de téléchargement du ZIP de l'extension, mode développeur Chrome)
à partir du style de telecharger/index.html, et extension/uca-extension-chrome.zip (paquet sans aucune donnée perso).

Usage : python -I -X utf8 tests/gen_extension_page.py
"""
import hashlib
import json
import re
import subprocess
import sys
import shutil
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "extension"
ZIP = "uca-extension-chrome.zip"
# Vrais logos des trois systèmes (Windows : quatre carreaux ; Apple et Tux : Simple Icons, domaine public CC0). Remplis par currentColor sauf Windows.
OS_LOGO = {
    "windows": '<svg viewBox="0 0 88 88" role="img" aria-label="Logo Windows" xmlns="http://www.w3.org/2000/svg"><path fill="#0078D4" d="M0 12.4 35.7 7.6V42.2H0zM39.8 7 88 0v42.2H39.8zM0 45.8h35.7v34.6L0 75.6zM39.8 45.8H88V88L39.8 81.1z"/></svg>',
    "macos": '<svg viewBox="0 0 24 24" role="img" aria-label="Logo Apple" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>',
    "linux": '<svg viewBox="0 0 24 24" role="img" aria-label="Logo Linux (Tux)" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M12.504 0c-.155 0-.315.008-.48.021-4.226.333-3.105 4.807-3.17 6.298-.076 1.092-.3 1.953-1.05 3.02-.885 1.051-2.127 2.75-2.716 4.521-.278.832-.41 1.684-.287 2.489a.424.424 0 00-.11.135c-.26.268-.45.6-.663.839-.199.199-.485.267-.797.4-.313.136-.658.269-.864.68-.09.189-.136.394-.132.602 0 .199.027.4.055.536.058.399.116.728.04.97-.249.68-.28 1.145-.106 1.484.174.334.535.47.94.601.81.2 1.91.135 2.774.6.926.466 1.866.67 2.616.47.526-.116.97-.464 1.208-.946.587-.003 1.23-.269 2.26-.334.699-.058 1.574.267 2.577.2.025.134.063.198.114.333l.003.003c.391.778 1.113 1.132 1.884 1.071.771-.06 1.592-.536 2.257-1.306.631-.765 1.683-1.084 2.378-1.503.348-.199.629-.469.649-.853.023-.4-.2-.811-.714-1.376v-.097l-.003-.003c-.17-.2-.25-.535-.338-.926-.085-.401-.182-.786-.492-1.046h-.003c-.059-.054-.123-.067-.188-.135a.357.357 0 00-.19-.064c.431-1.278.264-2.55-.173-3.694-.533-1.41-1.465-2.638-2.175-3.483-.796-1.005-1.576-1.957-1.56-3.368.026-2.152.236-6.133-3.544-6.139zm.529 3.405h.013c.213 0 .396.062.584.198.19.135.33.332.438.533.105.259.158.459.166.724 0-.02.006-.04.006-.06v.105a.086.086 0 01-.004-.021l-.004-.024a1.807 1.807 0 01-.15.706.953.953 0 01-.213.335.71.71 0 00-.088-.042c-.104-.045-.198-.064-.284-.133a1.312 1.312 0 00-.22-.066c.05-.06.146-.133.183-.198.053-.128.082-.264.088-.402v-.02a1.21 1.21 0 00-.061-.4c-.045-.134-.101-.2-.183-.333-.084-.066-.167-.132-.267-.132h-.016c-.093 0-.176.03-.262.132a.8.8 0 00-.205.334 1.18 1.18 0 00-.09.4v.019c.002.089.008.179.02.267-.193-.067-.438-.135-.607-.202a1.635 1.635 0 01-.018-.2v-.02a1.772 1.772 0 01.15-.768c.082-.22.232-.406.43-.533a.985.985 0 01.594-.2zm-2.962.059h.036c.142 0 .27.048.399.135.146.129.264.288.344.465.09.199.14.4.153.667v.004c.007.134.006.2-.002.266v.08c-.03.007-.056.018-.083.024-.152.055-.274.135-.393.2.012-.09.013-.18.003-.267v-.015c-.012-.133-.04-.2-.082-.333a.613.613 0 00-.166-.267.248.248 0 00-.183-.064h-.021c-.071.006-.13.04-.186.132a.552.552 0 00-.12.27.944.944 0 00-.023.33v.015c.012.135.037.2.08.334.046.134.098.2.166.268.01.009.02.018.034.024-.07.057-.117.07-.176.136a.304.304 0 01-.131.068 2.62 2.62 0 01-.275-.402 1.772 1.772 0 01-.155-.667 1.759 1.759 0 01.08-.668 1.43 1.43 0 01.283-.535c.128-.133.26-.2.418-.2zm1.37 1.706c.332 0 .733.065 1.216.399.293.2.523.269 1.052.468h.003c.255.136.405.266.478.399v-.131a.571.571 0 01.016.47c-.123.31-.516.643-1.063.842v.002c-.268.135-.501.333-.775.465-.276.135-.588.292-1.012.267a1.139 1.139 0 01-.448-.067 3.566 3.566 0 01-.322-.198c-.195-.135-.363-.332-.612-.465v-.005h-.005c-.4-.246-.616-.512-.686-.71-.07-.268-.005-.47.193-.6.224-.135.38-.271.483-.336.104-.074.143-.102.176-.131h.002v-.003c.169-.202.436-.47.839-.601.139-.036.294-.065.466-.065zm2.8 2.142c.358 1.417 1.196 3.475 1.735 4.473.286.534.855 1.659 1.102 3.024.156-.005.33.018.513.064.646-1.671-.546-3.467-1.089-3.966-.22-.2-.232-.335-.123-.335.59.534 1.365 1.572 1.646 2.757.13.535.16 1.104.021 1.67.067.028.135.06.205.067 1.032.534 1.413.938 1.23 1.537v-.043c-.06-.003-.12 0-.18 0h-.016c.151-.467-.182-.825-1.065-1.224-.915-.4-1.646-.336-1.77.465-.008.043-.013.066-.018.135-.068.023-.139.053-.209.064-.43.268-.662.669-.793 1.187-.13.533-.17 1.156-.205 1.869v.003c-.02.334-.17.838-.319 1.35-1.5 1.072-3.58 1.538-5.348.334a2.645 2.645 0 00-.402-.533 1.45 1.45 0 00-.275-.333c.182 0 .338-.03.465-.067a.615.615 0 00.314-.334c.108-.267 0-.697-.345-1.163-.345-.467-.931-.995-1.788-1.521-.63-.4-.986-.87-1.15-1.396-.165-.534-.143-1.085-.015-1.645.245-1.07.873-2.11 1.274-2.763.107-.065.037.135-.408.974-.396.751-1.14 2.497-.122 3.854a8.123 8.123 0 01.647-2.876c.564-1.278 1.743-3.504 1.836-5.268.048.036.217.135.289.202.218.133.38.333.59.465.21.201.477.335.876.335.039.003.075.006.11.006.412 0 .73-.134.997-.268.29-.134.52-.334.74-.4h.005c.467-.135.835-.402 1.044-.7zm2.185 8.958c.037.6.343 1.245.882 1.377.588.134 1.434-.333 1.791-.765l.211-.01c.315-.007.577.01.847.268l.003.003c.208.199.305.53.391.876.085.4.154.78.409 1.066.486.527.645.906.636 1.14l.003-.007v.018l-.003-.012c-.015.262-.185.396-.498.595-.63.401-1.746.712-2.457 1.57-.618.737-1.37 1.14-2.036 1.191-.664.053-1.237-.2-1.574-.898l-.005-.003c-.21-.4-.12-1.025.056-1.69.176-.668.428-1.344.463-1.897.037-.714.076-1.335.195-1.814.12-.465.308-.797.641-.984l.045-.022zm-10.814.049h.01c.053 0 .105.005.157.014.376.055.706.333 1.023.752l.91 1.664.003.003c.243.533.754 1.064 1.189 1.637.434.598.77 1.131.729 1.57v.006c-.057.744-.48 1.148-1.125 1.294-.645.135-1.52.002-2.395-.464-.968-.536-2.118-.469-2.857-.602-.369-.066-.61-.2-.723-.4-.11-.2-.113-.602.123-1.23v-.004l.002-.003c.117-.334.03-.752-.027-1.118-.055-.401-.083-.71.043-.94.16-.334.396-.4.69-.533.294-.135.64-.202.915-.47h.002v-.002c.256-.268.445-.601.668-.838.19-.201.38-.336.663-.336zm7.159-9.074c-.435.201-.945.535-1.488.535-.542 0-.97-.267-1.28-.466-.154-.134-.28-.268-.373-.335-.164-.134-.144-.333-.074-.333.109.016.129.134.199.2.096.066.215.2.36.333.292.2.68.467 1.167.467.485 0 1.053-.267 1.398-.466.195-.135.445-.334.648-.467.156-.136.149-.267.279-.267.128.016.034.134-.147.332a8.097 8.097 0 01-.69.468zm-1.082-1.583V5.64c-.006-.02.013-.042.029-.05.074-.043.18-.027.26.004.063 0 .16.067.15.135-.006.049-.085.066-.135.066-.055 0-.092-.043-.141-.068-.052-.018-.146-.008-.163-.065zm-.551 0c-.02.058-.113.049-.166.066-.047.025-.086.068-.14.068-.05 0-.13-.02-.136-.068-.01-.066.088-.133.15-.133.08-.031.184-.047.259-.005.019.009.036.03.03.05v.02h.003z"/></svg>',
}
DL = '<svg viewBox="0 0 24 24"><path d="M12 3v12M6 11l6 6 6-6M4 21h16"/></svg>'

BOTH_JS_UNUSED = """  var both = document.getElementById("dlBoth");
  if (both) both.addEventListener("click", function (e) {
    e.preventDefault();
    document.querySelectorAll("#choix a[data-dl]").forEach(function (a, k) { setTimeout(function () { a.click(); }, k * 900); });
  });
"""

BODY = """<body>
<div class="blob b1"></div><div class="blob b2"></div>
<div class="wrap">
  <header><img src="../app/icons/icon-192.png" alt="">My UCA<a class="small" href="../">Site de l'extension →</a></header>

  <div class="hero">
    <div>
      <div class="tag"><i></i>Chrome · Edge · Brave · Firefox · <span id="ver">dernière version</span></div>
      <h1>L'extension,<br><span>en un ZIP.</span></h1>
      <p class="lead">Télécharge le fichier, décompresse-le, ajoute-le à ton navigateur : ton emploi du temps, tes notes et tes absences de l'UCA, sans compte et sans serveur tiers.</p>
      <p id="macNote" role="note" style="margin:14px 0 0;padding:10px 14px;border-radius:12px;background:rgba(127,127,127,.15);font-size:14.5px;line-height:1.45"><b>Sur Mac, Safari n'est pas disponible.</b> Installe <a href="https://www.google.com/chrome/" rel="noopener">Google Chrome</a> (gratuit) pour profiter de l'extension au maximum.</p>
      <div class="cta">
        <a class="dl" id="dlTop" href="@ZIP@" download data-zip-choix>
          @DL@
          <span>Télécharger le ZIP<small id="size">Choisis ton navigateur · <span class="sz" data-sz="zip">?</span></small></span>
        </a>
        <a class="ghost" href="#installer">Comment l'ajouter ?</a>
      </div>
      <p class="meta">ZIP propre : uniquement le code de l'extension, <b>aucune donnée personnelle</b> (les données Odin restent dans le navigateur de chacun). Code source ouvert sur <a href="https://github.com/kiricoucou/uca-extension">GitHub</a>.</p>
    </div>
    <div>
      <div class="phone"><div class="screen" id="screen">
        <img class="on" src="../telecharger/shots/agenda-studio.webp" alt="Agenda du jour">
        <img src="../telecharger/shots/home-studio.webp" alt="Accueil avec le statut des services" loading="lazy">
        <img src="../telecharger/shots/agenda-carnet.webp" alt="Agenda, design Carnet" loading="lazy">
        <img src="../telecharger/shots/agenda-professionnel.webp" alt="Agenda, design Professionnel" loading="lazy">
      </div></div>
      <div class="dots" id="dots"></div>
    </div>
  </div>

  <section class="reveal" id="choix">
    <h2>Que veux-tu télécharger ?</h2>
    <p class="sub">L'extension pour ton ordinateur, l'application pour ton téléphone Android, ou les deux d'un coup.</p>
    <div class="grid">
      <div class="card"><div class="ic">💻</div><h3>Extension (ZIP)</h3><p>Chrome, Edge, Brave, à ajouter en mode développeur.</p><p class="btn-row"><a class="ghost" data-dl="zip" href="@ZIP@" download>Télécharger le ZIP · <span class="sz" data-sz="zip">?</span></a></p></div>
      <div class="card"><div class="ic">📱</div><h3>Application (APK)</h3><p>Android 7 ou plus récent, se connecte seule à Odin.</p><p class="btn-row"><a class="ghost" data-dl="apk" href="https://github.com/kiricoucou/uca-extension/raw/main/EdtUca.apk" download>Télécharger l'APK · <span class="sz" data-sz="apk">?</span></a></p></div>
      <div class="card"><div class="ic">📦</div><h3>Les deux</h3><p>Le ZIP et l'APK l'un après l'autre (autorise les téléchargements multiples si le navigateur le demande).</p><p class="btn-row"><a class="dl" id="dlBoth" href="#choix">Tout télécharger · <span class="sz" data-sz="both">?</span></a></p></div>
    </div>
  </section>

  <section class="reveal" id="installateurs">
    <h2>Installateurs automatiques</h2>
    <p class="sub">Une fenêtre te guide : où installer, où télécharger, quels navigateurs (un ou plusieurs), barre de progression. Sans droits administrateur, ils récupèrent la dernière version, ferment tes navigateurs (après ton accord), puis ouvrent la page de connexion de l'extension et une page de remerciement. Sur Windows, lance-le en administrateur (clic droit, « Exécuter en tant qu'administrateur ») pour qu'il installe tout seul : navigateurs fermés automatiquement, Firefox Developer/Nightly/ESR installé pour tous les profils. À la fin, l'assistant affiche le dossier de l'extension avec « Copier le chemin » et « Ouvrir le dossier » (s'il est introuvable : Affichage &gt; Afficher &gt; Éléments masqués).</p>
    <div class="grid">
      <div class="card"><div class="ic os">@LOGO_WINDOWS@</div><h3>Windows</h3><p>Chrome, Edge, Brave, Vivaldi, Firefox. Double-clique le fichier .bat.</p><p class="btn-row"><a class="dl" href="installer-windows.bat" download>Installateur Windows</a></p></div>
      <div class="card"><div class="ic os">@LOGO_MACOS@</div><h3>macOS</h3><p>Chrome, Edge, Brave, Vivaldi, Firefox. Dans le Terminal, colle : <code style="user-select:all;overflow-wrap:anywhere">bash &lt;(curl -fsSL https://kiricoucou.github.io/uca-extension/extension/installer-mac.command)</code> (ou télécharge le script et lance-le avec <code>bash</code>).</p><p class="btn-row"><a class="dl" href="installer-mac.command" download>Installateur macOS</a></p></div>
      <div class="card"><div class="ic os">@LOGO_LINUX@</div><h3>Linux</h3><p>Chromium, Chrome, Brave, Edge, Firefox. Lance <code>bash install-linux.sh</code>.</p><p class="btn-row"><a class="dl" href="install-linux.sh" download>Installateur Linux</a></p></div>
    </div>
    <p class="sub" style="margin-top:16px">Limite imposée par les navigateurs : Chrome (v137 et plus) refuse le chargement automatique d'une extension hors magasin, et Firefox standard refuse les extensions non signées de façon permanente. L'installateur le détecte, ouvre la bonne page et te guide en deux clics. Edge, Brave et Vivaldi chargent l'extension tout seuls (raccourci créé sur Windows).</p>
  </section>

  <section class="reveal" id="pilote-maj"><span id="pilotes"></span>
    <h2>Pilotes de mise à jour automatique</h2>
    <p class="sub">Une fenêtre te guide : elle retrouve toute seule le dossier de l'extension dans ton navigateur (ou le dossier mémorisé), te le montre avec « Ouvrir le dossier » puis « Valider », cherche la dernière version et remplace les fichiers s'il y en a une, avec une copie de sécurité des anciens. Sans droits administrateur : il ne touche qu'au dossier de l'extension et à lui-même. Lancé par le bouton « Télécharger et appliquer la mise à jour » de l'extension, il ouvre une console qui reste affichée jusqu'à la fin et note chaque étape (rechargement, téléchargement, copie) : c'est la preuve que c'est bien le pilote officiel. Si tu la fermes trop tôt, l'extension s'en aperçoit et te demande « Veux-tu vraiment mettre à jour ? » : oui le relance, non la laisse verrouillée. Le pilote se tient aussi à jour : une nouvelle version (par exemple la 2.6 après la 2.5) est téléchargée, vérifiée par signature et lancée, puis c'est elle qui supprime l'ancienne avant de mettre l'extension à jour. À la fin, l'assistant affiche le dossier mis à jour avec « Ouvrir le dossier » ; clique ensuite « Recharger » dans <code>chrome://extensions</code> (ou attends la vérification automatique).</p>
    <div class="grid">
      <div class="card"><div class="ic os">@LOGO_WINDOWS@</div><h3>Windows</h3><p>Chrome, Edge, Brave, Vivaldi, Firefox. Double-clique le fichier .bat.</p><p class="btn-row"><a class="dl" href="maj-extension.bat" download>Pilote Windows</a></p></div>
      <div class="card"><div class="ic os">@LOGO_MACOS@</div><h3>macOS</h3><p>Chrome, Edge, Brave, Vivaldi, Firefox. Dans le Terminal : <code>bash ~/Downloads/maj-extension.command</code> (le double-clic est bloqué par macOS).</p><p class="btn-row"><a class="dl" href="maj-extension.command" download>Pilote macOS</a></p></div>
      <div class="card"><div class="ic os">@LOGO_LINUX@</div><h3>Linux</h3><p>Chromium, Chrome, Brave, Edge, Firefox. Lance <code>bash maj-extension.sh</code>.</p><p class="btn-row"><a class="dl" href="maj-extension.sh" download>Pilote Linux</a></p></div>
    </div>
    <p class="sub" style="margin-top:16px">Firefox : le même pilote reconnaît un dossier Firefox (donne-lui le dossier : <code>maj-extension.bat "C:\\chemin\\dossier"</code>), puis clique « Recharger » dans <code>about:debugging#/runtime/this-firefox</code> : Firefox ne permet pas la mise à jour en un clic. Extension modifiée à la main (numéro de version de <code>manifest.json</code> changé, fichier différent de la version officielle) : elle se verrouille, et le même bouton lance le pilote en mode « réinstaller ». <a href="#maj">Voir la procédure détaillée</a>.</p>
  </section>

  <section class="reveal" id="installer">
    <h2>Ajouter l'extension en 2 minutes</h2>
    <p class="sub">Elle n'est pas (encore) sur le Chrome Web Store : on la charge à la main, une seule fois. Trois étapes courtes.</p>
    <a class="tuto-cta" href="../installation.html">
      <span class="tc-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="14" rx="2.5"/><path d="m10 9 5 3-5 3z" fill="currentColor"/><path d="M8 21h8"/></svg></span>
      <span class="tc-txt"><b>Voir le tutoriel en images, étape par étape</b><span>Chaque étape en vraie capture d'écran, avec une flèche sur l'endroit où cliquer.</span></span>
      <span class="tuto-big">Ouvrir le tutoriel <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
    </a>
    <div class="steps">
      <div class="step"><h3>Télécharge et décompresse</h3>
        <div class="st-body">
        <ol class="sub-steps">
          <li>Clique sur <b>« Télécharger le ZIP »</b>, en haut de cette page.</li>
          <li>Dans Téléchargements, clic droit sur le fichier, puis <b>« Extraire tout… »</b> (Mac : double-clic).</li>
          <li>Garde le dossier obtenu : <b>ne le supprime pas et ne le déplace plus</b>, Chrome le relit à chaque démarrage.</li>
        </ol>
        <details class="more"><summary>Plus de précisions</summary>
          <p>Le dossier contient directement <code>manifest.json</code>. Choisis un dossier qui t'appartient, comme <code>Bureau\\extension_uca_chrome</code> (un sous-dossier de ton Bureau), <b>pas Documents ni Bureau eux-mêmes</b> : Windows y cache un fichier <code>desktop.ini</code> que Chrome refuse.</p>
          <p>Si Chrome affiche malgré tout « desktop.ini … illegal », double-clique <code>nettoyer-dossier-extension.bat</code>, déjà présent à côté de <code>manifest.json</code>.</p>
        </details></div>
        <div class="st-art" aria-hidden="true"><svg viewBox="0 0 320 150" fill="none"><rect x="14" y="30" width="96" height="92" rx="14" fill="currentColor" opacity=".12"/><rect x="28" y="44" width="68" height="64" rx="8" stroke="currentColor" stroke-width="3"/><path d="M62 44v64" stroke="currentColor" stroke-width="3" stroke-dasharray="6 6"/><text x="62" y="134" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">.zip</text><path d="M126 76h64" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="m178 62 14 14-14 14" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M214 56h30l10 12h46a8 8 0 0 1 8 8v46a8 8 0 0 1-8 8h-86a8 8 0 0 1-8-8V64a8 8 0 0 1 8-8z" fill="currentColor" opacity=".16" stroke="currentColor" stroke-width="3"/><text x="262" y="112" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">dossier</text></svg></div></div>
      <div class="step"><h3>Active le mode développeur</h3>
        <div class="st-body">
        <ol class="sub-steps">
          <li>Dans un nouvel onglet, ouvre <code>chrome://extensions</code> (Edge : <code>edge://extensions</code>).</li>
          <li>En haut à droite, active <b>« Mode développeur »</b>.</li>
          <li>Trois boutons apparaissent : tu vas utiliser <b>« Charger l'extension non empaquetée »</b>.</li>
        </ol></div>
        <button type="button" class="shot-link" data-full="tuto/etape-2-mode-developpeur.webp" data-cap="Étape 2 : « Mode développeur » activé en haut à droite, avec les trois boutons juste dessous"><img src="tuto/etape-2-mode-developpeur.webp" width="1024" height="610" loading="lazy" alt="Page chrome://extensions avec « Mode développeur » activé en haut à droite et le bouton « Charger l'extension non empaquetée »"><span class="zoom">🔍 Agrandir</span></button></div>
      <div class="step"><h3>Charge le dossier</h3>
        <div class="st-body">
        <ol class="sub-steps">
          <li>Clique sur <b>« Charger l'extension non empaquetée »</b>.</li>
          <li>Choisis le <b>dossier</b> décompressé (pas le fichier .zip), puis <b>« Sélectionner un dossier »</b>.</li>
          <li>« Emploi du temps UCA » apparaît dans la liste : c'est installé.</li>
        </ol>
        <details class="more"><summary>Plus de précisions</summary>
          <p>Clique ensuite sur l'icône puzzle de la barre d'outils, puis sur l'épingle à côté de l'extension pour l'avoir toujours sous la main.</p>
        </details></div>
        <button type="button" class="shot-link" data-full="tuto/etape-3-choisir-le-dossier.webp" data-cap="Étape 3 : le dossier décompressé est sélectionné, clique sur « Sélectionner un dossier »"><img src="tuto/etape-3-choisir-le-dossier.webp" width="1024" height="572" loading="lazy" alt="Fenêtre « Sélectionner le répertoire de l'extension » avec le dossier décompressé sélectionné"><span class="zoom">🔍 Agrandir</span></button></div>
    </div>
    <div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="Capture agrandie" hidden>
      <button type="button" class="lb-close" id="lbClose" aria-label="Fermer">✕</button>
      <figure><img id="lbImg" alt=""><figcaption id="lbCap"></figcaption></figure>
    </div>
  </section>

  <section class="reveal">
    <h2>Ce que fait l'extension</h2>
    <p class="sub">Elle lit ton emploi du temps et tes notes directement sur Odin, avec ta propre session. Rien n'est envoyé ailleurs.</p>
    <div class="grid">
      <div class="card"><div class="ic">📅</div><h3>Emploi du temps</h3><p>Vue liste du jour, jour en blocs, 3 jours, semaine et mois.</p></div>
      <div class="card"><div class="ic">📊</div><h3>Notes et absences</h3><p>Moyennes, évolution, barème, alerte quand une note arrive.</p></div>
      <div class="card"><div class="ic">🎓</div><h3>Notes Moodle</h3><p>Cherche tes notes sur Moodle ; tu valides ou refuses chacune. <a href="../synchro-moodle.html">Mode d'emploi</a></p></div>
      <div class="card"><div class="ic">🔔</div><h3>Notifications</h3><p>Cours déplacé, salle changée ou annulé : tu es prévenu.</p></div>
      <div class="card"><div class="ic">📱</div><h3>Vers ton téléphone</h3><p>Envoie tes données à l'app (QR, lien chiffré ou fichier), sans serveur.</p></div>
      <div class="card"><div class="ic">🟢</div><h3>Statut des services</h3><p>Odin, CAS, Moodle en panne ? Tu le sais avant de perdre ton temps.</p></div>
      <div class="card"><div class="ic">🎨</div><h3>5 designs</h3><p>Studio, Anime, Professionnel, Bulletin ou Carnet : mêmes fonctions, ton style.</p></div>
    </div>
  </section>

  <section class="reveal">
    <h2>Questions</h2>
    <details><summary>Est-ce que le ZIP contient mes données ?</summary><p>Non. Le ZIP est généré depuis le code public : cours, notes et identifiants n'existent que dans le navigateur de chacun. Chaque personne démarre à vide et se connecte avec son propre compte UCA.</p></details>
    <details><summary>Et mon mot de passe ?</summary><p>Il est tapé sur la vraie page de connexion de l'UCA (CAS). L'extension ne le voit pas et ne l'enregistre pas.</p></details>
    <details><summary>Chrome affiche « Désactiver les extensions en mode développeur »</summary><p>Message normal pour toute extension chargée à la main : ferme-le sans désactiver. Ne déplace ni ne supprime le dossier décompressé, sinon l'extension disparaît.</p></details>
    <details id="desktop-ini"><summary>Chrome affiche « Cannot load extension with file or directory name desktop.ini »</summary><p>Windows a ajouté un fichier caché <code>desktop.ini</code> dans le dossier choisi (dossier personnalisé, synchronisé avec OneDrive, ou choisi à la racine de Documents/Bureau), et Chrome refuse alors de le charger. Télécharge <a href="nettoyer-dossier-extension.bat" download>nettoyer-dossier-extension.bat</a>, mets-le dans le dossier de l'extension (à côté de <code>manifest.json</code>) puis double-clique : il supprime ces fichiers. Reviens ensuite dans <code>chrome://extensions</code> et charge de nouveau le dossier. Astuce : choisis un dossier qui lui est propre, comme <code>Bureau\\extension_uca_chrome</code>, jamais Documents ou Bureau eux-mêmes. L'<a href="installer-windows.bat" download>installateur Windows</a> supprime ces fichiers tout seul.</p></details>
    <details id="maj"><summary>Comment mettre à jour ?</summary><p>Le plus simple : télécharge le script de ton système, <a href="maj-extension.bat" download>maj-extension.bat</a> (Windows), <a href="maj-extension.command" download>maj-extension.command</a> (macOS) ou <a href="maj-extension.sh" download>maj-extension.sh</a> (Linux), sans droits administrateur, et lance-le. Il retrouve tout seul le dossier de l'extension dans ton navigateur, te le montre (« Ouvrir le dossier », puis « Valider »), cherche une nouvelle version et met l'extension à jour s'il y en a une. <a href="../mise-a-jour.html">Voir la présentation, étape par étape</a>. Ensuite il te reste à cliquer « Recharger » dans <code>chrome://extensions</code> (ou à attendre la vérification automatique). À la main : retélécharge le ZIP, remplace le contenu du dossier et recharge. L'extension te prévient quand une nouvelle version existe. Le script est ajouté dans le ZIP, à côté de <code>manifest.json</code>. Firefox : le même script reconnaît un dossier Firefox (donne-lui le dossier : <code>maj-extension.bat "C:\\chemin\\dossier"</code>), télécharge le paquet Firefox, puis clique « Recharger » dans <code>about:debugging#/runtime/this-firefox</code>. Firefox ne permet pas la mise à jour en un clic.</p></details>
    <details id="linux"><summary>Linux : installation automatique sans sudo</summary><p>Télécharge <a href="install-linux.sh" download>install-linux.sh</a> puis lance <code>bash install-linux.sh</code> (ou, en une ligne : <code>curl -fsSLO https://kiricoucou.github.io/uca-extension/extension/install-linux.sh &amp;&amp; bash install-linux.sh</code>). Il te demande (dans ton explorateur de fichiers si zenity / kdialog est présent) où installer l'extension, télécharge la dernière version, puis te guide pour Chrome / Chromium / Brave / Edge. Pour Firefox il vérifie ton profil et l'édition (mode développeur), te demande l'accord, puis installe l'extension. Aucun sudo, rien n'est écrit hors de ton dossier personnel. Firefox « release » refuse de façon permanente toute extension non signée : le script prépare alors un chargement temporaire, ou utilise Firefox Developer Edition / Nightly / ESR pour une installation permanente.</p></details>
    <details><summary>Firefox, iPhone, Android ?</summary><p>Android : <a href="../telecharger/">l'application APK</a>. iPhone : <a href="../app/">la version web</a>, à ajouter à l'écran d'accueil.</p></details>
    <details><summary>C'est officiel ?</summary><p>Non. Projet étudiant indépendant, sans lien avec l'Université Clermont Auvergne.</p></details>
  </section>

  <section class="reveal">
    <div class="final">
      <h2>Prêt ?</h2>
      <p class="sub" style="margin:0 auto 6px">Gratuit, sans pub, sans compte à créer.</p>
      <div class="cta"><a class="dl" href="@ZIP@" download data-zip-choix>@DL@<span>Télécharger le ZIP<small><span class="sz" data-sz="zip">?</span></small></span></a></div>
    </div>
  </section>

  <dialog id="zipChoix" aria-labelledby="zipChoixT">
    <style>
      #zipChoix{border:0;border-radius:22px;padding:24px;width:min(420px,calc(100vw - 32px));background:var(--surface);color:var(--text);box-shadow:0 0 0 1px var(--border),0 24px 60px -20px rgba(0,0,0,.6)}
      #zipChoix::backdrop{background:rgba(0,0,0,.6)}
      #zipChoix h2{margin:0 0 4px;font-size:21px}#zipChoix p{margin:6px 0;color:var(--dim);font-size:14.5px}
      #zipChoix label{display:flex;align-items:center;gap:12px;min-height:44px;font-weight:700;cursor:pointer}
      #zipChoix input{width:20px;height:20px;accent-color:var(--accent)}
      #zipChoix .zc-a{display:flex;gap:10px;margin-top:14px}
      #zipChoix button{flex:1;min-height:48px;border-radius:14px;border:1px solid var(--border);background:transparent;color:var(--text);font:inherit;font-weight:700;cursor:pointer}
      #zipChoix button.go{background:var(--accent);border-color:var(--accent);color:var(--on)}
      #zipChoix button:disabled{opacity:.45;cursor:default}
    </style>
    <form method="dialog">
      <h2 id="zipChoixT">Sur quel navigateur ?</h2>
      <p>Coche un ou plusieurs navigateurs.</p>
      <label><input type="checkbox" value="uca-extension-chrome.zip" data-b="chrome">Chrome</label>
      <label><input type="checkbox" value="uca-extension-chrome.zip" data-b="edge">Edge</label>
      <label><input type="checkbox" value="uca-extension-chrome.zip" data-b="brave">Brave</label>
      <label><input type="checkbox" value="uca-extension-chrome.zip" data-b="vivaldi">Vivaldi</label>
      <label><input type="checkbox" value="uca-extension-firefox.zip" data-b="firefox">Firefox</label>
      <p>Chrome, Edge, Brave et Vivaldi utilisent le même fichier. Sur Mac, Safari n'est pas disponible : choisis Chrome. Autorise les téléchargements multiples si on te le demande.</p>
      <div class="zc-a"><button value="non">Annuler</button><button class="go" value="oui" id="zipChoixGo">Télécharger</button></div>
    </form>
  </dialog>
  <script>
  (function () {
    var d = document.getElementById('zipChoix'), boxes = d.querySelectorAll('input'), go = document.getElementById('zipChoixGo');
    var ua = navigator.userAgent;
    var moi = /Firefox/.test(ua) ? 'firefox' : /Edg/.test(ua) ? 'edge' : /Vivaldi/.test(ua) ? 'vivaldi' : navigator.brave ? 'brave' : 'chrome';
    boxes.forEach(function (b) { b.checked = b.dataset.b === moi; });
    function maj() { go.disabled = !d.querySelector('input:checked'); }
    d.addEventListener('change', maj); maj();
    document.querySelectorAll('a[data-zip-choix]').forEach(function (a) {
      a.addEventListener('click', function (e) { if (!d.showModal) return; e.preventDefault(); d.returnValue = ''; d.showModal(); });
    });
    d.addEventListener('close', function () {
      if (d.returnValue !== 'oui') return;
      var files = [];
      d.querySelectorAll('input:checked').forEach(function (b) { if (files.indexOf(b.value) < 0) files.push(b.value); });
      files.forEach(function (f, i) {
        setTimeout(function () { var a = document.createElement('a'); a.href = f; a.download = f; document.body.appendChild(a); a.click(); a.remove(); }, i * 900);
      });
    });
  })();
  </script>

  <footer>My UCA · extension non officielle · <a href="../confidentialite.html">Confidentialité</a> · <a href="../nouveautes.html">Nouveautés</a></footer>
</div>
"""


LB_CSS = '.sub-steps{margin:8px 0 0;padding-left:20px;font-size:14.5px;color:var(--dim)}.sub-steps li{margin:6px 0}.sub-steps b{color:var(--text)}button.shot-link{display:block;width:100%;padding:0;border:0;background:none;cursor:zoom-in;position:relative;margin-top:14px;text-align:left;font:inherit}.shot-link .zoom{position:absolute;right:10px;bottom:10px;font-size:12px;font-weight:700;padding:5px 10px;border-radius:999px;background:rgba(22,24,29,.82);color:#fff}.lightbox{position:fixed;inset:0;z-index:3000;background:rgba(10,12,16,.86);display:flex;align-items:center;justify-content:center;padding:56px 16px 24px}.lightbox[hidden]{display:none}.lightbox figure{margin:0;max-width:min(1200px,100%);max-height:100%;display:flex;flex-direction:column;align-items:center;gap:10px}.lightbox img{max-width:100%;max-height:calc(100vh - 130px);border-radius:14px;box-shadow:0 30px 80px rgba(0,0,0,.6);background:#fff}.lightbox figcaption{color:#e6e8ee;font-size:14px;text-align:center}.lb-close{position:absolute;top:14px;right:14px;width:46px;height:46px;border-radius:50%;border:0;background:#fff;color:#16181d;font-size:22px;font-weight:700;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.4)}.lb-close:focus-visible{outline:3px solid #7cc0ee;outline-offset:2px}'
LB_JS = "\n  var lb = document.getElementById('lightbox'), lbImg = document.getElementById('lbImg'), lbCap = document.getElementById('lbCap'), lastFocus = null;\n  function openLb(b) { lastFocus = b; lbImg.src = b.dataset.full; lbImg.alt = b.querySelector('img').alt; lbCap.textContent = b.dataset.cap || ''; lb.hidden = false; document.body.style.overflow = 'hidden'; document.getElementById('lbClose').focus(); }\n  function closeLb() { lb.hidden = true; lbImg.removeAttribute('src'); document.body.style.overflow = ''; if (lastFocus) lastFocus.focus(); }\n  document.querySelectorAll('button.shot-link').forEach(function (b) { b.addEventListener('click', function () { openLb(b); }); });\n  document.getElementById('lbClose').addEventListener('click', closeLb);\n  lb.addEventListener('click', function (e) { if (e.target === lb) closeLb(); });\n  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !lb.hidden) closeLb(); });\n"


def pilot_version():
    """Numéro écrit dans les deux pilotes. tests/pilote-version.json garde l'empreinte de chaque numéro : modifier un pilote
    sans changer de numéro est refusé, sinon deux fichiers différents porteraient le même nom."""
    bat = (ROOT / "tests" / "maj-extension.bat.src").read_text(encoding="utf-8")
    sh = (ROOT / "tests" / "maj-extension.sh.src").read_text(encoding="utf-8")
    a = re.search(r'MYUCA_PILOT_VERSION=([\d.]+)"', bat).group(1)
    b = re.search(r'^PILOT_VERSION="([\d.]+)"', sh, re.M).group(1)
    if a != b:
        raise SystemExit(f"pilotes de versions différentes : Windows {a}, Linux / macOS {b}")
    digest = hashlib.sha256((bat + chr(0) + sh).replace(chr(13), "").encode("utf-8")).hexdigest()
    lock = ROOT / "tests" / "pilote-version.json"
    known = json.loads(lock.read_text(encoding="utf-8")) if lock.exists() else {}
    if known.get(a, digest) != digest:
        raise SystemExit(f"le pilote a changé mais il porte toujours la version {a} : monte le numéro dans les deux fichiers .src")
    if a not in known:
        known[a] = digest
        lock.write_text(json.dumps(known, indent=2) + chr(10), encoding="utf-8")
    return a


INSTALLERS = {   # clé : (fichier publié, extension, motif du numéro dans le fichier)
    "windows": ("installer-windows.bat", "bat", r'set "UCA_INSTALLER_VERSION=([\d.]+)"'),
    "mac": ("installer-mac.command", "command", r'^INSTALLER_VERSION="([\d.]+)"'),
    "linux": ("install-linux.sh", "sh", r'^INSTALLER_VERSION="([\d.]+)"'),
}


def installer_versions():
    """Numéro écrit dans chaque installateur. tests/installateurs-version.json garde l'empreinte de chaque numéro : modifier un
    installateur sans changer son numéro est refusé, sinon deux fichiers différents porteraient le même nom."""
    lock = ROOT / "tests" / "installateurs-version.json"
    known = json.loads(lock.read_text(encoding="utf-8")) if lock.exists() else {}
    out = {}
    for key, (fname, ext, rx) in INSTALLERS.items():
        raw = (ROOT / "extension" / fname).read_bytes()
        v = re.search(rx, raw.decode("utf-8"), re.M).group(1)
        digest = hashlib.sha256(raw.replace(b"\r", b"")).hexdigest()
        slot = known.setdefault(key, {})
        if slot.get(v, digest) != digest:
            raise SystemExit(f"{fname} a changé mais porte toujours la version {v} : monte le numéro dans le fichier")
        slot.setdefault(v, digest)
        out[key] = v
    lock.write_text(json.dumps(known, indent=2) + chr(10), encoding="utf-8")
    return out


def installer_name(key, iv):
    fname, ext, _ = INSTALLERS[key]
    return fname.replace("." + ext, f"-v{iv[key]}.{ext}")


def name_installer_links(iv):
    """Pages écrites à la main (app-download.html, installation.html) : même numéros que les installateurs publiés."""
    for page in ("app-download.html", "installation.html"):
        f = ROOT / page
        raw = f.read_bytes().decode("utf-8")
        line = "var INSTALLER_VERSIONS = " + json.dumps(iv) + ";"
        new, n = re.subn(r"var INSTALLER_VERSIONS = \{[^}]*\};", line, raw)
        if n != 1:
            raise SystemExit(f"{page} : variable INSTALLER_VERSIONS introuvable")
        if new != raw:
            f.write_bytes(new.encode("utf-8"))


def name_pilot_links(pv):
    """Pages du site écrites à la main : même numéro que le pilote publié."""
    for page in ("mise-a-jour.html", "statut.html"):
        f = ROOT / page
        raw = f.read_bytes().decode("utf-8")
        new, n = re.subn(r'var PILOT_VERSION = "[\d.]+"', f'var PILOT_VERSION = "{pv}"', raw)
        if n != 1:
            raise SystemExit(f"{page} : variable PILOT_VERSION introuvable")
        if new != raw:
            f.write_bytes(new.encode("utf-8"))


def main():
    pv = pilot_version()
    name_pilot_links(pv)
    iv = installer_versions()
    name_installer_links(iv)
    s = (ROOT / "telecharger" / "index.html").read_text(encoding="utf-8")
    head = s[: s.index("<body>")]
    head = head.replace("Télécharger My UCA pour Android", "Télécharger l'extension My UCA pour Chrome")
    head = re.sub(r'<meta name="description"[^>]*>', '<meta name="description" content="Télécharge l\'extension Chrome / Edge My UCA en ZIP et ajoute-la en mode développeur : emploi du temps, notes et absences de l\'UCA. Gratuit, sans pub, sans données personnelles.">', head)
    head = head.replace('content="My UCA pour Android"', 'content="Extension My UCA pour Chrome (ZIP)"')
    head = head.replace("Emploi du temps, notes, lieux : l'app étudiante non officielle de l'UCA.", "Emploi du temps, notes, absences : l'extension étudiante non officielle de l'UCA.")
    head = head.replace("</style>", "code{background:rgba(127,127,127,.2);padding:1px 6px;border-radius:6px;font-size:.92em}.shot-link{display:block;margin-top:14px}.shot-link img{display:block;width:100%;height:auto;border-radius:12px;box-shadow:0 0 0 1px var(--border),0 12px 28px -16px rgba(9,9,11,.4);transition:transform .25s}.shot-link:hover img{transform:scale(1.02)}.step{overflow:hidden}#installer .steps{grid-template-columns:1fr;gap:18px}#installer .step{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);column-gap:34px;row-gap:6px;align-items:start;padding:26px 30px 26px 78px}#installer .step::before{top:26px;left:26px;width:38px;height:38px;font-size:18px}#installer .step h3{grid-column:1/-1;font-size:21px;margin:2px 0 4px}#installer .step .st-body{grid-column:1;min-width:0}#installer .step .shot-link,#installer .step .st-art{grid-column:2;grid-row:2;margin-top:0;min-width:0}#installer .sub-steps{font-size:16px;line-height:1.55;padding-left:22px}#installer .sub-steps li{margin:9px 0}.st-art{display:grid;place-items:center;color:var(--accent);border-radius:16px;background:rgba(127,127,127,.07);padding:18px;box-shadow:0 0 0 1px var(--border)}.st-art svg{width:100%;max-width:340px;height:auto}.more{margin-top:10px;font-size:14.5px;color:var(--dim)}.more summary{cursor:pointer;color:var(--accent);font-weight:700;padding:6px 0;width:fit-content}.more p{margin:6px 0}@media(max-width:820px){#installer .step{grid-template-columns:1fr;padding:22px 20px 22px 66px}#installer .step .shot-link,#installer .step .st-art{grid-column:1;grid-row:auto;margin-top:8px}}.tuto-cta{display:flex;align-items:center;gap:20px;flex-wrap:wrap;margin:8px 0 24px;padding:24px 28px;border-radius:26px;text-decoration:none;color:var(--text);background:linear-gradient(120deg,rgba(5,104,166,.16),rgba(5,104,166,.04) 60%,transparent),var(--surface);box-shadow:0 0 0 1.5px var(--accent) inset,0 18px 40px -22px rgba(5,104,166,.55);position:relative;overflow:hidden;transition:transform .2s,box-shadow .2s}.tuto-cta:hover{transform:translateY(-3px);box-shadow:0 0 0 2px var(--accent) inset,0 26px 50px -22px rgba(5,104,166,.7)}.tuto-cta:focus-visible{outline:3px solid var(--accent);outline-offset:3px}.tc-ico{width:70px;height:70px;border-radius:22px;background:var(--accent);color:var(--on);display:grid;place-items:center;flex:none;animation:tcFloat 3.2s ease-in-out infinite}.tc-ico svg{width:36px;height:36px}.tc-txt{display:grid;gap:3px;flex:1 1 260px;min-width:0}.tc-txt b{font-size:clamp(20px,2.6vw,26px);line-height:1.2;letter-spacing:-.01em}.tc-txt span{color:var(--dim);font-size:15.5px}.tuto-big{display:inline-flex;align-items:center;gap:12px;min-height:60px;padding:0 30px;border-radius:18px;background:var(--accent);color:var(--on);font-weight:800;font-size:18px;position:relative;overflow:hidden;animation:tcPulse 2.6s ease-out infinite}.tuto-big::after{content:'';position:absolute;top:0;bottom:0;width:60px;left:-80px;background:linear-gradient(100deg,transparent,rgba(255,255,255,.45),transparent);transform:skewX(-20deg);animation:tcShine 3.4s ease-in-out infinite}.tuto-big svg{width:22px;height:22px;transition:transform .2s;animation:tcNudge 1.6s ease-in-out infinite}.tuto-cta:hover .tuto-big svg{transform:translateX(5px)}@keyframes tcFloat{0%,100%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-6px) rotate(2deg)}}@keyframes tcPulse{0%{box-shadow:0 0 0 0 rgba(5,104,166,.5)}70%,100%{box-shadow:0 0 0 18px rgba(5,104,166,0)}}@keyframes tcShine{0%,55%{left:-80px}100%{left:130%}}@keyframes tcNudge{0%,100%{margin-left:0}50%{margin-left:6px}}@media(prefers-reduced-motion:reduce){.tc-ico,.tuto-big,.tuto-big::after,.tuto-big svg{animation:none}.tuto-cta{transition:none}}@media(max-width:620px){.tuto-big{width:100%;justify-content:center}}\n</style>")
    tail = s[s.index("<script>"):]
    tail = tail.replace('fetch("../version.json"', 'fetch("../manifest.json"')
    maj_js = """  var m = document.getElementById('maj');
  if (location.hash === '#maj' && m) { m.open = true; m.scrollIntoView(); }
  if (/[?&]auto=1/.test(location.search)) setTimeout(function () {
    /* Mise à jour demandée par l'extension : on télécharge seulement le script de mise à jour de ton système (pas le ZIP). */
    var ua = navigator.userAgent || '';
    var f = /Windows/i.test(ua) ? 'maj-extension.bat' : (/Mac/i.test(ua) && !/iPhone|iPad/i.test(ua)) ? 'maj-extension.command' : 'maj-extension.sh';
    var a = document.createElement('a'); a.href = f; a.download = f; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();
    if (m) { var n = document.createElement('p'); n.setAttribute('role', 'status'); n.style.cssText = 'margin:0 0 12px;padding:10px 12px;border-radius:12px;background:rgba(127,127,127,.15);font-weight:600'; n.textContent = f + ' est téléchargé : ouvre-le, vérifie le dossier proposé puis clique sur « Valider ». L’extension sera mise à jour toute seule.'; m.insertBefore(n, m.children[1] || null); }
  }, 700);
"""
    maj_js += LB_JS
    tail = tail.replace("})();\n</script>", maj_js + "})();\n</script>", 1)
    head = head.replace("</style>", ".card .ic.os{font-size:0;line-height:0;margin-bottom:2px}.card .ic.os svg{width:40px;height:40px;display:block}.card .ic.os{color:var(--text)}#installateurs .card,#pilote-maj .card{display:flex;flex-direction:column}#installateurs .card .btn-row,#pilote-maj .card .btn-row{margin:auto 0 0;padding-top:16px}#installateurs .card .dl,#pilote-maj .card .dl{display:flex;align-items:center;justify-content:center;width:100%;min-height:52px;padding:12px 16px;border-radius:14px;font-size:16px;font-weight:700;line-height:1.2;text-align:center}#installateurs .card .dl::after,#pilote-maj .card .dl::after{display:none}" + LB_CSS + "</style>", 1)
    OUT.mkdir(exist_ok=True)
    body = BODY.replace("@ZIP@", ZIP).replace("@DL@", DL)
    for k, svg in OS_LOGO.items():
        body = body.replace("@LOGO_" + k.upper() + "@", svg)
    page = head + body + tail
    # Fichier publié à adresse fixe (les anciennes extensions la connaissent), enregistré sous un nom qui porte sa version.
    for ext in ("bat", "command", "sh"):
        pass
    for key in INSTALLERS:
        fname, ext, _ = INSTALLERS[key]
        vn = installer_name(key, iv)
        page = page.replace(f'href="{fname}" download>', f'href="{fname}" download="{vn}">')
        page = page.replace(f"<code>bash ~/Downloads/{fname}</code>", f"<code>bash ~/Downloads/{vn}</code>")
        page = page.replace(f"<code>bash {fname}</code>", f"<code>bash {vn}</code>")
        page = page.replace(f"<code>chmod +x {fname}</code>", f"<code>chmod +x {vn}</code>")
        page = page.replace(f">{fname}</a>", f">{vn}</a>")
    for ext in ("bat", "command", "sh"):
        page = page.replace(f'href="maj-extension.{ext}" download>Pilote', f'href="maj-extension.{ext}" download="maj-extension-v{pv}.{ext}">Pilote')
        page = page.replace(f'href="maj-extension.{ext}" download>maj-extension.{ext}</a>', f'href="maj-extension.{ext}" download="maj-extension-v{pv}.{ext}">maj-extension-v{pv}.{ext}</a>')
    page = page.replace("var a = document.createElement('a'); a.href = f; a.download = f;", "var a = document.createElement('a'); a.href = f; f = f.replace('maj-extension.', 'maj-extension-v" + pv + ".'); a.download = f;")
    (OUT / "index.html").write_text(page, encoding="utf-8")
    subprocess.run([sys.executable, "-I", "-X", "utf8", str(ROOT / "tests" / "build_chrome.py")], check=True, stdout=subprocess.DEVNULL)
    ver = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]
    shutil.copyfile(ROOT / "dist" / f"uca-extension-chrome-{ver}.zip", OUT / ZIP)
    subprocess.run([sys.executable, "-I", "-X", "utf8", str(ROOT / "tests" / "build_firefox.py")], check=True, stdout=subprocess.DEVNULL)
    shutil.copyfile(ROOT / "dist" / f"uca-extension-firefox-{ver}.zip", OUT / "uca-extension-firefox.zip")
    subprocess.run([sys.executable, "-I", "-X", "utf8", str(ROOT / "tests" / "build_safari.py")], check=True, stdout=subprocess.DEVNULL)
    shutil.copyfile(ROOT / "dist" / f"uca-extension-safari-{ver}.zip", OUT / "uca-extension-safari.zip")
    CRLF = chr(13) + chr(10)
    bat = CRLF.join((ROOT / "tests" / "maj-extension.bat.src").read_text(encoding="utf-8").splitlines()) + CRLF
    (OUT / "maj-extension.bat").write_bytes(bat.encode("utf-8"))
    sh = chr(10).join((ROOT / "tests" / "maj-extension.sh.src").read_text(encoding="utf-8").splitlines()) + chr(10)   # LF seulement
    for name in ("maj-extension.sh", "maj-extension.command"):
        (OUT / name).write_bytes(sh.encode("utf-8"))
    import zipfile
    with zipfile.ZipFile(OUT / ZIP, "a", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("maj-extension.bat", bat.encode("utf-8"))
        for name in ("maj-extension.sh", "maj-extension.command"):
            zi = zipfile.ZipInfo(name); zi.compress_type = zipfile.ZIP_DEFLATED; zi.external_attr = 0o755 << 16
            zf.writestr(zi, sh.encode("utf-8"))
        zf.writestr("nettoyer-dossier-extension.bat", (OUT / "nettoyer-dossier-extension.bat").read_bytes())
    # Signature du ZIP (mise à jour automatique : l'extension refuse tout paquet non signé par le projet).
    ks = ROOT / "app" / "webview-app" / "keystore" / "keystore.properties"
    sigf = OUT / (ZIP + ".sig")
    if ks.exists():
        j = str(ROOT / "tools" / "SignBundle.java")
        subprocess.run(["java", j, "sign-ext", str(OUT / ZIP), str(sigf), str(ks)], check=True, stdout=subprocess.DEVNULL)
        subprocess.run(["java", j, "verify-ext", str(OUT / ZIP), str(sigf), str(ks)], check=True, stdout=subprocess.DEVNULL)
        ff = OUT / "uca-extension-firefox.zip"   # les pilotes et installateurs refusent tout paquet non signé
        subprocess.run(["java", j, "sign-ext", str(ff), str(OUT / (ff.name + ".sig")), str(ks)], check=True, stdout=subprocess.DEVNULL)
        subprocess.run(["java", j, "verify-ext", str(ff), str(OUT / (ff.name + ".sig")), str(ks)], check=True, stdout=subprocess.DEVNULL)
        sf = OUT / "uca-extension-safari.zip"
        for mode in ("sign-ext", "verify-ext"):
            subprocess.run(["java", j, mode, str(sf), str(OUT / (sf.name + ".sig")), str(ks)], check=True, stdout=subprocess.DEVNULL)
        # Intégrité : empreinte SHA-256 de chaque fichier des deux paquets, signée (core/integrity.js la lit pour repérer une extension
        # modifiée à la main, même si le numéro de version de manifest.json a été changé).
        import hashlib
        def pkg_hashes(zpath):
            out = {}
            with zipfile.ZipFile(zpath) as z:
                for n in z.namelist():
                    if n.endswith("/") or n.startswith("maj-extension") or n == "nettoyer-dossier-extension.bat":
                        continue
                    out[n] = hashlib.sha256(z.read(n)).hexdigest()
            return dict(sorted(out.items()))
        integ = {"version": ver, "issued": int(time.time()), "guard": ["manifest.json", "background.js", "core/integrity.js", "core/updategate.js", "core/selfupdate.js"],
                 "packages": {"chrome": pkg_hashes(ROOT / "dist" / f"uca-extension-chrome-{ver}.zip"), "firefox": pkg_hashes(ROOT / "dist" / f"uca-extension-firefox-{ver}.zip")}}
        for need in integ["guard"]:
            assert need in integ["packages"]["chrome"], f"fichier sentinelle absent du paquet : {need}"
        (OUT / "integrity.json").write_bytes(json.dumps(integ, indent=1, ensure_ascii=False).encode("utf-8"))
        for mode in ("sign-ext", "verify-ext"):
            subprocess.run(["java", j, mode, str(OUT / "integrity.json"), str(OUT / "integrity.json.sig"), str(ks)], check=True, stdout=subprocess.DEVNULL)
        # Pilotes : signés à part (une version périmée ne se remplace que par un fichier portant cette signature).
        for name in ("maj-extension.bat", "maj-extension.sh", "maj-extension.command"):
            for mode in ("sign-pilot", "verify-pilot"):
                subprocess.run(["java", j, mode, str(OUT / name), str(OUT / (name + ".sig")), str(ks)], check=True, stdout=subprocess.DEVNULL)
    else:
        print("ATTENTION : keystore.properties introuvable, ZIP non signé : la mise à jour automatique de l'extension sera refusée.")
    mo = lambda f: f"{f.stat().st_size / 1048576:.1f}".replace(".", ",") + " Mo"
    z, a = OUT / ZIP, ROOT / "EdtUca.apk"
    sizes = {"zip": mo(z), "apk": mo(a), "both": f"{(z.stat().st_size + a.stat().st_size) / 1048576:.1f}".replace(".", ",") + " Mo"}
    for f in (OUT / "index.html", ROOT / "telecharger" / "index.html"):
        t = f.read_text(encoding="utf-8")
        t = re.sub(r'(data-sz="(zip|apk|both)">)[^<]*', lambda m: m.group(1) + sizes[m.group(2)], t)
        f.write_text(t, encoding="utf-8")
    print("ok", ver, (OUT / ZIP).stat().st_size // 1024, "Ko")


if __name__ == "__main__":
    main()
