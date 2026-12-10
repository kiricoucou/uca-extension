#!/usr/bin/env bash
# Met à jour l'extension « My UCA » (Chrome, Chromium, Edge, Brave, Vivaldi, Firefox) chargée en mode développeur.
# Linux : maj-extension.sh        macOS : maj-extension.command (même script, se lance par double-clic)
#
#  1. Il retrouve tout seul le dossier de l'extension dans ton navigateur (ou le dossier mémorisé, ou celui du script).
#  2. Il te le montre : « Ouvrir le dossier » pour vérifier que c'est le bon, puis « Valider ».
#  3. Il cherche une version plus récente et, s'il y en a une, met l'extension à jour tout seul.
#
#  - Aucun droit administrateur (pas de sudo) : tout se passe dans ton dossier personnel et dans celui de l'extension.
#  - Il télécharge le ZIP officiel sur https://kiricoucou.github.io/uca-extension/ (HTTPS), rien d'autre.
#  - Il ne touche pas à tes données : elles sont dans le navigateur, pas dans ce dossier.
#  Commande complète (celle que l'extension te propose) :
#    bash maj-extension.sh --browser firefox --os linux --version 1.2.3 --yes [/chemin/du/dossier]
#    --browser : chrome | edge | brave | vivaldi | chromium | firefox (limite la recherche à ce navigateur, puis l'ouvre sur la nouvelle version)
#  Usage : bash maj-extension.sh  |  bash maj-extension.sh /chemin/du/dossier  |  --force (réinstalle même à jour)  |  --yes (sans fenêtre)
# (pas de « set -u » : bash 3.2 de macOS refuse les tableaux vides)

# Version du pilote : à monter à chaque changement de ce script (elle figure dans le nom du fichier téléchargé).
PILOT_VERSION="3.0"
_loc="${UCA_LANG:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}}"
if [ -z "$_loc" ] || case "$_loc" in C|C.*|POSIX) true ;; *) false ;; esac; then
  if [ "${UCA_FAKE_OS:-$(uname -s)}" = "Darwin" ] && command -v defaults >/dev/null 2>&1; then
    _loc="$(defaults read -g AppleLanguages 2>/dev/null | tr -d ' \n"()' | cut -d, -f1)"
  fi
fi
IS_FR=1
case "$_loc" in
  ""|C|C.*|POSIX|fr|fr[-_]*) IS_FR=1 ;;
  *) IS_FR=0 ;;
esac
T() { [ "$IS_FR" = "1" ] && printf '%s' "$1" || printf '%s' "$2"; }
if [ "$IS_FR" = "1" ]; then
  printf '\n==============================================================\n  PILOTE DE MISE À JOUR My UCA, version %s\n  Cette fenêtre reste ouverte : elle montre ce que fait le pilote.\n==============================================================\nRechargement de la mise à jour...\n' "$PILOT_VERSION"
else
  printf '\n==============================================================\n  My UCA UPDATER PILOT, version %s\n  Keep this window open: it shows updater progress.\n==============================================================\nReloading updater...\n' "$PILOT_VERSION"
fi

URL_CHROME="${UCA_URL_CHROME:-https://kiricoucou.github.io/uca-extension/extension/uca-extension-chrome.zip}"
URL_FF="${UCA_URL_FF:-https://kiricoucou.github.io/uca-extension/extension/uca-extension-firefox.zip}"
URL_SAFARI="${UCA_URL_SAFARI:-https://kiricoucou.github.io/uca-extension/extension/uca-extension-safari.zip}"
GECKO="uca-connecteur@site-emploi-du-temps.local"
OS="${UCA_FAKE_OS:-$(uname -s)}"
YES="${UCA_YES:-0}"
FORCE=0
ARGDEST=""
SELF="${BASH_SOURCE[0]:-$0}"
SELFDIR="$(cd "$(dirname "$SELF")" 2>/dev/null && pwd)"
if [ "$OS" = "Darwin" ]; then CFGDIR="$HOME/Library/Application Support/MyUCA"; else CFGDIR="${XDG_CONFIG_HOME:-$HOME/.config}/MyUCA"; fi
CFG="$CFGDIR/dossier-extension.txt"

ORIG_ARGS=("$@")
BROWSER=""; WANT_VER=""; ARG_OS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --force|-f|/force) FORCE=1 ;;
    --yes|-y) YES=1 ;;
    --desinstaller) UNINSTALL=1 ;;
    --browser) BROWSER="$(printf '%s' "${2:-}" | tr 'A-Z' 'a-z')"; shift ;;
    --version) WANT_VER="${2:-}"; shift ;;
    --id) EXT_ID="${2:-}"; shift ;;
    --os) ARG_OS="${2:-}"; shift ;;
    --help|-h) sed -n '2,15p' "$SELF" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) ARGDEST="$1" ;;
  esac
  shift
done

say()  { printf '%s\n' "$*"; }
warn() { printf '! %s\n' "$*" >&2; }
have() { command -v "$1" >/dev/null 2>&1; }
vnum() { printf '%s' "$1" | awk -F. '{ printf "%d%06d%06d%06d", 0, $1, $2, $3 }'; }

# ---------------------------------------------------------------- reconnaître le dossier de l'extension
manifest_version() { sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$1/manifest.json" 2>/dev/null | head -n1; }
is_ext_dir() { [ -f "$1/manifest.json" ] && grep -q '"name"[[:space:]]*:[[:space:]]*"[^"]*UCA' "$1/manifest.json" 2>/dev/null; }
is_firefox_dir() { grep -q 'browser_specific_settings' "$1/manifest.json" 2>/dev/null; }
# Paquet Safari : paquet de magasin à arrière-plan non persistant (ni celui de Chrome ni celui de Firefox).
is_safari_dir() { [ -f "$1/store-build.txt" ] && grep -q '"persistent"' "$1/manifest.json" 2>/dev/null; }
dir_kind() { if is_safari_dir "$1"; then echo 2; elif is_firefox_dir "$1"; then echo 1; else echo 0; fi; }

CPATH=(); CORIGIN=(); CBROWS=()
browser_of() { local n="${1%%,*}"; case "$n" in Chrome|Edge|Brave|Vivaldi|Chromium|Firefox) printf '%s' "$n" ;; esac; }
leaf_browser() {   # extension_uca_chrome / _edge / _firefox ... -> nom du navigateur
  local leaf; leaf="$(basename "$1" | tr 'A-Z' 'a-z')"
  case "$leaf" in extension_uca_chrome) printf Chrome ;; extension_uca_edge) printf Edge ;; extension_uca_brave) printf Brave ;; extension_uca_vivaldi) printf Vivaldi ;; extension_uca_chromium) printf Chromium ;; extension_uca_firefox) printf Firefox ;; extension_uca_safari) printf Safari ;; esac
}
names_for() {   # $1 dossier  $2 = 1 si Firefox -> « Chrome, Edge »
  local i out="" lb
  for i in "${!CPATH[@]}"; do [ "${CPATH[$i]}" = "$1" ] && out="${CBROWS[$i]}"; done
  lb="$(leaf_browser "$1")"
  case ", $out," in *", $lb,"*) ;; *) [ -n "$lb" ] && out="${out:+$out, }$lb" ;; esac
  if [ -z "$out" ]; then if [ "$2" = "1" ]; then out="Firefox"; else out="Chrome / Edge / Brave"; fi; fi
  printf '%s' "$out"
}
add_cand() {
  local p="${1%/}" o="$2" i
  [ -z "$p" ] && return
  [ "${#p}" -gt 1 ] || return
  local bn; bn="$(browser_of "$o")"
  for i in "${!CPATH[@]}"; do
    if [ "${CPATH[$i]}" = "$p" ]; then
      case ", ${CBROWS[$i]}," in *", $bn,"*) ;; *) [ -n "$bn" ] && CBROWS[$i]="${CBROWS[$i]:+${CBROWS[$i]}, }$bn" ;; esac
      return
    fi
  done
  # ancienne édition de test (numérotation à part) : jamais mise à jour
  grep -qi 'MOODLE (test)' "$p/manifest.json" 2>/dev/null && return
  is_ext_dir "$p" && { CPATH+=("$p"); CORIGIN+=("$o"); CBROWS+=("$bn"); }
}

find_in_browsers() {
  local roots=() ffroots=() r name root prof f p
  if [ "$OS" = "Darwin" ]; then
    local AS="$HOME/Library/Application Support"
    roots=("Chrome|$AS/Google/Chrome" "Chromium|$AS/Chromium" "Brave|$AS/BraveSoftware/Brave-Browser" "Edge|$AS/Microsoft Edge" "Vivaldi|$AS/Vivaldi")
    ffroots=("$AS/Firefox/Profiles")
  else
    roots=("Chrome|$HOME/.config/google-chrome" "Chromium|$HOME/.config/chromium" "Brave|$HOME/.config/BraveSoftware/Brave-Browser" "Edge|$HOME/.config/microsoft-edge" "Vivaldi|$HOME/.config/vivaldi"
           "Chromium (snap)|$HOME/snap/chromium/common/chromium" "Chrome (Flatpak)|$HOME/.var/app/com.google.Chrome/config/google-chrome" "Brave (Flatpak)|$HOME/.var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser")
    ffroots=("$HOME/.mozilla/firefox" "$HOME/snap/firefox/common/.mozilla/firefox" "$HOME/.var/app/org.mozilla.firefox/.mozilla/firefox")
  fi
  for r in "${roots[@]}"; do
    name="${r%%|*}"; root="${r#*|}"
    [ -d "$root" ] || continue
    for prof in "$root"/Default "$root"/Profile\ *; do
      [ -d "$prof" ] || continue
      for f in "Secure Preferences" "Preferences"; do
        [ -f "$prof/$f" ] || continue
        # extensions chargées depuis un dossier : "path":"/chemin/absolu"
        grep -o '"path"[[:space:]]*:[[:space:]]*"/[^"]*"' "$prof/$f" 2>/dev/null | sed 's/^"path"[[:space:]]*:[[:space:]]*"//; s/"$//' | while IFS= read -r p; do printf '%s\t%s\n' "$p" "$name, profil $(basename "$prof")"; done
      done
    done
  done > "$TMPCAND" 2>/dev/null
  for root in "${ffroots[@]}"; do
    [ -d "$root" ] || continue
    for prof in "$root"/*/; do
      f="${prof}extensions.json"
      [ -f "$f" ] || continue
      # extensions.json : un objet par module ; on isole celui de My UCA puis on lit son chemin (espaces tolérés)
      p="$(sed 's/{[[:space:]]*"id"/\n&/g' "$f" | grep -F "$GECKO" | grep -o '"path"[[:space:]]*:[[:space:]]*"[^"]*"' | head -n1 | sed 's/^"path"[[:space:]]*:[[:space:]]*"//; s/"$//')"
      [ -n "$p" ] && { [ -f "$p" ] && p="$(dirname "$p")"; printf '%s\tFirefox, profil %s\n' "$p" "$(basename "$prof")" >> "$TMPCAND"; }
    done
  done
  local path origin
  while IFS=$'\t' read -r path origin; do add_cand "$path" "$origin"; done < "$TMPCAND"
}

# Dossier chargé par le navigateur pour CETTE extension (identifiant donné par l'extension) : la certitude.
find_by_id() {
  [[ "${1:-}" =~ ^[a-p]{32}$ ]] || return 1
  local base f p off n=0
  if [ "$OS" = "Darwin" ]; then base="$HOME/Library/Application Support"; else base="$HOME/.config"; fi
  say "Lecture de la configuration du navigateur..." >&2   # la sortie de cette fonction est le chemin trouvé : le message va sur la sortie d'erreur
  while IFS= read -r f; do
    n=$((n + 1))
    # Position de l'identifiant dans le fichier (grep -b), puis lecture des 8 000 caractères qui suivent : linéaire, même sur un
    # fichier de plusieurs Mo écrit sur une seule ligne (l'ancienne expression « .{0,8000} » figeait le pilote pendant des minutes).
    off="$(grep -b -o "\"$1\"[[:space:]]*:[[:space:]]*{" "$f" 2>/dev/null | head -n1 | cut -d: -f1)"
    [ -n "$off" ] || continue
    p="$(tail -c +"$((off + 1))" "$f" 2>/dev/null | head -c 8000 | grep -o '"path"[[:space:]]*:[[:space:]]*"/[^"]*"' | head -n1 | sed 's/^"path"[[:space:]]*:[[:space:]]*"//; s/"$//')"
    if [ -n "$p" ] && is_ext_dir "$p"; then printf '%s' "$p"; return 0; fi
  done < <(find "$base" -maxdepth 5 \( -name "Preferences" -o -name "Secure Preferences" \) -type f 2>/dev/null)
  return 1
}

# ---------------------------------------------------------------- fenêtres (zenity / kdialog / terminal, ou osascript sur Mac)
GUI=""
if [ "$YES" != "1" ]; then
  if [ "$OS" = "Darwin" ]; then have osascript && GUI="osa"
  elif [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
    if have zenity; then GUI="zenity"; elif have kdialog; then GUI="kdialog"; fi
  fi
fi
CHOSEN=""

open_dir() {
  if [ "$OS" = "Darwin" ]; then open "$1" 2>/dev/null
  elif have xdg-open; then xdg-open "$1" >/dev/null 2>&1 &
  elif have gio; then gio open "$1" >/dev/null 2>&1 &
  else say "Dossier : $1"; fi
}

# Dossier sans manifest.json : on cherche l'extension dedans (sous-dossiers), puis a cote (dossiers freres), puis au-dessus.
search_below() {   # $1 = racine, $2 = profondeur max -> imprime le premier dossier trouvé
  local root="$1" max="$2" d
  while IFS= read -r d; do
    [ -z "$d" ] && continue
    if is_ext_dir "$d"; then printf '%s' "$d"; return 0; fi
  done < <(find "$root" -mindepth 1 -maxdepth "$max" -type d \( -name .git -o -name node_modules \) -prune -o -type d -print 2>/dev/null | awk '{ n = gsub("/", "/"); print n "\t" $0 }' | sort -n | cut -f2-)
  return 1
}
resolve_dir() {   # imprime le dossier de l'extension le plus proche de $1 (ou $1 s'il n'y a rien)
  local d="${1%/}" r parent up
  [ -d "$d" ] || { printf '%s' "$1"; return 0; }
  if is_ext_dir "$d"; then printf '%s' "$d"; return 0; fi
  if r="$(search_below "$d" 4)"; then warn "Le manifest.json était dans un sous-dossier : $r" >&2; printf '%s' "$r"; return 0; fi
  parent="$(dirname "$d")"
  for up in 1 2; do
    [ "$parent" = "/" ] || [ "$parent" = "." ] && break
    if is_ext_dir "$parent"; then warn "Le manifest.json était dans le dossier du dessus : $parent" >&2; printf '%s' "$parent"; return 0; fi
    if r="$(search_below "$parent" 3)"; then warn "Extension trouvée à côté : $r" >&2; printf '%s' "$r"; return 0; fi
    parent="$(dirname "$parent")"
  done
  printf '%s' "$1"
}

pick_dir() {   # demande un dossier, vérifie que c'est bien l'extension -> CHOSEN
  local p=""
  case "$GUI" in
    osa) p="$(osascript -e 'POSIX path of (choose folder with prompt "Choisis le dossier de l’extension (celui qui contient manifest.json)")' 2>/dev/null)" ;;
    zenity) p="$(zenity --file-selection --directory --title="Dossier de l'extension My UCA" 2>/dev/null)" ;;
    kdialog) p="$(kdialog --getexistingdirectory "$HOME" --title "Dossier de l'extension My UCA" 2>/dev/null)" ;;
    *) printf "Chemin du dossier de l'extension (celui qui contient manifest.json) : "; read -r p || p="" ;;
  esac
  p="${p%$'\r'}"   # saisie terminée par un retour chariot (Windows)
  [ -z "$p" ] && return 1
  p="${p%/}"
  p="$(resolve_dir "$p")"
  if is_ext_dir "$p"; then CHOSEN="$p"; return 0; fi
  warn "Ce dossier ne contient pas l'extension My UCA (pas de manifest.json) : $p"
  return 1
}

limit_to_browser() {   # --browser donné : on ne garde que les dossiers trouvés dans ce navigateur (s'il y en a)
  [ -z "$BROWSER" ] && return 0
  local label i np=() no=() nb=()
  case "$BROWSER" in chrome) label="Chrome" ;; edge) label="Edge" ;; brave) label="Brave" ;; vivaldi) label="Vivaldi" ;; chromium) label="Chromium" ;; firefox) label="Firefox" ;; *) return 0 ;; esac
  for i in "${!CPATH[@]}"; do case "${CORIGIN[$i]}, ${CBROWS[$i]}" in "$label"*|*"$label"*) np+=("${CPATH[$i]}"); no+=("${CORIGIN[$i]}"); nb+=("${CBROWS[$i]}") ;; esac; done
  [ "${#np[@]}" -eq 0 ] && return 0
  CPATH=("${np[@]}"); CORIGIN=("${no[@]}"); CBROWS=("${nb[@]}")
}

open_in_browser() {   # ouvre le navigateur demandé sur la page qui lance l'agenda de l'extension
  [ "${UCA_NOLAUNCH:-0}" = "1" ] && return 0
  [ -z "$BROWSER" ] && return 0
  local url="https://kiricoucou.github.io/uca-extension/merci.html?v=${NEW:-$WANT_VER}&reload=1&open=1" app="" cmd="" c
  if [ "$OS" = "Darwin" ]; then
    case "$BROWSER" in chrome) app="Google Chrome" ;; edge) app="Microsoft Edge" ;; brave) app="Brave Browser" ;; vivaldi) app="Vivaldi" ;; chromium) app="Chromium" ;; firefox) app="Firefox" ;; esac
    [ -n "$app" ] && open -a "$app" "$url" 2>/dev/null && say "$app s'ouvre sur la nouvelle version de l'extension."
    return 0
  fi
  case "$BROWSER" in
    chrome) cmd="google-chrome google-chrome-stable chromium chromium-browser" ;; edge) cmd="microsoft-edge microsoft-edge-stable" ;;
    brave) cmd="brave-browser brave" ;; vivaldi) cmd="vivaldi vivaldi-stable" ;; chromium) cmd="chromium chromium-browser" ;; firefox) cmd="firefox" ;;
  esac
  for c in $cmd; do
    if have "$c"; then nohup "$c" "$url" >/dev/null 2>&1 & say "$c s'ouvre sur la nouvelle version de l'extension."; return 0; fi
  done
  say "Navigateur « $BROWSER » introuvable : ouvre-le toi-même, l'extension est à jour."
}

describe() { printf '%s\n(%s, version %s)' "${CPATH[$1]}" "${CBROWS[$1]:-${CORIGIN[$1]}}" "$(manifest_version "${CPATH[$1]}")"; }

choose_index() {   # plusieurs dossiers trouvés : lequel ? -> IDX
  IDX=0
  [ "${#CPATH[@]}" -le 1 ] && return 0
  local i lst=()
  for i in "${!CPATH[@]}"; do lst+=("$((i+1)). ${CPATH[$i]}  (${CORIGIN[$i]})"); done
  case "$GUI" in
    zenity) local s; s="$(zenity --list --title="Plusieurs dossiers trouvés" --text="Quel dossier veux-tu mettre à jour ?" --column="Dossier" "${lst[@]}" --width=640 --height=300 2>/dev/null)" || return 1; IDX=$(( ${s%%.*} - 1 )) ;;
    osa) local s; s="$(osascript -e 'on run argv' -e 'choose from list argv with prompt "Plusieurs dossiers trouvés : lequel mettre à jour ?" default items {item 1 of argv}' -e 'end run' "${lst[@]}" 2>/dev/null)"; [ -z "$s" ] || [ "$s" = "false" ] && return 1; IDX=$(( ${s%%.*} - 1 )) ;;
    *) say "Plusieurs dossiers trouvés :"; printf '  %s\n' "${lst[@]}"; local n; printf "Numéro du dossier à mettre à jour : "; read -r n || return 1; n="${n%$'\r'}"; IDX=$(( n - 1 )) ;;
  esac
  [ "$IDX" -ge 0 ] && [ "$IDX" -lt "${#CPATH[@]}" ]
}

latest_version() {
  local mu="${UCA_URL_MANIFEST:-}"
  if [ -z "$mu" ]; then
    case "$URL_CHROME" in
      https://*/extension/uca-extension-*.zip*|http://*/extension/uca-extension-*.zip*) mu="${URL_CHROME%/extension/uca-extension-*}/manifest.json" ;;
      https://kiricoucou.github.io/*) mu="https://kiricoucou.github.io/uca-extension/manifest.json" ;;
    esac
  fi
  [ -n "$mu" ] || return 0
  have curl || return 0
  curl -fsSL -m 15 "$mu?t=$(date +%s)" 2>/dev/null | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([0-9.]*\)".*/\1/p' | head -n1
}
confirm() {   # -> CHOSEN ; code 3 = annulé
  LATEST="${PUB_VER:-$(latest_version)}"
  [ -n "$LATEST" ] || LATEST="$(T '(la dernière publiée)' '(latest published)')"
  choose_index || return 3
  local i="$IDX" out rc txt
  while :; do
    case "$GUI" in
      osa)
        txt="$(T 'Version qui va être installée : ' 'Version to install: ')$LATEST

$(T 'Je l’ai retrouvé dans ton navigateur :' 'Found in your browser:')

$(describe "$i")

$(T 'Clique sur « Ouvrir le dossier » pour vérifier que c’est le bon, puis sur « Valider » : je cherche une nouvelle version et je mets l’extension à jour toute seule.' 'Click "Open folder" to verify, then "Confirm" to update automatically.')"
        out="$(osascript -e 'on run argv' -e 'display dialog (item 1 of argv) with title "'"$(T 'Mise à jour de l’extension My UCA' 'My UCA extension update')"'" buttons {"'"$(T 'Autre dossier…' 'Other folder…')"'", "'"$(T 'Ouvrir le dossier' 'Open folder')"'", "'"$(T 'Valider' 'Confirm')"'"} default button "'"$(T 'Valider' 'Confirm')"'" with icon note' -e 'end run' "$txt" 2>/dev/null)" || return 3
        case "$out" in
          *"Ouvrir le dossier"*|*"Open folder"*) open_dir "${CPATH[$i]}"; continue ;;
          *"Autre dossier"*|*"Other folder"*) pick_dir && return 0; continue ;;
          *Valider*|*Confirm*) CHOSEN="${CPATH[$i]}"; return 0 ;;
          *) return 3 ;;
        esac ;;
      zenity)
        txt="<big><b>$(T 'Version qui va être installée : ' 'Version to install: ')$LATEST</b></big>\n\n$(T "Je l'ai retrouvé dans ton navigateur :" 'Found in your browser:')\n\n<b>${CPATH[$i]}</b>\n(${CORIGIN[$i]}, version $(manifest_version "${CPATH[$i]}"))\n\n$(T "Clique sur « Ouvrir le dossier » pour vérifier que c'est le bon, puis sur « Valider » : je cherche une nouvelle version et je mets l'extension à jour toute seule." 'Click "Open folder" to verify, then "Confirm" to update automatically.')"
        out="$(zenity --question --title="$(T "Mise à jour de l'extension My UCA" "My UCA extension update")" --width=560 --text="$txt" --ok-label="$(T 'Valider' 'Confirm')" --cancel-label="$(T 'Annuler' 'Cancel')" --extra-button="$(T 'Ouvrir le dossier' 'Open folder')" --extra-button="$(T 'Autre dossier…' 'Other folder…')" 2>/dev/null)"; rc=$?
        case "$out" in
          "Ouvrir le dossier"|"Open folder") open_dir "${CPATH[$i]}"; continue ;;
          "Autre dossier…"|"Other folder…") pick_dir && return 0; continue ;;
        esac
        [ "$rc" -eq 0 ] && { CHOSEN="${CPATH[$i]}"; return 0; }
        return 3 ;;
      kdialog)
        kdialog --title "$(T "Mise à jour de l'extension My UCA" "My UCA extension update")" --yes-label "$(T 'Valider' 'Confirm')" --no-label "$(T 'Ouvrir le dossier' 'Open folder')" --cancel-label "$(T 'Annuler' 'Cancel')" --yesnocancel "$(T 'Version qui va être installée : ' 'Version to install: ')$LATEST\n\n$(T "Je l'ai retrouvé dans ton navigateur :" 'Found in your browser:')\n\n${CPATH[$i]}\n(${CORIGIN[$i]}, version $(manifest_version "${CPATH[$i]}"))\n\n$(T '« Ouvrir le dossier » pour vérifier, puis « Valider ».' '"Open folder" to verify, then "Confirm".')" 2>/dev/null; rc=$?
        case "$rc" in 0) CHOSEN="${CPATH[$i]}"; return 0 ;; 1) open_dir "${CPATH[$i]}"; continue ;; *) return 3 ;; esac ;;
      *)
        say ""; say "$(T 'Version qui va être installée : ' 'Version to install: ')$LATEST"; say "$(T "C'est bien le dossier de ton extension ?" "Is this your extension folder?")"; say "  $(describe "$i" | tr '\n' ' ')"
        if [ "$IS_FR" = "1" ]; then
          printf '  [V] Valider   [O] Ouvrir le dossier   [A] Autre dossier   [Q] Quitter : '
        else
          printf '  [V] Confirm   [O] Open folder         [A] Other folder    [Q] Quit : '
        fi
        read -r out || return 3
        out="${out%$'\r'}"
        case "$out" in
          [VvCc]*|"") CHOSEN="${CPATH[$i]}"; return 0 ;;
          [Oo]*) open_dir "${CPATH[$i]}"; continue ;;
          [Aa]*) pick_dir && return 0; continue ;;
          *) return 3 ;;
        esac ;;
    esac
  done
}

# ---------------------------------------------------------------- pilote installé : une seule copie, lancée par le lien uca-maj:
if [ "$OS" = "Darwin" ]; then PILOT_DIR="$CFGDIR/pilote"; else PILOT_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/MyUCA"; fi
DESKTOP_FILE="${XDG_DATA_HOME:-$HOME/.local/share}/applications/uca-maj.desktop"
write_launcher() {   # n'importe quel site peut ouvrir un lien uca-maj: ; seul un nom de navigateur de la liste en est tiré
  cat > "$PILOT_DIR/lancer.sh" <<'LAUNCH'
#!/usr/bin/env bash
DIR="$(cd "$(dirname "$0")" && pwd)"
re='^uca-maj:(//)?(chrome|edge|brave|vivaldi|chromium|firefox)(/([a-p]{32}))?(/force)?/?$'
# Sans --yes : le pilote montre ses fenêtres (dossier trouvé, « Valider »).
args=()
if [[ "${1:-}" =~ $re ]]; then args=(--browser "${BASH_REMATCH[2]}"); [ -n "${BASH_REMATCH[4]}" ] && args+=(--id "${BASH_REMATCH[4]}"); [ -n "${BASH_REMATCH[5]}" ] && args+=(--force); fi
if [ "${UCA_DRYRUN:-0}" = "1" ]; then printf '[%s]\n' "${args[*]}"; exit 0; fi
bash "$DIR/maj-extension.sh" "${args[@]}"
printf '\nTerminé. Tu peux fermer cette fenêtre (ou appuie sur Entrée). '; read -r _ || true
LAUNCH
  chmod +x "$PILOT_DIR/lancer.sh"
}
install_pilot() {
  [ "${UCA_NOINSTALL:-0}" = "1" ] && return 0
  mkdir -p "$PILOT_DIR" || return 0
  [ "$SELF" -ef "$PILOT_DIR/maj-extension.sh" ] || cp "$SELF" "$PILOT_DIR/maj-extension.sh" || return 0
  write_launcher
  if [ "$OS" = "Darwin" ]; then
    have osacompile || return 0
    local app="$PILOT_DIR/Pilote My UCA.app" src="$PILOT_DIR/pilote.applescript" plist
    printf '%s\n' 'on open location u' \
      "  tell application \"Terminal\" to do script \"bash \" & quoted form of \"$PILOT_DIR/lancer.sh\" & \" \" & quoted form of u" \
      '  tell application "Terminal" to activate' 'end open location' > "$src"
    rm -rf "$app"; osacompile -o "$app" "$src" >/dev/null 2>&1 || return 0
    plist="$app/Contents/Info.plist"
    plutil -insert CFBundleURLTypes -json '[{"CFBundleURLName":"Pilote My UCA","CFBundleURLSchemes":["uca-maj"]}]' "$plist" >/dev/null 2>&1 || return 0
    /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app" >/dev/null 2>&1
  else
    mkdir -p "$(dirname "$DESKTOP_FILE")" || return 0
    printf '%s\n' '[Desktop Entry]' 'Type=Application' 'Name=Pilote de mise à jour My UCA' "Exec=\"$PILOT_DIR/lancer.sh\" %u" 'Terminal=true' 'NoDisplay=true' 'MimeType=x-scheme-handler/uca-maj;' > "$DESKTOP_FILE"
    have xdg-mime && xdg-mime default uca-maj.desktop x-scheme-handler/uca-maj >/dev/null 2>&1
    have update-desktop-database && update-desktop-database "$(dirname "$DESKTOP_FILE")" >/dev/null 2>&1
  fi
  say "Pilote installé : les prochaines fois, clique sur « Télécharger et appliquer la mise à jour » dans l'extension, rien à télécharger."
  say "(Tu peux supprimer le fichier téléchargé. Désinstaller : bash maj-extension.sh --desinstaller)"
}
if [ "${UNINSTALL:-0}" = "1" ]; then
  rm -f "$DESKTOP_FILE" "$PILOT_DIR/lancer.sh" "$PILOT_DIR/maj-extension.sh" "$PILOT_DIR/pilote.applescript"
  [ "$OS" = "Darwin" ] && rm -rf "$PILOT_DIR/Pilote My UCA.app"
  say "Pilote désinstallé."; exit 0
fi

# ---------------------------------------------------------------- journal du dernier essai (pour « Copier le diagnostic »)
# Court, lisible, sans chemin ni nom d'utilisateur. Écrit dans MyUCA/dernier-essai.txt, et copié dans le dossier de
# l'extension (pilote-journal.txt) une fois ce dossier connu : l'extension ne peut lire que son propre dossier.
JOURNAL="$CFGDIR/dernier-essai.txt"
J_ON=0; J_STEP="démarrage"; J_RES="en cours"; J_ERR=""; J_BEFORE=""; J_AFTER=""; J_BROWSER=""; J_DIR=""; HB_ON=0
hide_private() {
  local s="$1" u
  [ -n "${HOME:-}" ] && s="${s//"$HOME"/<chemin>}"
  s="$(printf '%s' "$s" | sed -E "s#<chemin>[^\"'»]*#<chemin>#g; s#(^|[^A-Za-z])[A-Za-z]:[\\\\/][^\"'»]*#\\1<chemin>#g; s#(file://)?(^|[[:space:]\"'(=«])/[^/[:space:]\"'»][^\"'»]*#\\2<chemin>#g")"
  u="$(id -un 2>/dev/null)"
  [ "${#u}" -ge 3 ] && s="${s//"$u"/<utilisateur>}"
  printf '%s' "$s"
}
journal_write() {
  [ "$J_ON" = "1" ] || return 0
  local sys="Linux"; [ "$OS" = "Darwin" ] && sys="macOS"
  mkdir -p "$CFGDIR" 2>/dev/null
  {
    printf 'pilote : %s\ndate : %s\nsystème : %s\nrésultat : %s\nétape : %s\n' "$PILOT_VERSION" "$(date '+%Y-%m-%d %H:%M:%S')" "$sys" "$J_RES" "$J_STEP"
    printf 'erreur : %s\n' "$(hide_private "${J_ERR:-aucune}")"
    printf 'version avant : %s\nversion après : %s\n' "${J_BEFORE:-inconnue}" "${J_AFTER:-inchangée}"
    printf 'navigateur : %s\n' "$(hide_private "${J_BROWSER:-non détecté}")"
  } > "$JOURNAL" 2>/dev/null
  [ -n "$J_DIR" ] && cp "$JOURNAL" "$J_DIR/pilote-journal.txt" 2>/dev/null
  return 0
}
step() { J_STEP="$1"; journal_write; }
fail() { J_ERR="$1"; say "$1"; }
on_exit() {
  local rc=$?
  case "$rc" in 0) J_RES="réussi" ;; 3) J_RES="annulé" ;; *) J_RES="échec (code $rc)" ;; esac
  [ "$HB_ON" = "1" ] && hb_stop "$HBSTATE"
  journal_write
  declare -F cleanup >/dev/null && cleanup
}

# ---------------------------------------------------------------- l'outil se met à jour lui-même ; une version périmée est BLOQUÉE
PILOT_SOURCE="${UCA_PILOT_URL:-https://kiricoucou.github.io/uca-extension/extension/maj-extension.sh}"
PILOT_PAGE="https://kiricoucou.github.io/uca-extension/mise-a-jour.html"
pkg_signed() {   # pkg_signed fichier.zip fichier.sig -> 0 seulement si la signature du projet est valable
  command -v openssl >/dev/null 2>&1 || return 2
  local d; d="$(mktemp -d)" || return 1
  cat > "$d/k.pem" <<'PEM'
-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAonKu45jPQjfHM+Cd9QAj
IvEnRkG3SJP1W88Ok0OLyWR7K7DlwVxBPxz1WhEeKrNWyVVf5blUe4+4iiU9gLVD
o55T+k8oVp3x14sblS09oN7QE/dTKeGS3GfKF0oTYZAcAwlj6BQadjfyAhf98rim
Ddt8EdyCGzEO5+yyxVsCwIkBlzvbCPAZvzQWioIzY4hhuYGaYGNpqTnGWnb2BjGO
WCsgEGJLFqWknSvkdHEmh+jZQBzGYGmXhetAeJHe4yAw5SaTsi92P9FwFJ46C1+I
CnVI/7QnpBYp6pDJ93biCpOoiyICRTcnhTDKtV2gc3REw1paQAauM03nyHGo8b33
UQIDAQAB
-----END PUBLIC KEY-----
PEM
  printf 'UCA-EXT-PKG-V1:%s' "$(openssl dgst -sha256 -r < "$1" | cut -d' ' -f1)" > "$d/m"
  tr -d '\r\n' < "$2" | openssl base64 -d -A > "$d/s" 2>/dev/null
  if openssl dgst -sha256 -verify "$d/k.pem" -signature "$d/s" "$d/m" >/dev/null 2>&1; then rm -rf "$d"; return 0; fi
  rm -rf "$d"; return 1
}
pilot_public() {
  cat <<'PEM'
-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAonKu45jPQjfHM+Cd9QAj
IvEnRkG3SJP1W88Ok0OLyWR7K7DlwVxBPxz1WhEeKrNWyVVf5blUe4+4iiU9gLVD
o55T+k8oVp3x14sblS09oN7QE/dTKeGS3GfKF0oTYZAcAwlj6BQadjfyAhf98rim
Ddt8EdyCGzEO5+yyxVsCwIkBlzvbCPAZvzQWioIzY4hhuYGaYGNpqTnGWnb2BjGO
WCsgEGJLFqWknSvkdHEmh+jZQBzGYGmXhetAeJHe4yAw5SaTsi92P9FwFJ46C1+I
CnVI/7QnpBYp6pDJ93biCpOoiyICRTcnhTDKtV2gc3REw1paQAauM03nyHGo8b33
UQIDAQAB
-----END PUBLIC KEY-----
PEM
}
blocked() {   # fenêtre (si possible) puis arrêt : rien n'est modifié
  J_ERR="outil bloqué : $1"
  say "OUTIL BLOQUÉ : $1"
  say "Dernière version : $PILOT_PAGE"
  if [ "$YES" != "1" ]; then
    if [ "$OS" = "Darwin" ] && have osascript; then osascript -e 'on run argv' -e 'display dialog (item 1 of argv) with title "Mise à jour de My UCA" buttons {"Fermer"} with icon stop' -e 'end run' "Cet outil est bloqué. $1 Dernière version : $PILOT_PAGE" >/dev/null 2>&1
    elif have zenity; then zenity --error --width=520 --title="Mise à jour de My UCA" --text="Cet outil est bloqué.\n\n$1\n\nDernière version : $PILOT_PAGE" 2>/dev/null
    elif have kdialog; then kdialog --title "Mise à jour de My UCA" --error "Cet outil est bloqué. $1 $PILOT_PAGE" 2>/dev/null; fi
  fi
  exit 5
}
confirm_latest_pilot() {
  local dir published hash new ext
  have curl || blocked "Impossible de vérifier la version de l'outil (curl absent)."
  dir="$(mktemp -d)" || blocked "Impossible de créer un dossier temporaire."
  curl -fsSL -m 30 "$PILOT_SOURCE" -o "$dir/new" 2>/dev/null || { rm -rf "$dir"; blocked "Impossible de vérifier que cet outil est à jour (connexion Internet ?)."; }
  published="$(sed -n 's/^PILOT_VERSION="\([0-9.]*\)".*/\1/p' "$dir/new" | head -n1)"
  # un pilote Windows publié à cette adresse (essais) porte le numéro sous l'autre forme
  [ -n "$published" ] || { rm -rf "$dir"; blocked "La version publiée de l'outil est illisible."; }
  if [ "$(vnum "$published")" -le "$(vnum "$PILOT_VERSION")" ]; then rm -rf "$dir"; return 0; fi
  say "Nouvelle version de l'outil : $published. La version $PILOT_VERSION est périmée."
  [ "${UCA_UPDATED_TO:-}" = "$published" ] && { rm -rf "$dir"; blocked "La version $published reste introuvable après téléchargement."; }
  have openssl || { rm -rf "$dir"; blocked "La version $published est disponible, mais openssl manque pour vérifier sa signature."; }
  curl -fsSL -m 30 "$PILOT_SOURCE.sig" -o "$dir/sig64" 2>/dev/null || { rm -rf "$dir"; blocked "La signature de la version $published est introuvable."; }
  hash="$(tr -d '\r' < "$dir/new" | openssl dgst -sha256 -r | cut -d' ' -f1)"
  printf 'UCA-PILOT-V1:%s' "$hash" > "$dir/message"
  pilot_public > "$dir/public.pem"
  tr -d '\r\n' < "$dir/sig64" | openssl base64 -d -A > "$dir/sig" 2>/dev/null
  openssl dgst -sha256 -verify "$dir/public.pem" -signature "$dir/sig" "$dir/message" >/dev/null 2>&1 || { rm -rf "$dir"; blocked "La version $published téléchargée n'a pas la signature du projet : elle n'est pas exécutée."; }
  ext="${SELF##*.}"; [ "$ext" = "command" ] || ext="sh"
  new="$SELFDIR/maj-extension-v$published.$ext"
  local replace=0 d="$SELFDIR"
  case "$(basename "$SELF")" in maj-extension*) replace=1 ;; esac
  while [ -n "$d" ] && [ "$d" != "/" ] && [ "$d" != "." ]; do [ -e "$d/.git" ] && replace=0; d="$(dirname "$d")"; done
  { [ "$replace" = "1" ] && tr -d '\r' < "$dir/new" > "$new" 2>/dev/null; } || { new="$dir/maj-extension-v$published.$ext"; tr -d '\r' < "$dir/new" > "$new"; replace=0; }
  chmod +x "$new"
  # L'ancien fichier n'est pas supprimé ici : c'est la nouvelle version qui le fait dès qu'elle démarre (remove_old_pilots).
  if [ "$replace" = "1" ] && [ "$new" != "$SELF" ]; then export UCA_REPLACES="$SELF"; fi
  say "Lancement de l'outil $published..."
  UCA_UPDATED_TO="$published" exec bash "$new" "${ORIG_ARGS[@]}"
}
# Cette version est la dernière : les anciennes versions du pilote encore présentes (à côté d'elle, ou celle qui l'a installée) sont supprimées.
remove_old_pilots() {
  local f v d="$SELFDIR"
  while [ -n "$d" ] && [ "$d" != "/" ] && [ "$d" != "." ]; do [ -e "$d/.git" ] && return 0; d="$(dirname "$d")"; done
  for f in "$SELFDIR"/maj-extension*.sh "$SELFDIR"/maj-extension*.command "${UCA_REPLACES:-/nonexistent}"; do
    [ -f "$f" ] || continue
    [ "$f" -ef "$SELF" ] && continue
    case "$(basename "$f")" in maj-extension.sh|maj-extension.command|maj-extension-v*.sh|maj-extension-v*.command) ;; *) continue ;; esac
    v="$(sed -n 's/^PILOT_VERSION="\([0-9.]*\)".*/\1/p' "$f" | head -n1)"
    [ -n "$v" ] || continue
    [ "$(vnum "$v")" -lt "$(vnum "$PILOT_VERSION")" ] || continue
    if rm -f "$f"; then say "Ancien pilote $v supprimé : $f"; fi
  done
}
[ "${UNINSTALL:-0}" = "1" ] || { J_ON=1; trap on_exit EXIT; step "vérification de l'outil"; confirm_latest_pilot; remove_old_pilots; }

# ---------------------------------------------------------------- 1) quel dossier ?
TMPCAND="$(mktemp 2>/dev/null || echo "/tmp/myuca-cand.$$")"
TMP=""
cleanup() { rm -f "$TMPCAND"; [ -n "$TMP" ] && [ -d "$TMP" ] && rm -rf "$TMP"; }

end() {   # ferme proprement quand le script a été lancé par double-clic (macOS)
  if [ "$YES" != "1" ] && [ -t 0 ] && [ "$OS" = "Darwin" ]; then printf '\nAppuie sur Entrée pour fermer cette fenêtre. '; read -r _ || true; fi
}

# ---------------------------------------------------------------- détection des navigateurs installés (rien n'est lancé, aucun droit particulier)
CHROME_NAMES=""; FIREFOX_NAMES=""; DEFAULT_FAMILY=""
add_name() {   # add_name chrome|firefox "Nom"  (sans doublon)
  case "$1" in
    chrome)  case ", $CHROME_NAMES," in *", $2,"*) ;; *) CHROME_NAMES="${CHROME_NAMES:+$CHROME_NAMES, }$2" ;; esac ;;
    firefox) case ", $FIREFOX_NAMES," in *", $2,"*) ;; *) FIREFOX_NAMES="${FIREFOX_NAMES:+$FIREFOX_NAMES, }$2" ;; esac ;;
  esac
}
detect_browsers() {
  CHROME_NAMES=""; FIREFOX_NAMES=""; DEFAULT_FAMILY=""
  local pair b d fl
  # commandes dans le PATH
  for pair in "google-chrome:Google Chrome" "google-chrome-stable:Google Chrome" "chromium:Chromium" "chromium-browser:Chromium" "brave-browser:Brave" "brave:Brave" \
              "microsoft-edge:Edge" "microsoft-edge-stable:Edge" "vivaldi:Vivaldi" "vivaldi-stable:Vivaldi"; do
    command -v "${pair%%:*}" >/dev/null 2>&1 && add_name chrome "${pair#*:}"
  done
  for pair in "firefox:Firefox" "firefox-esr:Firefox ESR" "firefox-developer-edition:Firefox Developer Edition" "firefox-nightly:Firefox Nightly" "firefox-beta:Firefox Beta"; do
    command -v "${pair%%:*}" >/dev/null 2>&1 && add_name firefox "${pair#*:}"
  done
  # Flatpak et snap
  for fl in "$HOME/.local/share/flatpak/exports/bin" /var/lib/flatpak/exports/bin /snap/bin; do
    for pair in "com.google.Chrome:Google Chrome" "org.chromium.Chromium:Chromium" "chromium:Chromium" "com.brave.Browser:Brave" "brave:Brave" "com.microsoft.Edge:Edge" "com.vivaldi.Vivaldi:Vivaldi"; do
      [ -x "$fl/${pair%%:*}" ] && add_name chrome "${pair#*:}"
    done
    for pair in "org.mozilla.firefox:Firefox" "firefox:Firefox"; do
      [ -x "$fl/${pair%%:*}" ] && add_name firefox "${pair#*:}"
    done
  done
  # installations hors du PATH
  for pair in "/opt/google/chrome/chrome:Google Chrome" "/opt/brave.com/brave/brave:Brave" "/opt/microsoft/msedge/msedge:Edge" "/opt/vivaldi/vivaldi:Vivaldi" "/usr/lib/chromium/chromium:Chromium"; do
    [ -x "${pair%%:*}" ] && add_name chrome "${pair#*:}"
  done
  for pair in "/usr/lib/firefox/firefox:Firefox" "/usr/lib/firefox-esr/firefox-esr:Firefox ESR" "/opt/firefox/firefox:Firefox" "/usr/lib64/firefox/firefox:Firefox"; do
    [ -x "${pair%%:*}" ] && add_name firefox "${pair#*:}"
  done
  # navigateur par défaut du bureau
  d=""
  command -v xdg-settings >/dev/null 2>&1 && d="$(xdg-settings get default-web-browser 2>/dev/null)"
  [ -n "$d" ] || { command -v xdg-mime >/dev/null 2>&1 && d="$(xdg-mime query default x-scheme-handler/https 2>/dev/null)"; }
  case "$d" in
    *firefox*) DEFAULT_FAMILY=firefox ;;
    *chrome*|*chromium*|*brave*|*edge*|*vivaldi*) DEFAULT_FAMILY=chrome ;;
  esac
  return 0
}

say ""; say "$(T "Recherche de l'extension My UCA..." "Searching for My UCA extension...")"
step "recherche du dossier"
PUB_VER="$(latest_version)"
[ -n "$PUB_VER" ] && say "$(T "Version publiée lue : $PUB_VER" "Published version read: $PUB_VER")"
detect_browsers
J_BROWSER="${CHROME_NAMES}${FIREFOX_NAMES:+${CHROME_NAMES:+, }$FIREFOX_NAMES}"
if [ -n "$CHROME_NAMES$FIREFOX_NAMES" ]; then say "$(T "Navigateur(s) détecté(s) sur cet ordinateur : " "Browser(s) detected on this computer: ")${CHROME_NAMES:-$(T 'aucun de la famille Chrome' 'no Chromium browser')}${FIREFOX_NAMES:+ ; $FIREFOX_NAMES}."; else say "$(T "Aucun navigateur détecté dans les emplacements habituels : je cherche quand même le dossier de l'extension." "No browser detected in standard locations: searching for extension folder anyway.")"; fi
DEST=""
if [ -n "$ARGDEST" ]; then
  add_cand "$(resolve_dir "$ARGDEST")" "dossier indiqué"
  [ "${#CPATH[@]}" -eq 0 ] && { say ""; fail "$(T "Dossier de l'extension introuvable (pas de manifest.json) : $ARGDEST" "Extension folder not found (missing manifest.json): $ARGDEST")"; say "  bash maj-extension.sh /chemin/vers/le/dossier"; end; exit 2; }
  DEST="${CPATH[0]}"
else
  MINE=""
  [ -n "${EXT_ID:-}" ] && MINE="$(find_by_id "$EXT_ID")"
  if [ -n "$MINE" ]; then
    add_cand "$MINE" "extension qui demande la mise à jour, profil du navigateur"
    say "$(T "Dossier de ton extension, lu dans la configuration du navigateur." "Extension folder found in browser configuration.")"
  else
    # Les dossiers chargés par les navigateurs passent AVANT la mémoire.
    find_in_browsers
    limit_to_browser
    # La mémoire et le dossier du script ne servent que si aucun navigateur ne charge l'extension.
    if [ "${#CPATH[@]}" -eq 0 ]; then
      [ -f "$CFG" ] && add_cand "$(head -n1 "$CFG")" "dossier utilisé la dernière fois"
      add_cand "$SELFDIR" "dossier de ce script"
    fi
  fi
  if [ "${#CPATH[@]}" -eq 0 ]; then
    fail "$(T "Je n'ai pas retrouvé l'extension automatiquement." "Could not find extension folder automatically.")"
    [ "$YES" = "1" ] && { say "$(T "Dossier de l'extension introuvable : relance avec le chemin du dossier en argument." "Extension folder not found: pass the folder path as argument.")"; exit 2; }
    pick_dir || { say "$(T "Annulé : rien n'a été modifié." "Cancelled: nothing was modified.")"; end; exit 3; }
    J_ERR=""
    DEST="$CHOSEN"
  elif [ "$YES" = "1" ] || [ -n "$MINE" ]; then
    DEST="${CPATH[0]}"; say "$(T "Dossier détecté" "Folder detected") : $DEST  ($(names_for "$DEST" "$(is_firefox_dir "$DEST" && echo 1 || echo 0)"))"
  else
    step "confirmation"
    confirm; rc=$?
    [ "$rc" -ne 0 ] && { say ""; say "$(T "Annulé : rien n'a été modifié." "Cancelled: nothing was modified.")"; end; exit 3; }
    DEST="$CHOSEN"
  fi
fi
mkdir -p "$CFGDIR" 2>/dev/null && printf '%s\n' "$DEST" > "$CFG"
J_DIR="$DEST"; step "dossier trouvé"
# Battement : pilote-en-cours.json (dans le dossier de l'extension) porte l'heure du dernier battement. L'extension le lit : si la
# fenêtre du terminal est fermée avant la fin, le fichier dit « interrompu » (ou n'est plus mis à jour) et l'extension demande à
# l'utilisateur s'il veut vraiment mettre à jour.
HB="$DEST/pilote-en-cours.json"; HBPID=""; HBSTATE="erreur"
hb_write() { printf '{"state":"%s","t":%s,"pilot":"%s","pid":%s}' "$1" "$(( $(date +%s) * 1000 ))" "$PILOT_VERSION" "$$" > "$HB" 2>/dev/null; }
hb_stop() { [ -n "$HBPID" ] && kill "$HBPID" 2>/dev/null; HBPID=""; hb_write "$1"; }
if hb_write running; then
  ( while kill -0 "$$" 2>/dev/null; do hb_write running; sleep 1; done; hb_write interrompu ) >/dev/null 2>&1 &
  HBPID=$!
  HB_ON=1
  say "Suivi de la mise à jour actif : cette fenêtre doit rester ouverte jusqu'à la fin."
fi
install_pilot

# ---------------------------------------------------------------- 2) y a-t-il une nouvelle version ? 3) mise à jour
TMP="$(mktemp -d 2>/dev/null || { mkdir -p "/tmp/myuca.$$" && echo "/tmp/myuca.$$"; })"
format_bytes() {
  local b="$1"
  awk -v b="$b" -v fr="$IS_FR" 'BEGIN {
    if (b >= 1048576) printf (fr ? "%.2f Mo (%.0f octets)" : "%.2f MB (%.0f bytes)"), b/1048576, b;
    else if (b >= 1024) printf (fr ? "%.1f Ko (%.0f octets)" : "%.1f KB (%.0f bytes)"), b/1024, b;
    else printf (fr ? "%.0f octets" : "%.0f bytes"), b;
  }'
}
check_free_space() {   # $1 = pkg bytes, $2... = dirs
  local pkg="${1:-0}" need=$(( 4194304 ))
  shift
  [ "$pkg" -gt 0 ] 2>/dev/null && need=$(( pkg * 4 + 2097152 ))
  [ "$need" -lt 4194304 ] && need=4194304
  local d avail kb
  for d in "$@"; do
    [ -n "$d" ] || continue
    mkdir -p "$d" 2>/dev/null || true
    [ -d "$d" ] || d="$(dirname "$d")"
    [ -d "$d" ] || continue
    if [ -n "${UCA_FAKE_FREE_BYTES:-}" ]; then
      avail="$UCA_FAKE_FREE_BYTES"
    else
      kb="$(df -Pk "$d" 2>/dev/null | awk 'NR==2{print $4}')"
      case "$kb" in ''|*[!0-9]*) continue ;; esac
      avail=$(( kb * 1024 ))
    fi
    if [ "$avail" -lt "$need" ]; then
      fail "$(T "Espace disque insuffisant dans $d : $(format_bytes "$need") requis, $(format_bytes "$avail") disponibles." "Not enough free disk space in $d: $(format_bytes "$need") required, $(format_bytes "$avail") available.")"
      return 1
    fi
  done
  return 0
}
fetch_pkg() {   # $1 = 1 pour Firefox -> PKGDIR = dossier du paquet décompressé (téléchargé une seule fois par type)
  local ff="$1" url="$URL_CHROME" sub="xc"
  [ "$ff" = "2" ] && { url="$URL_SAFARI"; sub="xs"; }
  [ "$ff" = "1" ] && { url="$URL_FF"; sub="xf"; }
  if [ -f "$TMP/$sub/manifest.json" ]; then PKGDIR="$TMP/$sub"; return 0; fi
  step "téléchargement"
  say "$(T "Téléchargement de la mise à jour" "Downloading update") ($(case "$ff" in 1) echo Firefox ;; 2) echo Safari ;; *) echo 'Chrome / Edge / Brave' ;; esac))..."
  local cache="$CFGDIR/cache" part sigf pkg_len=0 cur_len=0 rc=0 fp=""
  mkdir -p "$cache" 2>/dev/null || cache="$TMP"
  part="$cache/$sub.zip.part"
  sigf="$TMP/$sub.sig"
  case "$url" in
    file://*)
      fp="${url#file://}"
      case "$fp" in /[A-Za-z]:/*) fp="/$(printf '%s' "${fp:1:1}" | tr 'A-Z' 'a-z')/${fp:4}" ;; esac
      [ -f "$fp" ] || fp="/${fp#/}"
      [ -f "$fp" ] && pkg_len="$(wc -c < "$fp" 2>/dev/null | tr -d ' ')"
      ;;
    https://*|http://*)
      if have curl; then
        pkg_len="$(curl -fsSLI --max-time 20 "$url" 2>/dev/null | awk 'tolower($1)=="content-length:"{gsub("\r","",$2); v=$2} END{print v+0}')"
      fi
      ;;
  esac
  if [ "${pkg_len:-0}" -gt 0 ] 2>/dev/null; then
    say "$(T 'Taille du paquet : ' 'Package size: ')$(format_bytes "$pkg_len")"
  fi
  check_free_space "${pkg_len:-0}" "$cache" "$TMP" "${DEST:-$TMP}" || return 1
  if [ -f "$part" ]; then
    cur_len="$(wc -c < "$part" 2>/dev/null | tr -d ' ')"
    if [ "${pkg_len:-0}" -gt 0 ] && [ "${cur_len:-0}" -gt "$pkg_len" ]; then
      rm -f "$part"; cur_len=0
    fi
  fi
  if [ "${pkg_len:-0}" -gt 0 ] && [ "${cur_len:-0}" -eq "$pkg_len" ]; then
    cp -f "$part" "$TMP/$sub.zip"
  elif have curl; then
    if [ "${cur_len:-0}" -gt 0 ]; then
      say "$(T 'Reprise du téléchargement coupé (' 'Resuming interrupted download (')$(format_bytes "$cur_len"))..."
      curl -fsSL -C - --max-time 90 "$url" -o "$part"
      rc=$?
      if [ "$rc" -eq 33 ]; then
        rm -f "$part"
        curl -fsSL --max-time 90 "$url" -o "$part" || { fail "$(T "Erreur : téléchargement impossible (connexion ?). Rien n'a été modifié." "Error: download failed (connection?). Nothing was modified.")"; return 1; }
      elif [ "$rc" -ne 0 ]; then
        fail "$(T "Erreur : téléchargement interrompu (connexion ?). Relance pour reprendre." "Error: download interrupted (connection?). Re-run to resume.")"; return 1
      fi
    else
      curl -fsSL --max-time 90 "$url" -o "$part" || { fail "$(T "Erreur : téléchargement impossible (connexion ?). Rien n'a été modifié." "Error: download failed (connection?). Nothing was modified.")"; return 1; }
    fi
    cp -f "$part" "$TMP/$sub.zip"
  elif have wget; then
    [ "${cur_len:-0}" -gt 0 ] && say "$(T 'Reprise du téléchargement coupé (' 'Resuming interrupted download (')$(format_bytes "$cur_len"))..."
    wget -c -q -O "$part" "$url" || { fail "$(T "Erreur : téléchargement impossible (connexion ?). Rien n'a été modifié." "Error: download failed (connection?). Nothing was modified.")"; return 1; }
    cp -f "$part" "$TMP/$sub.zip"
  else
    fail "$(T "Erreur : ni curl ni wget n'est installé." "Error: neither curl nor wget is installed.")"; return 1
  fi
  if have curl; then curl -fsSL --max-time 30 "$url.sig" -o "$sigf" 2>/dev/null || curl -fsSL --max-time 30 "$url.sig?t=$(date +%s)" -o "$sigf"; else wget -q -O "$sigf" "$url.sig"; fi || { fail "$(T "Erreur : signature du paquet introuvable. Rien n'a été modifié." "Error: package signature not found. Nothing was modified.")"; return 1; }
  pkg_signed "$TMP/$sub.zip" "$sigf"; case $? in 0) rm -f "$part" ;; 2) fail "$(T "Erreur : openssl manque pour vérifier la signature du paquet. Rien n'a été modifié." "Error: openssl is missing to verify package signature. Nothing was modified.")"; return 1 ;; *) rm -f "$part"; fail "$(T "Erreur : le paquet n'a pas la signature du projet. Rien n'a été modifié." "Error: package does not carry the project signature. Nothing was modified.")"; return 1 ;; esac
  mkdir -p "$TMP/$sub"
  if have unzip; then unzip -q -o "$TMP/$sub.zip" -d "$TMP/$sub" || { fail "$(T 'Erreur : ZIP illisible.' 'Error: unreadable ZIP.')"; return 1; }
  elif have python3; then python3 -c 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$TMP/$sub.zip" "$TMP/$sub" || { fail "$(T 'Erreur : ZIP illisible.' 'Error: unreadable ZIP.')"; return 1; }
  else fail "$(T 'Erreur : « unzip » n’est pas installé (sudo apt install unzip).' 'Error: "unzip" is not installed.')"; return 1; fi
  [ -f "$TMP/$sub/manifest.json" ] || { fail "$(T 'Erreur : ZIP invalide (pas de manifest.json).' 'Error: invalid ZIP (missing manifest.json).')"; return 1; }
  is_ext_dir "$TMP/$sub" || { fail "$(T 'Erreur : ZIP inattendu (le nom ne contient pas « UCA »).' 'Error: unexpected ZIP (name does not contain UCA).')"; return 1; }
  PKGDIR="$TMP/$sub"
}

# Mise à jour d'un dossier ($PKGDIR vers $T, sauvegarde dans $SAVE) : tout sauf manifest.json, vérification fichier par
# fichier avec le paquet signé, puis manifest.json en dernier. Au moindre écart, l'ancienne version est remise.
pkg_sums() {   # pkg_sums paquet dossier : sommes, lues dans « dossier », de tous les fichiers du paquet
  (cd "$1" && find . -type f -print0) | (cd "$2" && xargs -0 cksum 2>&1) | LC_ALL=C sort
}
update_folder() {
  local f bad="" added=() man="$PKGDIR.manifest"
  while IFS= read -r f; do
    if [ ! -e "$T/$f" ]; then added+=("$f")
    elif [ -f "$T/$f" ] && ! cmp -s "$T/$f" "$PKGDIR/$f"; then mkdir -p "$SAVE/$(dirname "$f")" && cp -p "$T/$f" "$SAVE/$f" || { fail "Erreur : sauvegarde impossible. Rien n'a été modifié."; return 1; }
    fi
  done < <(cd "$PKGDIR" && find . -type f)
  [ -d "$SAVE" ] && say "Copie de sécurité des fichiers remplacés : $SAVE"
  # Tout sauf manifest.json (mis de côté le temps de la copie), puis une seule comparaison pour tout le paquet.
  mv "$PKGDIR/manifest.json" "$man" || { fail "Erreur : paquet illisible. Rien n'a été modifié."; return 1; }
  if ! cp -Rf "$PKGDIR/." "$T/"; then bad="copie refusée"
  elif [ "$(pkg_sums "$PKGDIR" "$PKGDIR")" != "$(pkg_sums "$PKGDIR" "$T")" ]; then
    bad="$(diff <(pkg_sums "$PKGDIR" "$PKGDIR") <(pkg_sums "$PKGDIR" "$T") | sed -n 's/^< [0-9]* [0-9]* \.\///p' | head -n1)"; bad="${bad:-contenu différent}"
  fi
  mv "$man" "$PKGDIR/manifest.json"
  if [ -z "$bad" ]; then
    cp -f "$PKGDIR/manifest.json" "$T/manifest.json.nouveau" && mv -f "$T/manifest.json.nouveau" "$T/manifest.json" && cmp -s "$PKGDIR/manifest.json" "$T/manifest.json" && return 0
    bad="manifest.json"
  fi
  rm -f "$T/manifest.json.nouveau"
  for f in "${added[@]}"; do [ -f "$T/$f" ] && rm -f "$T/$f"; done
  local back=1
  if [ -d "$SAVE" ]; then
    while IFS= read -r f; do [ "$f" = "./manifest.json" ] || cp -pf "$SAVE/$f" "$T/$f" || back=0; done < <(cd "$SAVE" && find . -type f)
    [ -f "$SAVE/manifest.json" ] && { cp -pf "$SAVE/manifest.json" "$T/manifest.json" || back=0; }
  fi
  if [ "$back" = "1" ]; then fail "Erreur : fichier mal copié ($bad). L'ancienne version a été remise en place."
  else fail "Erreur : fichier mal copié ($bad). Retour arrière incomplet : les anciens fichiers sont dans $SAVE"; fi
  return 1
}

# cibles : le dossier choisi + les dossiers des autres navigateurs rangés à côté (extension_uca_chrome / _edge / _firefox...)
TARGETS=("$DEST")
if [ -z "$ARGDEST" ] && [ -z "$BROWSER" ]; then
  par="$(dirname "$DEST")"
  for sd in "$par"/*/; do
    sd="${sd%/}"
    [ "$sd" = "$DEST" ] && continue
    if [ -n "$(leaf_browser "$sd")" ] && is_ext_dir "$sd"; then TARGETS+=("$sd"); say "Autre navigateur détecté : $sd"; fi
  done
  d_ff=0; is_firefox_dir "$DEST" && d_ff=1
  have_other=0; for t in "${TARGETS[@]}"; do f2=0; is_firefox_dir "$t" && f2=1; [ "$f2" != "$d_ff" ] && have_other=1; done
  if [ "$have_other" = "0" ]; then
    for i in "${!CPATH[@]}"; do f2=0; is_firefox_dir "${CPATH[$i]}" && f2=1; [ "$f2" != "$d_ff" ] && { TARGETS+=("${CPATH[$i]}"); say "Autre navigateur détecté : ${CPATH[$i]}"; break; }; done
  fi
fi
ANY_FF=0; ANY_SAFARI=0; CH_NAMES=""; FIRSTVER=""; NEW=""
for T in "${TARGETS[@]}"; do
  ff="$(dir_kind "$T")"
  OLD="$(manifest_version "$T")"
  if [ -n "${PUB_VER:-}" ] && [ -n "$OLD" ] && [ "$(vnum "$PUB_VER")" -lt "$(vnum "$OLD")" ]; then
    fail "$(T "Refusée : la version publiée ($PUB_VER) est plus ancienne que la version installée ($OLD), même avec --force." "Refused: published version ($PUB_VER) is older than installed version ($OLD), even with --force.")"
    end; exit 1
  fi
  fetch_pkg "$ff" || { end; exit 1; }
  names="$(names_for "$T" "$ff")"
  OLD="$(manifest_version "$T")"; NEW="$(manifest_version "$PKGDIR")"
  J_BEFORE="$OLD"; J_BROWSER="$names"
  say ""; say "$(T 'Dossier' 'Folder') : $T  ($names)"
  say "$(T 'Version installee' 'Installed version') : $OLD   $(T 'Derniere version' 'Latest version') : $NEW"
  if [ "$(vnum "$NEW")" -lt "$(vnum "$OLD")" ]; then
    fail "$(T "Refusée : la version du paquet ($NEW) est plus ancienne que la version installée ($OLD), même avec --force." "Refused: package version ($NEW) is older than installed version ($OLD), even with --force.")"
    end; exit 1
  elif [ "$(vnum "$NEW")" -le "$(vnum "$OLD")" ] && [ "$FORCE" != "1" ]; then
    say "$(T "Déjà à jour (utilise --force pour réinstaller quand même)." "Already up to date (use --force to reinstall anyway).")"
  else
    step "copie des fichiers"
    rm -f "$PKGDIR"/maj-extension.*   # le script en cours n'est jamais écrasé
    SAVE="$CFGDIR/sauvegardes/$(date +%Y%m%d-%H%M%S)-$(basename "$T")-$OLD"
    update_folder || { end; exit 1; }
    find "$T" \( -name desktop.ini -o -name Thumbs.db -o -name .DS_Store \) -type f -delete 2>/dev/null
    [ "$(manifest_version "$T")" = "$NEW" ] || { fail "$(T "Erreur : le dossier est resté en version $(manifest_version "$T") au lieu de $NEW." "Error: folder remained at version $(manifest_version "$T") instead of $NEW.")"; end; exit 1; }
    J_AFTER="$NEW"
    say "OK : $OLD -> $NEW"
  fi
  if [ "$ff" = "2" ]; then ANY_SAFARI=1; elif [ "$ff" = "1" ]; then ANY_FF=1; else CH_NAMES="${CH_NAMES:+$CH_NAMES, }$names"; fi
  [ -z "$FIRSTVER" ] && FIRSTVER="$(manifest_version "$T")"
done
if [ -n "$WANT_VER" ] && [ "$FIRSTVER" != "$WANT_VER" ]; then say "$(T "Remarque : la version attendue était $WANT_VER, le dossier contient maintenant $FIRSTVER." "Note: expected version was $WANT_VER, folder now has $FIRSTVER.")"; fi
say ""
if [ -n "$CH_NAMES" ]; then
  say "$(T "Pour appliquer la mise à jour : dans chrome://extensions (edge://extensions, brave://extensions), clique sur « Recharger »" "To apply the update: in chrome://extensions (edge://extensions, brave://extensions), click \"Reload\"")"
  say "$(T "(flèche ronde) sur la carte de l'extension. Elle se recharge aussi toute seule à la prochaine vérification." "on the extension card. It also reloads automatically at the next check.")"
fi
if [ "$ANY_FF" = "1" ]; then
  say "$(T "Firefox : ouvre about:debugging#/runtime/this-firefox et clique sur « Recharger » sur la carte de l'extension." "Firefox: open about:debugging#/runtime/this-firefox and click \"Reload\" on the extension card.")"
fi
if [ "$ANY_SAFARI" = "1" ]; then
  say "$(T "Safari : Réglages > Développeur > Ajouter une extension temporaire, puis choisis de nouveau le dossier extension_uca_safari." "Safari: Settings > Developer > Add Temporary Extension, then pick the extension_uca_safari folder again.")"
fi
HBSTATE=termine; hb_stop termine
step "terminé"
open_in_browser
end
exit 0
