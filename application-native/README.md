# Application native de bureau (Windows / Linux / macOS)

Pas une réécriture : une coque native (Tauri, Rust) autour des pages déjà utilisées par
l'extension, le site et l'app Android (`core/*.js`, `designs/*`, `app/shell.html`). Même
principe que l'app Android (`app/webview-app`), qui fait exactement ça avec un WebView
système et un pont `window.AndroidUCA` — ici, la même idée, avec le navigateur système lui
aussi (WebView2 sur Windows, WebKitGTK sur Linux, WKWebView sur macOS).

## Dossiers

- `commun/` — tout le code source Rust, partagé par les 3 systèmes (c'est le seul endroit où
  on écrit du code : Tauri compile ce même projet pour chaque cible).
- `windows/`, `linux/`, `macos/` — rien que des notes et scripts propres à l'empaquetage de
  chaque système (le `.exe`/`.msi`, le `.deb`, le `.dmg`) ; le code applicatif est dans `commun/`.

## Le pont `window.AndroidUCA`

`core/env.js` sait déjà parler à une application native : si `window.AndroidUCA` existe, il
l'utilise pour la sauvegarde, l'emploi du temps, les notes Moodle, les absences, les
notifications… Ce contrat est déjà stable (utilisé par l'app Android). L'app de bureau
l'implémente à l'identique, nom compris : pas une ligne de `core/`, `designs/` ou `app/` à
changer pour que tout fonctionne (seul un petit ajout a été fait à `core/env.js`, neutre pour
Android : les notes et les absences peuvent aussi arriver en texte brut, comme l'emploi du
temps le fait déjà — ça évite de porter l'analyse du texte d'Odin en Rust, cf. `src/text.rs`
qui est une copie fidèle de `background.js`/`core/env.js`).

Voir `commun/src/bridge.js` (le script injecté qui définit `window.AndroidUCA`) et
`commun/src/*.rs` (ce qu'il y a derrière chaque méthode).

## Connexion à Odin / Moodle

Une fenêtre de navigateur séparée (cachée pour une synchro silencieuse, visible pour une
connexion) charge les vraies pages `ent.uca.fr` / `odin.iut.uca.fr` / `moodleAAAA.uca.fr`.
Comme pour l'app Android, le code ne lit jamais ni ne stocke le mot de passe : la saisie et
la double authentification restent entièrement à l'utilisateur, dans cette fenêtre. La
lecture se fait ensuite sur le texte ou le DOM de la page, exactement comme le fait déjà
`background.js` (l'extension) ou `UcaSync.kt`/`UcaMoodle.kt` (l'app Android) — ports directs
de la même logique, pas une nouvelle façon de faire.

## État au 2026-11-29 (premier jet, Windows)

Fait : fenêtre principale (app/shell.html, donc tous les onglets : Accueil, Études, Agenda,
Lieux, Compte), garde des données sur disque, emploi du temps/notes/absences Odin, notes
Moodle (recherche et connexion), notifications système, mise à jour automatique (même
format `version.json` que l'extension/APK).

Pas encore fait (prochaines étapes, à affiner après le premier essai Windows) : widgets,
transfert par QR depuis cette fenêtre (l'import par lien/fichier marche déjà, c'est la même
page web), emploi du temps de la classe (ADE), messagerie Zimbra. Compilation Linux/macOS :
voir `linux/README.md` et `macos/README.md`.

Rien n'est signé (aucun certificat pour l'instant, sur ta demande) : Windows affichera
l'avertissement SmartScreen, macOS bloquera l'app par défaut (clic droit → Ouvrir pour la
première fois).
