#!/usr/bin/env bash
# ----------------------------------------------------------------------------------------------------------------
#  Installateur Linux de l'extension « Emploi du temps UCA » (non officielle) : Chrome / Chromium / Brave / Edge et Firefox.
#
#  - AUCUN sudo, aucun droit administrateur : tout est écrit dans ton dossier personnel ($HOME).
#  - Télécharge la dernière version sur https://kiricoucou.github.io/uca-extension/ (HTTPS), rien d'autre.
#  - Demande avant chaque étape (explorateur de fichiers si zenity / kdialog / yad est présent, sinon le terminal).
#  - Ne touche à tes données (Odin, notes...) jamais : elles vivent dans le navigateur, pas dans ces fichiers.
#
#  Usage :  bash install-linux.sh            (interactif)
#           bash install-linux.sh --yes      (réponses par défaut, sans question)
#           bash install-linux.sh --help
#  Le navigateur est détecté tout seul (une question seulement si Chrome et Firefox sont tous deux installés).
#  Variables : UCA_DIR=<dossier>  UCA_BROWSERS=chrome|firefox|both  UCA_YES=1  UCA_NO_OPEN=1 (n'ouvre rien)
# ----------------------------------------------------------------------------------------------------------------
# Version de l'installateur : à monter à chaque changement de ce fichier (elle figure dans le nom du fichier téléchargé).
INSTALLER_VERSION="2.0"
set -u

BASE_URL="${UCA_BASE_URL:-https://kiricoucou.github.io/uca-extension/extension}"   # UCA_BASE_URL : réservé aux tests locaux
ZIP_CHROME="uca-extension-chrome.zip"
ZIP_FIREFOX="uca-extension-firefox.zip"
GECKO_ID="uca-connecteur@site-emploi-du-temps.local"
DEFAULT_DIR="$HOME/Desktop"; [ -d "$HOME/Bureau" ] && [ ! -d "$HOME/Desktop" ] && DEFAULT_DIR="$HOME/Bureau"; [ -d "$DEFAULT_DIR" ] || DEFAULT_DIR="$HOME"   # Bureau : pas un dossier caché ni protégé (Chrome refuse ~/.local, ~/.config pour la mise à jour automatique)
YES="${UCA_YES:-0}"
NO_OPEN="${UCA_NO_OPEN:-0}"
TMP=""

for a in "$@"; do
  case "$a" in
    --yes|-y) YES=1 ;;
    --help|-h) sed -n '2,15p' "$0" | sed 's/^# \{0,2\}//'; exit 0 ;;
  esac
done

cleanup() { [ -n "$TMP" ] && [ -d "$TMP" ] && rm -rf "$TMP"; }
trap cleanup EXIT

if [ "$(id -u)" = "0" ]; then
  echo "Ne lance pas ce script avec sudo / en root : il n'en a pas besoin et écrirait dans le mauvais dossier."; exit 1
fi

say()  { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
warn() { printf '! %s\n' "$*" >&2; }

# ---------------------------------------------------------------- boîtes de dialogue (explorateur) ou terminal
GUI=""
if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && [ "$YES" != "1" ]; then
  for g in zenity kdialog yad; do command -v "$g" >/dev/null 2>&1 && { GUI="$g"; break; }; done
fi

ask_yes_no() {   # ask_yes_no "question" [défaut o|n]  -> 0 = oui
  local q="$1" def="${2:-o}"
  [ "$YES" = "1" ] && { [ "$def" = "o" ]; return; }
  case "$GUI" in
    zenity) zenity --question --width=460 --title="Extension UCA" --ok-label="Oui" --cancel-label="Non" --text="$q" 2>/dev/null; return ;;
    yad)    yad --question --width=460 --title="Extension UCA" --text="$q" 2>/dev/null; return ;;
    kdialog) kdialog --title "Extension UCA" --yesno "$q" 2>/dev/null; return ;;
  esac
  local hint="[O/n]"; [ "$def" = "n" ] && hint="[o/N]"
  local r; read -r -p "$q $hint " r || r=""
  case "${r:-$def}" in o|O|oui|OUI|y|Y|yes) return 0 ;; *) return 1 ;; esac
}

choose_dir() {   # choose_dir "titre" "défaut"  -> écrit le dossier choisi sur stdout
  local title="$1" def="$2" out=""
  mkdir -p "$def" 2>/dev/null
  if [ "$YES" = "1" ]; then printf '%s' "$def"; return; fi
  case "$GUI" in
    zenity) out="$(zenity --file-selection --directory --filename="$def/" --title="$title" 2>/dev/null)" ;;
    yad)    out="$(yad --file --directory --filename="$def/" --title="$title" 2>/dev/null)" ;;
    kdialog) out="$(kdialog --getexistingdirectory "$def" --title "$title" 2>/dev/null)" ;;
    *) read -r -e -p "$title [$def] : " out || out="" ;;
  esac
  printf '%s' "${out:-$def}"
}

# ---------------------------------------------------------------- détection des navigateurs installés (rien n'est ouvert, aucun droit particulier)
# Pour chacun : nom, version (« navigateur --version ») et date (celle du fichier du navigateur = date de cette version sur cet ordinateur).
DET_ID=(); DET_LABEL=(); DET_FAMILY=(); DET_BIN=(); DET_VER=(); DET_DATE=()
CHROME_NAMES=""; FIREFOX_NAMES=""; DEFAULT_FAMILY=""
HELP_URL="${UCA_HELP_URL:-https://kiricoucou.github.io/uca-extension/aide.html}"
LOGO_DIR=""
add_browser() {   # add_browser id "Nom" famille binaire   (une seule fois par id)
  local k; for k in "${DET_ID[@]:-}"; do [ "$k" = "$1" ] && return 0; done
  DET_ID+=("$1"); DET_LABEL+=("$2"); DET_FAMILY+=("$3"); DET_BIN+=("$4")
}
fr_date() {   # fr_date secondes_unix -> « 12 novembre 2025 »
  local m=(janvier février mars avril mai juin juillet août septembre octobre novembre décembre) d mo y
  d="$(date -d "@$1" +%-d 2>/dev/null)" || return 1
  mo="$(date -d "@$1" +%-m 2>/dev/null)"; y="$(date -d "@$1" +%Y 2>/dev/null)"
  printf '%s %s %s' "$d" "${m[$((mo - 1))]}" "$y"
}
browser_version() {   # browser_version binaire -> numéro de version (vide si inconnu)
  local out; out="$(if command -v timeout >/dev/null 2>&1; then timeout 6 "$1" --version 2>/dev/null; else "$1" --version 2>/dev/null; fi | head -n1)"
  printf '%s' "$out" | grep -o '[0-9][0-9]*\(\.[0-9][0-9]*\)\+' | head -n1
}
detect_browsers() {
  DET_ID=(); DET_LABEL=(); DET_FAMILY=(); DET_BIN=(); DET_VER=(); DET_DATE=(); CHROME_NAMES=""; FIREFOX_NAMES=""; DEFAULT_FAMILY=""
  local pair b bin fl d i real ts
  # commandes dans le PATH
  for pair in "google-chrome:chrome:Google Chrome" "google-chrome-stable:chrome:Google Chrome" "chromium:chromium:Chromium" "chromium-browser:chromium:Chromium" "brave-browser:brave:Brave" "brave:brave:Brave" \
              "microsoft-edge:edge:Edge" "microsoft-edge-stable:edge:Edge" "vivaldi:vivaldi:Vivaldi" "vivaldi-stable:vivaldi:Vivaldi"; do
    b="${pair%%:*}"; command -v "$b" >/dev/null 2>&1 && { pair="${pair#*:}"; add_browser "${pair%%:*}" "${pair#*:}" chrome "$(command -v "$b")"; }
  done
  for pair in "firefox:firefox:Firefox" "firefox-esr:firefox:Firefox ESR" "firefox-developer-edition:firefox:Firefox Developer Edition" "firefox-nightly:firefox:Firefox Nightly" "firefox-beta:firefox:Firefox Beta"; do
    b="${pair%%:*}"; command -v "$b" >/dev/null 2>&1 && { pair="${pair#*:}"; add_browser "${pair%%:*}" "${pair#*:}" firefox "$(command -v "$b")"; }
  done
  # Flatpak et snap
  for fl in "$HOME/.local/share/flatpak/exports/bin" /var/lib/flatpak/exports/bin /snap/bin; do
    for pair in "com.google.Chrome:chrome:Google Chrome" "org.chromium.Chromium:chromium:Chromium" "chromium:chromium:Chromium" "com.brave.Browser:brave:Brave" "brave:brave:Brave" "com.microsoft.Edge:edge:Edge" "com.vivaldi.Vivaldi:vivaldi:Vivaldi"; do
      [ -x "$fl/${pair%%:*}" ] && { bin="$fl/${pair%%:*}"; pair="${pair#*:}"; add_browser "${pair%%:*}" "${pair#*:}" chrome "$bin"; }
    done
    for pair in "org.mozilla.firefox:firefox:Firefox" "firefox:firefox:Firefox"; do
      [ -x "$fl/${pair%%:*}" ] && { bin="$fl/${pair%%:*}"; pair="${pair#*:}"; add_browser "${pair%%:*}" "${pair#*:}" firefox "$bin"; }
    done
  done
  # installations hors du PATH
  for pair in "/opt/google/chrome/chrome:chrome:Google Chrome" "/opt/brave.com/brave/brave:brave:Brave" "/opt/microsoft/msedge/msedge:edge:Edge" "/opt/vivaldi/vivaldi:vivaldi:Vivaldi" "/usr/lib/chromium/chromium:chromium:Chromium"; do
    [ -x "${pair%%:*}" ] && { bin="${pair%%:*}"; pair="${pair#*:}"; add_browser "${pair%%:*}" "${pair#*:}" chrome "$bin"; }
  done
  for pair in "/usr/lib/firefox/firefox:firefox:Firefox" "/usr/lib/firefox-esr/firefox-esr:firefox:Firefox ESR" "/opt/firefox/firefox:firefox:Firefox" "/usr/lib64/firefox/firefox:firefox:Firefox"; do
    [ -x "${pair%%:*}" ] && { bin="${pair%%:*}"; pair="${pair#*:}"; add_browser "${pair%%:*}" "${pair#*:}" firefox "$bin"; }
  done
  # version et date de chacun
  for i in "${!DET_ID[@]}"; do
    DET_VER[$i]="$(browser_version "${DET_BIN[$i]}")"
    real="$(readlink -f "${DET_BIN[$i]}" 2>/dev/null || printf '%s' "${DET_BIN[$i]}")"
    ts="$(stat -c %Y "$real" 2>/dev/null)"; DET_DATE[$i]="$([ -n "$ts" ] && fr_date "$ts")"
    if [ "${DET_FAMILY[$i]}" = chrome ]; then CHROME_NAMES="${CHROME_NAMES:+$CHROME_NAMES, }${DET_LABEL[$i]}"; else FIREFOX_NAMES="${FIREFOX_NAMES:+$FIREFOX_NAMES, }${DET_LABEL[$i]}"; fi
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
# Détection approfondie (bouton « Relancer la détection ») : fichiers .desktop des navigateurs, Flatpak, snap, puis recherche des programmes
# dans les dossiers où l'on installe à la main (/opt, /usr/local, ~/.local, ~/Applications, Téléchargements, Bureau, AppImage).
DEEP_DONE=0; DEEP_ADDED=0
id_from_text() {   # id_from_text "texte" -> id|Nom|famille   (reconnaît le navigateur d'après un nom ou un chemin)
  local s; s="$(printf '%s' "$1" | tr 'A-Z' 'a-z')"
  case "$s" in
    *firefox-esr*|*firefox_esr*) echo "firefox-esr|Firefox ESR|firefox" ;;
    *firefox*developer*|*firefox-developer*) echo "firefox-developer-edition|Firefox Developer Edition|firefox" ;;
    *firefox*nightly*) echo "firefox-nightly|Firefox Nightly|firefox" ;;
    *firefox*) echo "firefox|Firefox|firefox" ;;
    *brave*) echo "brave|Brave|chrome" ;;
    *msedge*|*microsoft-edge*|*microsoft\ edge*|*com.microsoft.edge*) echo "edge|Edge|chrome" ;;
    *vivaldi*) echo "vivaldi|Vivaldi|chrome" ;;
    *chromium*) echo "chromium|Chromium|chrome" ;;
    *google-chrome*|*google\ chrome*|*com.google.chrome*|*/chrome) echo "chrome|Google Chrome|chrome" ;;
  esac
}
add_found() {   # add_found chemin_ou_texte binaire
  local r id name fam; r="$(id_from_text "$1")"; [ -n "$r" ] || return 1
  id="${r%%|*}"; r="${r#*|}"; name="${r%%|*}"; fam="${r#*|}"
  local k; for k in "${DET_ID[@]:-}"; do [ "$k" = "$id" ] && return 1; done
  add_browser "$id" "$name" "$fam" "$2"; DEEP_ADDED=$((DEEP_ADDED + 1)); return 0
}
deep_detect_browsers() {
  local before="${#DET_ID[@]}" f d n ex bin line fam
  DEEP_DONE=1; DEEP_ADDED=0
  # 1. fichiers .desktop (catégorie « WebBrowser »)
  for d in "$HOME/.local/share/applications" /usr/share/applications /usr/local/share/applications /var/lib/snapd/desktop/applications "$HOME/.local/share/flatpak/exports/share/applications" /var/lib/flatpak/exports/share/applications; do
    [ -d "$d" ] || continue
    for f in "$d"/*.desktop; do
      [ -f "$f" ] || continue
      grep -qi '^Categories=.*WebBrowser' "$f" 2>/dev/null || continue
      n="$(grep -m1 '^Name=' "$f" | cut -d= -f2-)"; ex="$(grep -m1 '^Exec=' "$f" | cut -d= -f2- | sed 's/ *%[a-zA-Z].*//; s/^"\(.*\)"$/\1/')"
      bin="${ex%% *}"; [ -n "$bin" ] || continue
      case "$ex" in "flatpak run"*|*"/usr/bin/flatpak run"*) continue ;; esac
      [ -x "$bin" ] || bin="$(command -v "$bin" 2>/dev/null)"
      [ -n "$bin" ] && add_found "$n $ex $f" "$bin"
    done
  done
  # 2. Flatpak et snap installés mais sans lanceur dans les dossiers habituels
  if command -v flatpak >/dev/null 2>&1; then
    for line in $(flatpak list --app --columns=application 2>/dev/null); do add_found "$line" "flatpak run $line"; done
  fi
  if command -v snap >/dev/null 2>&1; then
    for line in $(snap list 2>/dev/null | awk 'NR>1{print $1}'); do case "$line" in chromium|brave|firefox) add_found "$line" "/snap/bin/$line" ;; esac; done
  fi
  # 3. programmes posés à la main
  for d in /opt /usr/local "$HOME/.local" "$HOME/Applications" "$HOME/Téléchargements" "$HOME/Downloads" "$HOME/Bureau" "$HOME/Desktop" "$HOME/bin"; do
    [ -d "$d" ] || continue
    while IFS= read -r f; do add_found "$f" "$f"; done < <(timeout 20 find "$d" -maxdepth 4 -type f -perm -u+x \( -name chrome -o -name brave -o -name msedge -o -name vivaldi -o -name firefox -o -name firefox-bin -o -iname "*.AppImage" \) 2>/dev/null | grep -i 'chrome\|brave\|edge\|vivaldi\|firefox\|chromium' | head -20)
  done
  # version et date des navigateurs trouvés en plus, familles
  local i real ts
  for ((i = before; i < ${#DET_ID[@]}; i++)); do
    DET_VER[$i]="$(browser_version "${DET_BIN[$i]}")"
    real="$(readlink -f "${DET_BIN[$i]}" 2>/dev/null || printf '%s' "${DET_BIN[$i]}")"
    ts="$(stat -c %Y "$real" 2>/dev/null)"; DET_DATE[$i]="$([ -n "$ts" ] && fr_date "$ts")"
    if [ "${DET_FAMILY[$i]}" = chrome ]; then CHROME_NAMES="${CHROME_NAMES:+$CHROME_NAMES, }${DET_LABEL[$i]}"; else FIREFOX_NAMES="${FIREFOX_NAMES:+$FIREFOX_NAMES, }${DET_LABEL[$i]}"; fi
  done
  return 0
}

det_line() {   # det_line indice -> « Firefox version 121.0 qui date du 14 décembre 2025 »
  local i="$1" s="${DET_LABEL[$1]}"
  [ -n "${DET_VER[$i]}" ] && s="$s version ${DET_VER[$i]}" || s="$s (version inconnue)"
  [ -n "${DET_DATE[$i]}" ] && s="$s qui date du ${DET_DATE[$i]}"
  printf '%s' "$s"
}
# Les logos sont importés depuis le site du projet (un petit PNG par navigateur) pour la fenêtre de choix ; sans eux, la fenêtre s'affiche quand même.
fetch_logos() {
  [ -n "$LOGO_DIR" ] || { LOGO_DIR="$(mktemp -d 2>/dev/null)" || { LOGO_DIR=""; return 1; }; }
  local i id
  for i in "${!DET_ID[@]}"; do
    id="${DET_ID[$i]}"
    [ -s "$LOGO_DIR/$id.png" ] || fetch "$BASE_URL/logos/$id.png" "$LOGO_DIR/$id.png" >/dev/null 2>&1 || rm -f "$LOGO_DIR/$id.png"
  done
  return 0
}
help_page() { command -v xdg-open >/dev/null 2>&1 && [ "$NO_OPEN" != "1" ] && xdg-open "$HELP_URL" >/dev/null 2>&1 & return 0; }

RERUN_LABEL="Relancer la détection"
rerun_detection() {   # détection plus profonde ; la sélection se reconstruit avec ce qui a été trouvé
  say "Détection approfondie en cours (fichiers .desktop, Flatpak, snap, /opt, Téléchargements…)"
  local before="${#DET_ID[@]}"; deep_detect_browsers
  if [ "${#DET_ID[@]}" -gt "$before" ]; then local i; for ((i = before; i < ${#DET_ID[@]}; i++)); do say "Nous avons détecté le navigateur : $(det_line "$i")"; done
  else say "Aucun navigateur de plus n'a été trouvé."; fi
}
# Plusieurs navigateurs : liste à cocher (logos importés), plusieurs choix possibles. Annuler -> « vraiment quitter ? » : oui = on s'arrête,
# non = la page d'aide s'ouvre et la question est reposée. Écrit les identifiants choisis sur stdout (séparés par des espaces).
pick_browsers() {
  local i n="${#DET_ID[@]}" r rc ids q
  q="Pour quel navigateur voulez-vous installer l'extension ? (plusieurs choix possibles)"
  while :; do
    r=""; rc=0
    case "$GUI" in
      zenity)
        fetch_logos
        local args=(--list --imagelist --multiple --separator=' ' --width=720 --height=$((220 + 52 * n)) --title="Extension UCA" --ok-label="Valider" --cancel-label="Annuler"
                    --extra-button="$RERUN_LABEL" --text="$q
Ton navigateur n'apparaît pas ? Clique « $RERUN_LABEL » : la recherche sera plus profonde." --column="" --column="id" --column="Navigateur" --hide-column=2 --print-column=2)
        for i in "${!DET_ID[@]}"; do
          local logo="$LOGO_DIR/${DET_ID[$i]}.png"; [ -s "$logo" ] || logo="web-browser"
          args+=("$logo" "${DET_ID[$i]}" "$(det_line "$i")")
        done
        r="$(zenity "${args[@]}" 2>/dev/null)"; rc=$?
        if [ "$r" = "$RERUN_LABEL" ]; then rerun_detection >&2; n="${#DET_ID[@]}"; continue; fi ;;
      kdialog)
        local kargs=(--title "Extension UCA" --separate-output --checklist "$q")
        for i in "${!DET_ID[@]}"; do kargs+=("${DET_ID[$i]}" "$(det_line "$i")" on); done
        r="$(kdialog "${kargs[@]}" 2>/dev/null)"; rc=$?; r="$(printf '%s' "$r" | tr '\n' ' ')" ;;
      *)
        printf '\n%s\n' "$q" >&2
        for i in "${!DET_ID[@]}"; do printf '  %s) %s\n' "$((i + 1))" "$(det_line "$i")" >&2; done
        read -r -p "Numéros séparés par des espaces (ex : 1 3), Entrée = tous, r = relancer la détection (plus profonde), q = annuler : " r || { r="q"; }
        case "$r" in r|R) rerun_detection >&2; n="${#DET_ID[@]}"; continue ;; esac
        case "$r" in q|Q|annuler) rc=1; r="" ;; "") r="${DET_ID[*]}" ;; *)
          ids=""; for n2 in $r; do case "$n2" in ''|*[!0-9]*) ;; *) [ "$n2" -ge 1 ] && [ "$n2" -le "$n" ] && ids="$ids ${DET_ID[$((n2 - 1))]}" ;; esac; done; r="$ids" ;; esac ;;
    esac
    if [ "$rc" != "0" ]; then
      if ask_yes_no "Voulez-vous vraiment quitter l'installation ?" n; then say "Installation annulée : rien n'a été modifié." >&2; return 99; fi
      say "D'accord, l'installation continue. La page d'aide s'ouvre : $HELP_URL" >&2; help_page; continue
    fi
    r="$(printf '%s' "$r" | tr '|' ' ' | xargs)"
    [ -n "$r" ] && { printf '%s' "$r"; return; }
    say "Aucun navigateur coché : coches-en au moins un." >&2
  done
}

SELECTED_IDS=""; CHOICE_RESULT=""
choose_option() {   # choose_option -> CHOICE_RESULT = chrome|firefox|both ; SELECTED_IDS = navigateurs retenus (appelée sans sous-shell)
  [ -n "${UCA_BROWSERS:-}" ] && { CHOICE_RESULT="$UCA_BROWSERS"; return; }
  detect_browsers
  local n="${#DET_ID[@]}" i has_c=0 has_f=0 sel k
  if [ "$n" -gt 0 ]; then
    say ""
    for i in "${!DET_ID[@]}"; do say "Nous avons détecté le navigateur : $(det_line "$i")"; done
  fi
  if [ "$n" = "0" ]; then
    say "Aucun navigateur trouvé dans les emplacements habituels : détection approfondie…"
    rerun_detection; n="${#DET_ID[@]}"
    if [ "$n" -gt 0 ]; then
      if [ "$n" = "1" ]; then SELECTED_IDS="${DET_ID[0]}"; [ "${DET_FAMILY[0]}" = firefox ] && CHOICE_RESULT=firefox || CHOICE_RESULT=chrome; return; fi
      [ "$YES" = "1" ] && { SELECTED_IDS="${DET_ID[*]}"; CHOICE_RESULT=both; return; }
    fi
  fi
  if [ "$n" = "0" ]; then
    say "Aucun navigateur détecté automatiquement : dis-moi lequel tu utilises."
    [ "$YES" = "1" ] && { CHOICE_RESULT=both; return; }
    local r=""
    case "$GUI" in
      zenity) r="$(zenity --list --radiolist --width=460 --height=300 --title="Extension UCA" --ok-label="Valider" --cancel-label="Annuler" --text="Pour quel navigateur ?" --column="" --column="id" --column="Navigateur" --hide-column=2 --print-column=2 TRUE both "Chrome / Chromium / Brave / Edge et Firefox" FALSE chrome "Chrome, Chromium, Brave, Edge" FALSE firefox "Firefox" 2>/dev/null)" ;;
      kdialog) r="$(kdialog --title "Extension UCA" --menu "Pour quel navigateur ?" both "Chrome-like et Firefox" chrome "Chrome, Chromium, Brave, Edge" firefox "Firefox" 2>/dev/null)" ;;
      *) printf '\nPour quel navigateur ?\n  1) Chrome / Chromium / Brave / Edge\n  2) Firefox\n  3) Les deux\n' >&2; read -r -p "Choix [3] : " r || r=""
         case "${r:-3}" in 1) r=chrome ;; 2) r=firefox ;; *) r=both ;; esac ;;
    esac
    CHOICE_RESULT="${r:-both}"; return
  fi
  if [ "$n" = "1" ]; then sel="${DET_ID[0]}"; say "Un seul navigateur : pas de question à te poser."
  elif [ "$YES" = "1" ]; then sel="${DET_ID[*]}"
  else
    say ""
    sel="$(pick_browsers)"; [ $? = 99 ] && exit 0
  fi
  SELECTED_IDS="$sel"
  for k in $sel; do for i in "${!DET_ID[@]}"; do [ "${DET_ID[$i]}" = "$k" ] && { [ "${DET_FAMILY[$i]}" = chrome ] && has_c=1 || has_f=1; }; done; done
  if [ "$has_c" = 1 ] && [ "$has_f" = 1 ]; then CHOICE_RESULT=both; elif [ "$has_f" = 1 ]; then CHOICE_RESULT=firefox; else CHOICE_RESULT=chrome; fi
}

# ---------------------------------------------------------------- outils : téléchargement, décompression
fetch() {   # fetch url fichier
  local proto="--proto =https --tlsv1.2" wproto="--https-only"
  [ -n "${UCA_BASE_URL:-}" ] && { proto=""; wproto=""; }
  # shellcheck disable=SC2086
  if command -v curl >/dev/null 2>&1; then curl -fsSL $proto --retry 2 -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then wget -q $wproto -O "$2" "$1"
  else warn "Il faut curl ou wget (installe-en un avec ton gestionnaire de paquets)."; return 127; fi
}
unzip_to() {   # unzip_to fichier.zip dossier
  mkdir -p "$2"
  if command -v unzip >/dev/null 2>&1; then unzip -q -o "$1" -d "$2"
  elif command -v bsdtar >/dev/null 2>&1; then bsdtar -xf "$1" -C "$2"
  elif command -v python3 >/dev/null 2>&1; then python3 -c 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$1" "$2"
  elif command -v python >/dev/null 2>&1; then python -c 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$1" "$2"
  else warn "Il faut unzip (ou python3) pour décompresser."; return 127; fi
}
json_version() { sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$1" | head -n1; }

download_package() {   # download_package nom.zip dossier_destination  -> installe/maj, affiche la version
  local zip="$1" dest="$2" old="" new=""
  [ -z "$TMP" ] && TMP="$(mktemp -d)"
  say "Téléchargement de la dernière version ($zip)..."
  fetch "$BASE_URL/$zip?t=$(date +%s)" "$TMP/$zip" || { warn "Téléchargement impossible (connexion ? $BASE_URL/$zip)."; return 1; }
  local x="$TMP/x-${zip%.zip}"; rm -rf "$x"
  unzip_to "$TMP/$zip" "$x" || return 1
  [ -f "$x/manifest.json" ] || { warn "Paquet invalide : pas de manifest.json."; return 1; }
  grep -q 'UCA' "$x/manifest.json" || { warn "Paquet inattendu (nom sans « UCA ») : abandon."; return 1; }
  [ -f "$dest/manifest.json" ] && old="$(json_version "$dest/manifest.json")"
  new="$(json_version "$x/manifest.json")"
  mkdir -p "$dest" || { warn "Impossible de créer $dest"; return 1; }
  cp -a "$x/." "$dest/" || { warn "Copie impossible vers $dest"; return 1; }
  find "$dest" \( -name desktop.ini -o -name Thumbs.db -o -name .DS_Store \) -type f -delete 2>/dev/null   # Chrome refuse ces fichiers dans un dossier d'extension
  if [ -n "$old" ] && [ "$old" != "$new" ]; then say "OK : $old -> $new dans $dest"; else say "OK : version $new dans $dest"; fi
  INSTALLED_VERSION="$new"
  return 0
}

open_url() {   # open_url binaire url [url2...]  (la page de remerciement s'ouvre en second onglet)
  [ "$NO_OPEN" = "1" ] && return 0
  nohup "$1" "${@:2}" >/dev/null 2>&1 &
}
THANKS_URL="${BASE_URL%/extension}/merci.html?open=1"

# Barre de progression : fenêtre zenity si disponible, sinon barre dans le terminal.
PROG_FD=""
prog_start() {
  [ "$YES" = "1" ] && return 0
  if [ "$GUI" = "zenity" ]; then
    exec 3> >(zenity --progress --no-cancel --auto-close --width=460 --title="Extension UCA" --text="Préparation..." --percentage=0 2>/dev/null) && PROG_FD=3
  fi
}
prog() {   # prog pourcentage texte
  if [ -n "$PROG_FD" ]; then printf '%s\n# %s\n' "$1" "$2" >&3 2>/dev/null
  else
    local w=40 f i s=""; f=$(( $1 * w / 100 ))
    for ((i = 0; i < w; i++)); do [ $i -lt $f ] && s="$s#" || s="$s-"; done
    printf '\r\033[K[%s] %3d%%  %s' "$s" "$1" "$2"
    [ "$1" -ge 100 ] && printf '\n'
  fi
  return 0
}
prog_end() { [ -n "$PROG_FD" ] && { exec 3>&-; PROG_FD=""; }; }

# Ferme les navigateurs choisis : demande d'abord à l'utilisateur de les fermer, puis kill de ceux qui restent.
close_browsers() {   # close_browsers motif_pgrep ...
  local p running=0
  for p in "$@"; do pgrep -u "$(id -u)" -x "$p" >/dev/null 2>&1 && running=1; done
  [ "$running" = 0 ] && return 0
  ask_yes_no "Ferme correctement tes navigateurs (enregistre ton travail) puis clique Oui. Ceux qui resteront ouverts seront fermés de force. Continuer ?" o || return 1
  local i; for i in 1 2 3 4 5 6 7 8 9 10; do
    running=0; for p in "$@"; do pgrep -u "$(id -u)" -x "$p" >/dev/null 2>&1 && running=1; done
    [ "$running" = 0 ] && return 0; sleep 0.5
  done
  for p in "$@"; do pkill -u "$(id -u)" -x "$p" 2>/dev/null; done
  sleep 2
}
copy_clip() {   # copie dans le presse-papiers si possible
  if command -v wl-copy >/dev/null 2>&1; then printf '%s' "$1" | wl-copy 2>/dev/null && return 0
  elif command -v xclip >/dev/null 2>&1; then printf '%s' "$1" | xclip -selection clipboard 2>/dev/null && return 0
  elif command -v xsel >/dev/null 2>&1; then printf '%s' "$1" | xsel -b 2>/dev/null && return 0; fi
  return 1
}

# ---------------------------------------------------------------- Chrome / Chromium / Brave / Edge
chrome_ext_id() {   # chrome_ext_id /chemin/absolu  -> identifiant que Chrome / Chromium donne à ce dossier
  local h=""
  if command -v sha256sum >/dev/null 2>&1; then h="$(printf '%s' "$1" | sha256sum | cut -c1-32)"
  elif command -v shasum >/dev/null 2>&1; then h="$(printf '%s' "$1" | shasum -a 256 | cut -c1-32)"
  elif command -v openssl >/dev/null 2>&1; then h="$(printf '%s' "$1" | openssl dgst -sha256 | sed 's/^.* //' | cut -c1-32)"
  else return 1; fi
  printf '%s' "$h" | tr '0-9a-f' 'a-p'
}
install_chrome() {
  step "Chrome / Chromium / Brave / Edge"
  say "Le dossier choisi sera celui que le navigateur lit : ne le supprime pas et ne le déplace pas ensuite."
  local dir; dir="$(choose_dir "Dossier d'installation de l'extension" "${UCA_DIR:-$DEFAULT_DIR/extension_uca_chrome}")"
  download_package "$ZIP_CHROME" "$dir" || return 1
  RESULT_PATHS="${RESULT_PATHS:-}$dir
"
  local bin="" b
  local k i
  for k in ${SELECTED_IDS:-}; do for i in "${!DET_ID[@]}"; do [ "${DET_ID[$i]}" = "$k" ] && [ "${DET_FAMILY[$i]}" = chrome ] && [ -z "$bin" ] && bin="${DET_BIN[$i]}"; done; done   # le navigateur coché d'abord
  for b in google-chrome google-chrome-stable chromium chromium-browser brave-browser microsoft-edge microsoft-edge-stable vivaldi; do
    [ -z "$bin" ] && command -v "$b" >/dev/null 2>&1 && { bin="$b"; break; }
  done
  say ""
  say "Dernière étape (obligatoire, c'est une règle de Chrome : une extension hors magasin se charge à la main, une seule fois) :"
  say "  1. Active « Mode développeur » en haut à droite de la page chrome://extensions"
  say "  2. Clique « Charger l'extension non empaquetée » et choisis :  $dir"
  copy_clip "$dir" && say "  (le chemin est déjà dans ton presse-papiers : colle-le dans la fenêtre avec Ctrl+L)"
  if [ -n "$bin" ] && ask_yes_no "Ouvrir $bin sur chrome://extensions (et la page de remerciement) maintenant ?" o; then open_url "$bin" "chrome://extensions" "$THANKS_URL"; fi
  if command -v xdg-open >/dev/null 2>&1 && [ "$NO_OPEN" != "1" ] && ask_yes_no "Ouvrir le dossier dans ton explorateur de fichiers ?" n; then xdg-open "$dir" >/dev/null 2>&1 & fi
  say "Mises à jour : relance ce script, ou clique « Recharger » dans chrome://extensions après avoir remplacé le dossier."
  # Fin : ouvre la page de l'extension (le calendrier des cours, avec le bouton pour te connecter à Odin) quand elle est chargée.
  local real id; real="$(cd "$dir" 2>/dev/null && pwd -P)"; id="$(chrome_ext_id "$real" 2>/dev/null)"
  if [ -n "$bin" ] && [ -n "$id" ] && [ "$YES" != "1" ]; then
    say ""
    if ask_yes_no "Extension chargée dans $bin ? J'ouvre sa page pour te connecter (l'icône puzzle > épingle pour la garder visible)." o; then
      open_url "$bin" "chrome-extension://$id/designs/studio/agenda.html" "$THANKS_URL"
      say "Calendrier des cours ouvert : clique « Importer » pour te connecter à Odin (le bouton « Design » change de design en un clic). Si rien ne s'ouvre, l'extension n'est pas encore chargée."
    fi
  elif [ -n "$id" ]; then
    say "Page de l'extension une fois chargée : chrome-extension://$id/designs/studio/agenda.html"
  fi
}

# ---------------------------------------------------------------- Firefox
firefox_bin() {
  local b
  for b in firefox firefox-developer-edition firefox-esr firefox-nightly firefox-beta; do
    command -v "$b" >/dev/null 2>&1 && { printf '%s' "$b"; return 0; }
  done
  for b in "$HOME/.local/share/flatpak/exports/bin/org.mozilla.firefox" /var/lib/flatpak/exports/bin/org.mozilla.firefox; do
    [ -x "$b" ] && { printf '%s' "$b"; return 0; }
  done
  return 1
}
firefox_profile_root() {
  local d
  for d in "$HOME/.mozilla/firefox" "$HOME/snap/firefox/common/.mozilla/firefox" "$HOME/.var/app/org.mozilla.firefox/.mozilla/firefox"; do
    [ -f "$d/profiles.ini" ] && { printf '%s' "$d"; return 0; }
  done
  return 1
}
firefox_default_profile() {   # firefox_default_profile racine -> chemin du profil par défaut
  local root="$1" ini="$1/profiles.ini" path="" rel=1
  # 1) section [Install...] : Default=chemin  2) sinon [Profile...] avec Default=1
  path="$(awk -F= '/^\[Install/{i=1;next} /^\[/{i=0} i&&$1=="Default"{print $2; exit}' "$ini")"
  if [ -n "$path" ]; then
    [ -d "$root/$path" ] && { printf '%s' "$root/$path"; return 0; }
    [ -d "$path" ] && { printf '%s' "$path"; return 0; }
  fi
  awk -F= -v root="$root" '
    /^\[Profile/ { if (p != "" && d == 1) { print (r == 0 ? p : root "/" p); found = 1; exit } p = ""; d = 0; r = 1; next }
    $1 == "Path" { p = $2 } $1 == "IsRelative" { r = $2 } $1 == "Default" { d = $2 }
    END { if (!found && p != "" && d == 1) print (r == 0 ? p : root "/" p) }' "$ini"
}
firefox_running() { pgrep -u "$(id -u)" -x "firefox|firefox-bin|firefox-esr|firefox-developer-edition|.firefox-wrapped" >/dev/null 2>&1 ; }

install_firefox() {
  step "Firefox"
  local bin; bin="$(firefox_bin)" || { warn "Firefox introuvable (ni dans le PATH ni en Flatpak). Étape ignorée."; return 1; }
  local ver edition="release"
  ver="$("$bin" --version 2>/dev/null | head -n1)"
  case "$bin $ver" in
    *developer*|*Developer*) edition="developer" ;;
    *nightly*|*Nightly*) edition="nightly" ;;
    *esr*|*ESR*) edition="esr" ;;
  esac
  say "Trouvé : ${ver:-Firefox} ($bin), édition : $edition"

  local root profile
  root="$(firefox_profile_root)" || { warn "Aucun profil Firefox trouvé (lance Firefox une fois, puis relance ce script)."; return 1; }
  profile="$(firefox_default_profile "$root")"
  [ -n "$profile" ] && [ -d "$profile" ] || { warn "Profil par défaut introuvable dans $root/profiles.ini."; return 1; }
  say "Profil : $profile"

  # Vérification « mode développeur » : Firefox n'accepte une extension non signée que si xpinstall.signatures.required est
  # à false, et seules les éditions Developer, Nightly et ESR non marquées le respectent.
  local sig="vrai (signature exigée)"
  grep -qs 'user_pref("xpinstall.signatures.required", *false)' "$profile/user.js" "$profile/prefs.js" && sig="faux (extensions non signées acceptées)"
  say "Signatures exigées (xpinstall.signatures.required) : $sig"

  local permanent=0
  [ "$edition" != "release" ] && permanent=1
  if [ "$permanent" = "0" ]; then
    say ""
    say "Cette édition de Firefox (version « release ») refuse une extension non signée de façon permanente : c'est une protection de Mozilla,"
    say "pas un réglage que ce script peut ou doit contourner. Deux possibilités :"
    say "  - installer Firefox Developer Edition / Nightly / ESR (sans sudo : archive officielle à décompresser), puis relancer ce script ;"
    say "  - charger l'extension en temporaire (à refaire à chaque démarrage de Firefox), ce que je prépare maintenant."
  fi

  ask_yes_no "Installer l'extension sur Firefox (profil : $(basename "$profile")) ?" o || { say "Firefox : ignoré à ta demande."; return 0; }

  local dir; if [ -n "${UCA_DIR:-}" ]; then dir="$UCA_DIR/firefox"; else dir="$DEFAULT_DIR/extension_uca_firefox"; fi
  [ "$YES" != "1" ] && dir="$(choose_dir "Dossier de l'extension Firefox" "$dir")"
  download_package "$ZIP_FIREFOX" "$dir" || return 1
  RESULT_PATHS="${RESULT_PATHS:-}$dir
"

  if [ "$permanent" = "1" ]; then
    if firefox_running; then
      say "Firefox est ouvert : ferme-le complètement pour que le profil soit modifié sans risque."
      local tries=0
      while firefox_running && [ "$tries" -lt 60 ]; do
        [ "$YES" = "1" ] && { warn "Firefox ouvert en mode --yes : je ne modifie pas le profil. Ferme Firefox et relance."; return 1; }
        ask_yes_no "Firefox est-il fermé maintenant ? (je ne le ferme jamais à ta place)" o || { say "Firefox : installation reportée."; return 0; }
        tries=$((tries + 1)); sleep 1
      done
    fi
    ask_yes_no "J'ajoute deux réglages au profil (user.js, sauvegarde faite) : accepter les extensions non signées et ne pas les désactiver ?" o \
      || { say "Réglages refusés : installation permanente impossible, bascule en mode temporaire."; permanent=0; }
  fi

  if [ "$permanent" = "1" ]; then
    local uj="$profile/user.js"
    [ -f "$uj" ] && cp -p "$uj" "$uj.uca-sauvegarde-$(date +%Y%m%d-%H%M%S)"
    grep -qs 'xpinstall.signatures.required' "$uj" || printf '%s\n' 'user_pref("xpinstall.signatures.required", false);' >> "$uj"
    grep -qs 'extensions.autoDisableScopes' "$uj" || printf '%s\n' 'user_pref("extensions.autoDisableScopes", 0);' >> "$uj"
    mkdir -p "$profile/extensions"
    cp -f "$TMP/$ZIP_FIREFOX" "$profile/extensions/$GECKO_ID.xpi" || { warn "Copie du .xpi impossible."; return 1; }
    say "Installé : $profile/extensions/$GECKO_ID.xpi"
    say "Ouvre Firefox : l'extension est active (menu Extensions). Mise à jour : relance ce script."
    say "L'icône « Emploi du temps UCA » est épinglée dans la barre d'outils et listée dans le menu Extensions (puzzle) de Firefox."
    if ask_yes_no "Lancer Firefox maintenant ? La page de l'extension s'ouvre toute seule au premier démarrage pour te connecter." o; then
      open_url "$bin" "$THANKS_URL"
    fi
  else
    say ""
    say "Chargement temporaire : dans Firefox, page about:debugging#/runtime/this-firefox"
    say "  -> « Charger un module complémentaire temporaire… » -> choisis le fichier :  $dir/manifest.json"
    copy_clip "$dir/manifest.json" && say "  (chemin copié dans le presse-papiers : Ctrl+L dans la fenêtre pour le coller)"
    ask_yes_no "Ouvrir about:debugging maintenant ? Une fois chargée, la page de l'extension s'ouvre pour te connecter." o && open_url "$bin" "about:debugging#/runtime/this-firefox" "$THANKS_URL"
  fi
  return 0
}

# ---------------------------------------------------------------- programme principal
step "Extension « Emploi du temps UCA » : installation sans sudo (installateur version $INSTALLER_VERSION)"
say "Source : $BASE_URL (HTTPS). Rien n'est envoyé : seuls des fichiers sont téléchargés."
command -v curl >/dev/null 2>&1 || command -v wget >/dev/null 2>&1 || { warn "Installe curl ou wget d'abord."; exit 1; }
[ -n "$GUI" ] && say "Boîtes de dialogue : $GUI" || say "Mode terminal (pas de zenity/kdialog/yad détecté, ou --yes)."

choose_option; CHOICE="${CHOICE_RESULT:-both}"
FAIL=0
prog_start; prog 5 "Préparation"
case "$CHOICE" in
  chrome)  close_browsers chrome chromium brave msedge vivaldi-bin ;;
  firefox) close_browsers firefox firefox-bin ;;
  *)       close_browsers chrome chromium brave msedge vivaldi-bin firefox firefox-bin ;;
esac
prog 15 "Téléchargement et installation"
case "$CHOICE" in
  chrome)  install_chrome  || FAIL=1 ;;
  firefox) install_firefox || FAIL=1 ;;
  *)       install_chrome  || FAIL=1; install_firefox || FAIL=1 ;;
esac

prog 100 "Terminé"; prog_end
# Où l'extension a été installée : chemin affiché, copiable, ouvrable dans le gestionnaire de fichiers
if [ -n "${RESULT_PATHS:-}" ]; then
  step "Dossier de l'extension"
  printf '%s' "$RESULT_PATHS" | while IFS= read -r p; do [ -n "$p" ] && say "  $p"; done
  say "Dossier introuvable ? Il peut être masqué (~/.local/share est caché) : dans le gestionnaire de fichiers, Ctrl+H affiche les éléments masqués."
  FIRST_PATH="$(printf '%s' "$RESULT_PATHS" | head -n1)"
  [ -n "$FIRST_PATH" ] && copy_clip "$FIRST_PATH" && say "(le chemin du premier dossier est copié dans le presse-papiers)"
  if command -v xdg-open >/dev/null 2>&1 && [ "$NO_OPEN" != "1" ] && [ "$YES" != "1" ] && [ -n "$FIRST_PATH" ] && ask_yes_no "Ouvrir ce dossier dans ton gestionnaire de fichiers ?" o; then xdg-open "$FIRST_PATH" >/dev/null 2>&1 & fi
fi

step "Terminé"
[ "$FAIL" = "0" ] && say "Tout s'est bien passé. L'extension est prête : ouvre-la depuis la barre d'outils du navigateur." || say "Certaines étapes ont échoué : lis les messages ci-dessus, rien n'a été cassé."
exit "$FAIL"
