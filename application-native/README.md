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

## Sessions : un compte principal et des amis

Comme l'app Android et l'extension, l'application garde plusieurs sessions (`core/sessions.js`). **Chaque ami a son propre stockage
de navigateur** (cookies, stockage local) : sa connexion UCA ne touche jamais celle du compte principal. Le compte principal garde
le stockage de l'application, inchangé. Voir `src-tauri/src/sessions.rs` (stockage par session), `guard.rs` (un compte par
session : adresse @etu.uca.fr lue sur Odin, un compte différent est refusé et rien n'est écrit) et `bridge.js`
(`setActiveSession`, `syncSessionIds`, `forgetSession`, `sessionsSupported`).

| Système | Séparation des connexions | Remarque |
|---|---|---|
| Windows | profil WebView2 (`profile_identifier`) | WebView2 Runtime 101 ou plus ; **vérifié sur le vrai .exe** (`tests/native_sessions.py`) |
| macOS | profil WebKit (`profile_identifier`) | **macOS 14 ou plus** ; avant, l'ami est refusé avec un message (jamais de repli sur le compte principal) ; **non testé** (pas de Mac) |
| Linux | dossier de données séparé par session | non testé |

Une session d'ami supprimée voit son stockage supprimé ; celui d'une session disparue sans avoir pu l'être (profil encore ouvert) est
supprimé **au lancement suivant, avant l'ouverture de toute fenêtre** (WebView2 refuse de le supprimer une fois démarré). Les liens
de l'université (messagerie, Moodle) d'une session d'ami s'ouvrent dans l'application, avec SA connexion, jamais dans le navigateur
par défaut. Fermer la fenêtre principale quitte l'application.

## Connexion à Odin / Moodle

Une fenêtre de navigateur séparée (cachée pour une synchro silencieuse, visible pour une
connexion) charge les vraies pages `ent.uca.fr` / `odin.iut.uca.fr` / `moodleAAAA.uca.fr`.
Comme pour l'app Android, le code ne lit jamais ni ne stocke le mot de passe : la saisie et
la double authentification restent entièrement à l'utilisateur, dans cette fenêtre. La
lecture se fait ensuite sur le texte ou le DOM de la page, exactement comme le fait déjà
`background.js` (l'extension) ou `UcaSync.kt`/`UcaMoodle.kt` (l'app Android) — ports directs
de la même logique, pas une nouvelle façon de faire.

## État au 2026-12-02 (version 1.0.0, Windows)

Fait, et vérifié sur le vrai .exe par `tests/native_windows.py` (voir `windows/README.md`) :

- **Accueil de connexion** (`app/bienvenue.html`) au premier lancement : un bouton, trois étapes, astuces, liens d'aide.
- **Connexion** dans une vraie fenêtre de l'ENT (CAS) ; synchro silencieuse à chaque ouverture, **sans fenêtre** quand la
  session a expiré (un message demande de se reconnecter) ; une demande explicite (« Me reconnecter », déconnexion) annule
  toute synchro de fond en cours.
- **Se connecter avec une autre personne** : la connexion précédente est fermée (cookies supprimés) avant d'afficher le
  formulaire, sans toucher au stockage de l'application.
- **Déconnexion** (`core/logout.js`) : sans A2F (cookies Odin et Moodle supprimés, ENT gardé), avec A2F (tous les cookies),
  tout supprimer (la garde des données aussi).
- **Guide d'utilisation** (`app/guide.html`, touche F1), astuces (`app/tips.js`), raccourcis Ctrl+1 à 5, section
  « Application de bureau » dans Compte (version, mise à jour, signalement).
- **Liens externes** toujours dans le navigateur par défaut (jamais dans l'application), liste fermée de schémas.
- **Téléchargements** (.ics, sauvegardes) dans Téléchargements, sans écraser, avec notification.
- **Instance unique**, **CSP**, capacités Tauri réduites (la fenêtre de connexion n'a aucun droit sur l'application).
- **Mise à jour** : « Rechercher une mise à jour » compare à `version.json` (`desktop_version`, `desktop_windows_url`…) ;
  rien n'est annoncé tant que ces clés ne sont pas publiées.

Pas encore fait : widgets, emploi du temps de la classe (ADE : message clair), messagerie Zimbra intégrée (lien vers le
navigateur), compilation et essai Linux/macOS (voir `linux/README.md` et `macos/README.md`), signature des installateurs.

Jamais testé de bout en bout : la lecture d'Odin et de Moodle AVEC de vrais identifiants (la connexion elle-même ne peut pas
être automatisée : mot de passe et double authentification restent à la personne). Les analyseurs de texte sont ceux de
l'extension, déjà couverts par `tests/scrape.py`.

Rien n'est signé (aucun certificat pour l'instant) : Windows affichera l'avertissement SmartScreen, macOS bloquera l'app par
défaut (clic droit → Ouvrir pour la première fois).
