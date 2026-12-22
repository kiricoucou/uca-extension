@echo off
setlocal EnableExtensions
rem  Aucune commande n'est cherchee dans le dossier courant (Telechargements peut contenir un faux powershell, chcp...).
set "NoDefaultCurrentDirectoryInExePath=1"
"%SystemRoot%\System32\chcp.com" 65001 >nul
rem  Version de l'installateur : a monter a chaque changement de ce fichier (elle figure dans le nom du fichier telecharge).
set "UCA_INSTALLER_VERSION=1.4"
title Installateur My UCA - version %UCA_INSTALLER_VERSION%
rem ----------------------------------------------------------------------------------------------
rem  Installateur graphique de l'extension My UCA pour Windows (Chrome, Edge, Brave, Vivaldi, Firefox).
rem  - Double-clique ce fichier : une fenetre s'ouvre (dossier, navigateurs, barre de progression).
rem  - Fonctionne SANS droits administrateur (tout est ecrit dans ton profil).
rem  - Lance en ADMINISTRATEUR (clic droit > Executer en tant qu'administrateur) : installation automatique,
rem    fermeture automatique des navigateurs, Firefox Developer/Nightly/ESR installe pour tous les profils.
rem  - Telecharge la derniere version sur https://kiricoucou.github.io/uca-extension/ (HTTPS), rien d'autre.
rem  - Tes donnees (Odin, notes...) ne sont jamais touchees : elles vivent dans le navigateur.
rem ----------------------------------------------------------------------------------------------
set "SELFBAT=%~f0"
if not defined MYUCA_URL set "MYUCA_URL=https://kiricoucou.github.io/uca-extension"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -WindowStyle Hidden -Command "$s=[IO.File]::ReadAllText($env:SELFBAT,[Text.Encoding]::UTF8); $i=$s.IndexOf([string][char]10+'#PS-START'); . ([scriptblock]::Create($s.Substring($i)))"
exit /b %ERRORLEVEL%

#PS-START
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$Base = $env:MYUCA_URL.TrimEnd('/')
# Mode administrateur : detecte le lancement avec des droits eleves (MYUCA_FAKEADMIN=1 : crochet de test, ne change aucun droit reel).
$script:isAdmin = $false
try { $script:isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } catch {}
if ($env:MYUCA_FAKEADMIN -eq '1') { $script:isAdmin = $true }
# Crochets de test (MYUCA_AUTO=1 : sans fenetre ni dialogue ; MYUCA_NOLAUNCH=1 : ne lance aucun navigateur ; MYUCA_FFPROFILE / MYUCA_FFEDITION).
$MB = New-Object PSObject
$MB | Add-Member -MemberType ScriptMethod -Name Show -Value { param($a, $b, $c, $d) if ($env:MYUCA_AUTO -eq '1') { return }; if ($b) { [System.Windows.Forms.MessageBox]::Show($a, $b, $c, $d) } else { [System.Windows.Forms.MessageBox]::Show($a) } }
function Launch($exe, $argList) {
  if ($env:MYUCA_NOLAUNCH -eq '1') { Say ('(test) lancement ignore : ' + $exe + ' ' + ($argList -join ' ')); return }
  Start-Process $exe -ArgumentList $argList
}
$Blue = [System.Drawing.Color]::FromArgb(0,105,164)
$Sky  = [System.Drawing.Color]::FromArgb(61,155,233)
$Font = New-Object System.Drawing.Font('Segoe UI', 10)
$FontH = New-Object System.Drawing.Font('Segoe UI Semibold', 17)
$script:LANG_RAW = if ($env:MYUCA_LANG) { $env:MYUCA_LANG } elseif ($env:LANG) { $env:LANG } else { try { [System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName } catch { 'fr' } }
$script:IS_FR = ($script:LANG_RAW -match '^(?i)fr')
function T([string]$fr, [string]$en) { if ($script:IS_FR) { return $fr } else { return $en } }

# ---------------------------------------------------------------- detection des navigateurs
function Get-AppPath($exe) {
  foreach ($root in 'HKLM:','HKCU:') {
    foreach ($sub in 'SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths','SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths') {
      $k = "$root\$sub\$exe"
      if (Test-Path $k) { $v = (Get-ItemProperty $k).'(default)'; if ($v -and (Test-Path $v)) { return $v } }
    }
  }
  return $null
}
function Find-Browsers {
  $defs = @(
    @{ id='chrome';  name='Google Chrome';  exe='chrome.exe';  proc='chrome';  kind='chromium'; fall=@("$env:ProgramFiles\Google\Chrome\Application\chrome.exe","${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe","$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") },
    @{ id='edge';    name='Microsoft Edge'; exe='msedge.exe';  proc='msedge';  kind='chromium'; fall=@("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe","$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") },
    @{ id='brave';   name='Brave';          exe='brave.exe';   proc='brave';   kind='chromium'; fall=@("$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe","$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\Application\brave.exe") },
    @{ id='vivaldi'; name='Vivaldi';        exe='vivaldi.exe'; proc='vivaldi'; kind='chromium'; fall=@("$env:LOCALAPPDATA\Vivaldi\Application\vivaldi.exe","$env:ProgramFiles\Vivaldi\Application\vivaldi.exe") },
    @{ id='firefox'; name='Mozilla Firefox';exe='firefox.exe'; proc='firefox'; kind='firefox';  fall=@("$env:ProgramFiles\Mozilla Firefox\firefox.exe","${env:ProgramFiles(x86)}\Mozilla Firefox\firefox.exe","$env:ProgramFiles\Firefox Developer Edition\firefox.exe","$env:ProgramFiles\Firefox Nightly\firefox.exe") }
  )
  $out = @()
  foreach ($d in $defs) {
    $p = Get-AppPath $d.exe
    if (-not $p) { foreach ($f in $d.fall) { if ($f -and (Test-Path $f)) { $p = $f; break } } }
    if ($p) {
      $v = ''; try { $v = (Get-Item $p).VersionInfo.ProductVersion } catch {}
      $d.path = $p; $d.version = $v; $out += [pscustomobject]$d
    }
  }
  return $out
}
function Get-FirefoxEdition($exePath) {
  if ($env:MYUCA_FFEDITION) { return $env:MYUCA_FFEDITION }
  $dir = Split-Path $exePath
  $cp = Join-Path $dir 'defaults\pref\channel-prefs.js'
  if (Test-Path $cp) {
    $t = Get-Content $cp -Raw
    if ($t -match 'app\.update\.channel",\s*"(\w+)"') { return $Matches[1] }
  }
  if ($exePath -match 'Developer|Nightly') { return 'aurora' }
  return 'release'
}
function Get-FirefoxProfile {
  if ($env:MYUCA_FFPROFILE) { return $env:MYUCA_FFPROFILE }
  $root = Join-Path $env:APPDATA 'Mozilla\Firefox'
  $ini = Join-Path $root 'profiles.ini'
  if (-not (Test-Path $ini)) { return $null }
  $path = $null; $inInstall = $false; $rel = '1'; $cur = @{}; $profiles = @()
  foreach ($l in (Get-Content $ini)) {
    if ($l -match '^\[Install') { $inInstall = $true; continue }
    if ($l -match '^\[Profile') { $inInstall = $false; if ($cur.Count) { $profiles += ,$cur }; $cur = @{}; continue }
    if ($l -match '^\[') { $inInstall = $false; continue }
    if ($inInstall -and $l -match '^Default=(.+)$' -and -not $path) { $path = $Matches[1] }
    elseif ($l -match '^(\w+)=(.*)$') { $cur[$Matches[1]] = $Matches[2] }
  }
  if ($cur.Count) { $profiles += ,$cur }
  if ($path) { $full = if ($path -match '^[A-Za-z]:') { $path } else { Join-Path $root ($path -replace '/','\') }; if (Test-Path $full) { return $full } }
  foreach ($p in $profiles) { if ($p['Default'] -eq '1' -and $p['Path']) { $full = if ($p['IsRelative'] -eq '0') { $p['Path'] } else { Join-Path $root ($p['Path'] -replace '/','\') }; if (Test-Path $full) { return $full } } }
  return $null
}

# ---------------------------------------------------------------- fenetre
$form = New-Object System.Windows.Forms.Form
$form.Text = (T 'Installateur My UCA - version ' 'My UCA Installer - version ') + $env:UCA_INSTALLER_VERSION
$form.ClientSize = New-Object System.Drawing.Size(640, 470)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'; $form.MaximizeBox = $false
$form.Font = $Font; $form.BackColor = [System.Drawing.Color]::White

$head = New-Object System.Windows.Forms.Panel
$head.Dock = 'Top'; $head.Height = 78; $head.BackColor = $Blue
$title = New-Object System.Windows.Forms.Label
$title.Text = T 'My UCA : installation de l''extension' 'My UCA: Extension Installer'; $title.ForeColor = [System.Drawing.Color]::White; $title.Font = $FontH
$title.AutoSize = $true; $title.Location = New-Object System.Drawing.Point(22, 14)
$sub = New-Object System.Windows.Forms.Label
$sub.Text = T 'Emploi du temps, notes et absences UCA. Gratuit, non officiel.' 'UCA schedule, grades and absences. Free, unofficial.'; $sub.ForeColor = [System.Drawing.Color]::FromArgb(220,238,252)
$sub.AutoSize = $true; $sub.Location = New-Object System.Drawing.Point(24, 48)
$lblAdmin = New-Object System.Windows.Forms.Label
$lblAdmin.Text = $(if ($script:isAdmin) { T '  Mode administrateur  ' '  Administrator mode  ' } else { T '  Droits standard  ' '  Standard rights  ' })
$lblAdmin.AutoSize = $true; $lblAdmin.Location = New-Object System.Drawing.Point(466, 52); $lblAdmin.Font = New-Object System.Drawing.Font('Segoe UI Semibold', 9)
if ($script:isAdmin) { $lblAdmin.BackColor = [System.Drawing.Color]::FromArgb(255,236,179); $lblAdmin.ForeColor = [System.Drawing.Color]::FromArgb(110,70,0) } else { $lblAdmin.BackColor = [System.Drawing.Color]::FromArgb(0,88,140); $lblAdmin.ForeColor = [System.Drawing.Color]::FromArgb(220,238,252) }
$head.Controls.AddRange(@($title, $sub, $lblAdmin))
$form.Controls.Add($head)

function New-Page { $p = New-Object System.Windows.Forms.Panel; $p.Location = New-Object System.Drawing.Point(0, 78); $p.Size = New-Object System.Drawing.Size(640, 330); $p.Visible = $false; $form.Controls.Add($p); return $p }
function New-Label($parent, $text, $x, $y, $w = 590, $h = 24, $bold = $false) {
  $l = New-Object System.Windows.Forms.Label; $l.Text = $text; $l.Location = New-Object System.Drawing.Point($x, $y); $l.Size = New-Object System.Drawing.Size($w, $h)
  if ($bold) { $l.Font = New-Object System.Drawing.Font('Segoe UI Semibold', 10) }
  $parent.Controls.Add($l); return $l
}
function New-DirRow($parent, $y, $labelText, $default) {
  New-Label $parent $labelText 24 $y 590 22 $true | Out-Null
  $t = New-Object System.Windows.Forms.TextBox; $t.Text = $default; $t.Location = New-Object System.Drawing.Point(24, ($y + 26)); $t.Size = New-Object System.Drawing.Size(480, 26)
  $b = New-Object System.Windows.Forms.Button; $b.Text = T 'Parcourir...' 'Browse...'; $b.Location = New-Object System.Drawing.Point(512, ($y + 24)); $b.Size = New-Object System.Drawing.Size(100, 30)
  $b.Add_Click({ $fb = New-Object System.Windows.Forms.FolderBrowserDialog; $fb.SelectedPath = $t.Text; if ($fb.ShowDialog() -eq 'OK') { $t.Text = $fb.SelectedPath } }.GetNewClosure())
  $parent.Controls.AddRange(@($t, $b)); return $t
}

# Page 1 : dossiers
$p1 = New-Page
$lblWelcome = New-Label $p1 $(if ($script:isAdmin) { T 'Mode administrateur : installation automatique, sans restriction de dossier.' 'Administrator mode: automatic install, no folder restriction.' } else { T 'Bienvenue ! Cet assistant installe l''extension sans droits administrateur.' 'Welcome! This wizard installs the extension without administrator rights.' }) 24 14 590 24
$tbInstall = New-DirRow $p1 52  (T '1. Ou installer l''extension (un sous-dossier extension_uca_<navigateur> y sera cree, il doit rester en place) :' '1. Where to install the extension (keep this folder in place):') $([Environment]::GetFolderPath('Desktop'))
$tbDl      = New-DirRow $p1 126 (T '2. Ou telecharger les fichiers (ZIP) :' '2. Where to download ZIP files:') (Join-Path $env:USERPROFILE 'Downloads')
New-Label $p1 (T '3. La derniere version est recuperee automatiquement sur le site.' '3. Latest version is fetched automatically from the site.') 24 206 | Out-Null
$lblVer = New-Label $p1 (T 'Version disponible : verification...' 'Available version: checking...') 24 232
$lblVer.ForeColor = $Blue
$lblAuto = New-Label $p1 '' 24 262 590 44
$lblAuto.ForeColor = [System.Drawing.Color]::FromArgb(110,70,0)
$btnNow = New-Object System.Windows.Forms.Button
$btnNow.Text = T 'Installer maintenant' 'Install now'; $btnNow.Location = New-Object System.Drawing.Point(24, 296); $btnNow.Size = New-Object System.Drawing.Size(200, 30); $btnNow.Visible = $script:isAdmin
$p1.Controls.Add($btnNow)
$btnAdmin = New-Object System.Windows.Forms.Button
$btnAdmin.Text = T 'Relancer en administrateur' 'Restart as administrator'; $btnAdmin.Location = New-Object System.Drawing.Point(24, 270); $btnAdmin.Size = New-Object System.Drawing.Size(240, 32); $btnAdmin.Visible = (-not $script:isAdmin)
$p1.Controls.Add($btnAdmin)
$lblAdminHint = New-Label $p1 (T 'Optionnel : en administrateur, tout s''installe tout seul (navigateurs fermes automatiquement).' 'Optional: as administrator, everything installs automatically (browsers closed automatically).') 24 304 590 22
$lblAdminHint.ForeColor = [System.Drawing.Color]::FromArgb(90,98,110); $lblAdminHint.Visible = (-not $script:isAdmin)

# Page 2 : navigateurs
$p2 = New-Page
New-Label $p2 (T 'Choisis les navigateurs (un seul, deux, ou tous) :' 'Choose browsers (one, two, or all):') 24 14 400 24 $true | Out-Null
$clb = New-Object System.Windows.Forms.CheckedListBox
$clb.Location = New-Object System.Drawing.Point(24, 46); $clb.Size = New-Object System.Drawing.Size(588, 130); $clb.CheckOnClick = $true; $clb.BorderStyle = 'FixedSingle'
$p2.Controls.Add($clb)
$note = New-Object System.Windows.Forms.Label
$note.Location = New-Object System.Drawing.Point(24, 186); $note.Size = New-Object System.Drawing.Size(588, 130)
$note.Text = $(if ($script:isAdmin) { T "Mode administrateur : les navigateurs choisis seront fermes automatiquement (d'abord proprement, puis de force) et Firefox Developer Edition / Nightly / ESR est installe pour tous les profils.`r`nChrome recent (v137+) refuse le chargement automatique, meme en administrateur : il sera ouvert sur la page des extensions et le dossier sera copie, il te restera 2 clics (mode developpeur, Charger l'extension non empaquetee)." "Administrator mode: selected browsers will be closed automatically and Firefox Developer/Nightly/ESR installed for all profiles.`r`nModern Chrome (v137+) blocks automatic loading: it opens chrome://extensions and you just click Load unpacked." } else { T "Ferme tes navigateurs choisis : l'assistant te le demandera a l'etape suivante (sans droits administrateur, il ne peut pas les fermer a ta place sans ton accord).`r`nChrome recent (v137+) refuse le chargement automatique : il sera ouvert sur la page des extensions et le dossier sera copie, il te restera 2 clics (mode developpeur, Charger l'extension non empaquetee)." "Close selected browsers when prompted at the next step.`r`nModern Chrome (v137+) requires 2 manual clicks (Developer mode, Load unpacked) on chrome://extensions." })
$p2.Controls.Add($note)

# Page 3 : progression
$p3 = New-Page
$lblStep = New-Label $p3 (T 'Preparation...' 'Preparing...') 24 14 590 24 $true
$bar = New-Object System.Windows.Forms.ProgressBar
$bar.Location = New-Object System.Drawing.Point(24, 46); $bar.Size = New-Object System.Drawing.Size(588, 26); $bar.Minimum = 0; $bar.Maximum = 100; $bar.Style = 'Continuous'
$p3.Controls.Add($bar)
$log = New-Object System.Windows.Forms.TextBox
$log.Location = New-Object System.Drawing.Point(24, 86); $log.Size = New-Object System.Drawing.Size(588, 230); $log.Multiline = $true; $log.ReadOnly = $true; $log.ScrollBars = 'Vertical'; $log.BackColor = [System.Drawing.Color]::FromArgb(244,249,254)
$p3.Controls.Add($log)
$lblPath = New-Label $p3 (T 'Dossier de l''extension (a garder tel quel) :' 'Extension folder (keep as-is):') 24 204 590 22 $true
$cbPath = New-Object System.Windows.Forms.ComboBox
$cbPath.DropDownStyle = 'DropDownList'; $cbPath.Location = New-Object System.Drawing.Point(24, 230); $cbPath.Size = New-Object System.Drawing.Size(330, 26)
$btnCopy = New-Object System.Windows.Forms.Button
$btnCopy.Text = T 'Copier le chemin' 'Copy path'; $btnCopy.Location = New-Object System.Drawing.Point(360, 228); $btnCopy.Size = New-Object System.Drawing.Size(124, 30)
$btnOpen = New-Object System.Windows.Forms.Button
$btnOpen.Text = T 'Ouvrir le dossier' 'Open folder'; $btnOpen.Location = New-Object System.Drawing.Point(490, 228); $btnOpen.Size = New-Object System.Drawing.Size(124, 30)
$lblHidden = New-Label $p3 (T 'Tu ne vois pas ce dossier ? Il peut etre dans un dossier cache (AppData). Dans l''Explorateur de fichiers : Affichage > Afficher > Elements masques (Windows 10 : onglet Affichage > case Elements masques).' 'Folder hidden? In File Explorer, enable View > Show > Hidden items.') 24 264 590 56
$lblHidden.ForeColor = [System.Drawing.Color]::FromArgb(90,98,110)
foreach ($c in @($lblPath, $cbPath, $btnCopy, $btnOpen, $lblHidden)) { $c.Visible = $false }
$p3.Controls.AddRange(@($cbPath, $btnCopy, $btnOpen))

$btnNext = New-Object System.Windows.Forms.Button
$btnNext.Text = T 'Suivant' 'Next'; $btnNext.Location = New-Object System.Drawing.Point(502, 420); $btnNext.Size = New-Object System.Drawing.Size(116, 36)
$btnNext.BackColor = $Blue; $btnNext.ForeColor = [System.Drawing.Color]::White; $btnNext.FlatStyle = 'Flat'; $btnNext.FlatAppearance.BorderSize = 0
$btnBack = New-Object System.Windows.Forms.Button
$btnBack.Text = T 'Retour' 'Back'; $btnBack.Location = New-Object System.Drawing.Point(380, 420); $btnBack.Size = New-Object System.Drawing.Size(110, 36); $btnBack.Visible = $false
$btnCancel = New-Object System.Windows.Forms.Button
$btnCancel.Text = T 'Quitter' 'Quit'; $btnCancel.Location = New-Object System.Drawing.Point(24, 420); $btnCancel.Size = New-Object System.Drawing.Size(100, 36)
$btnCancel.Add_Click({ $form.Close() })
$form.Controls.AddRange(@($btnNext, $btnBack, $btnCancel))

function Say($t) { $log.AppendText($t + "`r`n"); [System.Windows.Forms.Application]::DoEvents() }
$btnCopy.Add_Click({ if ($cbPath.SelectedItem) { try { Set-Clipboard -Value ([string]$cbPath.SelectedItem); $btnCopy.Text = 'Copie !' } catch { $btnCopy.Text = 'Echec' } } })
$btnOpen.Add_Click({ if ($cbPath.SelectedItem) { Launch 'explorer.exe' ('"' + [string]$cbPath.SelectedItem + '"') } })
function Prog($v, $txt) { $bar.Value = [Math]::Max(0, [Math]::Min(100, [int]$v)); if ($txt) { $lblStep.Text = $txt }; [System.Windows.Forms.Application]::DoEvents() }

$script:browsers = @(Find-Browsers)
$script:latest = $null
foreach ($b in $script:browsers) { [void]$clb.Items.Add(("{0}   (v{1})" -f $b.name, $b.version), $true) }
if ($script:browsers.Count -eq 0) { [void]$clb.Items.Add('Aucun navigateur detecte (Chrome, Edge, Brave, Vivaldi, Firefox)', $false) }

# ---------------------------------------------------------------- telechargement / installation
function Format-ByteSize([long]$b) {
  if ($b -ge 1MB) { return ([Math]::Round($b / 1MB, 2).ToString([Globalization.CultureInfo]::InvariantCulture) + (T ' Mo (' ' MB (') + $b + (T ' octets)' ' bytes)')) }
  if ($b -ge 1KB) { return ([Math]::Round($b / 1KB, 1).ToString([Globalization.CultureInfo]::InvariantCulture) + (T ' Ko (' ' KB (') + $b + (T ' octets)' ' bytes)')) }
  return ([string]$b + (T ' octets' ' bytes'))
}
function Assert-FreeSpace([string[]]$paths, [long]$pkgBytes) {
  $baseNeed = if ($pkgBytes -gt 0) { $pkgBytes } else { 4MB }
  $needBytes = [long][Math]::Max(4MB, $baseNeed * 4 + 2MB)
  foreach ($p in $paths) {
    if (-not $p) { continue }
    try {
      $full = [IO.Path]::GetFullPath($p)
      $root = [IO.Path]::GetPathRoot($full)
      if ($root -and $root -match '^[A-Za-z]:\\') {
        $free = [long](New-Object IO.DriveInfo($root.Substring(0, 1))).AvailableFreeSpace
        if ($env:MYUCA_FAKE_FREE_BYTES) { $free = [long]$env:MYUCA_FAKE_FREE_BYTES }
        if ($free -lt $needBytes) {
          $reqMb = [Math]::Round($needBytes / 1MB, 1)
          $availMb = [Math]::Round($free / 1MB, 1)
          throw (T "Espace disque insuffisant sur $root : $reqMb Mo requis, $availMb Mo disponibles." "Not enough free disk space on $root`: $reqMb MB required, $availMb MB available.")
        }
      }
    } catch {
      if ($_.Exception.Message -match 'Espace disque insuffisant|Not enough free disk space') { throw }
    }
  }
}
function Get-File($url, $dest, $from, $to, $instHint) {
  # Flux lu par morceaux avec HEAD (taille), controle d'espace libre et reprise HTTP Range sur .part.
  $part = $dest + '.part'
  $meta = $part + '.meta'
  [long]$len = -1; [string]$tag = ''
  try {
    $hreq = [System.Net.HttpWebRequest]::Create($url); $hreq.Method = 'HEAD'; $hreq.Timeout = 15000; $hreq.UserAgent = 'MyUCA-installer'
    $hresp = $hreq.GetResponse()
    if ($hresp.ContentLength -gt 0) { $len = [long]$hresp.ContentLength }
    $tag = ([string]$hresp.Headers['ETag']) + '|' + ([string]$hresp.Headers['Last-Modified']) + '|' + $len
    $hresp.Close()
  } catch {}
  if ($len -gt 0) { Say (T ('Taille du paquet : ' + (Format-ByteSize $len)) ('Package size: ' + (Format-ByteSize $len))) }
  Assert-FreeSpace @((Split-Path $dest -Parent), $env:TEMP, $instHint) ([Math]::Max(0, $len))
  [long]$existing = 0
  if (Test-Path -LiteralPath $part -PathType Leaf) {
    $savedTag = if (Test-Path -LiteralPath $meta) { (Get-Content -LiteralPath $meta -Raw).Trim() } else { '' }
    if ($tag -and $savedTag -and $savedTag -ne $tag) { Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue }
    else { $existing = (Get-Item -LiteralPath $part).Length }
  }
  if ($len -gt 0 -and $existing -eq $len) { Copy-Item -LiteralPath $part -Destination $dest -Force; Prog $to $null; return }
  if ($len -gt 0 -and $existing -gt $len) { Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue; $existing = 0 }
  if ($tag) { Set-Content -LiteralPath $meta -Value $tag -Encoding ASCII }
  $req = [System.Net.HttpWebRequest]::Create($url); $req.Timeout = 30000; $req.UserAgent = 'MyUCA-installer'
  if ($existing -gt 0) {
    Say (T ('Reprise du telechargement (' + (Format-ByteSize $existing) + ')...') ('Resuming download (' + (Format-ByteSize $existing) + ')...'))
    $req.AddRange($existing)
  }
  $resp = $null
  try {
    $resp = $req.GetResponse()
  } catch [System.Net.WebException] {
    $wr = $_.Exception.Response
    if ($wr -and ([int]$wr.StatusCode -eq 416) -and $existing -gt 0) {
      $wr.Close(); Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue; $existing = 0
      $req = [System.Net.HttpWebRequest]::Create($url); $req.Timeout = 30000; $req.UserAgent = 'MyUCA-installer'
      $resp = $req.GetResponse()
    } else { throw }
  }
  if ($len -le 0 -and $resp.ContentLength -gt 0) { $len = [long]$resp.ContentLength + $existing }
  $append = ([int]$resp.StatusCode -eq 206)
  $in = $resp.GetResponseStream()
  $out = New-Object IO.FileStream($part, $(if ($append) { [IO.FileMode]::Append } else { [IO.FileMode]::Create }), [IO.FileAccess]::Write)
  [long]$got = if ($append) { $existing } else { 0 }
  try {
    $buf = New-Object byte[] 65536
    while (($n = $in.Read($buf, 0, $buf.Length)) -gt 0) {
      $out.Write($buf, 0, $n); $got += $n
      if ($len -gt 0) { Prog ($from + ($to - $from) * $got / $len) $null } else { [System.Windows.Forms.Application]::DoEvents() }
    }
  } finally { $out.Flush(); $out.Close(); $in.Close(); $resp.Close() }
  if ($len -gt 0 -and $got -lt $len) {
    throw (T ("Telechargement interrompu ($got / $len octets) : relance pour reprendre.") ("Download interrupted ($got / $len bytes): run again to resume."))
  }
  Copy-Item -LiteralPath $part -Destination $dest -Force
  Prog $to $null
}
function Test-PackageSignature([string]$zip, [string]$sigUrl) {
  # Le ZIP n'est ouvert que s'il porte la signature du projet (UCA-EXT-PKG-V1:<sha256>), comme dans l'extension.
  try {
    $sf = [IO.Path]::GetTempFileName()
    try { Invoke-WebRequest -Uri $sigUrl -OutFile $sf -UseBasicParsing -TimeoutSec 30; $sig = [IO.File]::ReadAllText($sf) } finally { Remove-Item -LiteralPath $sf -Force -ErrorAction SilentlyContinue }
    $sha = [Security.Cryptography.SHA256]::Create()
    $hex = -join ($sha.ComputeHash([IO.File]::ReadAllBytes($zip)) | ForEach-Object { $_.ToString('x2') })
    $rsa = New-Object System.Security.Cryptography.RSACryptoServiceProvider
    $rsa.FromXmlString('<RSAKeyValue><Modulus>onKu45jPQjfHM+Cd9QAjIvEnRkG3SJP1W88Ok0OLyWR7K7DlwVxBPxz1WhEeKrNWyVVf5blUe4+4iiU9gLVDo55T+k8oVp3x14sblS09oN7QE/dTKeGS3GfKF0oTYZAcAwlj6BQadjfyAhf98rimDdt8EdyCGzEO5+yyxVsCwIkBlzvbCPAZvzQWioIzY4hhuYGaYGNpqTnGWnb2BjGOWCsgEGJLFqWknSvkdHEmh+jZQBzGYGmXhetAeJHe4yAw5SaTsi92P9FwFJ46C1+ICnVI/7QnpBYp6pDJ93biCpOoiyICRTcnhTDKtV2gc3REw1paQAauM03nyHGo8b33UQ==</Modulus><Exponent>AQAB</Exponent></RSAKeyValue>')
    $ok = $rsa.VerifyData([Text.Encoding]::ASCII.GetBytes('UCA-EXT-PKG-V1:' + $hex), [Security.Cryptography.CryptoConfig]::MapNameToOID('SHA256'), [Convert]::FromBase64String($sig.Trim()))
    if ($ok) { $script:verifiedHash = $hex }   # empreinte des octets verifies : controlee de nouveau sur chaque copie (Copy-Verified)
    return $ok
  } catch { return $false }
}
function Copy-Verified([string]$src, [string]$dst, [string]$hash) {
  # Le ZIP reste dans un dossier que l'utilisateur peut modifier : c'est la copie posee qui est controlee, avant d'etre mise en place.
  $new = $dst + '.new'
  Copy-Item -LiteralPath $src -Destination $new -Force
  if (-not $hash -or (Get-FileHash -LiteralPath $new -Algorithm SHA256).Hash -ne $hash) {
    Remove-Item -LiteralPath $new -Force -ErrorAction SilentlyContinue
    throw (T "Paquet modifie apres la verification de sa signature : rien n'a ete installe." "Package changed after signature check: nothing installed.")
  }
  Move-Item -LiteralPath $new -Destination $dst -Force
}
function Confirm-Unsigned([string]$question) {
  # Couper la verification de signature de Firefox demande un accord explicite (Non par defaut).
  if ($env:MYUCA_AUTO -eq '1') { return ($env:MYUCA_ACCEPT_UNSIGNED -eq '1') }
  return ([System.Windows.Forms.MessageBox]::Show($question, 'My UCA', 'YesNo', 'Warning', 'Button2') -eq 'Yes')
}
function Expand-Pkg($zip, $dest, $kind) {
  $tmp = Join-Path $env:TEMP ('myuca-' + [guid]::NewGuid().ToString('N'))
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  $m = Join-Path $tmp 'manifest.json'
  if (-not (Test-Path $m)) { throw 'ZIP invalide : pas de manifest.json' }
  $mf = Get-Content $m -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($mf.name -notmatch 'UCA') { throw 'ZIP inattendu (nom sans UCA)' }
  # La signature ne dit pas pour quel navigateur est le paquet : on le lit dans son manifeste.
  if (($kind -eq 'firefox' -and -not $mf.browser_specific_settings.gecko) -or ($kind -eq 'chrome' -and ($mf.browser_specific_settings -or -not $mf.background.service_worker))) { throw ('ZIP inattendu (pas le paquet ' + $kind + ')') }
  # Pas de retour en arriere : un ancien paquet, meme signe, ne remplace pas une version plus recente.
  $cur = Join-Path $dest 'manifest.json'
  if (Test-Path -LiteralPath $cur) {
    $have = $null
    try { $have = [version](Get-Content -LiteralPath $cur -Raw -Encoding UTF8 | ConvertFrom-Json).version } catch {}
    if ($have -and [version]$mf.version -lt $have) {
      Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
      throw (T "Version plus ancienne que celle installee ($($mf.version) < $have) : refusee." "Older than the installed version ($($mf.version) < $have): refused.")
    }
  }
  New-Item -ItemType Directory -Path $dest -Force | Out-Null
  # Dossier deja installe : copie de cote pour la remettre si l'installation s'arrete en route. manifest.json passe en dernier.
  $old = $null
  if (Test-Path -LiteralPath (Join-Path $dest 'manifest.json')) { $old = $tmp + '-avant'; Copy-Item -LiteralPath $dest -Destination $old -Recurse -Force }
  try {
    Get-ChildItem -LiteralPath $tmp -Force | Where-Object { $_.Name -ne 'manifest.json' } | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $dest -Recurse -Force }
    $base = (Get-Item -LiteralPath $tmp).FullName.TrimEnd('\')
    foreach ($f in (Get-ChildItem -LiteralPath $base -Recurse -File -Force)) {
      $rel = $f.FullName.Substring($base.Length + 1)
      if ($rel -eq 'manifest.json') { continue }
      $copy = Join-Path $dest $rel
      if (-not (Test-Path -LiteralPath $copy -PathType Leaf) -or (Get-FileHash -LiteralPath $copy).Hash -ne (Get-FileHash -LiteralPath $f.FullName).Hash) { throw ('Fichier mal copie : ' + $rel) }
    }
    Copy-Item -LiteralPath $m -Destination (Join-Path $dest 'manifest.json') -Force
  } catch {
    if ($old) { Copy-Item -Path (Join-Path $old '*') -Destination $dest -Recurse -Force -ErrorAction SilentlyContinue }
    throw
  } finally { if ($old) { Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue } }
  # Chrome refuse un dossier d'extension qui contient desktop.ini (ajoute par Windows) : on les retire
  Get-ChildItem -Path $dest -Recurse -Force -Include 'desktop.ini','Thumbs.db','.DS_Store' -ErrorAction SilentlyContinue | ForEach-Object { try { $_.Attributes = 'Normal'; Remove-Item $_.FullName -Force } catch {} }
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
function Stop-Browsers($sel) {
  if ($env:MYUCA_AUTO -eq '1') { return }
  $names = $sel | ForEach-Object { $_.proc } | Select-Object -Unique
  $running = { Get-Process -Name $names -ErrorAction SilentlyContinue }
  if (-not (& $running)) { return }
  if ($script:isAdmin) {
    # Administrateur : aucune demande, fermeture propre puis forcee (y compris les sessions des autres utilisateurs)
    Say 'Mode administrateur : fermeture automatique des navigateurs choisis...'
    foreach ($pr in @(& $running)) { try { [void]$pr.CloseMainWindow() } catch {} }
    for ($i = 0; $i -lt 10 -and (& $running); $i++) { Start-Sleep -Milliseconds 500; [System.Windows.Forms.Application]::DoEvents() }
    if ($env:MYUCA_NOKILL -eq '1') { Say 'Navigateurs laisses ouverts (mode test).'; return }
    if (& $running) { Say 'Fermeture forcee des navigateurs restants...'; & $running | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2 }
    return
  }
  $list = ($sel | Where-Object { Get-Process -Name $_.proc -ErrorAction SilentlyContinue } | ForEach-Object { $_.name }) -join ', '
  [void]$MB.Show("Ferme correctement : $list`r`n(enregistre ton travail, puis ferme toutes les fenetres).`r`nClique sur OK une fois fait : s'il en reste d'ouverts, ils seront fermes de force.", 'My UCA', 'OK', 'Information')
  for ($i = 0; $i -lt 20 -and (& $running); $i++) { Start-Sleep -Milliseconds 500; [System.Windows.Forms.Application]::DoEvents() }
  if ($env:MYUCA_NOKILL -eq '1') { Say 'Navigateurs laisses ouverts (mode test).'; return }
  if (& $running) { Say 'Fermeture forcee des navigateurs restants...'; & $running | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2 }
}
function New-Shortcut($name, $exe, $lnkArgs) {
  try {
    $desk = [Environment]::GetFolderPath('Desktop'); $lnk = Join-Path $desk ($name + '.lnk')
    $sh = New-Object -ComObject WScript.Shell; $s = $sh.CreateShortcut($lnk); $s.TargetPath = $exe; $s.Arguments = $lnkArgs; $s.IconLocation = "$exe,0"; $s.Save(); return $lnk
  } catch { return $null }
}

function Run-Install {
  $btnNext.Enabled = $false; $btnBack.Enabled = $false; $btnCancel.Enabled = $false
  try {
    $instDir = $tbInstall.Text.Trim(); $dlDir = $tbDl.Text.Trim()
    $sel = @(); for ($i = 0; $i -lt $clb.Items.Count; $i++) { if ($clb.GetItemChecked($i) -and $script:browsers.Count -gt $i) { $sel += $script:browsers[$i] } }
    if ($sel.Count -eq 0) { throw 'Aucun navigateur choisi.' }
    foreach ($d in $instDir, $dlDir) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
    $stamp = [DateTime]::UtcNow.Ticks
    $needChromium = @($sel | Where-Object { $_.kind -eq 'chromium' }).Count -gt 0
    $needFirefox  = @($sel | Where-Object { $_.kind -eq 'firefox' }).Count -gt 0
    Prog 3 (T 'Recherche de la derniere version...' 'Checking latest version...')
    Say ((T 'Derniere version : ' 'Latest version: ') + $script:latest)
    $zc = Join-Path $dlDir 'uca-extension-chrome.zip'; $zf = Join-Path $dlDir 'uca-extension-firefox.zip'
    $dirC = Join-Path $instDir 'extension_uca_chrome'; $dirF = Join-Path $instDir 'extension_uca_firefox'
    # un dossier par navigateur : extension_uca_chrome, extension_uca_edge, extension_uca_brave, extension_uca_vivaldi, extension_uca_firefox
    $dirOf = { param($b) if ($b.id -eq 'chrome') { $dirC } elseif ($b.id -eq 'firefox') { $dirF } else { Join-Path $instDir ('extension_uca_' + $b.id) } }
    if ($needChromium) { Prog 8 (T 'Telechargement (Chrome, Edge, Brave...)' 'Downloading (Chrome, Edge, Brave...)'); Say (T 'Telechargement du paquet Chrome / Edge / Brave...' 'Downloading Chrome / Edge / Brave package...'); Get-File "$Base/extension/uca-extension-chrome.zip" $zc 8 40 $instDir; if (-not (Test-PackageSignature $zc "$Base/extension/uca-extension-chrome.zip.sig?t=$stamp")) { Remove-Item -LiteralPath ($zc + '.part'), ($zc + '.part.meta') -Force -ErrorAction SilentlyContinue; throw (T "Paquet refuse : il n'a pas la signature du projet." "Package refused: missing valid project signature.") }; Remove-Item -LiteralPath ($zc + '.part'), ($zc + '.part.meta') -Force -ErrorAction SilentlyContinue; Prog 42 (T 'Installation des fichiers' 'Installing files'); foreach ($cb in @($sel | Where-Object { $_.kind -eq 'chromium' })) { $dd = & $dirOf $cb; Expand-Pkg $zc $dd 'chrome'; Say ($cb.name + (T ' : fichiers installes dans ' ': files installed in ') + $dd) } }
    if ($needFirefox)  { Prog 44 (T 'Telechargement (Firefox)' 'Downloading (Firefox)'); Say (T 'Telechargement du paquet Firefox...' 'Downloading Firefox package...'); Get-File "$Base/extension/uca-extension-firefox.zip" $zf 44 70 $instDir; if (-not (Test-PackageSignature $zf "$Base/extension/uca-extension-firefox.zip.sig?t=$stamp")) { Remove-Item -LiteralPath ($zf + '.part'), ($zf + '.part.meta') -Force -ErrorAction SilentlyContinue; throw (T "Paquet refuse : il n'a pas la signature du projet." "Package refused: missing valid project signature.") }; Remove-Item -LiteralPath ($zf + '.part'), ($zf + '.part.meta') -Force -ErrorAction SilentlyContinue; $hashF = $script:verifiedHash; Prog 72 (T 'Installation des fichiers' 'Installing files'); Expand-Pkg $zf $dirF 'firefox'; Say ((T 'Fichiers installes dans ' 'Files installed in ') + $dirF) }
    # dossier memorise pour maj-extension.bat
    if ($needChromium) { $cfg = $(if ($env:MYUCA_CFGDIR) { $env:MYUCA_CFGDIR } else { Join-Path $env:LOCALAPPDATA 'MyUCA' }); New-Item -ItemType Directory -Path $cfg -Force | Out-Null; Set-Content -Path (Join-Path $cfg 'dossier-extension.txt') -Value (& $dirOf (@($sel | Where-Object { $_.kind -eq 'chromium' })[0])) -Encoding ASCII }

    Prog 74 'Fermeture des navigateurs'
    if ($env:MYUCA_PAUSE_PAGE3) { Start-Sleep -Milliseconds ([int]$env:MYUCA_PAUSE_PAGE3) }
    Stop-Browsers $sel

    $thanks = "$Base/merci.html?v=$($script:latest)&open=1"
    $manual = @()
    $step = 0
    foreach ($b in $sel) {
      $step++; Prog (76 + 20 * $step / $sel.Count) ('Ouverture de ' + $b.name)
      if ($b.kind -eq 'chromium') {
        $major = 0; try { $major = [int]($b.version.Split('.')[0]) } catch {}
        if ($b.id -eq 'chrome' -and $major -ge 137) {
          Say ($b.name + ' : chargement automatique bloque par Chrome, mode guide.')
          Launch $b.path @('chrome://extensions', $thanks)
          $manual += $b
        } else {
          $dirB = & $dirOf $b
          $argLoad = "--disable-features=DisableLoadExtensionCommandLineSwitch --load-extension=`"$dirB`""
          Launch $b.path ($argLoad + " `"$thanks`"")
          $lnk = $(if ($env:MYUCA_NOLAUNCH -eq '1') { $null } else { New-Shortcut ($b.name + ' (My UCA)') $b.path $argLoad })
          Say ($b.name + ' : extension chargee. ' + $(if ($lnk) { 'Raccourci cree sur le Bureau pour la retrouver a chaque lancement.' } else { '' }))
          $manual += $b
        }
      } else {
        $edition = Get-FirefoxEdition $b.path
        $prof = Get-FirefoxProfile
        $okProfile = $false; $okAll = $false
        if ($edition -ne 'release') {
          if ($prof) { $okProfile = Confirm-Unsigned (T "Firefox : pour installer l'extension de facon permanente dans TON profil, il faut couper la verification de signature des extensions (xpinstall.signatures.required). N'importe quel programme pourra ensuite y installer une extension non signee. Continuer ?`r`n(Non : chargement temporaire, sans rien changer.)" "Firefox: a permanent install in YOUR profile requires turning off extension signature checks. Any program could then add an unsigned extension. Continue?`r`n(No: temporary loading, nothing changed.)") }
          if ($script:isAdmin) { $okAll = Confirm-Unsigned (T "Administrateur : installer aussi pour TOUS les utilisateurs de cet ordinateur ? La verification de signature des extensions sera coupee pour tout le monde.`r`n(Conseille : Non.)" "Administrator: also install for ALL users of this computer? Extension signature checks will be turned off for everyone.`r`n(Recommended: No.)") }
        }
        if ($okProfile -or $okAll) {
          if ($okProfile) {
          $uj = Join-Path $prof 'user.js'
          if (Test-Path $uj) { Copy-Item $uj ($uj + '.uca-sauvegarde-' + (Get-Date -Format 'yyyyMMdd-HHmmss')) }
          $cur = if (Test-Path $uj) { Get-Content $uj -Raw } else { '' }
          if ($cur -notmatch 'xpinstall\.signatures\.required') { Add-Content $uj 'user_pref("xpinstall.signatures.required", false);' }
          if ($cur -notmatch 'extensions\.autoDisableScopes') { Add-Content $uj 'user_pref("extensions.autoDisableScopes", 0);' }
          $ed = Join-Path $prof 'extensions'; New-Item -ItemType Directory -Path $ed -Force | Out-Null
          Copy-Verified $zf (Join-Path $ed 'uca-connecteur@site-emploi-du-temps.local.xpi') $hashF
          Say 'Firefox : extension installee dans ton profil (permanente).'
          }
          if ($okAll) {
            try {
              $ffDir = $(if ($env:MYUCA_FFDIR) { $env:MYUCA_FFDIR } else { Split-Path $b.path })
              $dx = Join-Path $ffDir 'distribution\extensions'; New-Item -ItemType Directory -Path $dx -Force | Out-Null
              Copy-Verified $zf (Join-Path $dx 'uca-connecteur@site-emploi-du-temps.local.xpi') $hashF
              $dp = Join-Path $ffDir 'defaults\pref'; New-Item -ItemType Directory -Path $dp -Force | Out-Null
              Set-Content -Path (Join-Path $dp 'uca-prefs.js') -Value @('pref("xpinstall.signatures.required", false);', 'pref("extensions.autoDisableScopes", 0);') -Encoding ASCII
              Say ('Firefox : extension installee pour TOUS les profils (' + $dx + ').')
            } catch { Say ('Firefox : installation pour tous les profils impossible (' + $_.Exception.Message + ').') }
          }
          Launch $b.path $thanks
        } else {
          Say 'Firefox : pas d''installation permanente (extension non signee), chargement temporaire guide.'
          Launch $b.path @('about:debugging#/runtime/this-firefox', $thanks)
          $manual += $b
        }
      }
    }
    Prog 100 (T 'Termine !' 'Done!')
    Say ''
    $paths = @(); foreach ($cb in @($sel | Where-Object { $_.kind -eq 'chromium' })) { $paths += (& $dirOf $cb) }; if ($needFirefox) { $paths += $dirF }
    foreach ($pp in $paths) { Say ((T 'Dossier de l''extension : ' 'Extension folder: ') + $pp) }
    $cbPath.Items.Clear(); foreach ($pp in $paths) { [void]$cbPath.Items.Add($pp) }
    if ($cbPath.Items.Count -gt 0) {
      $cbPath.SelectedIndex = 0; $btnCopy.Text = T 'Copier le chemin' 'Copy path'
      $log.Size = New-Object System.Drawing.Size(588, 108)
      foreach ($c in @($lblPath, $cbPath, $btnCopy, $btnOpen, $lblHidden)) { $c.Visible = $true }
    }
    Say (T 'Installation terminee. La page de connexion de l''extension et la page de remerciement s''ouvrent dans tes navigateurs.' 'Installation complete. The extension setup and welcome pages are opening in your browsers.')
    $guided = @($manual | Where-Object { $_.id -eq 'chrome' -or $_.kind -eq 'firefox' })
    if ($guided.Count -gt 0) {
      try { Set-Clipboard -Value $(if (@($guided | Where-Object { $_.kind -eq 'firefox' }).Count -gt 0 -and -not ($guided | Where-Object { $_.id -eq 'chrome' })) { Join-Path $dirF 'manifest.json' } else { $dirC }) } catch {}
      $msg = (T 'Il reste une etape manuelle (regle du navigateur, pas de contournement possible sans admin) :' 'One manual step remains (browser policy):') + "`r`n`r`n"
      if ($guided | Where-Object { $_.id -eq 'chrome' }) { $msg += (T "Chrome : page chrome://extensions > active Mode developpeur > Charger l'extension non empaquetee > colle le chemin (Ctrl+V, deja copie) : $dirC`r`n`r`n" "Chrome: open chrome://extensions > enable Developer mode > Load unpacked > paste path (Ctrl+V, copied): $dirC`r`n`r`n") }
      if ($guided | Where-Object { $_.kind -eq 'firefox' }) { $msg += (T "Firefox : page about:debugging > Charger un module complementaire temporaire > choisis $dirF\manifest.json (a refaire a chaque demarrage ; Firefox Developer Edition l'installe de facon permanente).`r`n" "Firefox: open about:debugging > Load Temporary Add-on > choose $dirF\manifest.json.`r`n") }
      $msg += "`r`n" + (T "Dossier cache ? Dans l'Explorateur : Affichage > Afficher > Elements masques." "Hidden folder? In File Explorer: View > Show > Hidden items.")
      [void]$MB.Show($msg, (T 'My UCA : derniere etape' 'My UCA: final step'), 'OK', 'Information')
    }
    $btnNext.Text = T 'Fermer' 'Close'; $btnNext.Enabled = $true; $script:done = $true
  } catch {
    Say ((T 'ERREUR : ' 'ERROR: ') + $_.Exception.Message)
    Say (T 'Rien n''a ete casse. Tu peux reessayer.' 'Nothing was broken. You can try again.')
    $lblStep.Text = T 'Echec' 'Failed'; $btnBack.Enabled = $true; $btnNext.Enabled = $false
  }
  $btnCancel.Enabled = $true
}

$script:page = 1; $script:done = $false
function Show-Page($n) {
  $script:page = $n
  $p1.Visible = ($n -eq 1); $p2.Visible = ($n -eq 2); $p3.Visible = ($n -eq 3)
  $btnBack.Visible = ($n -eq 2 -or $n -eq 3)
  $btnNext.Text = $(if ($n -eq 2) { 'Installer' } else { 'Suivant' })
}
function Start-AutoInstall {
  $timer.Stop()
  if ($script:browsers.Count -eq 0) { $lblAuto.Text = 'Aucun navigateur compatible detecte.'; return }
  if (-not $script:latest) { $lblAuto.Text = 'Impossible de joindre le site : verifie ta connexion.'; return }
  for ($i = 0; $i -lt $clb.Items.Count; $i++) { $clb.SetItemChecked($i, $true) }
  Show-Page 3; Run-Install
}
$script:countdown = 10
$timer = New-Object System.Windows.Forms.Timer; $timer.Interval = 1000
$timer.Add_Tick({
  if ($script:page -ne 1 -or $script:done) { $timer.Stop(); return }
  if (-not $script:latest) { return }
  $script:countdown--
  if ($script:countdown -le 0) { Start-AutoInstall } else { $lblAuto.Text = "Mode administrateur : installation automatique dans $($script:countdown) s (tous les navigateurs detectes, fermes automatiquement). Clique sur Suivant pour personnaliser." }
})
$btnNow.Add_Click({ Start-AutoInstall })
$btnAdmin.Add_Click({
  try { Start-Process -FilePath $env:SELFBAT -Verb RunAs; $form.Close() } catch { $lblAuto.Text = 'Relance en administrateur annulee ou impossible.' }
})
foreach ($tb in @($tbInstall, $tbDl)) { $tb.Add_TextChanged({ if ($timer.Enabled) { $timer.Stop(); $lblAuto.Text = 'Installation automatique annulee : personnalise puis clique sur Suivant.' } }) }
$btnBack.Add_Click({ Show-Page ($script:page - 1) })
$btnNext.Add_Click({
  if ($timer.Enabled) { $timer.Stop(); $lblAuto.Text = '' }
  if ($script:done) { $form.Close(); return }
  if ($script:page -eq 1) {
    if (-not $tbInstall.Text.Trim() -or -not $tbDl.Text.Trim()) { [void]$MB.Show('Choisis les deux dossiers.'); return }
    Show-Page 2
  } elseif ($script:page -eq 2) {
    if ($script:browsers.Count -eq 0) { [void]$MB.Show('Aucun navigateur compatible detecte.'); return }
    if ($clb.CheckedItems.Count -eq 0) { [void]$MB.Show('Coche au moins un navigateur.'); return }
    if (-not $script:latest) { [void]$MB.Show('Impossible de joindre le site : verifie ta connexion.'); return }
    Show-Page 3; Run-Install
  }
})

$form.Add_Shown({
  $form.Activate()
  try {
    $m = Invoke-RestMethod -Uri ("$Base/manifest.json?t=" + [DateTime]::UtcNow.Ticks) -TimeoutSec 20
    if ([string]$m.version -notmatch '^\d{1,4}(\.\d{1,5}){1,3}$') { throw 'version invalide' }; $script:latest = [string]$m.version; $lblVer.Text = 'Version disponible : ' + $m.version
  } catch { $lblVer.Text = 'Impossible de joindre le site (connexion ?).'; $lblVer.ForeColor = [System.Drawing.Color]::FromArgb(165,14,14) }
  if ($script:isAdmin -and $env:MYUCA_AUTO -ne '1' -and $script:latest) { $lblAuto.Text = 'Mode administrateur : installation automatique dans 10 s (tous les navigateurs detectes, fermes automatiquement). Clique sur Suivant pour personnaliser.'; $timer.Start() }
})
Show-Page 1
if ($env:MYUCA_SELFTEST -eq '1') { Write-Host 'selftest ok'; exit 0 }
if ($env:MYUCA_AUTO -eq '1') {
  $tbInstall.Text = $env:MYUCA_INSTALL; $tbDl.Text = $env:MYUCA_DL
  $m = Invoke-RestMethod -Uri ("$Base/manifest.json?t=" + [DateTime]::UtcNow.Ticks) -TimeoutSec 20; if ([string]$m.version -notmatch '^\d{1,4}(\.\d{1,5}){1,3}$') { throw 'version invalide' }; $script:latest = [string]$m.version
  $want = @(($env:MYUCA_BROWSERS -split ',') | Where-Object { $_ })
  for ($i = 0; $i -lt $script:browsers.Count; $i++) { $clb.SetItemChecked($i, ($want -contains $script:browsers[$i].id)) }
  Run-Install
  Write-Host $log.Text
  if ($lblStep.Text -eq (T 'Termine !' 'Done!')) { Write-Host 'AUTO OK'; exit 0 } else { Write-Host 'AUTO ECHEC'; exit 1 }
}
[void]$form.ShowDialog()
exit 0
