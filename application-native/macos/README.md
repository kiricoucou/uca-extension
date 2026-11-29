# macOS

Rien de spécifique au code ici : tout est dans `../commun/`. Ce dossier ne contient que ce qui
concerne l'empaquetage macOS (.dmg).

**Non testé ni compilé pour l'instant** : il faut une machine macOS (ou un service de build type
GitHub Actions `macos-latest`/une VM Mac) — on ne peut ni compiler ni tester macOS depuis Windows.

## Construire (sur un Mac)

```bash
xcode-select --install   # outils de compilation Apple, une fois
cd application-native/commun
python3 package_frontend.py
cd src-tauri
cargo install tauri-cli --locked
cargo tauri build
```

Résultat : `src-tauri/target/release/bundle/dmg/*.dmg` (et `macos/*.app`).

## Signature et notarisation

Aucun compte développeur Apple pour l'instant (choix du 2026-11-29) : macOS bloque l'app par
défaut (Gatekeeper) ; pour l'ouvrir quand même, clic droit sur l'app → « Ouvrir » (une fois).
Pour lever ce blocage pour tout le monde, il faut un compte développeur Apple (99 $/an) : un
certificat « Developer ID Application » pour signer, puis la notarisation auprès d'Apple
(`xcrun notarytool`) — configurable dans `src-tauri/tauri.conf.json` → `bundle.macOS.signingIdentity`.
