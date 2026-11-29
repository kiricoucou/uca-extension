# Windows

Rien de spécifique au code ici : tout est dans `../commun/`. Ce dossier ne contient que ce qui
concerne l'empaquetage Windows.

## Construire

Il faut le compilateur C++ de Microsoft (MSVC) — absent par défaut sur Windows, installé pour ce
projet via `winget install Microsoft.VisualStudio.2022.BuildTools` (composants « Outils de build
C++ » + SDK Windows 11). Le `link.exe` de Git for Windows (un outil `ln`, pas un linker) ne doit
jamais passer avant celui de MSVC sur le PATH : utiliser une invite qui a chargé `vcvars64.bat`
(« Developer Command Prompt »), pas Git Bash directement, pour compiler.

```powershell
cd application-native\commun
python -I -X utf8 package_frontend.py      # assemble dist/ (core/, designs/, app/...)
cd src-tauri
cargo tauri build                          # produit le .exe (NSIS) et le .msi (WiX)
```

Résultat dans `src-tauri/target/release/bundle/` : `nsis/*.exe` et `msi/*.msi`.

## Signature

Aucun certificat pour l'instant (choix du 2026-11-29) : Windows affiche l'avertissement
SmartScreen à l'installation. Pour signer plus tard, un certificat de signature de code (EV de
préférence, pour éviter l'avertissement dès le premier jour) se configure dans
`src-tauri/tauri.conf.json` → `bundle.windows.certificateThumbprint` (ou variables
`TAURI_SIGNING_PRIVATE_KEY`/mot de passe selon la méthode choisie).
