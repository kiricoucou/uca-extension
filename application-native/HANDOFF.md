# Passation — application native de bureau (Windows / Linux / macOS)

Document pour qu'une autre session (IA ou humain) reprenne exactement là où ça s'est arrêté.
Lis-le en entier avant de toucher au code. Écrit le 2026-11-29, après le premier .exe/.msi
fonctionnel sur Windows.

## 0. Ce que le projet est, en une phrase

Le dépôt `kiricoucou/uca-extension` (extension Chrome/Firefox + site + app Android) a maintenant
un **4ᵉ visage** : une application native de bureau (Tauri/Rust), qui affiche **les mêmes pages
web déjà utilisées partout ailleurs** (`core/*.js`, `designs/*`, `app/shell.html`) dans une vraie
fenêtre de système d'exploitation, avec son propre installateur (.exe/.msi, .deb, .dmg).

**Ce n'est pas une réécriture.** Zéro ligne de `core/`, `designs/` ou `app/` n'a dû changer pour
que ça marche (sauf un ajout neutre à `core/env.js`, voir §3.1). Le code neuf est entièrement
dans `application-native/`.

## 1. Pourquoi cette demande existe (contexte humain)

L'utilisateur a demandé : une application native pour PC (Windows en premier, puis Linux, puis
macOS), difficile à décompiler, avec toutes les fonctionnalités de l'extension ET de l'app
Android réunies, et une installation de la PWA volontairement rendue dissuasive (bouton grisé
sur PC — déjà fait, hors de ce dossier, voir commit `11dda4f`) pour que les gens n'installent pas
« la mauvaise appli » par erreur. Il a dit explicitement : génère le code, compile, ne me
redemande rien, enchaîne. Aucune publication n'est autorisée tant qu'il n'a pas dit « ok, on peut
tout rendre public » — **ne jamais pousser (`git push`), ni publier quoi que ce soit du site, sans
une demande explicite et récente de sa part.**

## 2. Décisions déjà prises (ne pas les rouvrir sans raison)

| Question | Réponse donnée par l'utilisateur |
|---|---|
| Techno | **Tauri** (Rust + navigateur système), pas Electron, pas un toolkit natif par OS |
| Windows | **.exe (NSIS) ET .msi (WiX)**, les deux |
| Signature | **Aucune pour l'instant** (pas de certificat) — SmartScreen/Gatekeeper s'affichent, c'est accepté |
| Mise à jour automatique | **Oui**, même principe que l'extension/APK (`version.json`) |
| Protection anti-décompilation | Réaliste seulement : binaire Rust compilé, symboles retirés, LTO — **jamais présenté comme inviolable** |

## 3. Architecture (comprendre ceci avant de coder quoi que ce soit)

### 3.1 Le pont `window.AndroidUCA`

`core/env.js` sait **déjà** parler à une app native : si `window.AndroidUCA` existe, il
l'utilise pour tout (stockage, synchro Odin, notes Moodle, absences, notifications...). C'est le
contrat déjà stable utilisé par l'app Android (`app/webview-app`). L'app de bureau **implémente
exactement ce même contrat**, même nom. Regarde `core/env.js` pour voir TOUTES les méthodes
attendues (recherche `window.AndroidUCA` dedans) avant de changer quoi que ce soit côté Rust.

Seul ajout fait à `core/env.js` (commit `354cb53`) : les notes et les absences Odin peuvent
arriver en texte brut (`msg.text`), comme l'emploi du temps le faisait déjà — ça évite de porter
l'analyse du texte d'Odin (regex compliquées) en Rust ; `parseNotesText`/`parseAbsencesText` sont
des copies fidèles de `background.js`. L'app Android n'est pas affectée (elle envoie déjà du JSON
tout prêt, qui reste prioritaire).

### 3.2 Comment la synchro Odin/Moodle marche (lire les fichiers sources, pas juste ce résumé)

- `app/webview-app/app/src/main/java/fr/edtuca/app/UcaSync.kt` — EDT/notes/absences : WebView
  cachée, lit `document.body.innerText` (+ iframes), même regex que `background.js`. **Rust l'a
  porté dans `application-native/commun/src-tauri/src/odin.rs`.**
- `app/webview-app/app/src/main/java/fr/edtuca/app/UcaMoodle.kt` — notes Moodle : injecte
  TEL QUEL `core/moodle.js` + `core/moodle-scan.js` + `core/moodle-app.js` dans une WebView sur
  le vrai domaine Moodle, puis relit `window.__ucaMoodleJob` toutes les 600 ms. **Rust l'a porté
  dans `application-native/commun/src-tauri/src/moodle.rs`** — ces 3 fichiers JS sont inclus tels
  quels via `include_str!` (lus dans `dist/core/*.js` **à la compilation**, voir §5).

**Jamais de mot de passe lu ni stocké par Rust** : la connexion (CAS, 2FA compris) se fait dans
une vraie fenêtre de navigateur que l'utilisateur voit et remplit lui-même
(`application-native/commun/src-tauri/src/worker.rs` gère cette fenêtre). C'est nécessaire pour
les mêmes raisons de sécurité que partout ailleurs dans ce projet — ne jamais essayer de capturer
ni d'automatiser cette saisie.

### 3.3 Fichiers du dossier

```
application-native/
  README.md                  — vue d'ensemble (à tenir à jour si l'architecture change)
  HANDOFF.md                 — ce fichier
  windows/README.md          — notes d'empaquetage Windows uniquement (pas de code)
  linux/README.md            — notes d'empaquetage Linux uniquement (pas de code)
  macos/README.md            — notes d'empaquetage macOS uniquement (pas de code)
  commun/
    package_frontend.py      — copie core/designs/app/vendor/... dans dist/ (voir §5)
    dist/                    — généré, PAS dans git (.gitignore), reconstruit avant chaque build
    src-tauri/
      Cargo.toml / Cargo.lock
      tauri.conf.json        — bundle.targets:"all" (produit .exe+.msi sur Windows, .deb sur
                                Linux, .dmg sur macOS, SANS fichier de config séparé par OS)
      capabilities/default.json — permissions Tauri v2 (core:default, notification:default,
                                   opener:default) ; ajouter ici toute nouvelle permission de plugin
      icons/                 — générés depuis app/icons/icon-512.png (voir §7 pour régénérer)
      src/
        main.rs              — point d'entrée, construit la fenêtre, injecte bridge.js + garde
                                des données, enregistre toutes les commandes Tauri
        bridge.js             — DÉFINIT window.AndroidUCA (injecté avant toute page, main ET
                                 iframe agenda) ; lire ce fichier avant de changer un contrat
        state.rs              — état partagé (verrou de la fenêtre de travail, canaux d'attente)
        worker.rs              — la fenêtre de travail (navigateur caché/visible) + ses helpers
                                 génériques (navigate_and_wait, eval_and_wait, poll_until)
        odin.rs                — emploi du temps, notes, absences Odin (port de UcaSync.kt)
        moodle.rs              — notes Moodle (port de UcaMoodle.kt)
        backup.rs              — garde des données (fichier JSON dans le dossier de l'app)
        notify.rs              — notifications système (tauri-plugin-notification)
        update.rs              — vérifie version.json au démarrage (inerte, voir §8)
```

## 4. État exact au 2026-11-29 (fin de session)

**Fait et vérifié :**
- Compile sans erreur (`cargo check` propre, zéro avertissement).
- `cargo tauri build` produit avec succès `Emploi du temps UCA_0.1.0_x64_fr-FR.msi` (7,70 Mo) et
  `Emploi du temps UCA_0.1.0_x64-setup.exe` (7,06 Mo) dans
  `commun/src-tauri/target/release/bundle/{msi,nsis}/`.
- L'exécutable (`target/release/edtuca-desktop.exe`) lancé directement : la fenêtre s'ouvre,
  affiche la vraie page `app/import.html` (icône UCA, textes, boutons), ce qui prouve que
  `dist/` est bien chargé et que `window.AndroidUCA` ne fait planter aucun script.
- Les deux installateurs (.exe/.msi) sont dans `commun/src-tauri/target/release/bundle/` sur
  cette machine — **pas encore envoyés à l'utilisateur** (il n'a pas encore testé).

**PAS fait, PAS testé (c'est la suite logique) :**
1. **Une vraie synchro Odin et une vraie recherche Moodle, avec de vrais identifiants.** C'est
   le point le plus important et le plus incertain : `odin.rs`/`moodle.rs`/`worker.rs` ont été
   écrits par analogie avec le Kotlin, compilés, mais **jamais exécutés contre les vrais
   serveurs**. Des bugs de logique (mauvaise détection de session, mauvais timing, page qui ne
   charge pas comme prévu) sont probables et n'apparaîtront qu'à ce moment-là.
2. Linux (`.deb`) et macOS (`.dmg`) : code identique (`commun/`), **jamais compilé ni lancé** sur
   ces systèmes. Voir `linux/README.md` (SSH prévu par l'utilisateur) et `macos/README.md`
   (aucune machine Mac disponible pour l'instant).
3. Les liens externes (`target="_blank"` vers Moodle, Mail, Odin, aide...) : `tauri-plugin-opener`
   est enregistré mais **son comportement avec ces liens n'a pas été vérifié** — ils pourraient
   s'ouvrir dans une fenêtre Tauri au lieu du navigateur par défaut. À tester, et si besoin
   intercepter la navigation (voir doc Tauri `on_navigation` / `opener::open_url`).
4. Widgets, emploi du temps de la classe (ADE), messagerie Zimbra, transfert par QR *depuis*
   cette fenêtre (l'import par lien/fichier marche déjà, c'est juste de la page web) : non
   câblés côté natif (le `typeof` guard de `core/env.js` fait qu'ils sont juste absents, pas
   cassés).
5. Icône `.icns` générée par Pillow (pas un vrai outil Mac) : à vérifier/régénérer sur un Mac
   avant la publication macOS (`iconutil`/`sips`).
6. Aucun test automatisé (`tests/*.py`) n'existe pour ce dossier — ce sont des tests Playwright
   sur des pages web, pas adaptés à une fenêtre Tauri. Si des tests sont ajoutés un jour, un bon
   point de départ : lancer l'exe, se connecter à `http://localhost:<port_devtools>` si les
   devtools sont activés, ou simplement vérifier par capture d'écran (voir §6 pour la méthode
   utilisée manuellement).

## 5. Comment compiler (Windows, la seule testée)

**Pré-requis déjà installés sur CE PC** (sur une autre machine, il faut les réinstaller — voir
`windows/README.md`) : Rust (`rustup`), Visual Studio Build Tools 2022 (composant « Outils de
build C++ » + SDK Windows 11, installés via
`winget install Microsoft.VisualStudio.2022.BuildTools`), `tauri-cli` (`cargo install tauri-cli
--locked`).

**Piège n°1, important :** Git for Windows installe son propre `link.exe` (un outil `ln`, PAS un
linker), qui se place AVANT celui de MSVC sur le PATH dans Git Bash. Ça fait échouer tout `cargo
build` qui a besoin de lier du code natif (comme Tauri), avec une erreur `link.exe` cryptique.
**Solution : ne jamais compiler depuis Git Bash. Utiliser PowerShell**, après avoir chargé
l'environnement MSVC (`vcvars64.bat`) ET retiré le dossier de Git du PATH. Exemple qui marche
(testé, à copier tel quel) :

```powershell
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$env:PATH = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer;" + $env:PATH
$instPath = & $vswhere -latest -products * -property installationPath
$vcvars = Join-Path $instPath "VC\Auxiliary\Build\vcvars64.bat"
cmd.exe /c "`"$vcvars`" && set" | ForEach-Object {
    if ($_ -match '^([^=]+)=(.*)$') { [System.Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process') }
}
$env:PATH = ($env:PATH -split ';' | Where-Object { $_ -notmatch 'Git\\usr\\bin$|Git\\bin$' }) -join ';'
# (à partir d'ici, cl.exe et link.exe pointent vers MSVC — vérifiable avec `where.exe link.exe`)
```

**Piège n°2 :** `vcvars64.bat` appelle lui-même `vswhere.exe` en interne ; si son dossier n'est
pas déjà sur le PATH (ligne `$env:PATH = "...Installer;" + $env:PATH` ci-dessus), ça échoue avec
« vswhere.exe n'est pas reconnu » — ne pas oublier cette ligne.

**Piège n°3 :** `main.rs` fait `include_str!("../../dist/core/moodle.js")` (et 2 autres fichiers)
**au moment de la compilation** : si `package_frontend.py` n'a pas tourné avant, `cargo build`
échoue à trouver ces fichiers. Toujours dans cet ordre :

```powershell
cd application-native\commun
python -I -X utf8 package_frontend.py     # régénère dist/ depuis la racine du dépôt
cd src-tauri
# (charger vcvars comme ci-dessus, puis :)
cargo tauri build
```

Résultat dans `src-tauri\target\release\bundle\{msi,nsis}\`.

## 6. Comment vérifier visuellement sans outil de capture dédié

Il n'y a pas d'outil de capture d'écran générique dans cette session pour une fenêtre Windows
quelconque (contrairement à adb pour Android ou Claude in Chrome pour le navigateur). Méthode qui
a marché : lancer l'exe, puis en PowerShell, trouver la fenêtre par son process
(`Get-Process -Name edtuca-desktop | Select MainWindowHandle`), puis `user32.dll`
(`ShowWindow`/`SetForegroundWindow`/`GetWindowRect`) + `System.Drawing.Graphics.CopyFromScreen`
pour sauver un PNG, relu ensuite avec l'outil Read. Attention au DPI scaling de l'écran (peut
légèrement rogner la capture si l'écran n'est pas à 100 %) — une capture plein écran
(`[System.Windows.Forms.Screen]::PrimaryScreen.Bounds`) évite ce problème si besoin de revérifier.

## 7. Icônes

Générées depuis `app/icons/icon-512.png` avec Pillow :
```python
from PIL import Image
src = Image.open("app/icons/icon-512.png").convert("RGBA")
# 32x32.png, 128x128.png, 128x128@2x.png (256px), icon.png (256px), icon.ico (multi-tailles),
# icon.icns (Pillow sait l'écrire, mais ce n'est pas un vrai outil Mac — à revérifier sur un Mac)
```
Si le logo change un jour, régénérer `application-native/commun/src-tauri/icons/*` de la même
façon (ne pas copier les icônes d'ailleurs sans repasser par ce script : tailles exactes requises
par Tauri).

## 8. Mise à jour automatique (update.rs)

Code écrit et compilé, mais **volontairement inerte** : il cherche dans `version.json` du site
publié des clés qui n'existent pas encore (`desktop_version`, `desktop_windows_url`,
`desktop_linux_url`, `desktop_macos_url`). Tant que ces clés ne sont pas ajoutées à
`version.json` (ce qui veut dire : publier une version de l'app ET annoncer ses adresses de
téléchargement), cette fonctionnalité ne fait rigoureusement rien — c'est voulu, puisque rien ne
doit être public avant l'accord explicite de l'utilisateur. Ne pas ajouter ces clés à
`version.json` sans qu'il le demande.

## 9. Ce que l'utilisateur a dit sur le PWA (déjà fait, hors de ce dossier)

Commit `11dda4f` : bouton d'installation de la PWA **grisé sur PC uniquement** (sans message,
sans annonce — il a insisté là-dessus), pour que les gens n'installent pas la PWA par erreur à la
place de cette app native. Android/iPhone/iPad : inchangés. Ne pas aller plus loin que ça sans
demande explicite (il a dit « la PWA reste disponible pour tout le monde sauf les PC »).

## 10. Règles non négociables à garder en tête

- **Ne jamais lire, stocker ou transmettre le mot de passe Moodle/CAS de l'utilisateur.** La
  connexion reste 100 % à sa charge, dans une fenêtre qu'il voit.
- **Ne jamais `git push`**, ne jamais publier quoi que ce soit du site, sans demande explicite et
  récente (« ok, on peut tout rendre public » ou équivalent direct).
- Garder le style du projet : commentaires en français, tests avant commit quand un test existe
  pour la zone touchée, scan anti-secrets avant tout commit.
- Si une décision structurante doit être reconsidérée (ex. changer de techno, signer les
  paquets), le dire clairement à l'utilisateur plutôt que de la changer silencieusement — ces
  choix (§2) viennent directement de lui.

## 11. Session du 2026-12-02 : ce qui a changé (l'état du §4 est dépassé)

Version 1.0.0. Voir `README.md` (liste de ce qui est fait) et `windows/README.md` (construire, tester, où sont les données).
À retenir, appris à la dure :

- **Ne jamais appeler `clear_all_browsing_data`** : la fenêtre principale et la fenêtre de connexion partagent le même profil
  WebView2, cet appel effacerait aussi le stockage local de l'application (emploi du temps, notes). Les cookies se suppriment
  un par un (`cookies()` + `delete_cookie`, `session.rs`).
- **Tauri ignore `APPDATA` / `LOCALAPPDATA`** : un test lancé avec ces variables modifiées écrit quand même dans les vrais
  dossiers. Seule `UCA_DESKTOP_DATA_DIR` (ajoutée ici, `state.rs`) isole vraiment ; `tests/native_windows.py` s'arrête si
  l'exe ne la respecte pas.
- **Une synchro de fond ne doit jamais garder la fenêtre de travail** : `AppState::cancel_gen` est incrémenté par toute
  demande explicite (connexion, déconnexion, connexion Moodle) ; les boucles d'attente (`wait_for_login`, `poll_until`, recherche
  Moodle) s'arrêtent à la tranche suivante.
- **Synchro silencieuse = aucune fenêtre** (comme l'extension en arrière-plan et l'APK) : si le CAS redirige, on signale
  seulement « session expirée ». Seules les demandes explicites affichent la fenêtre.
- **CSP** : Tauri ajoute un nonce à `style-src` et rend alors `'unsafe-inline'` inutile ; `dangerousDisableAssetCspModification`
  pour `style-src` le désactive. Les agendas déclarent leur propre CSP sans l'adresse IPC : Tauri bascule seul sur
  postMessage, tout fonctionne (vérifié), seul un avertissement de console apparaît.
- `package_frontend.py` doit aussi copier `manifest.json` (lu par `core/env.js` : sans lui, une erreur 500 en boucle), `icons/`,
  `site.css`, `site-theme.css`, `site-fx.js`, `lieux-map.html`.
- Les liens vers des pages du site depuis l'application pointent vers le site publié (https), pas vers `../xxx.html` : un
  `target="_blank"` local n'a pas d'adresse utilisable dans un navigateur.

