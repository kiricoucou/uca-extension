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

## Sessions d'amis (macOS 14 ou plus)

Chaque ami a son profil WebKit (`profile_identifier`, un `WKWebsiteDataStore` à identifiant) : ses cookies ne se mélangent pas avec
ceux du compte principal. Sur macOS 13 ou moins, l'isolation est impossible : l'ami est refusé avec un message et rien n'est chargé.
**Ce code n'a jamais été exécuté sur un Mac** : le workflow `application-bureau.yml` compile et lance les tests Rust (`cargo test`) sur
`macos-latest`, mais l'isolation réelle des cookies n'est vérifiée que sur Windows (`tests/native_sessions.py`).
À essayer sur un Mac : créer une session d'ami, s'y connecter avec un autre compte, revenir au compte principal (toujours connecté),
supprimer la session de l'ami, relancer l'application.

## Signature et notarisation

Aucun compte développeur Apple pour l'instant (choix du 2026-11-29) : macOS bloque l'app par
défaut (Gatekeeper) ; pour l'ouvrir quand même, clic droit sur l'app → « Ouvrir » (une fois).
Pour lever ce blocage pour tout le monde, il faut un compte développeur Apple (99 $/an) : un
certificat « Developer ID Application » pour signer, puis la notarisation auprès d'Apple
(`xcrun notarytool`) — configurable dans `src-tauri/tauri.conf.json` → `bundle.macOS.signingIdentity`.
