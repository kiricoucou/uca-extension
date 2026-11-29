# Linux

Rien de spécifique au code ici : tout est dans `../commun/`. Ce dossier ne contient que ce qui
concerne l'empaquetage Linux (.deb).

## Dépendances système (une fois, sur la machine de build)

Debian/Ubuntu :

```bash
sudo apt update
sudo apt install -y build-essential curl pkg-config libssl-dev \
  libgtk-3-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev file
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # si Rust n'est pas déjà là
```

## Construire

```bash
cd application-native/commun
python3 package_frontend.py
cd src-tauri
cargo install tauri-cli --locked   # une fois
cargo tauri build                  # produit le .deb
```

Résultat : `src-tauri/target/release/bundle/deb/*.deb`. Installation locale pour tester :
`sudo dpkg -i <fichier>.deb` (ou double-clic dans le gestionnaire de fichiers).

## Tests (serveur SSH)

Une fois l'accès SSH donné : copier le dépôt (ou juste `application-native/commun` + les
dossiers `core/`, `designs/`, `app/`, `vendor/` dont il dépend, voir `package_frontend.py`), puis
suivre les étapes ci-dessus. `cargo tauri build` sans serveur graphique fonctionne (compilation et
empaquetage n'ont besoin d'aucun affichage) ; lancer l'app elle-même pour la tester visuellement
demande en revanche un bureau (X11/Wayland) ou un affichage déporté (X forwarding `ssh -X`, ou VNC).
