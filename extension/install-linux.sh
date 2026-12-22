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
INSTALLER_VERSION="2.4"
set -u
_loc="${UCA_LANG:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}}"
IS_FR=1
case "$_loc" in ""|C|C.*|POSIX|fr|fr[-_]*) IS_FR=1 ;; *) IS_FR=0 ;; esac
T() { [ "$IS_FR" = "1" ] && printf '%s' "$1" || printf '%s' "$2"; }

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

consent_unsigned() {   # couper la vérification de signature de Firefox : accord explicite, « non » par défaut (--yes : UCA_ACCEPT_UNSIGNED=1)
  if [ "$YES" = "1" ]; then [ "${UCA_ACCEPT_UNSIGNED:-0}" = "1" ]; return; fi
  ask_yes_no "$1" n
}
ask_recommended() {   # ask_recommended "question" "pourquoi" -> 0 = oui. Oui est recommandé : un « Non » déclenche une seconde question.
  local q="$1" why="$2" r=""
  [ "$YES" = "1" ] && return 0
  case "$GUI" in
    zenity) zenity --question --width=520 --title="Extension UCA" --ok-label="Oui (recommandé)" --cancel-label="Non" --text="$q" 2>/dev/null && return 0
            zenity --question --width=520 --title="Extension UCA" --ok-label="Oui, c'est mieux (recommandé)" --cancel-label="Non, je le ferai moi-même" --text="Nous te recommandons de répondre Oui.

$why

$q" 2>/dev/null; return ;;
    yad)    yad --question --width=520 --title="Extension UCA" --button="Non:1" --button="Oui (recommandé):0" --text="$q" 2>/dev/null && return 0
            yad --question --width=520 --title="Extension UCA" --button="Non, je le ferai moi-même:1" --button="Oui, c'est mieux (recommandé):0" --text="Nous te recommandons de répondre Oui.

$why

$q" 2>/dev/null; return ;;
    kdialog) kdialog --title "Extension UCA" --yes-label "Oui (recommandé)" --no-label "Non" --yesno "$q" 2>/dev/null && return 0
             kdialog --title "Extension UCA" --yes-label "Oui, c'est mieux (recommandé)" --no-label "Non, je le ferai moi-même" --yesno "Nous te recommandons de répondre Oui. $why  $q" 2>/dev/null; return ;;
  esac
  read -r -p "$q [O/n] (Oui recommandé) " r || r=""
  case "${r:-o}" in o|O|oui|OUI|y|Y|yes) return 0 ;; esac
  say "Nous te recommandons de répondre Oui : $why"
  read -r -p "$q [O/n] " r || r=""
  case "${r:-o}" in o|O|oui|OUI|y|Y|yes) return 0 ;; *) return 1 ;; esac
}
bin_name() {   # nom lisible d'un navigateur d'après son chemin (Chromium plutôt que /usr/bin/chromium)
  local i; for i in "${!DET_BIN[@]}"; do [ "${DET_BIN[$i]}" = "$1" ] && { printf '%s' "${DET_LABEL[$i]}"; return; }; done
  basename "$1"
}
FOLDER_NOTICE="Veuillez choisir un dossier où télécharger l'extension, que ce soit pour Chrome ou pour Firefox."
choose_dir() {   # choose_dir "titre" "défaut"  -> écrit le dossier choisi sur stdout (code 99 : l'utilisateur quitte l'installation)
  local title="$1" def="$2" out="" rc n
  mkdir -p "$def" 2>/dev/null
  if [ "$YES" = "1" ]; then printf '%s' "$def"; return; fi
  case "$GUI" in
    zenity)
      while :; do
        [ -n "$PROG_FD" ] && prog 10 "$FOLDER_NOTICE" >&2
        # la phrase s'affiche, puis (3 secondes plus tard ou au clic) l'explorateur de fichiers s'ouvre ; « Relancer la demande » la réaffiche
        n="$(zenity --question --timeout=3 --width=540 --title="Extension UCA" --ok-label="Choisir le dossier maintenant" --cancel-label="Annuler" --extra-button="Relancer la demande" \
             --text="$FOLDER_NOTICE

L'explorateur de fichiers s'ouvre dans quelques secondes…" 2>/dev/null)"; rc=$?
        if [ "$n" = "Relancer la demande" ]; then continue; fi
        if [ "$rc" = 1 ]; then   # Annuler
          if ask_yes_no "Voulez-vous vraiment quitter l'installation ?" n; then say "Installation annulée : rien n'a été modifié." >&2; return 99; fi
          say "D'accord, l'installation continue. La page d'aide s'ouvre : $HELP_URL" >&2; help_page; continue
        fi
        out="$(zenity --file-selection --directory --filename="$def/" --title="$title" 2>/dev/null)"
        [ -n "$out" ] && break
        # aucun dossier choisi : on peut relancer la demande ou garder le dossier proposé
        zenity --question --width=520 --title="Extension UCA" --ok-label="Relancer la demande" --cancel-label="Utiliser $def" --text="Aucun dossier choisi." 2>/dev/null && continue
        break
      done ;;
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
              "microsoft-edge:edge:Edge" "microsoft-edge-stable:edge:Edge" "vivaldi:vivaldi:Vivaldi" "vivaldi-stable:vivaldi:Vivaldi" \
              "opera:opera:Opera" "opera-stable:opera:Opera" "thorium-browser:thorium:Thorium" "ungoogled-chromium:ungoogled-chromium:Ungoogled Chromium" \
              "yandex-browser:yandex:Yandex Browser" "yandex-browser-stable:yandex:Yandex Browser"; do
    b="${pair%%:*}"; command -v "$b" >/dev/null 2>&1 && { pair="${pair#*:}"; add_browser "${pair%%:*}" "${pair#*:}" chrome "$(command -v "$b")"; }
  done
  for pair in "firefox:firefox:Firefox" "firefox-esr:firefox-esr:Firefox ESR" "firefox-developer-edition:firefox-developer-edition:Firefox Developer Edition" "firefox-nightly:firefox-nightly:Firefox Nightly" "firefox-beta:firefox-beta:Firefox Beta" \
              "librewolf:librewolf:LibreWolf" "waterfox:waterfox:Waterfox" "floorp:floorp:Floorp" "zen-browser:zen:Zen Browser" "mullvad-browser:mullvad:Mullvad Browser" \
              "tor-browser:tor:Tor Browser" "torbrowser-launcher:tor:Tor Browser"; do
    b="${pair%%:*}"; command -v "$b" >/dev/null 2>&1 && { pair="${pair#*:}"; add_browser "${pair%%:*}" "${pair#*:}" firefox "$(command -v "$b")"; }
  done
  # Flatpak et snap
  for fl in "$HOME/.local/share/flatpak/exports/bin" /var/lib/flatpak/exports/bin /snap/bin; do
    for pair in "com.google.Chrome:chrome:Google Chrome" "org.chromium.Chromium:chromium:Chromium" "chromium:chromium:Chromium" "com.brave.Browser:brave:Brave" "brave:brave:Brave" "com.microsoft.Edge:edge:Edge" "com.vivaldi.Vivaldi:vivaldi:Vivaldi" \
                "com.opera.Opera:opera:Opera" "com.github.Eloston.UngoogledChromium:ungoogled-chromium:Ungoogled Chromium" "com.yandex.Browser:yandex:Yandex Browser"; do
      [ -x "$fl/${pair%%:*}" ] && { bin="$fl/${pair%%:*}"; pair="${pair#*:}"; add_browser "${pair%%:*}" "${pair#*:}" chrome "$bin"; }
    done
    for pair in "org.mozilla.firefox:firefox:Firefox" "firefox:firefox:Firefox" "io.gitlab.librewolf-community:librewolf:LibreWolf" "net.waterfox.waterfox:waterfox:Waterfox" \
                "one.ablaze.floorp:floorp:Floorp" "app.zen_browser.zen:zen:Zen Browser" "net.mullvad.MullvadBrowser:mullvad:Mullvad Browser" "com.github.micahflee.torbrowser-launcher:tor:Tor Browser"; do
      [ -x "$fl/${pair%%:*}" ] && { bin="$fl/${pair%%:*}"; pair="${pair#*:}"; add_browser "${pair%%:*}" "${pair#*:}" firefox "$bin"; }
    done
  done
  # installations hors du PATH
  for pair in "/opt/google/chrome/chrome:chrome:Google Chrome" "/opt/brave.com/brave/brave:brave:Brave" "/opt/microsoft/msedge/msedge:edge:Edge" "/opt/vivaldi/vivaldi:vivaldi:Vivaldi" "/usr/lib/chromium/chromium:chromium:Chromium" \
              "/opt/opera/opera:opera:Opera" "/opt/thorium-browser/thorium-browser:thorium:Thorium" "/opt/yandex/browser/yandex-browser:yandex:Yandex Browser"; do
    [ -x "${pair%%:*}" ] && { bin="${pair%%:*}"; pair="${pair#*:}"; add_browser "${pair%%:*}" "${pair#*:}" chrome "$bin"; }
  done
  for pair in "/usr/lib/firefox/firefox:firefox:Firefox" "/usr/lib/firefox-esr/firefox-esr:firefox:Firefox ESR" "/opt/firefox/firefox:firefox:Firefox" "/usr/lib64/firefox/firefox:firefox:Firefox" \
              "/opt/librewolf/librewolf:librewolf:LibreWolf" "/opt/waterfox/waterfox:waterfox:Waterfox" "/opt/floorp/floorp:floorp:Floorp" "/opt/zen/zen:zen:Zen Browser"; do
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
    *firefox*|*librewolf*|*waterfox*|*floorp*|*zen*|*mullvad*|*torbrowser*) DEFAULT_FAMILY=firefox ;;
    *chrome*|*chromium*|*brave*|*edge*|*vivaldi*|*opera*|*thorium*|*yandex*) DEFAULT_FAMILY=chrome ;;
  esac
  return 0
}
# Détection approfondie (bouton « Relancer la détection ») : fichiers .desktop des navigateurs, Flatpak, snap, puis recherche des programmes
# dans les dossiers où l'on installe à la main (/opt, /usr/local, ~/.local, ~/Applications, Téléchargements, Bureau, AppImage).
DEEP_DONE=0; DEEP_ADDED=0
id_from_text() {   # id_from_text "texte" -> id|Nom|famille   (reconnaît le navigateur d'après un nom ou un chemin)
  local s; s="$(printf '%s' "$1" | tr 'A-Z' 'a-z')"
  case "$s" in
    *librewolf*) echo "librewolf|LibreWolf|firefox" ;;
    *waterfox*) echo "waterfox|Waterfox|firefox" ;;
    *floorp*) echo "floorp|Floorp|firefox" ;;
    *zen-browser*|*zen_browser*|*"zen browser"*) echo "zen|Zen Browser|firefox" ;;
    *mullvad*) echo "mullvad|Mullvad Browser|firefox" ;;
    *torbrowser*|*tor-browser*|*"tor browser"*) echo "tor|Tor Browser|firefox" ;;
    *firefox-esr*|*firefox_esr*) echo "firefox-esr|Firefox ESR|firefox" ;;
    *firefox*developer*|*firefox-developer*) echo "firefox-developer-edition|Firefox Developer Edition|firefox" ;;
    *firefox*nightly*) echo "firefox-nightly|Firefox Nightly|firefox" ;;
    *firefox*) echo "firefox|Firefox|firefox" ;;
    *brave*) echo "brave|Brave|chrome" ;;
    *opera*gx*) echo "opera-gx|Opera GX|chrome" ;;
    *opera*) echo "opera|Opera|chrome" ;;
    *thorium*) echo "thorium|Thorium|chrome" ;;
    *yandex*) echo "yandex|Yandex Browser|chrome" ;;
    *ungoogled*) echo "ungoogled-chromium|Ungoogled Chromium|chrome" ;;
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
valid_png() {   # vrai seulement pour un vrai PNG (signature + taille) : un logo mal importé (page d'erreur, fichier vide) est écarté
  [ -s "$1" ] && [ "$(head -c 8 "$1" 2>/dev/null | od -An -tx1 | tr -d ' \n')" = "89504e470d0a1a0a" ] && [ "$(wc -c < "$1" 2>/dev/null)" -gt 200 ]
}
fetch_logos() {
  [ -n "$LOGO_DIR" ] || { LOGO_DIR="$(mktemp -d 2>/dev/null)" || { LOGO_DIR=""; return 1; }; }
  local i id
  for i in "${!DET_ID[@]}"; do
    id="${DET_ID[$i]}"
    valid_png "$LOGO_DIR/$id.png" && continue
    fetch "$BASE_URL/logos/$id.png" "$LOGO_DIR/$id.png" >/dev/null 2>&1
    valid_png "$LOGO_DIR/$id.png" || rm -f "$LOGO_DIR/$id.png"
  done
  # image transparente d'un pixel : affichée à la place d'un logo manquant ou mal importé (donc rien du tout)
  [ -s "$LOGO_DIR/vide.png" ] || printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' | base64 -d > "$LOGO_DIR/vide.png" 2>/dev/null
  return 0
}
logo_for() {   # logo_for id -> chemin du logo valide, sinon de l'image transparente
  if valid_png "$LOGO_DIR/$1.png"; then printf '%s' "$LOGO_DIR/$1.png"; else printf '%s' "$LOGO_DIR/vide.png"; fi
}
help_page() { command -v xdg-open >/dev/null 2>&1 && [ "$NO_OPEN" != "1" ] && xdg-open "$HELP_URL" >/dev/null 2>&1 & return 0; }

RERUN_LABEL="Relancer la détection"
rerun_detection() {   # détection plus profonde ; la sélection se reconstruit avec ce qui a été trouvé
  say "Détection approfondie en cours (fichiers .desktop, Flatpak, snap, /opt, Téléchargements…)"
  local before="${#DET_ID[@]}"; deep_detect_browsers
  if [ "${#DET_ID[@]}" -gt "$before" ]; then local i; for ((i = before; i < ${#DET_ID[@]}; i++)); do say "Nous avons détecté le navigateur : $(det_line "$i")"; done
  else say "Aucun navigateur de plus n'a été trouvé."; fi
}
gtk_ok() { [ -z "${UCA_NO_GTK:-}" ] && command -v python3 >/dev/null 2>&1 && python3 -c 'import gi; gi.require_version("Gtk","3.0"); from gi.repository import Gtk, GdkPixbuf' >/dev/null 2>&1; }
write_gtk_helper() {
  cat > "$LOGO_DIR/choix.py" <<'PYEOF'
import sys
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk, GdkPixbuf
text, rerun = sys.argv[1], sys.argv[2]
rows = [a.split("\t") for a in sys.argv[3:]]
win = Gtk.Dialog(title="Extension UCA")
win.set_default_size(740, 150 + 56 * len(rows)); win.set_position(Gtk.WindowPosition.CENTER)
box = win.get_content_area(); box.set_spacing(10)
lab = Gtk.Label(label=text); lab.set_xalign(0); lab.set_line_wrap(True)
for m in ("top", "start", "end"): getattr(lab, "set_margin_" + m)(14)
box.pack_start(lab, False, False, 0)
store = Gtk.ListStore(bool, GdkPixbuf.Pixbuf, str, str)
for rid, label, logo in rows:
    try: pb = GdkPixbuf.Pixbuf.new_from_file_at_size(logo, 36, 36)
    except Exception: pb = None
    store.append([True, pb, label, rid])
tree = Gtk.TreeView(model=store); tree.set_headers_visible(False)
sel = tree.get_selection(); sel.set_mode(Gtk.SelectionMode.MULTIPLE)
# La sélection est la vérité : cliquer une ligne la sélectionne (Ctrl + clic pour en choisir plusieurs) et la case à cocher la reflète ;
# cliquer la case coche ou décoche directement, sans Ctrl.
def sync(*a):
    for row in store: row[0] = sel.path_is_selected(row.path)
def toggled(cell, path):
    p = Gtk.TreePath.new_from_string(path)
    sel.unselect_path(p) if sel.path_is_selected(p) else sel.select_path(p)
sel.connect("changed", sync)
tog = Gtk.CellRendererToggle(); tog.connect("toggled", toggled)
tree.append_column(Gtk.TreeViewColumn("", tog, active=0))
pix = Gtk.CellRendererPixbuf(); pix.set_padding(8, 6)
tree.append_column(Gtk.TreeViewColumn("", pix, pixbuf=1))
txt = Gtk.CellRendererText(); txt.set_padding(8, 10)
tree.append_column(Gtk.TreeViewColumn("", txt, text=2))
sel.select_all()
scroll = Gtk.ScrolledWindow(); scroll.set_vexpand(True); scroll.set_margin_start(14); scroll.set_margin_end(14); scroll.add(tree)
box.pack_start(scroll, True, True, 0)
win.add_button("Annuler", 1); win.add_button(rerun, 2); win.add_button("Valider", 3); win.set_default_response(3)
win.show_all()
import os
if os.environ.get("UCA_GTK_TEST"):   # essais automatiques : « toggle:1,2 » coche/décoche ces lignes comme un clic sur la case, puis valide
    from gi.repository import GLib
    def auto():
        for k in os.environ["UCA_GTK_TEST"].replace("toggle:", "").split(","):
            if k.strip().isdigit(): toggled(None, k.strip())
        win.response(3); return False
    GLib.idle_add(auto)
r = win.run()
ids = [store[p][3] for p in sel.get_selected_rows()[1]]
if r == 3:
    print(" ".join(ids)); sys.exit(0)
if r == 2:
    print(rerun)
sys.exit(1)
PYEOF
}
gui_browser_choice() {   # gui_browser_choice "texte" -> GR (sortie), GRC (code) ; GR = « Relancer la détection » si ce bouton est cliqué
  local text="$1" i n="${#DET_ID[@]}" out="" rows=() yargs=() zargs=()
  fetch_logos
  GR=""; GRC=0
  if command -v yad >/dev/null 2>&1; then
    for i in "${!DET_ID[@]}"; do yargs+=(TRUE "$(logo_for "${DET_ID[$i]}")" "${DET_ID[$i]}" "$(det_line "$i")"); done
    out="$(yad --title="Extension UCA" --width=740 --height=$((220 + 56 * n)) --text="$text" --list --checklist --column=:CHK --column=:IMG --column=id --column=Navigateur \
           --hide-column=3 --print-column=3 --separator=' ' --button="Annuler:1" --button="$RERUN_LABEL:2" --button="Valider:0" "${yargs[@]}" 2>/dev/null)"; GRC=$?
    [ "$GRC" = 2 ] && { GR="$RERUN_LABEL"; GRC=1; return; }
    GR="$(printf '%s' "$out" | tr '|' ' ' | xargs)"; return
  fi
  if gtk_ok && write_gtk_helper 2>/dev/null; then
    for i in "${!DET_ID[@]}"; do rows+=("$(printf '%s\t%s\t%s' "${DET_ID[$i]}" "$(det_line "$i")" "$(logo_for "${DET_ID[$i]}")")"); done
    GR="$(python3 "$LOGO_DIR/choix.py" "$text" "$RERUN_LABEL" "${rows[@]}" 2>/dev/null)"; GRC=$?; return
  fi
  # zenity seul ne sait pas mêler cases à cocher et images : cases à cocher (le choix compte plus que le logo)
  for i in "${!DET_ID[@]}"; do zargs+=(TRUE "${DET_ID[$i]}" "$(det_line "$i")"); done
  GR="$(zenity --list --checklist --separator=' ' --width=720 --height=$((230 + 52 * n)) --title="Extension UCA" --ok-label="Valider" --cancel-label="Annuler" --extra-button="$RERUN_LABEL" \
        --text="$text" --column="" --column="id" --column="Navigateur" --hide-column=2 --print-column=2 "${zargs[@]}" 2>/dev/null)"; GRC=$?
}
# Plusieurs navigateurs : liste à cocher (logos importés), plusieurs choix possibles. Annuler -> « vraiment quitter ? » : oui = on s'arrête,
# non = la page d'aide s'ouvre et la question est reposée. Écrit les identifiants choisis sur stdout (séparés par des espaces).
pick_browsers() {
  local i n="${#DET_ID[@]}" r rc ids q
  q="Pour quel navigateur voulez-vous installer l'extension ? (plusieurs choix possibles)"
  while :; do
    r=""; rc=0
    case "$GUI" in
      zenity|yad)
        gui_browser_choice "$q
Ton navigateur n'apparaît pas ? Clique « $RERUN_LABEL » : la recherche sera plus profonde.
Tu peux cocher la case de chaque navigateur, ou garder Ctrl enfoncé pour en sélectionner plusieurs."
        r="$GR"; rc=$GRC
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

ver_lt() {   # ver_lt a b -> 0 si la version a est plus ancienne que b
  awk -v a="$1" -v b="$2" 'BEGIN { split(a, x, "."); split(b, y, "."); for (i = 1; i <= 4; i++) { if (x[i] + 0 < y[i] + 0) exit 0; if (x[i] + 0 > y[i] + 0) exit 1 } exit 1 }'
}
pkg_platform() {   # pkg_platform paquet.zip manifest.json : la signature ne dit pas le navigateur, le manifeste si
  case "$1" in
    *firefox*) grep -q '"browser_specific_settings"' "$2" ;;
    *chrome*) grep -q '"service_worker"' "$2" && ! grep -q '"browser_specific_settings"' "$2" ;;
    *) ! grep -q '"service_worker"\|"browser_specific_settings"' "$2" ;;
  esac
}
not_older() {   # not_older paquet.zip dossier_paquet destination : bon navigateur, et jamais de retour en arrière (même signé)
  local old="" new
  pkg_platform "$1" "$2/manifest.json" || { warn "$(T 'Paquet prévu pour un autre navigateur : refusé.' 'Package built for another browser: refused.') ($1)"; return 1; }
  new="$(json_version "$2/manifest.json")"
  [ -f "$3/manifest.json" ] && old="$(json_version "$3/manifest.json")"
  if [ -z "$new" ] || { [ -n "$old" ] && ver_lt "$new" "$old"; }; then
    warn "$(T "Version plus ancienne que celle installée ($new < $old) : refusée." "Older than the installed version ($new < $old): refused.")"; return 1
  fi
}
pkg_sums() {   # pkg_sums paquet dossier : sommes, lues dans « dossier », de tous les fichiers du paquet
  (cd "$1" && find . -type f -print0) | (cd "$2" && xargs -0 cksum 2>&1) | LC_ALL=C sort
}
safe_copy() {   # safe_copy paquet_décompressé dossier : manifest.json en dernier ; un échec remet ce qui était là
  local src="$1" dst="$2" old="" ok=1 man="$1.manifest"
  if [ -f "$dst/manifest.json" ]; then old="$(mktemp -d)" && cp -R "$dst/." "$old/" || return 1; fi
  mv "$src/manifest.json" "$man" || return 1
  cp -R "$src/." "$dst/" || ok=0
  # Une seule comparaison pour tout le paquet (les fichiers en plus dans le dossier ne comptent pas).
  [ "$ok" = "1" ] && [ "$(pkg_sums "$src" "$src")" != "$(pkg_sums "$src" "$dst")" ] && ok=0
  [ "$ok" = "1" ] && { cp -f "$man" "$dst/manifest.json" || ok=0; }
  mv "$man" "$src/manifest.json"
  [ "$ok" = "0" ] && [ -n "$old" ] && cp -R "$old/." "$dst/" 2>/dev/null
  [ -n "$old" ] && rm -rf "$old"
  [ "$ok" = "1" ]
}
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
format_bytes() {
  local b="$1"
  awk -v b="$b" -v fr="$IS_FR" 'BEGIN {
    if (b >= 1048576) printf (fr ? "%.2f Mo (%.0f octets)" : "%.2f MB (%.0f bytes)"), b/1048576, b;
    else if (b >= 1024) printf (fr ? "%.1f Ko (%.0f octets)" : "%.1f KB (%.0f bytes)"), b/1024, b;
    else printf (fr ? "%.0f octets" : "%.0f bytes"), b;
  }'
}
check_free_space() {
  local pkg="${1:-0}" need=4194304 d avail kb
  shift
  [ "$pkg" -gt 0 ] 2>/dev/null && need=$(( pkg * 4 + 2097152 ))
  [ "$need" -lt 4194304 ] && need=4194304
  for d in "$@"; do
    [ -n "$d" ] || continue
    mkdir -p "$d" 2>/dev/null || true
    [ -d "$d" ] || d="$(dirname "$d")"
    [ -d "$d" ] || continue
    if [ -n "${UCA_FAKE_FREE_BYTES:-}" ]; then avail="$UCA_FAKE_FREE_BYTES"
    else kb="$(df -Pk "$d" 2>/dev/null | awk 'NR==2{print $4}')"; case "$kb" in ''|*[!0-9]*) continue ;; esac; avail=$(( kb * 1024 )); fi
    if [ "$avail" -lt "$need" ]; then
      warn "$(T "Espace disque insuffisant dans $d : $(format_bytes "$need") requis, $(format_bytes "$avail") disponibles." "Not enough free disk space in $d: $(format_bytes "$need") required, $(format_bytes "$avail") available.")"
      return 1
    fi
  done
  return 0
}
download_package() {   # download_package nom.zip dossier_destination  -> installe/maj, affiche la version
  local zip="$1" dest="$2" old="" new="" pkg_len=0 cur_len=0 rc=0
  local cache="${XDG_CACHE_HOME:-$HOME/.cache}/MyUCA"
  local proto="--proto =https --tlsv1.2" wproto="--https-only"
  [ -n "${UCA_BASE_URL:-}" ] && { proto=""; wproto=""; }
  [ -z "$TMP" ] && TMP="$(mktemp -d)"
  mkdir -p "$cache" 2>/dev/null || cache="$TMP"
  local part="$cache/$zip.part"
  say "$(T 'Téléchargement de la dernière version' 'Downloading latest version') ($zip)..."
  if command -v curl >/dev/null 2>&1; then
    pkg_len="$(curl -fsSLI $proto --max-time 20 "$BASE_URL/$zip" 2>/dev/null | awk 'tolower($1)=="content-length:"{gsub("\r","",$2); v=$2} END{print v+0}')"
  fi
  if [ "${pkg_len:-0}" -gt 0 ] 2>/dev/null; then
    say "$(T 'Taille du paquet : ' 'Package size: ')$(format_bytes "$pkg_len")"
  fi
  check_free_space "${pkg_len:-0}" "$cache" "$TMP" "$dest" || return 1
  if [ -f "$part" ]; then
    cur_len="$(wc -c < "$part" 2>/dev/null | tr -d ' ')"
    [ "${pkg_len:-0}" -gt 0 ] && [ "${cur_len:-0}" -gt "$pkg_len" ] && { rm -f "$part"; cur_len=0; }
  fi
  if [ "${pkg_len:-0}" -gt 0 ] && [ "${cur_len:-0}" -eq "$pkg_len" ]; then
    cp -f "$part" "$TMP/$zip"
  elif command -v curl >/dev/null 2>&1; then
    if [ "${cur_len:-0}" -gt 0 ]; then
      say "$(T 'Reprise du téléchargement (' 'Resuming download (')$(format_bytes "$cur_len"))..."
      # shellcheck disable=SC2086
      curl -fSL $proto -C - --retry 2 -o "$part" "$BASE_URL/$zip"; rc=$?
      if [ "$rc" -eq 33 ]; then
        rm -f "$part"
        fetch "$BASE_URL/$zip" "$part" || { warn "$(T 'Téléchargement impossible' 'Download failed') ($BASE_URL/$zip)."; return 1; }
      elif [ "$rc" -ne 0 ]; then
        warn "$(T 'Téléchargement interrompu : relance pour reprendre' 'Download interrupted: run again to resume') ($zip)."; return 1
      fi
    else
      fetch "$BASE_URL/$zip" "$part" || { warn "$(T 'Téléchargement impossible' 'Download failed') ($BASE_URL/$zip)."; return 1; }
    fi
    cp -f "$part" "$TMP/$zip"
  elif command -v wget >/dev/null 2>&1; then
    # shellcheck disable=SC2086
    wget -c -q $wproto -O "$part" "$BASE_URL/$zip" || { warn "$(T 'Téléchargement impossible' 'Download failed') ($BASE_URL/$zip)."; return 1; }
    cp -f "$part" "$TMP/$zip"
  else
    warn "$(T 'Il faut curl ou wget.' 'curl or wget is required.')"; return 127
  fi
  fetch "$BASE_URL/$zip.sig?t=$(date +%s)" "$TMP/$zip.sig" || { warn "$(T 'Signature du paquet introuvable' 'Package signature not found') ($zip)."; return 1; }
  pkg_signed "$TMP/$zip" "$TMP/$zip.sig"; case $? in 0) rm -f "$part" ;; 2) warn "$(T 'openssl manque pour vérifier la signature du paquet (installe le paquet openssl).' 'openssl is missing to verify package signature.')"; return 1 ;; *) rm -f "$part"; warn "$(T "Paquet refusé : il n'a pas la signature du projet" 'Package refused: missing valid project signature') ($zip)."; return 1 ;; esac
  local x="$TMP/x-${zip%.zip}"; rm -rf "$x"
  unzip_to "$TMP/$zip" "$x" || return 1
  [ -f "$x/manifest.json" ] || { warn "$(T 'Paquet invalide : pas de manifest.json.' 'Invalid package: missing manifest.json.')"; return 1; }
  grep -q 'UCA' "$x/manifest.json" || { warn "$(T 'Paquet inattendu (nom sans « UCA ») : abandon.' 'Unexpected package (missing UCA name): aborted.')"; return 1; }
  not_older "$zip" "$x" "$dest" || return 1
  [ -f "$dest/manifest.json" ] && old="$(json_version "$dest/manifest.json")"
  new="$(json_version "$x/manifest.json")"
  mkdir -p "$dest" || { warn "$(T 'Impossible de créer' 'Cannot create') $dest"; return 1; }
  safe_copy "$x" "$dest" || { warn "$(T 'Copie impossible vers' 'Copy failed to') $dest"; return 1; }
  find "$dest" \( -name desktop.ini -o -name Thumbs.db -o -name .DS_Store \) -type f -delete 2>/dev/null   # Chrome refuse ces fichiers dans un dossier d'extension
  if [ -n "$old" ] && [ "$old" != "$new" ]; then say "OK : $old -> $new ($dest)"; else say "OK : version $new ($dest)"; fi
  INSTALLED_VERSION="$new"
  return 0
}

open_url() {   # open_url binaire url [url2...]  (la page de remerciement s'ouvre en second onglet)
  [ "$NO_OPEN" = "1" ] && return 0
  nohup "$1" "${@:2}" >/dev/null 2>&1 &
}
THANKS_URL="${BASE_URL%/extension}/merci.html?open=1"
thanks_url() { printf '%s' "${BASE_URL%/extension}/merci.html?v=${INSTALLED_VERSION:-}&open=1"; }   # la page affiche la version installée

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
  [ -n "${UCA_NO_CLOSE:-}" ] && return 0   # essais seulement : ne ferme rien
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
# ---------------------------------------------------------------- mode développeur (sans droits d'administrateur) et tutoriel pas à pas
# Sans le mode développeur, « Charger l'extension non empaquetée » n'existe pas. Le navigateur étant FERMÉ, on inscrit le réglage
# « mode développeur » dans le fichier Preferences de chaque profil (un simple réglage de l'utilisateur, rien d'autre n'est touché :
# une copie du fichier est gardée à côté). Si le navigateur le refuse (certains le remettent à zéro) ou si c'est impossible (navigateur
# resté ouvert, pas de python3), le tutoriel pas à pas demande de faire à la main les étapes 8, 9 et 10.
DEV_DONE=""; DEV_DONE_N=0; DEV_SKIP=""
dev_roots() {   # dev_roots identifiant -> dossiers de profils possibles du navigateur
  case "$1" in
    chrome) printf '%s\n' "$HOME/.config/google-chrome" "$HOME/.var/app/com.google.Chrome/config/google-chrome" ;;
    chromium|ungoogled-chromium) printf '%s\n' "$HOME/.config/chromium" "$HOME/snap/chromium/common/chromium" "$HOME/.var/app/org.chromium.Chromium/config/chromium" ;;
    brave) printf '%s\n' "$HOME/.config/BraveSoftware/Brave-Browser" "$HOME/.var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser" ;;
    edge) printf '%s\n' "$HOME/.config/microsoft-edge" "$HOME/.var/app/com.microsoft.Edge/config/microsoft-edge" ;;
    vivaldi) printf '%s\n' "$HOME/.config/vivaldi" "$HOME/.var/app/com.vivaldi.Vivaldi/config/vivaldi" ;;
    opera|opera-gx) printf '%s\n' "$HOME/.config/opera" "$HOME/.var/app/com.opera.Opera/config/opera" ;;
    thorium) printf '%s\n' "$HOME/.config/thorium" ;;
    yandex) printf '%s\n' "$HOME/.config/yandex-browser" ;;
  esac
}
dev_procs() {   # dev_procs identifiant -> noms de processus du navigateur
  case "$1" in
    chrome) echo "chrome google-chrome" ;; chromium|ungoogled-chromium) echo "chromium chromium-browser" ;; brave) echo "brave brave-browser" ;;
    edge) echo "msedge microsoft-edge" ;; vivaldi) echo "vivaldi-bin vivaldi" ;; opera|opera-gx) echo "opera" ;; thorium) echo "thorium-browser thorium" ;; yandex) echo "yandex_browser yandex-browser" ;;
  esac
}
enable_dev_mode_for() {   # enable_dev_mode_for identifiant "Nom"
  local id="$1" name="$2" root prof f q running=0 n=0
  for q in $(dev_procs "$id"); do pgrep -u "$(id -u)" -x "$q" >/dev/null 2>&1 && running=1; done
  if [ "$running" = 1 ]; then DEV_SKIP="${DEV_SKIP:+$DEV_SKIP, }$name (encore ouvert)"; return 1; fi
  if [ -n "${UCA_NO_PYTHON:-}" ] || ! command -v python3 >/dev/null 2>&1; then DEV_SKIP="${DEV_SKIP:+$DEV_SKIP, }$name (python3 absent)"; return 1; fi
  while IFS= read -r root; do
    [ -d "$root" ] || continue
    for prof in "$root" "$root"/Default "$root"/Profile\ *; do
      f="$prof/Preferences"; [ -f "$f" ] || continue
      [ -f "$f.uca-avant-mode-developpeur" ] || cp -p "$f" "$f.uca-avant-mode-developpeur" 2>/dev/null
      if python3 - "$f" <<'PYDEV' 2>/dev/null
import json, os, sys
f = sys.argv[1]
with open(f, encoding="utf-8") as h:
    d = json.load(h)
ui = d.setdefault("extensions", {}).setdefault("ui", {})
if ui.get("developer_mode") is not True:
    ui["developer_mode"] = True
    tmp = f + ".uca-tmp"
    with open(tmp, "w", encoding="utf-8") as h:
        json.dump(d, h, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, f)
PYDEV
      then n=$((n + 1)); DEV_DONE_N=$((DEV_DONE_N + 1)); fi
    done
  done < <(dev_roots "$id")
  if [ "$n" -gt 0 ]; then DEV_DONE="${DEV_DONE:+$DEV_DONE, }$name ($n profil$([ "$n" -gt 1 ] && echo s))"; return 0; fi
  DEV_SKIP="${DEV_SKIP:+$DEV_SKIP, }$name (aucun profil trouvé)"; return 1
}
ext_page_for() {   # adresse de la page des extensions selon le navigateur
  case "$(basename "${1:-}")" in
    *edge*) echo "edge://extensions" ;; *brave*) echo "brave://extensions" ;; *vivaldi*) echo "vivaldi://extensions" ;; *opera*) echo "opera://extensions" ;; *) echo "chrome://extensions" ;;
  esac
}
manual_steps() {   # manual_steps dossier navigateur -> tutoriel pas à pas (mêmes numéros que le tutoriel en images du site)
  local dir="$1" bin="$2" page pages="${3:-}" intro head
  page="$(ext_page_for "$bin")"; [ -n "$pages" ] || pages="$page"
  if [ "$DEV_DONE_N" -gt 0 ]; then
    head="J'ai demandé le mode développeur pour toi dans : $DEV_DONE. Au prochain démarrage, vérifie à l'étape 10 que l'interrupteur est bien activé : certains navigateurs le remettent à zéro, et dans ce cas il faut l'activer à la main."
  else
    head="Je n'ai pas pu activer le mode développeur moi-même (${DEV_SKIP:-aucun navigateur concerné} ; ça ne demande aucun droit d'administrateur, mais le navigateur doit être fermé). J'ai donc besoin que tu fasses à la main les étapes 8, 9 et 10, puis les suivantes."
  fi
  intro="$head

  Étape 8  : lis cette dernière étape (c'est elle). Le dossier de l'extension est :  $dir
  Étape 9  : ouvre la page des extensions : tape  $pages  dans la barre d'adresse.
  Étape 10 : active le « Mode développeur » (interrupteur en haut à droite de la page).
  Étape 11 : clique sur « Charger l'extension non empaquetée » (en haut à gauche, il apparaît avec le mode développeur).
  Étape 12 : choisis le dossier installé :  $dir   (le chemin est copié : Ctrl+L puis Ctrl+V dans la fenêtre).
  Étape 13 : connecte-toi à Odin depuis la page de l'extension.

Le dossier doit rester en place : ne le supprime pas et ne le déplace pas."
  step "Mode développeur et chargement de l'extension : étapes à suivre"
  printf '%s\n' "$intro"
  [ "$YES" = "1" ] && return 0
  case "$GUI" in
    zenity) zenity --info --width=640 --title="Extension UCA" --ok-label="J'ai compris" --text="$intro" 2>/dev/null ;;
    yad)    yad --info --width=640 --title="Extension UCA" --button="J'ai compris:0" --text="$intro" 2>/dev/null ;;
    kdialog) kdialog --title "Extension UCA" --msgbox "$intro" 2>/dev/null ;;
  esac
  return 0
}

install_chrome() {
  step "Chrome / Chromium / Brave / Edge"
  say "Le dossier choisi sera celui que le navigateur lit : ne le supprime pas et ne le déplace pas ensuite."
  local dir; dir="$(choose_dir "Dossier d'installation de l'extension" "${UCA_DIR:-$DEFAULT_DIR/extension_uca_chrome}")"; [ $? = 99 ] && { prog_end; exit 0; }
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
  say "Dernière étape (obligatoire, c'est une règle des navigateurs : une extension hors magasin se charge à la main, une seule fois, avec le mode développeur) :"
  DEV_DONE=""; DEV_DONE_N=0; DEV_SKIP=""
  local sid sname j
  for sid in ${SELECTED_IDS:-chrome chromium brave edge vivaldi opera}; do
    for j in "${!DET_ID[@]}"; do
      [ "${DET_ID[$j]}" = "$sid" ] && [ "${DET_FAMILY[$j]}" = chrome ] && enable_dev_mode_for "$sid" "${DET_LABEL[$j]}"
    done
  done
  [ -z "$DEV_DONE$DEV_SKIP" ] && DEV_SKIP="aucun navigateur détecté"
  copy_clip "$dir" && say "(le chemin est déjà dans ton presse-papiers : colle-le dans la fenêtre avec Ctrl+L)"
  local pages="" k2 j2
  for k2 in ${SELECTED_IDS:-}; do for j2 in "${!DET_ID[@]}"; do
    [ "${DET_ID[$j2]}" = "$k2" ] && [ "${DET_FAMILY[$j2]}" = chrome ] && pages="${pages:+$pages  ou  }$(ext_page_for "${DET_BIN[$j2]}") (${DET_LABEL[$j2]})"
  done; done
  manual_steps "$dir" "$bin" "$pages"
  if [ -n "$bin" ] && ask_recommended "Ouvrir $(bin_name "$bin") sur $(ext_page_for "$bin") (et la page de remerciement) maintenant ?" "Sans cette étape, l'extension n'est pas chargée dans ton navigateur : tu ne verrais ni le calendrier ni le bouton pour te connecter."; then open_url "$bin" "$(ext_page_for "$bin")" "$(thanks_url)"; fi
  if command -v xdg-open >/dev/null 2>&1 && [ "$NO_OPEN" != "1" ] && ask_yes_no "Ouvrir le dossier dans ton explorateur de fichiers ?" n; then xdg-open "$dir" >/dev/null 2>&1 & fi
  say "Mises à jour : relance ce script, ou clique « Recharger » dans chrome://extensions après avoir remplacé le dossier."
  # Fin : ouvre la page de l'extension (le calendrier des cours, avec le bouton pour te connecter à Odin) quand elle est chargée.
  local real id; real="$(cd "$dir" 2>/dev/null && pwd -P)"; id="$(chrome_ext_id "$real" 2>/dev/null)"
  if [ -n "$bin" ] && [ -n "$id" ] && [ "$YES" != "1" ]; then
    say ""
    if ask_recommended "Extension chargée dans $(bin_name "$bin") ? J'ouvre sa page pour te connecter (l'icône puzzle > épingle pour la garder visible)." "La page de l'extension est celle où tu te connectes à Odin : sans elle, rien ne s'affiche."; then
      open_url "$bin" "chrome-extension://$id/designs/studio/agenda.html" "$(thanks_url)"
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
  if [ "$YES" != "1" ]; then dir="$(choose_dir "Dossier de l'extension Firefox" "$dir")"; [ $? = 99 ] && { prog_end; exit 0; }; fi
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
    consent_unsigned "J'ajoute deux réglages au profil (user.js, sauvegarde faite) : accepter les extensions non signées et ne pas les désactiver. N'importe quel programme pourra ensuite y installer une extension non signée. Continuer ?" \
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
    if ask_recommended "Lancer Firefox maintenant ? La page de l'extension s'ouvre toute seule au premier démarrage pour te connecter." "Au premier démarrage, Firefox active l'extension et ouvre la page pour te connecter."; then
      open_url "$bin" "$(thanks_url)"
    fi
  else
    say ""
    say "Chargement temporaire : dans Firefox, page about:debugging#/runtime/this-firefox"
    say "  -> « Charger un module complémentaire temporaire… » -> choisis le fichier :  $dir/manifest.json"
    copy_clip "$dir/manifest.json" && say "  (chemin copié dans le presse-papiers : Ctrl+L dans la fenêtre pour le coller)"
    ask_recommended "Ouvrir about:debugging maintenant ? Une fois chargée, la page de l'extension s'ouvre pour te connecter." "C'est la seule façon de charger l'extension dans Firefox standard : sans elle, elle ne sera pas active." && open_url "$bin" "about:debugging#/runtime/this-firefox" "$(thanks_url)"
  fi
  return 0
}

# ---------------------------------------------------------------- programme principal
step "$(T "Extension « Emploi du temps UCA » : installation sans sudo (installateur version $INSTALLER_VERSION)" "Emploi du temps UCA extension: rootless installer (version $INSTALLER_VERSION)")"
say "$(T "Source : $BASE_URL (HTTPS). Rien n'est envoyé : seuls des fichiers sont téléchargés." "Source: $BASE_URL (HTTPS). Nothing is uploaded: files are only downloaded.")"
command -v curl >/dev/null 2>&1 || command -v wget >/dev/null 2>&1 || { warn "$(T "Installe curl ou wget d'abord." "Please install curl or wget first.")"; exit 1; }
[ -n "$GUI" ] && say "$(T 'Boîtes de dialogue' 'Dialog mode') : $GUI" || say "$(T 'Mode terminal (pas de zenity/kdialog/yad détecté, ou --yes).' 'Terminal mode (no zenity/kdialog/yad, or --yes).')"

choose_option; CHOICE="${CHOICE_RESULT:-both}"
FAIL=0
prog_start; prog 5 "$(T 'Préparation' 'Preparing')"
case "$CHOICE" in
  chrome)  close_browsers chrome chromium brave msedge vivaldi-bin ;;
  firefox) close_browsers firefox firefox-bin ;;
  *)       close_browsers chrome chromium brave msedge vivaldi-bin firefox firefox-bin ;;
esac
prog 15 "$(T 'Téléchargement et installation' 'Downloading and installing')"
case "$CHOICE" in
  chrome)  install_chrome  || FAIL=1 ;;
  firefox) install_firefox || FAIL=1 ;;
  *)       install_chrome  || FAIL=1; install_firefox || FAIL=1 ;;
esac

prog 100 "$(T 'Terminé' 'Done')"; prog_end
# Où l'extension a été installée : chemin affiché, copiable, ouvrable dans le gestionnaire de fichiers
if [ -n "${RESULT_PATHS:-}" ]; then
  step "$(T "Dossier de l'extension" "Extension folder")"
  printf '%s' "$RESULT_PATHS" | while IFS= read -r p; do [ -n "$p" ] && say "  $p"; done
  say "$(T "Dossier introuvable ? Il peut être masqué (~/.local/share est caché) : dans le gestionnaire de fichiers, Ctrl+H affiche les éléments masqués." "Folder hidden? Press Ctrl+H in your file manager to show hidden items.")"
  FIRST_PATH="$(printf '%s' "$RESULT_PATHS" | head -n1)"
  [ -n "$FIRST_PATH" ] && copy_clip "$FIRST_PATH" && say "$(T '(le chemin du premier dossier est copié dans le presse-papiers)' '(first folder path copied to clipboard)')"
  if command -v xdg-open >/dev/null 2>&1 && [ "$NO_OPEN" != "1" ] && [ "$YES" != "1" ] && [ -n "$FIRST_PATH" ] && ask_yes_no "$(T 'Ouvrir ce dossier dans ton gestionnaire de fichiers ?' 'Open this folder in your file manager?')" o; then xdg-open "$FIRST_PATH" >/dev/null 2>&1 & fi
fi

step "$(T 'Terminé' 'Done')"
[ "$FAIL" = "0" ] && say "$(T "Tout s'est bien passé. L'extension est prête : ouvre-la depuis la barre d'outils du navigateur." "All set. Extension is ready: open it from your browser toolbar.")" || say "$(T "Certaines étapes ont échoué : lis les messages ci-dessus, rien n'a été cassé." "Some steps failed: check the messages above, nothing was broken.")"
exit "$FAIL"
