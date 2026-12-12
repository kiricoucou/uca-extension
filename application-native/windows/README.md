# Windows

Rien de spécifique au code ici : tout est dans `../commun/`. Ce dossier ne contient que ce qui
concerne l'empaquetage Windows.

## Construire

Il faut le compilateur C++ de Microsoft (MSVC) — absent par défaut sur Windows, installé pour ce
projet via `winget install Microsoft.VisualStudio.2022.BuildTools` (composants « Outils de build
C++ » + SDK Windows 11). Le `link.exe` de Git for Windows (un outil `ln`, pas un linker) ne doit
jamais passer avant celui de MSVC sur le PATH : utiliser PowerShell avec `commun/build_release.ps1`
(il charge `vcvars64.bat` et retire Git du PATH), pas Git Bash.

```powershell
cd application-native\commun
.\build_release.ps1                         # assemble dist/ puis `cargo tauri build` : .exe (NSIS) et .msi (WiX)
```

Résultat dans `src-tauri/target/release/bundle/` : `nsis/*.exe` et `msi/*.msi`. Pour l'exécutable seul (plus rapide) :
`cargo build --release` dans `src-tauri` (après `python -I -X utf8 package_frontend.py`).

## Tester

```powershell
python -I -X utf8 tests/native_windows.py --shots dossier   # depuis la racine du dépôt ; ~1 minute
```

Le test lance le VRAI `.exe` (jamais sur tes données : variable `UCA_DESKTOP_DATA_DIR`, dossier temporaire), le pilote par le
port de débogage de WebView2 et vérifie : pont natif, accueil, guide, raccourcis, liens externes refusés, `file://` et
`javascript:` refusés, cookies de déconnexion (avec/sans A2F, stockage local préservé), CSP, fichiers manquants, notifications,
téléchargement d'un .ics, ouverture de la vraie page de connexion de l'ENT (sans rien saisir), instance unique.
Tests unitaires Rust : `cargo test --release` dans `src-tauri`.

**Ne jamais lancer l'exe de test sans `UCA_DESKTOP_DATA_DIR`** : Tauri ignore `APPDATA`/`LOCALAPPDATA` et écrirait dans
les vrais dossiers (`%APPDATA%\fr.edtuca.desktop` pour la garde des données, `%LOCALAPPDATA%\fr.edtuca.desktop` pour le
profil WebView2).

Sessions d'amis (stockage de navigateur séparé par session) : `python -I -X utf8 tests/native_sessions.py` (même principe, port 9334).
Tests unitaires Rust : `cargo test` dans `src-tauri` (garde « un compte par session », profils, dossiers orphelins).

## Où sont les données ?

- Garde des données : `%APPDATA%\fr.edtuca.desktop\garde-des-donnees.json` (copie du stockage de l'application, jamais
  partagée, jamais envoyée). « Se déconnecter → Tout supprimer » la supprime.
- Profil WebView2 (stockage local de l'application, cookies de la fenêtre de connexion) : `%LOCALAPPDATA%\fr.edtuca.desktop\EBWebView`.
- Aucun mot de passe n'est lu ni conservé par l'application.

## Signature

Aucun certificat pour l'instant (choix du 2026-11-29) : Windows affiche l'avertissement
SmartScreen à l'installation. Pour signer plus tard, un certificat de signature de code (EV de
préférence, pour éviter l'avertissement dès le premier jour) se configure dans
`src-tauri/tauri.conf.json` → `bundle.windows.certificateThumbprint` (ou variables
`TAURI_SIGNING_PRIVATE_KEY`/mot de passe selon la méthode choisie).
