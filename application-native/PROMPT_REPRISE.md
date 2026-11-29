Prompt à copier-coller tel quel dans une nouvelle session (Claude Code, dans ce même dépôt) pour
reprendre le travail sur l'application native de bureau.

---

Tu reprends un travail déjà en cours dans ce dépôt (`kiricoucou/uca-extension`) : une
**application native de bureau** (Windows en premier, puis Linux, puis macOS), construite avec
**Tauri (Rust)**, dans le dossier `application-native/`.

**Avant toute chose, lis en entier `application-native/HANDOFF.md`.** C'est le document de
référence : il explique pourquoi ce dossier existe, comment le pont `window.AndroidUCA` fonctionne
(déjà défini par `core/env.js`, déjà utilisé par l'app Android — ne rien réinventer), quel fichier
Kotlin chaque fichier Rust porte, l'état exact de ce qui est fait/testé/pas testé, et trois pièges
de compilation Windows avec leur solution exacte (ne compile jamais depuis Git Bash, lis la
section « comment compiler » avant d'essayer). Lis aussi `application-native/README.md` (vue
d'ensemble) et les fichiers Rust de `commun/src-tauri/src/` eux-mêmes avant de les modifier.

**Ce qui est déjà décidé, ne le remets pas en question sans qu'on t'ait demandé d'y revenir :**
Tauri (pas Electron, pas un toolkit natif par OS) ; Windows produit un `.exe` ET un `.msi` ; aucune
signature de code pour l'instant (pas de certificat) ; mise à jour automatique prévue, même
principe que l'extension/APK (`version.json`), actuellement inerte volontairement.

**Priorité numéro un, avant tout le reste :** faire fonctionner une vraie synchronisation Odin et
une vraie recherche Moodle, avec de vrais identifiants, sur le PC de l'utilisateur. C'est la seule
partie du code qui n'a jamais tourné contre les vrais serveurs — tout le reste a compilé et s'est
lancé, mais ça ne prouve rien sur `odin.rs`/`moodle.rs`/`worker.rs`. Attends-toi à devoir corriger
la logique de détection de session, de timing, ou de lecture de page une fois que tu verras le
vrai comportement d'Odin/Moodle dans la fenêtre de connexion.

**Règles non négociables, à respecter même si on te dit d'aller vite :**
- Ne jamais lire, stocker ou transmettre un mot de passe ou un cookie de session Moodle/CAS. La
  connexion (identifiants, double authentification) reste entièrement à la charge de
  l'utilisateur, dans une fenêtre de navigateur qu'il voit et remplit lui-même.
- Ne jamais faire `git push`, ne jamais publier quoi que ce soit du site ou de `version.json`,
  sans une demande explicite et récente de l'utilisateur (« ok, on peut tout rendre public » ou
  équivalent direct). Les commits locaux sont permis et même attendus (teste, puis commite,
  n'accumule pas des changements non sauvegardés).
- Avant chaque commit : fais tourner ce qui peut l'être (au minimum `cargo check`, et quand c'est
  pertinent `cargo tauri build`), et vérifie qu'aucun secret ou donnée personnelle n'est ajouté.
- Code et commentaires en français, dans le même style que le reste du dépôt (explique le
  « pourquoi », pas juste le « quoi »).
- Si tu dois reconsidérer une décision listée ci-dessus (changer de techno, signer les paquets,
  changer l'architecture du pont), dis-le clairement à l'utilisateur plutôt que de la changer en
  silence.

Travaille en autonomie sur les étapes techniques (compiler, corriger, retester), mais arrête-toi et
demande avant toute action qui sort du cadre déjà posé : installer un nouveau logiciel important
sur sa machine, publier quoi que ce soit, ou changer une décision structurante.
