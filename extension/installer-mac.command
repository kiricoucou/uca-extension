#!/usr/bin/env bash
# ----------------------------------------------------------------------------------------------------------------
#  Installateur macOS de l'extension My UCA (Chrome, Edge, Brave, Vivaldi, Firefox ; pas encore Safari) : lance-le depuis le Terminal :  bash ~/Downloads/installer-mac.command
#  (double-clic possible après  chmod +x installer-mac.command ; un fichier téléchargé n'est pas exécutable par défaut.)
#
#  - AUCUN sudo : tout est ecrit dans ton dossier personnel.
#  - Telecharge la derniere version sur https://kiricoucou.github.io/uca-extension/ (HTTPS), rien d'autre.
#  - Fenetres macOS pour les choix (dossier d'installation, dossier de telechargement, navigateurs), barre de progression.
#  - Tes donnees (Odin, notes...) ne sont jamais touchees : elles vivent dans le navigateur.
#  Variables : UCA_YES=1 (reponses par defaut)  UCA_NO_OPEN=1 (n'ouvre rien)  UCA_BASE_URL=... (tests)
# ----------------------------------------------------------------------------------------------------------------
# Version de l'installateur : à monter à chaque changement de ce fichier (elle figure dans le nom du fichier téléchargé).
INSTALLER_VERSION="1.6"
set -u
_loc="${UCA_LANG:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}}"
if [ -z "$_loc" ] || case "$_loc" in C|C.*|POSIX) true ;; *) false ;; esac; then
  if [ "${UCA_FAKE_OS:-$(uname -s)}" = "Darwin" ] && command -v defaults >/dev/null 2>&1; then
    _loc="$(defaults read -g AppleLanguages 2>/dev/null | tr -d ' \n"()' | cut -d, -f1)"
  fi
fi
IS_FR=1
case "$_loc" in ""|C|C.*|POSIX|fr|fr[-_]*) IS_FR=1 ;; *) IS_FR=0 ;; esac
T() { [ "$IS_FR" = "1" ] && printf '%s' "$1" || printf '%s' "$2"; }
BASE_URL="${UCA_BASE_URL:-https://kiricoucou.github.io/uca-extension}"
YES="${UCA_YES:-0}"; NO_OPEN="${UCA_NO_OPEN:-0}"
GECKO_ID="uca-connecteur@site-emploi-du-temps.local"
PROTO="--proto =https --tlsv1.2"; [ -n "${UCA_BASE_URL:-}" ] && PROTO=""   # UCA_BASE_URL : tests locaux uniquement
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
[ "$(id -u)" = "0" ] && { echo "Ne lance pas ce script avec sudo."; exit 1; }
[ "${UCA_FAKE_OS:-$(uname -s)}" = "Darwin" ] || { echo "Ce fichier est pour macOS. Sous Linux : install-linux.sh"; exit 1; }

BLUE=$'\033[38;2;61;155;233m'; BOLD=$'\033[1m'; RST=$'\033[0m'
say() { printf '%s\n' "$*"; }
say "$(T "Installateur My UCA pour macOS, version $INSTALLER_VERSION" "My UCA macOS Installer, version $INSTALLER_VERSION")"
warn() { printf '! %s\n' "$*" >&2; }
bar() {   # bar pourcentage texte
  local p="$1" t="$2" w=40 f i s=""
  f=$((p * w / 100)); for ((i = 0; i < w; i++)); do [ $i -lt $f ] && s="$s#" || s="$s-"; done
  printf '\r\033[K%s[%s]%s %3d%%  %s' "$BLUE" "$s" "$RST" "$p" "$t"
  [ "$p" -ge 100 ] && printf '\n'
  return 0
}
osa() { osascript "$@" 2>/dev/null; }
consent_unsigned() {   # couper la vérification de signature de Firefox : accord explicite, « Non » par défaut (UCA_YES : UCA_ACCEPT_UNSIGNED=1)
  if [ "$YES" = "1" ]; then [ "${UCA_ACCEPT_UNSIGNED:-0}" = "1" ]; return; fi
  [ "$(osa -e 'button returned of (display dialog "Firefox : une installation permanente coupe la vérification de signature des extensions. N’importe quel programme pourra ensuite installer une extension non signée dans ce profil. Continuer ?" buttons {"Oui", "Non"} default button "Non" with title "My UCA")')" = "Oui" ]
}

clear 2>/dev/null
if [ "$IS_FR" = "1" ]; then
  printf '%s%s My UCA : installation de l'"'"'extension%s\n   Emploi du temps, notes et absences UCA. Gratuit, non officiel.\n\n' "$BOLD" "$BLUE" "$RST"
else
  printf '%s%s My UCA: Extension Installer%s\n   UCA schedule, grades and absences. Free, unofficial.\n\n' "$BOLD" "$BLUE" "$RST"
fi

# ---------------------------------------------------------------- 1) dossier d'installation, 2) dossier de telechargement
DEF_DIR="$HOME/Desktop"   # Bureau : hors ~/Library, que Chrome refuse pour la mise à jour automatique ; les sous-dossiers extension_uca_<navigateur> y sont créés
DEF_DL="$HOME/Downloads"
mkdir -p "$DEF_DIR" 2>/dev/null
if [ "$YES" = "1" ]; then INST="$DEF_DIR"; DLDIR="$DEF_DL"
else
  p1="$(T "1/2 - Où installer l'extension ? (ce dossier doit rester en place)" "1/2 - Where to install the extension? (keep this folder in place)")"
  p2="$(T "2/2 - Où télécharger les fichiers (ZIP) ?" "2/2 - Where to download ZIP files?")"
  INST="$(osa -e 'POSIX path of (choose folder with prompt "'"$p1"'" default location (POSIX file "'"$HOME"'"))')"
  INST="${INST%/}"; [ -z "$INST" ] && INST="$DEF_DIR"
  DLDIR="$(osa -e 'POSIX path of (choose folder with prompt "'"$p2"'" default location (POSIX file "'"$DEF_DL"'"))')"
  DLDIR="${DLDIR%/}"; [ -z "$DLDIR" ] && DLDIR="$DEF_DL"
fi
mkdir -p "$INST" "$DLDIR" || { warn "$(T 'Dossiers inutilisables.' 'Unusable folders.')"; exit 1; }
say "$(T 'Installation' 'Install folder') : $INST"; say "$(T 'Téléchargements' 'Downloads') : $DLDIR"

# ---------------------------------------------------------------- 3) derniere version
VERSION="$(curl -fsSL $PROTO "$BASE_URL/manifest.json?t=$(date +%s)" 2>/dev/null | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)"
printf '%s' "$VERSION" | grep -Eq '^[0-9]{1,4}(\.[0-9]{1,5}){1,3}$' || VERSION=""   # jamais de texte libre venu du site dans une URL / commande
[ -z "$VERSION" ] && { warn "$(T 'Site injoignable : vérifie ta connexion.' 'Site unreachable: check your connection.')"; exit 1; }
say "$(T 'Dernière version' 'Latest version') : $VERSION"

# ---------------------------------------------------------------- 4) navigateurs detectes
IDS=(chrome edge brave vivaldi firefox firefox)
NAMES=("Google Chrome" "Microsoft Edge" "Brave Browser" "Vivaldi" "Firefox" "Firefox Developer Edition")
KINDS=(chromium chromium chromium chromium firefox firefox)
FOUND=()
for i in "${!NAMES[@]}"; do
  for d in "/Applications" "$HOME/Applications"; do [ -d "$d/${NAMES[$i]}.app" ] && { FOUND+=("$i"); break; }; done
done
# Safari n'est pas proposé : l'extension n'y fonctionne pas encore complètement (Apple la retire à chaque fermeture).
NO_SAFARI="$(T "Safari n'est pas proposé : l'extension n'y fonctionne pas encore complètement." "Safari is not offered: the extension does not fully work there yet.")"
say "$NO_SAFARI"
[ "${#FOUND[@]}" -eq 0 ] && {
  NONE="$(T "Aucun navigateur compatible détecté. Installe Google Chrome ou Microsoft Edge, puis relance cet installateur." "No compatible browser found. Install Google Chrome or Microsoft Edge, then run this installer again.")"
  warn "$NONE"
  [ "$YES" != "1" ] && osa -e 'display dialog "'"$NONE"'\n\n'"$NO_SAFARI"'" buttons {"OK"} default button "OK" with title "My UCA"' >/dev/null
  exit 1
}
SEL=()
if [ "$YES" = "1" ]; then SEL=("${FOUND[@]}")
else
  LIST=""; for i in "${FOUND[@]}"; do LIST="$LIST\"${NAMES[$i]}\", "; done; LIST="${LIST%, }"
  CH="$(osa -e 'set r to choose from list {'"$LIST"'} with title "My UCA" with prompt "'"$(T "Choisis les navigateurs (un ou plusieurs) :" "Choose your browsers (one or more):")\n\n$NO_SAFARI"'" default items {'"$LIST"'} with multiple selections allowed
if r is false then return ""
set AppleScript'"'"'s text item delimiters to "|"
return r as text')"
  [ -z "$CH" ] && { say "Annulé."; exit 0; }
  IFS='|' read -r -a PICK <<< "$CH"
  for n in "${PICK[@]}"; do for i in "${FOUND[@]}"; do [ "${NAMES[$i]}" = "$n" ] && SEL+=("$i"); done; done
fi
NEED_C=0; NEED_F=0
for i in "${SEL[@]}"; do case "${KINDS[$i]}" in chromium) NEED_C=1 ;; firefox) NEED_F=1 ;; esac; done

# ---------------------------------------------------------------- 5) telechargement et fichiers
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
dl_pkg() {   # dl_pkg nom.zip dossier p0 p1
  local pkg_url="$BASE_URL/extension/$1" part="$DLDIR/$1.part" pkg_len=0 cur_len=0 rc=0
  bar "$3" "$(T 'Téléchargement' 'Downloading') $1"
  pkg_len="$(curl -fsSLI $PROTO --max-time 20 "$pkg_url" 2>/dev/null | awk 'tolower($1)=="content-length:"{gsub("\r","",$2); v=$2} END{print v+0}')"
  if [ "${pkg_len:-0}" -gt 0 ] 2>/dev/null; then
    printf '\n'
    say "$(T 'Taille du paquet : ' 'Package size: ')$(format_bytes "$pkg_len")"
  fi
  check_free_space "${pkg_len:-0}" "$DLDIR" "$TMP" "$2" || return 1
  if [ -f "$part" ]; then
    cur_len="$(wc -c < "$part" 2>/dev/null | tr -d ' ')"
    [ "${pkg_len:-0}" -gt 0 ] && [ "${cur_len:-0}" -gt "$pkg_len" ] && { rm -f "$part"; cur_len=0; }
  fi
  if [ "${pkg_len:-0}" -gt 0 ] && [ "${cur_len:-0}" -eq "$pkg_len" ]; then
    cp -f "$part" "$DLDIR/$1"
  elif [ "${cur_len:-0}" -gt 0 ]; then
    say "$(T 'Reprise du téléchargement (' 'Resuming download (')$(format_bytes "$cur_len"))..."
    curl -fSL $PROTO -C - --retry 2 -o "$part" "$pkg_url"; rc=$?
    if [ "$rc" -eq 33 ]; then
      rm -f "$part"
      curl -fsSL $PROTO --retry 2 -o "$part" "$pkg_url" || { echo; warn "$(T 'Téléchargement impossible' 'Download failed') ($1)."; return 1; }
    elif [ "$rc" -ne 0 ]; then
      echo; warn "$(T 'Téléchargement interrompu : relance pour reprendre' 'Download interrupted: run again to resume') ($1)."; return 1
    fi
    cp -f "$part" "$DLDIR/$1"
  else
    curl -fsSL $PROTO --retry 2 -o "$part" "$pkg_url" || { echo; warn "$(T 'Téléchargement impossible' 'Download failed') ($1)."; return 1; }
    cp -f "$part" "$DLDIR/$1"
  fi
  curl -fsSL $PROTO --retry 2 -o "$DLDIR/$1.sig" "$BASE_URL/extension/$1.sig?t=$(date +%s)" || { echo; warn "$(T 'Signature introuvable' 'Signature not found') ($1)."; return 1; }
  pkg_signed "$DLDIR/$1" "$DLDIR/$1.sig" || { rm -f "$part"; echo; warn "$(T "Paquet refusé : il n'a pas la signature du projet" 'Package refused: invalid project signature') ($1)."; return 1; }
  rm -f "$part"
  bar "$(( ($3 + $4) / 2 ))" "$(T 'Décompression' 'Extracting') $1"
  local x="$TMP/x-${1%.zip}"; rm -rf "$x"; mkdir -p "$x"
  /usr/bin/unzip -q -o "$DLDIR/$1" -d "$x" || return 1
  [ -f "$x/manifest.json" ] && grep -q 'UCA' "$x/manifest.json" || { warn "$(T 'Paquet invalide.' 'Invalid package.')"; return 1; }
  not_older "$1" "$x" "$2" || return 1
  mkdir -p "$2" && safe_copy "$x" "$2" || { warn "$(T 'Copie impossible (rien n’a été remplacé).' 'Copy failed (nothing replaced).')"; return 1; }
  find "$2" \( -name desktop.ini -o -name Thumbs.db -o -name .DS_Store \) -type f -delete 2>/dev/null   # Chrome refuse ces fichiers dans un dossier d'extension
  bar "$4" "$(T 'Installé dans' 'Installed in') $2"
}
DIR_C="$INST/extension_uca_chrome"; DIR_F="$INST/extension_uca_firefox"
bar 5 "Préparation"
[ "$NEED_C" = "1" ] && { dl_pkg uca-extension-chrome.zip "$DIR_C" 8 40 || exit 1; }
[ "$NEED_F" = "1" ] && { dl_pkg uca-extension-firefox.zip "$DIR_F" 45 70 || exit 1; }

# ---------------------------------------------------------------- 6) fermeture des navigateurs
running() { pgrep -x "$1" >/dev/null 2>&1; }
proc_of() { case "$1" in "Google Chrome") echo "Google Chrome" ;; "Microsoft Edge") echo "Microsoft Edge" ;; "Brave Browser") echo "Brave Browser" ;; *) echo "$1" ;; esac; }
bar 75 "Fermeture des navigateurs"
OPEN_NOW=(); for i in "${SEL[@]}"; do running "$(proc_of "${NAMES[$i]}")" && OPEN_NOW+=("${NAMES[$i]}"); done
if [ "${#OPEN_NOW[@]}" -gt 0 ]; then
  printf '\n'
  [ "$YES" != "1" ] && osa -e 'display dialog "Ferme correctement : '"${OPEN_NOW[*]}"'\n(enregistre ton travail). Clique sur OK : s'"'"'il en reste d'"'"'ouverts, ils seront fermés de force." buttons {"OK"} default button "OK" with title "My UCA"' >/dev/null
  for n in "${OPEN_NOW[@]}"; do osa -e "tell application \"$n\" to quit" >/dev/null; done
  for _ in $(seq 1 20); do still=0; for n in "${OPEN_NOW[@]}"; do running "$(proc_of "$n")" && still=1; done; [ "$still" = 0 ] && break; sleep 0.5; done
  for n in "${OPEN_NOW[@]}"; do running "$(proc_of "$n")" && pkill -x "$(proc_of "$n")" 2>/dev/null; done
  sleep 2
fi

# ---------------------------------------------------------------- 7) installation dans chaque navigateur
THANKS="$BASE_URL/merci.html?v=$VERSION&open=1"
GUIDED=()   # navigateurs choisis qui demandent encore une étape à la main
firefox_profile() {
  local root="$HOME/Library/Application Support/Firefox" ini p
  ini="$root/profiles.ini"; [ -f "$ini" ] || return 1
  p="$(awk -F= '/^\[Install/{i=1;next} /^\[/{i=0} i&&$1=="Default"{print $2; exit}' "$ini")"
  [ -n "$p" ] && [ -d "$root/$p" ] && { printf '%s' "$root/$p"; return 0; }
  return 1
}
n=0; total="${#SEL[@]}"
for i in "${SEL[@]}"; do
  n=$((n + 1)); bar $((75 + 24 * n / total)) "Ouverture de ${NAMES[$i]}"
  name="${NAMES[$i]}"
  if [ "${KINDS[$i]}" = "chromium" ]; then
    app_ver="$(defaults read "/Applications/$name.app/Contents/Info" CFBundleShortVersionString 2>/dev/null | cut -d. -f1)"
    if [ "${IDS[$i]}" = "chrome" ] && [ "${app_ver:-0}" -ge 137 ] 2>/dev/null; then
      [ "$NO_OPEN" != "1" ] && open -a "$name" --args "chrome://extensions" "$THANKS"
      GUIDED+=("$i")
    else
      [ "$NO_OPEN" != "1" ] && open -n -a "$name" --args --disable-features=DisableLoadExtensionCommandLineSwitch --load-extension="$DIR_C" "$THANKS"
      GUIDED+=("$i")
    fi
  else
    prof="$(firefox_profile)"; ed="release"; [ "$name" = "Firefox Developer Edition" ] && ed="dev"
    if [ "$ed" = "dev" ] && [ -n "$prof" ] && consent_unsigned; then
      uj="$prof/user.js"; [ -f "$uj" ] && cp -p "$uj" "$uj.uca-sauvegarde-$(date +%Y%m%d-%H%M%S)"
      grep -qs 'xpinstall.signatures.required' "$uj" || printf '%s\n' 'user_pref("xpinstall.signatures.required", false);' >> "$uj"
      grep -qs 'extensions.autoDisableScopes' "$uj" || printf '%s\n' 'user_pref("extensions.autoDisableScopes", 0);' >> "$uj"
      mkdir -p "$prof/extensions" && cp -f "$DLDIR/uca-extension-firefox.zip" "$prof/extensions/$GECKO_ID.xpi"
      [ "$NO_OPEN" != "1" ] && open -a "$name" --args "$THANKS"
    else
      [ "$NO_OPEN" != "1" ] && open -a "$name" --args "about:debugging#/runtime/this-firefox" "$THANKS"
      GUIDED+=("$i")
    fi
  fi
done
bar 100 "$(T 'Terminé !' 'Done!')"
if [ "$IS_FR" = "1" ]; then
  printf '\nL'"'"'extension %s est installée dans %s.\nLa page de connexion de l'"'"'extension (ou le guide) et la page de remerciement s'"'"'ouvrent dans tes navigateurs.\n' "$VERSION" "$INST"
else
  printf '\nExtension %s installed in %s.\nThe extension setup and welcome pages are opening in your browsers.\n' "$VERSION" "$INST"
fi
# Dernière étape : une fenêtre par navigateur choisi, avec le logo de ce navigateur (lu dans l'application installée) et ses seules étapes.
app_icon() {   # app_icon nom -> chemin du logo .icns, rien s'il est introuvable
  local d f
  for d in "/Applications" "$HOME/Applications"; do
    [ -d "$d/$1.app" ] || continue
    f="$(defaults read "$d/$1.app/Contents/Info" CFBundleIconFile 2>/dev/null)"; f="${f%.icns}"
    for f in "$f" app firefox; do [ -n "$f" ] && [ -f "$d/$1.app/Contents/Resources/$f.icns" ] && { printf '%s' "$d/$1.app/Contents/Resources/$f.icns"; return 0; }; done
  done
  return 1
}
last_step() {   # last_step indice rang total
  local name="${NAMES[$1]}" id="${IDS[$1]}" nl=$'\n' title msg icon path
  title="$(T 'My UCA : dernière étape' 'My UCA: final step')"; [ "$3" -gt 1 ] && title="$title ($2/$3)"
  if [ "${KINDS[$1]}" = "firefox" ]; then
    path="$DIR_F/manifest.json"
    msg="$name$nl$nl$(T "1. Ouvre la page about:debugging, puis « Ce Firefox »." "1. Open about:debugging, then “This Firefox”.")"
    msg="$msg$nl$(T "2. Clique sur « Charger un module complémentaire temporaire »." "2. Click “Load Temporary Add-on”.")"
    msg="$msg$nl$(T "3. Fais Cmd+Maj+G, colle le chemin (déjà copié) et valide." "3. Press Cmd+Shift+G, paste the path (already copied) and confirm.")$nl$nl$path"
    msg="$msg$nl$nl$(T "Firefox retire l'extension à sa fermeture : refais ces étapes ensuite." "Firefox removes the extension when it closes: repeat these steps afterwards.")"
  else
    path="$DIR_C"
    msg="$name$nl$nl$(T "1. Ouvre la page $id://extensions." "1. Open $id://extensions.")"
    msg="$msg$nl$(T "2. Active le « Mode développeur »." "2. Turn on “Developer mode”.")"
    msg="$msg$nl$(T "3. Clique sur « Charger l'extension non empaquetée »." "3. Click “Load unpacked”.")"
    msg="$msg$nl$(T "4. Fais Cmd+Maj+G, colle le chemin (déjà copié) et valide." "4. Press Cmd+Shift+G, paste the path (already copied) and confirm.")$nl$nl$path"
  fi
  printf '%s' "$path" | pbcopy 2>/dev/null
  printf '\n%s\n' "$msg"
  [ "$YES" = "1" ] && return 0
  # Textes et chemins passés en arguments : jamais lus comme du code AppleScript. Logo illisible : même fenêtre, sans logo.
  icon="$(app_icon "$name")" && osa -e 'on run a' -e 'display dialog (item 1 of a) buttons {"OK"} default button "OK" with title (item 2 of a) with icon (POSIX file (item 3 of a))' -e 'end run' "$msg" "$title" "$icon" >/dev/null && return 0
  osa -e 'on run a' -e 'display dialog (item 1 of a) buttons {"OK"} default button "OK" with title (item 2 of a) with icon note' -e 'end run' "$msg" "$title" >/dev/null
}
k=0; for i in ${GUIDED[@]+"${GUIDED[@]}"}; do k=$((k + 1)); last_step "$i" "$k" "${#GUIDED[@]}"; done
# Où l'extension a été installée : chemin copiable / ouvrable, remarque sur les dossiers cachés (Library est masqué sur Mac)
OPEN_PATH="$INST"; [ "$NEED_C" = "1" ] && OPEN_PATH="$DIR_C"
printf '\n%s : %s\n%s\n' "$(T "Dossier de l'extension" "Extension folder")" "$OPEN_PATH" "$(T "(Dossier introuvable ? Library est masqué : dans le Finder, Cmd+Maj+. affiche les éléments masqués ; ou menu Aller > Aller au dossier, puis colle le chemin.)" "(Folder hidden? In Finder, Cmd+Shift+. shows hidden files.)")"
if [ "$YES" != "1" ]; then
  CHOICE="$(osa -e 'button returned of (display dialog "Dossier de l'"'"'extension :\n'"$OPEN_PATH"'\n\nIntrouvable ? Library est masqué : dans le Finder, Cmd+Maj+. affiche les éléments masqués." buttons {"Fermer", "Copier le chemin", "Ouvrir le dossier"} default button "Ouvrir le dossier" with title "My UCA")')"
  case "$CHOICE" in
    "Ouvrir le dossier") [ "$NO_OPEN" != "1" ] && open -R "$OPEN_PATH" 2>/dev/null || open "$OPEN_PATH" 2>/dev/null ;;
    "Copier le chemin") printf '%s' "$OPEN_PATH" | pbcopy 2>/dev/null ;;
  esac
fi
exit 0
