@echo off
setlocal EnableExtensions
rem  Aucune commande n'est cherchee dans le dossier courant (Telechargements peut contenir un faux powershell, chcp...).
set "NoDefaultCurrentDirectoryInExePath=1"
"%SystemRoot%\System32\chcp.com" 65001 >nul
rem  Version du pilote : a monter a chaque changement de ce script (elle figure dans le nom du fichier telecharge).
set "MYUCA_PILOT_VERSION=3.2"
title Mise a jour de l'extension My UCA - pilote %MYUCA_PILOT_VERSION%
rem ----------------------------------------------------------------------------------------------
rem  Met a jour l'extension "My UCA" (Chrome, Edge, Brave, Vivaldi, Firefox) chargee en mode developpeur.
rem  1. Il retrouve tout seul le dossier de l'extension dans ton navigateur (ou le dossier memorise, ou celui du script).
rem  2. Il te le montre : "Ouvrir le dossier" pour verifier, puis "Valider".
rem  3. Il cherche une version plus recente et, s'il y en a une, met l'extension a jour tout seul.
rem  - Aucun droit administrateur : tout se passe dans ton profil et dans le dossier de l'extension.
rem  - Telecharge le ZIP officiel sur https://kiricoucou.github.io/uca-extension/ (HTTPS), rien d'autre.
rem  - Ne touche pas a tes donnees : elles sont dans le navigateur, pas dans ce dossier.
rem  Commande complete (celle que l'extension propose) :
rem    maj-extension.bat /browser firefox /os windows /version 1.2.3 /yes "C:\chemin\dossier"
rem    /browser : chrome | edge | brave | vivaldi | chromium | firefox (limite la recherche a ce navigateur, puis l'ouvre sur la nouvelle version)
rem  Usage : double-clic  |  maj-extension.bat "C:\chemin\dossier"  |  maj-extension.bat /force (reinstalle meme a jour)
rem ----------------------------------------------------------------------------------------------
set "SELFBAT=%~f0"
set "MYUCA_RAWARGS=%*"
set "MYUCA_SELFDIR=%~dp0"
set "MYUCA_URL=https://kiricoucou.github.io/uca-extension/extension/uca-extension-chrome.zip"
set "MYUCA_URL_FF=https://kiricoucou.github.io/uca-extension/extension/uca-extension-firefox.zip"
set "MYUCA_FORCE=0"
set "MYUCA_ARGDEST="
set "MYUCA_CFG=%LOCALAPPDATA%\MyUCA\dossier-extension.txt"

:args
if "%~1"=="" goto :argsdone
if /i "%~1"=="/desinstaller" (set "MYUCA_UNINSTALL=1" & shift & goto :args)
if /i "%~1"=="/force" (set "MYUCA_FORCE=1" & shift & goto :args)
if /i "%~1"=="/yes" (set "MYUCA_AUTO=1" & set "MYUCA_NOPAUSE=1" & shift & goto :args)
if /i "%~1"=="/browser" (set "MYUCA_BROWSER=%~2" & shift & shift & goto :args)
if /i "%~1"=="/id" (set "MYUCA_ID=%~2" & shift & shift & goto :args)
if /i "%~1"=="/version" (set "MYUCA_VERSION=%~2" & shift & shift & goto :args)
if /i "%~1"=="/os" (shift & shift & goto :args)
if /i "%~1"=="/terminal" (set "MYUCA_TERMINAL=1" & shift & goto :args)
set "MYUCA_ARGDEST=%~1"
shift
goto :args
:argsdone

rem  Mode normal (double-clic ou bouton de l'extension) : tout se passe dans des fenetres, sans terminal.
rem  Les modes automatiques (/yes) gardent la console.
if defined MYUCA_AUTO goto :console
rem  Lance par le bouton de l'extension (ou par une ancienne version du pilote qui le remplace) : la console reste visible,
rem  elle affiche chaque etape et ne se ferme pas, pour que l'utilisateur reconnaisse le pilote de mise a jour.
if defined MYUCA_TERMINAL goto :termhere
if defined MYUCA_UPDATED_TO if not defined MYUCA_SHOTDIR if not defined MYUCA_NOPAUSE goto :relaunch
if defined MYUCA_NOPAUSE if not defined MYUCA_SHOTDIR goto :console
set "MYUCA_GUI=1"
if defined MYUCA_SHOTDIR if not defined MYUCA_HEADLESS goto :guihere
start "" "%SystemRoot%\System32\conhost.exe" --headless "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -STA -Command "$s=[IO.File]::ReadAllText($env:SELFBAT); $i=$s.IndexOf([string][char]10+'#PS-START'); . ([scriptblock]::Create($s.Substring($i)))"
exit /b 0
:guihere
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -STA -Command "$s=[IO.File]::ReadAllText($env:SELFBAT); $i=$s.IndexOf([string][char]10+'#PS-START'); . ([scriptblock]::Create($s.Substring($i)))"
exit /b %ERRORLEVEL%

:relaunch
start "Pilote My UCA" "%ComSpec%" /c ""%~f0" /terminal %MYUCA_RAWARGS%"
exit /b 0

:termhere
set "MYUCA_GUI=1"
echo.
echo ==============================================================
echo   PILOTE DE MISE A JOUR My UCA - version %MYUCA_PILOT_VERSION%
echo   Cette fenetre reste ouverte : elle montre ce que fait le pilote.
echo ==============================================================
echo Rechargement de la mise a jour...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -STA -Command "$s=[IO.File]::ReadAllText($env:SELFBAT); $i=$s.IndexOf([string][char]10+'#PS-START'); . ([scriptblock]::Create($s.Substring($i)))"
set "RC=%ERRORLEVEL%"
echo.
if "%RC%"=="0" (echo Termine.) else if "%RC%"=="10" (echo Termine.) else if "%RC%"=="11" (echo Termine.) else if "%RC%"=="3" (echo Annule : rien n'a ete modifie.) else (echo Le pilote s'est arrete, code %RC%. Rien n'a ete casse : l'ancienne version est toujours en place.)
if not defined MYUCA_CHILD (echo Tu peux fermer cette fenetre. & pause)
exit /b %RC%

:console
echo.
echo Pilote de mise a jour My UCA, version %MYUCA_PILOT_VERSION%
echo Recherche de l'extension My UCA...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "$s=[IO.File]::ReadAllText($env:SELFBAT); $i=$s.IndexOf([string][char]10+'#PS-START'); . ([scriptblock]::Create($s.Substring($i)))"
set "RC=%ERRORLEVEL%"
if "%RC%"=="0" goto :ok
if "%RC%"=="10" goto :ok
if "%RC%"=="11" goto :ok
if "%RC%"=="3" goto :cancel
if "%RC%"=="5" goto :blocked
if "%RC%"=="2" goto :nodest
goto :fail

:ok
:okff
goto :end

:blocked
echo.
echo Cet outil de mise a jour est bloque : telecharge la derniere version sur https://kiricoucou.github.io/uca-extension/mise-a-jour.html
if not defined MYUCA_NOPAUSE pause
exit /b 5

:cancel
echo.
echo Annule : rien n'a ete modifie.
goto :end

:nodest
echo.
echo Dossier de l'extension introuvable (pas de manifest.json). Relance avec le bon dossier :
echo   maj-extension.bat "C:\chemin\vers\le\dossier"
goto :fail

:fail
echo.
echo La mise a jour a echoue (code %RC%). Rien n'a ete casse : l'ancienne version est toujours en place.
if not defined MYUCA_NOPAUSE pause
exit /b %RC%

:end
if not defined MYUCA_NOPAUSE pause
exit /b 0

#PS-START
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # sans barre de progression : le telechargement est bien plus rapide dans PowerShell 5
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$auto = ($env:MYUCA_NOPAUSE -eq '1' -or $env:MYUCA_AUTO -eq '1')
$GECKO = 'uca-connecteur@site-emploi-du-temps.local'
$cands = New-Object System.Collections.ArrayList
$script:obsolete = New-Object System.Collections.ArrayList   # anciennes editions de test : signalees, jamais mises a jour
$script:log = New-Object System.Collections.ArrayList
$script:results = New-Object System.Collections.ArrayList
$script:backups = New-Object System.Collections.ArrayList
$script:progress = $null
$script:openChoices = @()
$script:downloadPage = ''
$GUI = ($env:MYUCA_GUI -eq '1')
$script:LANG_RAW = if ($env:MYUCA_LANG) { $env:MYUCA_LANG } elseif ($env:LANG) { $env:LANG } else { try { [System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName } catch { 'fr' } }
$script:IS_FR = ($script:LANG_RAW -match '^(?i)fr')
function T([string]$fr, [string]$en) { if ($script:IS_FR) { return $fr } else { return $en } }
if ($GUI) {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  [System.Windows.Forms.Application]::EnableVisualStyles()
}

function New-Window([string]$title, [int]$w, [int]$h) {
  $f = New-Object System.Windows.Forms.Form
  $f.Text = $title; $f.StartPosition = 'CenterScreen'; $f.ClientSize = New-Object System.Drawing.Size($w, $h)
  $f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.TopMost = $true
  $f.Font = New-Object System.Drawing.Font('Segoe UI', 10); $f.BackColor = [System.Drawing.Color]::White
  return $f
}
function New-Text([string]$text, [int]$x, [int]$y, [int]$w, [int]$h, [float]$size = 10, [bool]$bold = $false) {
  $l = New-Object System.Windows.Forms.Label
  $l.Text = $text; $l.Location = New-Object System.Drawing.Point($x, $y); $l.Size = New-Object System.Drawing.Size($w, $h)
  $l.Font = New-Object System.Drawing.Font($(if ($bold) { 'Segoe UI Semibold' } else { 'Segoe UI' }), $size)
  return $l
}
function New-Button([string]$text, [int]$x, [int]$y, [int]$w) {
  $b = New-Object System.Windows.Forms.Button
  $b.Text = $text; $b.Location = New-Object System.Drawing.Point($x, $y); $b.Size = New-Object System.Drawing.Size($w, 38)
  return $b
}
# Essais automatiques seulement (MYUCA_SHOTDIR) : photographie la fenetre puis appuie sur son bouton principal.
function Save-Shot($form, [string]$name) {
  if (-not $env:MYUCA_SHOTDIR) { return }
  $bmp = New-Object System.Drawing.Bitmap($form.Width, $form.Height)
  $form.DrawToBitmap($bmp, (New-Object System.Drawing.Rectangle(0, 0, $form.Width, $form.Height)))
  $bmp.Save((Join-Path $env:MYUCA_SHOTDIR ($name + '.png'))); $bmp.Dispose()
}
function Use-AutoTest($form, $button, [string]$name) {
  if (-not $env:MYUCA_SHOTDIR) { return }
  $timer = New-Object System.Windows.Forms.Timer; $timer.Interval = 900
  $timer.Add_Tick({ $timer.Stop(); Save-Shot $form $name; $button.PerformClick() }.GetNewClosure())
  $form.Add_Shown({ $timer.Start() }.GetNewClosure())
}

function Show-Progress {
  if (-not $GUI -or $script:progress) { return }
  $f = New-Window (T 'Mise à jour de My UCA' 'My UCA Update') 620 190
  $f.ControlBox = $false
  $title = New-Text (T 'Mise à jour en cours…' 'Update in progress…') 24 20 570 32 14 $true
  $bar = New-Object System.Windows.Forms.ProgressBar; $bar.Style = 'Marquee'; $bar.MarqueeAnimationSpeed = 25
  $bar.Location = New-Object System.Drawing.Point(24, 66); $bar.Size = New-Object System.Drawing.Size(572, 18)
  $line = New-Text '' 24 100 572 70 10
  $f.Controls.AddRange(@($title, $bar, $line))
  $script:progress = [pscustomobject]@{ Form = $f; Title = $title; Line = $line }
  $f.Show(); [System.Windows.Forms.Application]::DoEvents()
}
function Close-Progress { if ($script:progress) { $script:progress.Form.Close(); $script:progress.Form.Dispose(); $script:progress = $null } }
if ($GUI) {
  # En mode fenetres, ce que le pilote « ecrit » va dans la fenetre de progression et dans le detail du resultat.
  function Write-Host {
    $text = ($args -join ' ').Trim()
    if (-not $text) { return }
    [void]$script:log.Add($text)
    if ($env:MYUCA_TERMINAL -eq '1') { [Console]::WriteLine($text) }
    if ($script:progress) { $script:progress.Line.Text = $text; [System.Windows.Forms.Application]::DoEvents() }
  }
}

# ---------------- « Ouvrir la page des extensions »
# Les navigateurs ignorent une adresse interne (chrome://…, about:…) passee en ligne de commande : on ouvre une nouvelle
# fenetre puis on y colle l'adresse. Les touches ne sont envoyees QUE si le navigateur demande est bien au premier plan.
$BROWSERS = @{
  'Chrome'   = @{ Proc = 'chrome';  Page = 'chrome://extensions';  Args = @('--new-window'); Rels = @('Google\Chrome\Application\chrome.exe') }
  'Chromium' = @{ Proc = 'chrome';  Page = 'chrome://extensions';  Args = @('--new-window'); Rels = @('Chromium\Application\chrome.exe') }
  'Edge'     = @{ Proc = 'msedge';  Page = 'edge://extensions';    Args = @('--new-window'); Rels = @('Microsoft\Edge\Application\msedge.exe') }
  'Brave'    = @{ Proc = 'brave';   Page = 'brave://extensions';   Args = @('--new-window'); Rels = @('BraveSoftware\Brave-Browser\Application\brave.exe') }
  'Vivaldi'  = @{ Proc = 'vivaldi'; Page = 'vivaldi://extensions'; Args = @('--new-window'); Rels = @('Vivaldi\Application\vivaldi.exe') }
  'Firefox'  = @{ Proc = 'firefox'; Page = 'about:debugging#/runtime/this-firefox'; Args = @('-new-window', 'about:blank'); Rels = @('Mozilla Firefox\firefox.exe') }
}
function Find-BrowserExe([string]$name) {
  foreach ($base in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
    foreach ($rel in $BROWSERS[$name].Rels) { if ($base) { $c = Join-Path $base $rel; if (Test-Path -LiteralPath $c) { return $c } } }
  }
  return $null
}
function Get-Foreground {
  if (-not ('MyUca.Win' -as [type])) {
    Add-Type -Namespace MyUca -Name Win -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint id); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);'
  }
  $h = [MyUca.Win]::GetForegroundWindow(); [uint32]$id = 0
  [void][MyUca.Win]::GetWindowThreadProcessId($h, [ref]$id)
  $sb = New-Object System.Text.StringBuilder 512; [void][MyUca.Win]::GetWindowText($h, $sb, 512)
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue
  return [pscustomobject]@{ Proc = $(if ($p) { $p.ProcessName } else { '' }); Title = $sb.ToString() }
}
# Windows n'autorise pas toujours la fenetre d'un navigateur deja lance a passer devant : on le demande explicitement
# (la touche Alt, seule, leve ce blocage).
function Set-BrowserFront([string]$proc, [bool]$restore = $false) {
  $w = Get-Process -Name $proc -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if (-not $w) { return }
  [MyUca.Win]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [MyUca.Win]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  # Dernier recours : reduire puis restaurer la fenetre la fait passer devant.
  if ($restore) { [void][MyUca.Win]::ShowWindow($w.MainWindowHandle, 6) }
  if ($restore -or [MyUca.Win]::IsIconic($w.MainWindowHandle)) { [void][MyUca.Win]::ShowWindow($w.MainWindowHandle, 9) }
  [void][MyUca.Win]::SetForegroundWindow($w.MainWindowHandle)
}
# -> 'ouverte' (page affichee), 'envoyee' (adresse saisie, titre non reconnu), 'copiee' (a coller soi-meme), 'absent'
function Open-ExtensionsPage([string]$name) {
  $b = $BROWSERS[$name]; if (-not $b) { return 'absent' }
  $exe = Find-BrowserExe $name; if (-not $exe) { return 'absent' }
  Add-Type -AssemblyName System.Windows.Forms
  try { [System.Windows.Forms.Clipboard]::SetText($b.Page) } catch { }
  try { Start-Process -FilePath $exe -ArgumentList $b.Args } catch { return 'copiee' }
  $ready = $false
  foreach ($i in 1..40) {
    Start-Sleep -Milliseconds 250; [System.Windows.Forms.Application]::DoEvents()
    if ((Get-Foreground).Proc -ieq $b.Proc) { $ready = $true; break }
    if ($i % 6 -eq 0) { Set-BrowserFront $b.Proc -restore ($i -ge 12) }
  }
  if (-not $ready) { return 'copiee' }
  Start-Sleep -Milliseconds 900
  foreach ($keys in @('^t', '^v', '{ENTER}')) {
    if ((Get-Foreground).Proc -ine $b.Proc) { return 'copiee' }
    [System.Windows.Forms.SendKeys]::SendWait($keys); Start-Sleep -Milliseconds 350
  }
  foreach ($i in 1..16) {
    Start-Sleep -Milliseconds 250
    $f = Get-Foreground
    if ($f.Proc -ieq $b.Proc -and $f.Title -match '(?i)extension|debugg|d.bogage') { return 'ouverte' }
  }
  return 'envoyee'
}
# Navigateurs a proposer : ceux du dossier mis a jour (ou celui qui a demande la mise a jour), s'ils sont installes.
function Get-OpenChoices([string[]]$names) {
  $out = @()
  $asked = Browser-Label
  if ($asked) { $out = @($asked) }
  else { foreach ($n in $names) { foreach ($part in ($n -split '\s*[,/]\s*')) { if ($BROWSERS.ContainsKey($part)) { $out += $part } } } }
  return @($out | Select-Object -Unique | Where-Object { Find-BrowserExe $_ } | Select-Object -First 3)
}

function Show-Result([string]$kind, [string]$title, [string]$message) {
  if (-not $GUI) { return }
  Close-Progress
  $f = New-Window (T 'Mise à jour de My UCA' 'My UCA Update') 660 440
  $color = switch ($kind) { 'ok' { [System.Drawing.Color]::FromArgb(22, 120, 75) } 'error' { [System.Drawing.Color]::FromArgb(180, 40, 45) } default { [System.Drawing.Color]::FromArgb(30, 80, 160) } }
  $t = New-Text $title 24 18 610 64 15 $true; $t.ForeColor = $color
  $m = New-Text $message 24 88 610 250 10
  $detail = New-Object System.Windows.Forms.TextBox
  $detail.Multiline = $true; $detail.ReadOnly = $true; $detail.ScrollBars = 'Vertical'; $detail.Visible = $false
  $detail.Location = New-Object System.Drawing.Point(24, 88); $detail.Size = New-Object System.Drawing.Size(610, 270)
  $detail.Text = ($script:log -join "`r`n")
  $lblMore = T 'Voir le détail' 'Show details'
  $lblLess = T 'Masquer le détail' 'Hide details'
  $more = New-Button $lblMore 24 380 130
  $more.Add_Click({ $detail.Visible = -not $detail.Visible; $m.Visible = -not $detail.Visible; $more.Text = $(if ($detail.Visible) { $lblLess } else { $lblMore }) }.GetNewClosure())
  $close = New-Button (T 'Fermer' 'Close') 514 380 120
  $close.Add_Click({ $f.Close() }.GetNewClosure())
  $f.Controls.AddRange(@($t, $m, $detail, $more, $close))
  $f.AcceptButton = $close
  if ($script:downloadPage) {
    $page = New-Button (T 'Ouvrir la page de téléchargement' 'Open download page') 170 380 330
    $url = $script:downloadPage
    $page.Add_Click({ Start-Process $url }.GetNewClosure())
    $f.Controls.Add($page); $f.AcceptButton = $page
  }
  if ($kind -ne 'error' -and $script:openChoices.Count) {
    $hint = New-Text '' 24 340 610 34 9
    $hint.ForeColor = [System.Drawing.Color]::FromArgb(110, 80, 10)
    $x = 170; $width = [int](330 / $script:openChoices.Count) - 6
    $first = $null
    foreach ($name in $script:openChoices) {
      $label = if ($script:openChoices.Count -eq 1) { T "Ouvrir la page des extensions ($name)" "Open extensions page ($name)" } else { T "Ouvrir dans $name" "Open in $name" }
      $open = New-Button $label $x 380 $width
      $browser = $name; $form = $f; $note = $hint
      $open.Add_Click({
        $form.TopMost = $false
        $state = Open-ExtensionsPage $browser
        $note.Text = switch ($state) {
          'ouverte' { T "Page des extensions ouverte dans $browser : clique sur la flèche ronde « Recharger » de My UCA." "Extensions page opened in ${browser}: click Reload on My UCA." }
          'envoyee' { T "Adresse envoyée à $browser. Si la page ne s'affiche pas : Ctrl+L, Ctrl+V, puis Entrée." "Address sent to $browser. If needed: Ctrl+L, Ctrl+V, then Enter." }
          'absent'  { T "$browser introuvable sur cet ordinateur." "$browser not found on this computer." }
          default   { T "Adresse copiée : dans $browser, Ctrl+L, Ctrl+V, puis Entrée." "Address copied: in $browser, Ctrl+L, Ctrl+V, then Enter." }
        }
      }.GetNewClosure())
      $f.Controls.Add($open); if (-not $first) { $first = $open }
      $x += $width + 6
    }
    $f.Controls.Add($hint); $hint.BringToFront()
    $f.AcceptButton = $first
  }
  Use-AutoTest $f $close ('resultat-' + $kind)
  [void]$f.ShowDialog()
}
# ---------------- l'outil se met a jour lui-meme, et une version perimee est BLOQUEE
# Rien n'est execute sans signature valable de la cle du projet (la meme que pour le paquet de l'extension).
$PILOT_PUBLIC = '<RSAKeyValue><Modulus>onKu45jPQjfHM+Cd9QAjIvEnRkG3SJP1W88Ok0OLyWR7K7DlwVxBPxz1WhEeKrNWyVVf5blUe4+4iiU9gLVDo55T+k8oVp3x14sblS09oN7QE/dTKeGS3GfKF0oTYZAcAwlj6BQadjfyAhf98rimDdt8EdyCGzEO5+yyxVsCwIkBlzvbCPAZvzQWioIzY4hhuYGaYGNpqTnGWnb2BjGOWCsgEGJLFqWknSvkdHEmh+jZQBzGYGmXhetAeJHe4yAw5SaTsi92P9FwFJ46C1+ICnVI/7QnpBYp6pDJ93biCpOoiyICRTcnhTDKtV2gc3REw1paQAauM03nyHGo8b33UQ==</Modulus><Exponent>AQAB</Exponent></RSAKeyValue>'
$PILOT_SOURCE = if ($env:MYUCA_PILOT_URL) { $env:MYUCA_PILOT_URL } else { 'https://kiricoucou.github.io/uca-extension/extension/maj-extension.bat' }
$PILOT_PAGE = 'https://kiricoucou.github.io/uca-extension/mise-a-jour.html'
function Get-Bytes([string]$url) {
  $f = [IO.Path]::GetTempFileName()
  try { Invoke-WebRequest -Uri ($url + '?t=' + [DateTime]::UtcNow.Ticks) -OutFile $f -UseBasicParsing -TimeoutSec 30; return ,([IO.File]::ReadAllBytes($f)) }
  finally { Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue }
}
function Test-PilotSignature([byte[]]$bytes, [string]$signature) {
  try {
    $lf = [byte[]]($bytes | Where-Object { $_ -ne 13 })
    $sha = [Security.Cryptography.SHA256]::Create()
    $hex = -join ($sha.ComputeHash($lf) | ForEach-Object { $_.ToString('x2') })
    $rsa = New-Object System.Security.Cryptography.RSACryptoServiceProvider
    $rsa.FromXmlString($PILOT_PUBLIC)
    return $rsa.VerifyData([Text.Encoding]::ASCII.GetBytes('UCA-PILOT-V1:' + $hex), [Security.Cryptography.CryptoConfig]::MapNameToOID('SHA256'), [Convert]::FromBase64String($signature.Trim()))
  } catch { return $false }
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
    return $rsa.VerifyData([Text.Encoding]::ASCII.GetBytes('UCA-EXT-PKG-V1:' + $hex), [Security.Cryptography.CryptoConfig]::MapNameToOID('SHA256'), [Convert]::FromBase64String($sig.Trim()))
  } catch { return $false }
}
function Test-InGit([string]$path) {
  $d = Split-Path $path -Parent
  while ($d) { if (Test-Path -LiteralPath (Join-Path $d '.git')) { return $true }; $d = Split-Path $d -Parent }
  return $false
}
# ---------------- journal du dernier essai (pour « Copier le diagnostic »)
# Court, lisible, sans chemin ni nom d'utilisateur. Ecrit dans MyUCA\dernier-essai.txt, et copie dans le dossier de
# l'extension (pilote-journal.txt) une fois ce dossier connu : l'extension ne peut lire que son propre dossier.
$script:jr = @{ res = 'en cours'; step = 'démarrage'; err = ''; before = ''; after = ''; browser = '' }
$script:jrFolder = $null
function Hide-Private([string]$s) {
  $s = $s -replace '(?i)(?<![a-z])[a-z]:[\\/][^"''»\r\n]*', '<chemin>'
  $s = $s -replace '\\\\[^"''»\r\n]+', '<chemin>'
  if ($env:USERNAME -and $env:USERNAME.Length -ge 3) { $s = $s -replace [regex]::Escape($env:USERNAME), '<utilisateur>' }
  return $s
}
function Write-Journal([string]$step) {
  if ($step) { $script:jr.step = $step }
  try {
    $j = $script:jr
    $text = @(
      ('pilote : ' + $env:MYUCA_PILOT_VERSION), ('date : ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')), 'système : Windows',
      ('résultat : ' + $j.res), ('étape : ' + $j.step),
      ('erreur : ' + $(if ($j.err) { Hide-Private (($j.err -replace '\s+', ' ').Trim()) } else { 'aucune' })),
      ('version avant : ' + $(if ($j.before) { $j.before } else { 'inconnue' })),
      ('version après : ' + $(if ($j.after) { $j.after } else { 'inchangée' })),
      ('navigateur : ' + $(if ($j.browser) { Hide-Private $j.browser } else { 'non détecté' }))
    ) -join "`r`n"
    $dir = Join-Path $env:LOCALAPPDATA 'MyUCA'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $utf8 = New-Object Text.UTF8Encoding $false
    [IO.File]::WriteAllText((Join-Path $dir 'dernier-essai.txt'), $text + "`r`n", $utf8)
    if ($script:jrFolder) { [IO.File]::WriteAllText((Join-Path $script:jrFolder 'pilote-journal.txt'), $text + "`r`n", $utf8) }
  } catch {}
}
function End-Journal([string]$result, [string]$message) {
  $script:jr.res = $result
  if ($message) { $script:jr.err = $message }
  Write-Journal ''
}
function Stop-Blocked([string]$reason) {
  End-Journal 'échec (code 5)' ('outil bloqué : ' + $reason)
  Write-Host ("OUTIL BLOQUE : " + $reason)
  $script:downloadPage = $PILOT_PAGE
  Show-Result 'error' (T ("Cet outil (version " + $env:MYUCA_PILOT_VERSION + ") est bloqué") ("Updater tool (version " + $env:MYUCA_PILOT_VERSION + ") is blocked")) ($reason + "`r`n`r`n" + (T "Rien n'a été modifié sur ton ordinateur.`r`nDernière version : " "Nothing was modified on your computer.`r`nLatest version: ") + $PILOT_PAGE)
  exit 5
}
# Numéro de version lisible, ou $null (manifest.json modifié à la main : « abc », « 1.0-beta », vide...). Évite l'erreur .NET brute d'un cast [version].
function ConvertTo-Ver($value) { $r = $null; if ([version]::TryParse(([string]$value).Trim(), [ref]$r)) { return $r }; return $null }
# Revient seulement si cet outil est la derniere version ; sinon le remplace (et s'arrete) ou le bloque (et s'arrete).
function Confirm-LatestPilot {
  $own = [version]$env:MYUCA_PILOT_VERSION
  Write-Host (T ("Verification de la version de l'outil (" + $own + ")...") ("Checking updater tool version (" + $own + ")..."))
  try { $bytes = Get-Bytes $PILOT_SOURCE } catch { Stop-Blocked (T "Impossible de vérifier que cet outil est à jour (connexion Internet ?). Réessaie une fois connecté." "Impossible to verify that this tool is up to date (Internet connection?). Try again once online.") }
  $m = [regex]::Match([Text.Encoding]::UTF8.GetString($bytes), 'MYUCA_PILOT_VERSION=(\d+(?:\.\d+){1,3})"')
  if (-not $m.Success) { Stop-Blocked (T "La version publiée de l'outil est illisible : par prudence, rien n'est lancé." "Published tool version is unreadable: nothing was run for safety.") }
  $published = $m.Groups[1].Value
  if ([version]$published -le $own) { return }
  Write-Host (T ("Nouvelle version de l'outil : " + $published + ". La version " + $own + " est perimee.") ("New updater version: " + $published + ". Version " + $own + " is outdated."))
  if ($env:MYUCA_UPDATED_TO -eq $published) { Stop-Blocked (T ("La version " + $published + " reste introuvable après téléchargement.") ("Version " + $published + " still missing after download.")) }
  try { $signature = [Text.Encoding]::ASCII.GetString((Get-Bytes ($PILOT_SOURCE + '.sig'))) } catch { Stop-Blocked (T ("La version " + $published + " est disponible mais sa signature n'a pas pu être téléchargée.") ("Version " + $published + " is available but its signature could not be downloaded.")) }
  if (-not (Test-PilotSignature $bytes $signature)) { Stop-Blocked (T ("La version " + $published + " téléchargée n'a pas la signature du projet : elle n'est pas exécutée.") ("Downloaded version " + $published + " does not carry the project signature: refused.")) }
  $code = ([Text.Encoding]::UTF8.GetString($bytes) -replace "`r", '') -replace "`n", "`r`n"
  $installed = Join-Path $PILOT_DIR 'maj-extension.bat'
  $mine = $env:SELFBAT
  $isInstalled = ($mine -ieq $installed)
  $canReplace = ((Split-Path $mine -Leaf) -match '(?i)^maj-extension.*\.bat$') -and -not (Test-InGit $mine)
  if ($isInstalled -and $GUI) { $new = $installed }
  elseif ($canReplace -and -not $isInstalled) { $new = Join-Path (Split-Path $mine -Parent) ('maj-extension-v' + $published + '.bat') }
  else { $new = Join-Path $env:TEMP ('maj-extension-v' + $published + '.bat') }
  try { [IO.File]::WriteAllText($new, $code, (New-Object Text.UTF8Encoding $false)) }
  catch { $new = Join-Path $env:TEMP ('maj-extension-v' + $published + '.bat'); [IO.File]::WriteAllText($new, $code, (New-Object Text.UTF8Encoding $false)) }
  # L'ancien fichier n'est pas supprime ici : c'est la nouvelle version qui le fait des qu'elle demarre (Remove-OldPilots).
  if ($canReplace -and -not $isInstalled -and ($mine -ine $new)) { $env:MYUCA_REPLACES = $mine }
  Write-Host ("Lancement de l'outil " + $published + "...")
  $env:MYUCA_UPDATED_TO = $published
  $line = '/c ""' + $new + '" ' + $env:MYUCA_RAWARGS + '"'
  Close-Progress
  if ($env:MYUCA_TERMINAL -eq '1') { $env:MYUCA_CHILD = '1' }
  if ($GUI -and $env:MYUCA_TERMINAL -ne '1') { Start-Process -FilePath $env:ComSpec -ArgumentList $line -WindowStyle Hidden; exit 0 }
  $child = Start-Process -FilePath $env:ComSpec -ArgumentList $line -NoNewWindow -Wait -PassThru
  exit $child.ExitCode
}

# Battement du pilote : tant qu'il tourne, pilote-en-cours.json (dans le dossier de l'extension) porte l'heure de son dernier battement.
# L'extension le lit : si la fenetre du pilote est fermee avant la fin, le fichier dit « interrompu » (ou n'est plus mis a jour) et
# l'extension demande a l'utilisateur s'il veut vraiment mettre a jour. Un petit veilleur cache bat toutes les secondes.
$script:hbFile = $null; $script:hbWatcher = $null
function Write-Heartbeat([string]$state) {
  if (-not $script:hbFile) { return }
  try { [IO.File]::WriteAllText($script:hbFile, ('{"state":"' + $state + '","t":' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + ',"pilot":"' + $env:MYUCA_PILOT_VERSION + '","pid":' + $PID + '}'), (New-Object Text.UTF8Encoding $false)) } catch {}
}
function Start-Heartbeat([string]$folder) {
  try {
    $script:hbFile = Join-Path $folder 'pilote-en-cours.json'
    Write-Heartbeat 'running'
    $w = @'
$f = '__FILE__'; $pp = __PID__
function W($s) { try { [IO.File]::WriteAllText($f, ('{"state":"' + $s + '","t":' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + ',"pilot":"__VER__","pid":' + $pp + '}')) } catch {} }
while (Get-Process -Id $pp -ErrorAction SilentlyContinue) { W 'running'; Start-Sleep -Seconds 1 }
W 'interrompu'
'@
    $w = $w.Replace('__FILE__', $script:hbFile.Replace("'", "''")).Replace('__PID__', [string]$PID).Replace('__VER__', $env:MYUCA_PILOT_VERSION)
    $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($w))
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $script:hbWatcher = Start-Process -FilePath $ps -ArgumentList @('-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', $enc) -WindowStyle Hidden -PassThru
    Write-Host "Suivi de la mise a jour active : cette fenetre doit rester ouverte jusqu'a la fin."
  } catch { $script:hbFile = $null }
}
# Fin propre (termine) ou sur erreur : le veilleur est arrete AVANT d'ecrire l'etat final (sinon il l'ecraserait).
function Stop-Heartbeat([string]$state) {
  if ($script:hbWatcher) { try { Stop-Process -Id $script:hbWatcher.Id -Force -ErrorAction SilentlyContinue } catch {}; $script:hbWatcher = $null }
  Write-Heartbeat $state
}

# Cette version est la derniere : les anciennes versions du pilote encore presentes (a cote d'elle, ou celle qui l'a installee) sont supprimees.
function Remove-OldPilots {
  $own = [version]$env:MYUCA_PILOT_VERSION
  $olds = New-Object System.Collections.ArrayList
  if ($env:MYUCA_REPLACES) { [void]$olds.Add($env:MYUCA_REPLACES) }
  foreach ($f in (Get-ChildItem -LiteralPath (Split-Path $env:SELFBAT -Parent) -Filter 'maj-extension*.bat' -File -ErrorAction SilentlyContinue)) { [void]$olds.Add($f.FullName) }
  foreach ($p in ($olds | Select-Object -Unique)) {
    if (-not (Test-Path -LiteralPath $p)) { continue }
    if ($p -ieq $env:SELFBAT) { continue }
    if ((Split-Path $p -Leaf) -notmatch '(?i)^maj-extension(-v[\d.]+)?\.bat$') { continue }
    if ($p -ieq (Join-Path $PILOT_DIR 'maj-extension.bat')) { continue }   # la copie installee est remplacee par Install-Pilot
    if (Test-InGit $p) { continue }
    $m = [regex]::Match([IO.File]::ReadAllText($p), 'MYUCA_PILOT_VERSION=(\d+(?:\.\d+){1,3})"')
    if (-not $m.Success -or [version]$m.Groups[1].Value -ge $own) { continue }
    $gone = $false
    for ($i = 0; $i -lt 12 -and -not $gone; $i++) { try { Remove-Item -LiteralPath $p -Force -ErrorAction Stop; $gone = $true } catch { Start-Sleep -Milliseconds 500 } }
    if ($gone) { Write-Host ("Ancien pilote " + $m.Groups[1].Value + " supprime : " + $p) } else { Write-Host ("Ancien pilote " + $m.Groups[1].Value + " impossible a supprimer (il est ouvert) : " + $p) }
  }
}

# Garde une copie des fichiers qui vont etre remplaces (seulement ceux qui changent). Les 5 dernieres sont conservees.
function Save-Backup([string]$source, [string]$target, [string]$version) {
  $root = Join-Path $env:LOCALAPPDATA 'MyUCA\sauvegardes'
  $dir = Join-Path $root ((Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + (Split-Path $target -Leaf) + '-' + $version)
  $count = 0
  $base = (Get-Item -LiteralPath $source).FullName.TrimEnd('\')
  foreach ($n in (Get-ChildItem -LiteralPath $base -Recurse -File -Force)) {
    $rel = $n.FullName.Substring($base.Length + 1)
    $old = Join-Path $target $rel
    if (-not (Test-Path -LiteralPath $old -PathType Leaf)) { continue }
    if ((Get-FileHash -LiteralPath $old).Hash -eq (Get-FileHash -LiteralPath $n.FullName).Hash) { continue }
    $copy = Join-Path $dir $rel
    New-Item -ItemType Directory -Force -Path (Split-Path $copy -Parent) | Out-Null
    Copy-Item -LiteralPath $old -Destination $copy -Force
    $count++
  }
  if ($count) {
    [void]$script:backups.Add($dir)
    Write-Host ("Copie de securite des " + $count + " fichiers remplaces : " + $dir)
    Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -Skip 5 | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
    return $dir
  }
}
function Test-SameFile([string]$a, [string]$b) {
  return (Test-Path -LiteralPath $b -PathType Leaf) -and ((Get-FileHash -LiteralPath $a).Hash -eq (Get-FileHash -LiteralPath $b).Hash)
}
# Remet les fichiers sauvegardes (manifest.json en dernier) et retire ceux qui venaient d'etre ajoutes. Vrai si tout est revenu.
function Restore-Folder([string]$backup, [string]$target, [string[]]$added) {
  $ok = $true
  Remove-Item -LiteralPath (Join-Path $target 'manifest.json.nouveau') -Force -ErrorAction SilentlyContinue
  foreach ($rel in $added) {
    $p = Join-Path $target $rel
    if (Test-Path -LiteralPath $p -PathType Leaf) { try { Remove-Item -LiteralPath $p -Force -ErrorAction Stop } catch { $ok = $false } }
  }
  if ($backup -and (Test-Path -LiteralPath $backup)) {
    $base = (Get-Item -LiteralPath $backup).FullName.TrimEnd('\')
    $files = @(Get-ChildItem -LiteralPath $base -Recurse -File -Force | Sort-Object { if ($_.FullName -ieq (Join-Path $base 'manifest.json')) { 1 } else { 0 } })
    foreach ($f in $files) {
      $dest = Join-Path $target $f.FullName.Substring($base.Length + 1)
      try { Copy-Item -LiteralPath $f.FullName -Destination $dest -Force -ErrorAction Stop; if (-not (Test-SameFile $f.FullName $dest)) { $ok = $false } } catch { $ok = $false }
    }
  }
  return $ok
}
# Mise a jour d'un dossier : tout sauf manifest.json, verification fichier par fichier avec le paquet signe, puis manifest.json
# en dernier. Au moindre ecart, l'ancienne version est remise : jamais un numero neuf sur du code ancien.
function Update-Folder([string]$source, [string]$target, [string]$version) {
  $base = (Get-Item -LiteralPath $source).FullName.TrimEnd('\')
  $rels = @(Get-ChildItem -LiteralPath $base -Recurse -File -Force | ForEach-Object { $_.FullName.Substring($base.Length + 1) } | Where-Object { $_ -ne 'maj-extension.bat' })
  $added = @($rels | Where-Object { -not (Test-Path -LiteralPath (Join-Path $target $_)) })
  $backup = Save-Backup $base $target $version
  $manifest = Join-Path $base 'manifest.json'
  try {
    # Copie fichier par fichier : robocopy sautait un fichier abime de meme taille et de meme date, et reessayait sans fin
    # un fichier verrouille.
    foreach ($rel in $rels) {
      if ($rel -eq 'manifest.json') { continue }
      $from = Join-Path $base $rel; $to = Join-Path $target $rel
      New-Item -ItemType Directory -Force -Path (Split-Path $to -Parent) | Out-Null
      try { Copy-Item -LiteralPath $from -Destination $to -Force } catch { throw ("copie impossible : " + $rel + " (ferme les fichiers ouverts puis reessaie)") }
      if (-not (Test-SameFile $from $to)) { throw ("fichier mal copie : " + $rel) }
    }
    $dest = Join-Path $target 'manifest.json'
    Copy-Item -LiteralPath $manifest -Destination ($dest + '.nouveau') -Force
    Move-Item -LiteralPath ($dest + '.nouveau') -Destination $dest -Force
    if (-not (Test-SameFile $manifest $dest)) { throw 'manifest.json mal copie' }
  } catch {
    $why = $_.Exception.Message
    if (Restore-Folder $backup $target $added) { throw ($why + ". L'ancienne version a ete remise en place.") }
    throw ($why + ". Retour arriere incomplet : les anciens fichiers sont dans " + $backup)
  }
}

function Get-ExtInfo([string]$dir) {
  try {
    $m = Join-Path $dir 'manifest.json'
    if (-not (Test-Path -LiteralPath $m)) { return $null }
    $j = Get-Content -LiteralPath $m -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($j.name -match 'UCA') { return $j }
  } catch { }
  return $null
}
# Si le dossier donne n'a pas de manifest.json, on cherche l'extension dedans (sous-dossiers), puis a cote (dossiers freres), puis au-dessus.
function Search-Below([string]$root, [int]$maxDepth) {
  $level = @($root)
  for ($i = 0; $i -lt $maxDepth; $i++) {
    $next = @()
    foreach ($d in $level) {
      foreach ($c in (Get-ChildItem -LiteralPath $d -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch '^(\.git|node_modules|\$RECYCLE\.BIN)$' })) {
        if (Get-ExtInfo $c.FullName) { return $c.FullName }
        $next += $c.FullName
      }
    }
    $level = $next
    if ($level.Count -eq 0) { break }
  }
  return $null
}
function Resolve-ExtDir([string]$dir) {
  if (-not $dir) { return $dir }
  $d = $dir.Trim().Trim('"')
  if ($d.Length -gt 3) { $d = $d.TrimEnd('\') }
  if (-not (Test-Path -LiteralPath $d -PathType Container)) { return $dir }
  if (Get-ExtInfo $d) { return $d }
  $r = Search-Below $d 4
  if ($r) { Write-Host ("Le manifest.json etait dans un sous-dossier : " + $r); return $r }
  $parent = Split-Path $d -Parent
  for ($up = 0; $up -lt 2 -and $parent; $up++) {
    if (Get-ExtInfo $parent) { Write-Host ("Le manifest.json etait dans le dossier du dessus : " + $parent); return $parent }
    $r = Search-Below $parent 3
    if ($r) { Write-Host ("Extension trouvee a cote : " + $r); return $r }
    $parent = Split-Path $parent -Parent
  }
  return $dir
}
$KNOWN = @('Chrome', 'Edge', 'Brave', 'Vivaldi', 'Chromium', 'Firefox')
function Browser-From([string]$origin) { $n = ($origin -split ',')[0].Trim(); if ($KNOWN -contains $n) { return $n }; return $null }
function Leaf-Browser([string]$path) { $leaf = (Split-Path $path -Leaf).ToLower(); foreach ($k in $KNOWN) { if ($leaf -match ('^extension_uca_' + $k.ToLower() + '$')) { return $k } }; return $null }
function Names-For([string]$path, [bool]$ff) {
  $n = New-Object System.Collections.ArrayList
  foreach ($c in $cands) { if ($c.Path -ieq $path) { foreach ($b in $c.Browsers) { if (-not ($n -contains $b)) { [void]$n.Add($b) } } } }
  $lb = Leaf-Browser $path
  if ($lb -and -not ($n -contains $lb)) { [void]$n.Add($lb) }
  if ($n.Count -eq 0) { if ($ff) { [void]$n.Add('Firefox') } else { [void]$n.Add('Chrome / Edge / Brave') } }
  return ($n -join ', ')
}
function Add-Cand([string]$dir, [string]$origin) {
  if (-not $dir) { return }
  $d = $dir.Trim().Trim('"')
  if ($d.Length -gt 3) { $d = $d.TrimEnd('\') }
  if (-not $d) { return }
  $bn = Browser-From $origin
  foreach ($c in $cands) { if ($c.Path -ieq $d) { if ($bn -and -not ($c.Browsers -contains $bn)) { [void]$c.Browsers.Add($bn) }; return } }
  $j = Get-ExtInfo $d
  if ($j -and $j.name -match '(?i)MOODLE\s*\(test\)') {
    if (-not (@($script:obsolete | Where-Object { $_.Path -ieq $d }).Count)) { [void]$script:obsolete.Add([pscustomobject]@{ Path = $d; Version = [string]$j.version; Name = [string]$j.name }) }
    return
  }
  if ($j) { $bl = New-Object System.Collections.ArrayList; if ($bn) { [void]$bl.Add($bn) }; [void]$cands.Add([pscustomobject]@{ Path = $d; Origin = $origin; Version = [string]$j.version; Firefox = [bool]$j.browser_specific_settings; Browsers = $bl }) }
}
function Find-InBrowsers {
  $la = $env:LOCALAPPDATA
  $roots = @(@('Chrome', "$la\Google\Chrome\User Data"), @('Edge', "$la\Microsoft\Edge\User Data"), @('Brave', "$la\BraveSoftware\Brave-Browser\User Data"), @('Vivaldi', "$la\Vivaldi\User Data"), @('Chromium', "$la\Chromium\User Data"))
  foreach ($r in $roots) {
    if (-not (Test-Path -LiteralPath $r[1])) { continue }
    foreach ($prof in (Get-ChildItem -LiteralPath $r[1] -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(Default|Profile \d+)$' })) {
      foreach ($f in @('Secure Preferences', 'Preferences')) {
        $p = Join-Path $prof.FullName $f
        if (-not (Test-Path -LiteralPath $p)) { continue }
        try { $raw = [IO.File]::ReadAllText($p) } catch { continue }
        # extensions chargees depuis un dossier : "path":"C:\\dossier" (antislash doubles dans le JSON)
        foreach ($m in [regex]::Matches($raw, '"path"\s*:\s*"([A-Za-z]:\\\\[^"]*)"')) { Add-Cand ($m.Groups[1].Value -replace '\\\\', '\') ($r[0] + ', profil ' + $prof.Name) }
      }
    }
  }
  $ff = Join-Path $env:APPDATA 'Mozilla\Firefox\Profiles'
  if (Test-Path -LiteralPath $ff) {
    foreach ($prof in (Get-ChildItem -LiteralPath $ff -Directory -ErrorAction SilentlyContinue)) {
      $p = Join-Path $prof.FullName 'extensions.json'
      if (-not (Test-Path -LiteralPath $p)) { continue }
      try {
        $j = Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($a in $j.addons) { if ($a.id -eq $GECKO -and $a.path) { $d = [string]$a.path; if ((Test-Path -LiteralPath $d -PathType Leaf)) { $d = Split-Path $d -Parent }; Add-Cand $d ('Firefox, profil ' + $prof.Name) } }
      } catch { }
    }
  }
}
# Dossier chargé par le navigateur pour CETTE extension (identifiant donné par l'extension) : la certitude, pas une supposition.
function Find-ById([string]$id) {
  if ($id -cnotmatch '^[a-p]{32}$') { return $null }
  $la = $env:LOCALAPPDATA
  $roots = @(@('Chrome', "$la\Google\Chrome\User Data"), @('Edge', "$la\Microsoft\Edge\User Data"), @('Brave', "$la\BraveSoftware\Brave-Browser\User Data"), @('Vivaldi', "$la\Vivaldi\User Data"), @('Chromium', "$la\Chromium\User Data"))
  $label = Browser-Label
  if ($label) { $roots = @($roots | Sort-Object { if ($_[0] -eq $label) { 0 } else { 1 } }) }
  foreach ($r in $roots) {
    if (-not (Test-Path -LiteralPath $r[1])) { continue }
    foreach ($prof in (Get-ChildItem -LiteralPath $r[1] -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(Default|Profile \d+)$' })) {
      foreach ($f in @('Secure Preferences', 'Preferences')) {
        $p = Join-Path $prof.FullName $f
        if (-not (Test-Path -LiteralPath $p)) { continue }
        try { $raw = [IO.File]::ReadAllText($p) } catch { continue }
        foreach ($m in [regex]::Matches($raw, '"' + $id + '"\s*:\s*\{')) {
          # fin de l'objet de cette extension : accolades comptees hors des chaines
          $depth = 0; $inText = $false; $start = $m.Index + $m.Length - 1; $end = -1
          for ($k = $start; $k -lt $raw.Length -and ($k - $start) -lt 400000; $k++) {
            $ch = $raw[$k]
            if ($inText) { if ($ch -eq '\') { $k++ } elseif ($ch -eq '"') { $inText = $false } }
            elseif ($ch -eq '"') { $inText = $true }
            elseif ($ch -eq '{') { $depth++ }
            elseif ($ch -eq '}') { $depth--; if ($depth -eq 0) { $end = $k; break } }
          }
          if ($end -lt 0) { continue }
          $pm = [regex]::Match($raw.Substring($start, $end - $start + 1), '"path"\s*:\s*"([A-Za-z]:\\\\[^"]*)"')
          if ($pm.Success) {
            $dir = $pm.Groups[1].Value -replace '\\\\', '\'
            if (Get-ExtInfo $dir) { return [pscustomobject]@{ Path = $dir; Origin = ($r[0] + ', profil ' + $prof.Name) } }
          }
        }
      }
    }
  }
  return $null
}
function Browser-Label { switch ($env:MYUCA_BROWSER) { 'chrome' { 'Chrome' } 'edge' { 'Edge' } 'brave' { 'Brave' } 'vivaldi' { 'Vivaldi' } 'chromium' { 'Chromium' } 'firefox' { 'Firefox' } default { '' } } }
function Limit-ToBrowser {
  $l = Browser-Label
  if (-not $l) { return }
  $keep = @($cands | Where-Object { ($_.Browsers -contains $l) -or ($_.Origin -like ($l + '*')) })
  if ($keep.Count -gt 0) { $cands.Clear(); foreach ($k in $keep) { [void]$cands.Add($k) } }
}
function Open-InBrowser([string]$ver) {
  if ($env:MYUCA_NOLAUNCH -eq '1') { return }
  $l = Browser-Label
  if (-not $l) { return }
  $exe = switch ($env:MYUCA_BROWSER) { 'chrome' { 'chrome.exe' } 'edge' { 'msedge.exe' } 'brave' { 'brave.exe' } 'vivaldi' { 'vivaldi.exe' } 'chromium' { 'chrome.exe' } 'firefox' { 'firefox.exe' } }
  $path = $null
  $rels = switch ($env:MYUCA_BROWSER) { 'chrome' { @('Google\Chrome\Application\chrome.exe') } 'chromium' { @('Chromium\Application\chrome.exe') } 'edge' { @('Microsoft\Edge\Application\msedge.exe') } 'brave' { @('BraveSoftware\Brave-Browser\Application\brave.exe') } 'vivaldi' { @('Vivaldi\Application\vivaldi.exe') } 'firefox' { @('Mozilla Firefox\firefox.exe') } }
  foreach ($base in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) { foreach ($rel in $rels) { if ($base) { $c = Join-Path $base $rel; if (Test-Path -LiteralPath $c) { $path = $c; break } } }; if ($path) { break } }
  $url = 'https://kiricoucou.github.io/uca-extension/merci.html?v=' + $ver + '&reload=1&open=1'
  try { if (-not $path) { throw 'introuvable' }; Start-Process -FilePath $path -ArgumentList $url; Write-Host ($l + " s'ouvre sur la nouvelle version de l'extension.") } catch { Write-Host ("Ouvre " + $l + " toi-meme : l'extension est a jour.") }
}
# Pilote installe : une seule copie dans %LOCALAPPDATA%\MyUCA, lancee par le lien uca-maj: (aucun droit administrateur).
$PILOT_KEY = if ($env:MYUCA_REGKEY) { $env:MYUCA_REGKEY } else { 'HKCU:\Software\Classes\uca-maj' }
$PILOT_DIR = Join-Path $env:LOCALAPPDATA 'MyUCA'
# N'importe quel site peut ouvrir un lien uca-maj: ; rien de ce lien n'est execute ni transmis, sauf un nom de navigateur de la liste.
$LAUNCHER = @'
$u = [string]($args -join ' ')
$b = ''; $i = ''; $f = ''
# Seules deux choses sont tirees du lien, de forme fixe : un navigateur de la liste et l'identifiant d'une extension (32 lettres a-p).
if ($u -match '^uca-maj:(//)?(chrome|edge|brave|vivaldi|chromium|firefox)(/([a-p]{32}))?(/force)?/?$') { $b = $Matches[2].ToLower(); if ($Matches[4]) { $i = $Matches[4].ToLower() }; if ($Matches[5]) { $f = '1' } }
# Sans /yes : le pilote montre ses fenetres (dossier trouve, « Valider ») et attend avant de se fermer.
$p = @('/terminal'); if ($b) { $p += @('/browser', $b) }; if ($i) { $p += @('/id', $i) }; if ($f) { $p += @('/force') }
if ($env:MYUCA_DRYRUN -eq '1') { Write-Output (('[' + ($p -join ' ') + ']')); exit 0 }
& (Join-Path $PSScriptRoot 'maj-extension.bat') @p
'@
function Install-Pilot {
  if ($env:MYUCA_NOINSTALL -eq '1') { return }
  try {
    New-Item -ItemType Directory -Force -Path $PILOT_DIR | Out-Null
    $target = Join-Path $PILOT_DIR 'maj-extension.bat'
    if ($env:SELFBAT -ine $target) { Copy-Item -LiteralPath $env:SELFBAT -Destination $target -Force }
    $launch = Join-Path $PILOT_DIR 'lancer.ps1'
    Set-Content -LiteralPath $launch -Value $LAUNCHER -Encoding ASCII
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $cmd = '"' + $ps + '" -NoProfile -ExecutionPolicy Bypass -File "' + $launch + '" "%1"'
    New-Item -Path "$PILOT_KEY\shell\open\command" -Force | Out-Null
    Set-Item -Path $PILOT_KEY -Value 'URL:Pilote de mise a jour My UCA'
    New-ItemProperty -Path $PILOT_KEY -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
    Set-Item -Path "$PILOT_KEY\shell\open\command" -Value $cmd
    Write-Host (T "Pilote installe : les prochaines fois, clique sur ""Telecharger et appliquer la mise a jour"" dans l'extension, rien a telecharger." "Updater installed: next time, click ""Download and apply update"" in the extension, nothing to re-download.")
    Write-Host (T "(Tu peux supprimer le fichier telecharge. Desinstaller : maj-extension.bat /desinstaller)" "(You can delete the downloaded file. Uninstall: maj-extension.bat /desinstaller)")
  } catch { Write-Host (T ("Pilote non installe (" + $_.Exception.Message + ") : la mise a jour continue.") ("Updater not installed (" + $_.Exception.Message + "): continuing update.")) }
}
function Uninstall-Pilot {
  Remove-Item -LiteralPath $PILOT_KEY -Recurse -Force -ErrorAction SilentlyContinue
  foreach ($f in 'lancer.ps1', 'maj-extension.bat') { $x = Join-Path $PILOT_DIR $f; if ($env:SELFBAT -ine $x) { Remove-Item -LiteralPath $x -Force -ErrorAction SilentlyContinue } }
  Write-Host (T "Pilote desinstalle." "Updater uninstalled.")
}
function Pick-Folder {
  Add-Type -AssemblyName System.Windows.Forms
  $d = New-Object System.Windows.Forms.FolderBrowserDialog
  $d.Description = T "Choisis le dossier de l'extension (celui qui contient manifest.json)" "Choose the extension folder (containing manifest.json)"
  if ($d.ShowDialog() -eq 'OK') { return (Resolve-ExtDir $d.SelectedPath) }
  return $null
}
function Show-Confirm([string]$latest) {
  $f = New-Window (T 'Mise à jour de My UCA' 'My UCA Update') 700 440
  $f.MinimizeBox = $false
  $t = New-Text ((T "Version qui va être installée : " "Version to install: ") + $latest) 24 18 650 34 16 $true
  $t.ForeColor = [System.Drawing.Color]::FromArgb(11, 87, 208)
  $one = ($cands.Count -eq 1)
  $s = New-Text $(if ($one) { T "Voici ton extension, retrouvée dans ton navigateur. Clique sur « Mettre à jour »." "Extension found in your browser. Click ""Update""." } else { T "Plusieurs dossiers sont chargés par tes navigateurs : choisis celui à mettre à jour." "Multiple folders are loaded in your browsers: choose which one to update." }) 24 58 650 26 10
  $list = New-Object System.Windows.Forms.ListBox
  $list.Location = New-Object System.Drawing.Point(24, 92); $list.Size = New-Object System.Drawing.Size(652, 74); $list.HorizontalScrollBar = $true; $list.IntegralHeight = $false
  $lblInstalled = T '  -  version installée ' '  -  installed version '
  foreach ($c in $cands) {
    $who = if ($c.Browsers.Count) { $c.Browsers -join ', ' } else { $c.Origin }
    [void]$list.Items.Add($who + $lblInstalled + $c.Version + '   :   ' + $c.Path)
  }
  $list.SelectedIndex = 0
  $info = New-Text '' 24 176 652 86 11 $true
  $note = New-Text '' 24 264 652 62 9
  $note.ForeColor = [System.Drawing.Color]::FromArgb(110, 80, 10)
  if ($script:obsolete.Count) { $note.Text = (T "Non mise à jour : l'ancienne « Édition Moodle » de test (version " "Not updated: old test ""Moodle Edition"" (version ") + $script:obsolete[0].Version + (T ", numérotation à part). Tu peux la retirer dans chrome://extensions." ", separate versioning). You can remove it in chrome://extensions.") }
  $tool = New-Text ((T "Outil de mise à jour (pilote) " "Updater tool (pilot) ") + $env:MYUCA_PILOT_VERSION + (T " : ce numéro est celui de l'outil, pas celui de l'extension." ": this is the updater version, not the extension version.")) 24 336 652 24 9
  $tool.ForeColor = [System.Drawing.Color]::Gray
  $bo = New-Button (T 'Ouvrir le dossier' 'Open folder') 24 378 150
  $bu = New-Button (T 'Autre dossier…' 'Other folder…') 184 378 130
  $bc = New-Button (T 'Annuler' 'Cancel') 410 378 100
  $bv = New-Button (T 'Mettre à jour' 'Update') 520 378 156; $bv.Font = New-Object System.Drawing.Font('Segoe UI Semibold', 10)
  $refresh = {
    $c = $cands[$list.SelectedIndex]
    $newer = $true; try { $newer = ([version]$latest -gt [version]$c.Version) } catch { }
    if ($newer) { $info.Text = (T "Installée : " "Installed: ") + $c.Version + (T "   →   Nouvelle : " "   →   New: ") + $latest + "`r`n" + $c.Path; $bv.Text = T 'Mettre à jour' 'Update' }
    else { $info.Text = (T "Ce dossier est déjà en version " "This folder is already on version ") + $c.Version + (T " (dernière publiée : " " (latest published: ") + $latest + ").`r`n" + $c.Path; $bv.Text = T 'Vérifier' 'Check' }
  }.GetNewClosure()
  $list.Add_SelectedIndexChanged($refresh); & $refresh
  $global:uca_chosen = $null
  $bo.Add_Click({ Start-Process explorer.exe -ArgumentList ('"' + $cands[$list.SelectedIndex].Path + '"') })
  $bv.Add_Click({ $global:uca_chosen = $cands[$list.SelectedIndex].Path; $f.Close() })
  $bc.Add_Click({ $global:uca_chosen = $null; $f.Close() })
  $bu.Add_Click({
    $p = Pick-Folder
    if ($p) { if (Get-ExtInfo $p) { $global:uca_chosen = $p; $f.Close() } else { [void][System.Windows.Forms.MessageBox]::Show((T "Ce dossier ne contient pas l'extension My UCA (pas de manifest.json). Choisis le dossier chargé dans chrome://extensions." "This folder does not contain the My UCA extension (missing manifest.json). Choose the folder loaded in chrome://extensions."), 'My UCA') } }
  })
  $f.AcceptButton = $bv; $f.CancelButton = $bc
  $f.Controls.AddRange(@($t, $s, $list, $info, $note, $tool, $bo, $bu, $bc, $bv))
  Use-AutoTest $f $(if ($env:MYUCA_SHOTCANCEL -eq '1') { $bc } else { $bv }) 'choix'
  [void]$f.ShowDialog()
  return $global:uca_chosen
}

try {
  # Essai : seulement le bouton « Ouvrir la page des extensions », sans rien mettre a jour.
  if ($env:MYUCA_OPENTEST) { Write-Output ("ouverture " + $env:MYUCA_OPENTEST + " : " + (Open-ExtensionsPage $env:MYUCA_OPENTEST)); exit 0 }
  if ($env:MYUCA_UNINSTALL -ne '1') { Write-Journal 'vérification de l''outil'; Show-Progress; Confirm-LatestPilot; Remove-OldPilots; Close-Progress }
  if ($env:MYUCA_UNINSTALL -eq '1') { Uninstall-Pilot; Show-Result 'info' (T 'Pilote désinstallé' 'Updater uninstalled') (T "Le bouton de l'extension ne pourra plus ouvrir l'outil tant que tu ne le relances pas." "The extension button will no longer open the updater until you run it again."); exit 0 }
  Write-Journal 'recherche du dossier'
  $tmp = Join-Path $env:TEMP ('myuca-' + [guid]::NewGuid().ToString('N'))
  $pk = @{}
  $script:publishedVersion = $null
  function Format-ByteSize([long]$b) {
    if ($b -ge 1MB) { return ([Math]::Round($b / 1MB, 2).ToString([Globalization.CultureInfo]::InvariantCulture) + (T ' Mo (' ' MB (') + $b + (T ' octets)' ' bytes)')) }
    if ($b -ge 1KB) { return ([Math]::Round($b / 1KB, 1).ToString([Globalization.CultureInfo]::InvariantCulture) + (T ' Ko (' ' KB (') + $b + (T ' octets)' ' bytes)')) }
    return ([string]$b + (T ' octets' ' bytes'))
  }
  function Get-PublishedVersion {
    $mUrls = @()
    if ($env:MYUCA_URL_MANIFEST) { $mUrls += $env:MYUCA_URL_MANIFEST }
    elseif ($env:MYUCA_URL -match '^(https?://[^/]+(?:/[^/]+)*)/extension/uca-extension-') { $mUrls += ($Matches[1] + '/manifest.json') }
    elseif ($env:MYUCA_URL -match '^(https?://[^/]+/)') { $mUrls += ($Matches[1] + 'manifest.json') }
    foreach ($mu in $mUrls) {
      try {
        $req = [System.Net.HttpWebRequest]::Create($mu + $(if ($mu -match '\?') { '&t=' } else { '?t=' }) + [DateTime]::UtcNow.Ticks)
        $req.Timeout = 10000; $req.UserAgent = 'MyUCA-pilot'
        $resp = $req.GetResponse()
        $sr = New-Object IO.StreamReader($resp.GetResponseStream(), [Text.Encoding]::UTF8)
        $raw = $sr.ReadToEnd(); $sr.Close(); $resp.Close()
        $mj = $raw | ConvertFrom-Json
        if ($mj -and ([string]$mj.version) -match '^\d+(?:\.\d+){1,3}$') { return [string]$mj.version }
      } catch { }
    }
    return $null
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
  function Download-WithResume([string]$url, [string]$zipOut, [string]$key, [string]$targetHint) {
    $cacheDir = Join-Path $env:LOCALAPPDATA 'MyUCA\cache'
    New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
    $part = Join-Path $cacheDir ($key + '.zip.part')
    $metaFile = $part + '.meta'
    [long]$remoteLen = -1
    [string]$remoteTag = ''
    try {
      $hreq = [System.Net.HttpWebRequest]::Create($url)
      $hreq.Method = 'HEAD'; $hreq.Timeout = 15000; $hreq.UserAgent = 'MyUCA-pilot'
      $hresp = $hreq.GetResponse()
      if ($hresp.ContentLength -gt 0) { $remoteLen = [long]$hresp.ContentLength }
      $remoteTag = ([string]$hresp.Headers['ETag']) + '|' + ([string]$hresp.Headers['Last-Modified']) + '|' + $remoteLen
      $hresp.Close()
    } catch { }
    if ($remoteLen -gt 0) {
      Write-Host (T ("Taille du paquet : " + (Format-ByteSize $remoteLen)) ("Package size: " + (Format-ByteSize $remoteLen)))
    }
    Assert-FreeSpace @($cacheDir, $env:TEMP, $targetHint) ([Math]::Max(0, $remoteLen))
    [long]$existing = 0
    if (Test-Path -LiteralPath $part -PathType Leaf) {
      $savedTag = if (Test-Path -LiteralPath $metaFile) { (Get-Content -LiteralPath $metaFile -Raw).Trim() } else { '' }
      if ($remoteTag -and $savedTag -and $savedTag -ne $remoteTag) {
        Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
      } else {
        $existing = (Get-Item -LiteralPath $part).Length
      }
    }
    if ($remoteLen -gt 0 -and $existing -eq $remoteLen) {
      Copy-Item -LiteralPath $part -Destination $zipOut -Force
      return
    }
    if ($remoteLen -gt 0 -and $existing -gt $remoteLen) {
      Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
      $existing = 0
    }
    if ($remoteTag) { Set-Content -LiteralPath $metaFile -Value $remoteTag -Encoding ASCII }
    $append = $false
    $req = [System.Net.HttpWebRequest]::Create($url)
    $req.Timeout = 60000; $req.ReadWriteTimeout = 30000; $req.UserAgent = 'MyUCA-pilot'
    if ($existing -gt 0) {
      Write-Host (T ("Reprise du telechargement coupe (" + (Format-ByteSize $existing) + ")...") ("Resuming interrupted download (" + (Format-ByteSize $existing) + ")..."))
      $req.AddRange($existing)
    }
    $resp = $null
    try {
      $resp = $req.GetResponse()
    } catch [System.Net.WebException] {
      $wr = $_.Exception.Response
      if ($wr -and ([int]$wr.StatusCode -eq 416) -and $existing -gt 0) {
        $wr.Close()
        Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
        $existing = 0
        $req = [System.Net.HttpWebRequest]::Create($url); $req.Timeout = 60000; $req.ReadWriteTimeout = 30000; $req.UserAgent = 'MyUCA-pilot'
        $resp = $req.GetResponse()
      } else { throw }
    }
    if ([int]$resp.StatusCode -eq 206) { $append = $true }
    $in = $resp.GetResponseStream()
    $mode = if ($append) { [IO.FileMode]::Append } else { [IO.FileMode]::Create }
    $out = New-Object IO.FileStream($part, $mode, [IO.FileAccess]::Write)
    [long]$gotTotal = if ($append) { $existing } else { 0 }
    try {
      $buf = New-Object byte[] 65536
      while (($n = $in.Read($buf, 0, $buf.Length)) -gt 0) { $out.Write($buf, 0, $n); $gotTotal += $n }
    } finally {
      $out.Flush(); $out.Close(); $in.Close(); $resp.Close()
    }
    if ($remoteLen -gt 0 -and $gotTotal -lt $remoteLen) {
      throw (T ("Telechargement interrompu ($gotTotal / $remoteLen octets) : relance pour reprendre.") ("Download interrupted ($gotTotal / $remoteLen bytes): run again to resume."))
    }
    Copy-Item -LiteralPath $part -Destination $zipOut -Force
  }
  function Get-Pkg([bool]$ff, [string]$targetHint = '') {
    $key = if ($ff) { 'ff' } else { 'ch' }
    if ($pk.ContainsKey($key)) { return $pk[$key] }
    if (-not (Test-Path -LiteralPath $tmp)) { New-Item -ItemType Directory -Path $tmp | Out-Null }
    $url = if ($ff) { $env:MYUCA_URL_FF } else { $env:MYUCA_URL }
    Write-Journal 'téléchargement'
    Write-Host (T ("Telechargement de la mise a jour (" + $(if ($ff) { 'Firefox' } else { 'Chrome / Edge / Brave' }) + ")...") ("Downloading update (" + $(if ($ff) { 'Firefox' } else { 'Chrome / Edge / Brave' }) + ")..."))
    $zip = Join-Path $tmp ($key + '.zip')
    Download-WithResume $url $zip $key $targetHint
    if (-not (Test-PackageSignature $zip ($url + '.sig?t=' + [DateTime]::UtcNow.Ticks))) {
      $part = Join-Path (Join-Path $env:LOCALAPPDATA 'MyUCA\cache') ($key + '.zip.part')
      Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
      throw (T "Paquet refuse : il n'a pas la signature du projet. Rien n'a ete modifie." "Package refused: invalid project signature. Nothing was modified.")
    }
    $cachePart = Join-Path (Join-Path $env:LOCALAPPDATA 'MyUCA\cache') ($key + '.zip.part')
    Remove-Item -LiteralPath $cachePart, ($cachePart + '.meta') -Force -ErrorAction SilentlyContinue
    $x = Join-Path $tmp ('x' + $key)
    Expand-Archive -LiteralPath $zip -DestinationPath $x -Force
    $nm = Join-Path $x 'manifest.json'
    if (-not (Test-Path -LiteralPath $nm)) { throw (T "ZIP invalide : pas de manifest.json" "Invalid ZIP: missing manifest.json") }
    $nw = (Get-Content -LiteralPath $nm -Raw -Encoding UTF8 | ConvertFrom-Json)
    if ($nw.name -notmatch 'UCA') { throw (T "ZIP inattendu (nom : $($nw.name))" "Unexpected ZIP (name: $($nw.name))") }
    $pk[$key] = $x
    return $x
  }
  $script:publishedVersion = Get-PublishedVersion
  if ($script:publishedVersion) {
    Write-Host (T ("Version publiee lue : " + $script:publishedVersion) ("Published version read: " + $script:publishedVersion))
  }
  $dest = $null
  $mine = $null
  if ($env:MYUCA_ARGDEST) {
    # dossier donné explicitement : pas de recherche ni de confirmation
    Add-Cand (Resolve-ExtDir $env:MYUCA_ARGDEST) 'dossier indiqué'
    if ($cands.Count -eq 0) { Show-Result 'error' (T 'Extension introuvable' 'Extension not found') ((T "Pas d'extension My UCA à mettre à jour dans : " "No My UCA extension to update in: ") + $env:MYUCA_ARGDEST); End-Journal 'échec (code 2)' 'Extension introuvable dans le dossier indiqué'; exit 2 }
    $dest = $cands[0].Path
  } else {
    $mine = if ($env:MYUCA_ID) { Find-ById $env:MYUCA_ID } else { $null }
    if ($mine) {
      Add-Cand $mine.Path $mine.Origin
      Write-Host (T ("Dossier de ton extension, lu dans la configuration du navigateur (" + $mine.Origin + ").") ("Extension folder found from browser configuration (" + $mine.Origin + ")."))
    } else {
      # Les dossiers que les navigateurs chargent passent AVANT la memoire : sinon on mettrait a jour un dossier que
      # personne ne charge, et l'extension resterait a l'ancienne version.
      Find-InBrowsers
      Limit-ToBrowser
      # La memoire et le dossier du script ne servent QUE si aucun navigateur ne charge l'extension : sinon ils
      # ajouteraient des dossiers fantomes a la liste.
      if ($cands.Count -eq 0) {
        if ($env:MYUCA_CFG -and (Test-Path -LiteralPath $env:MYUCA_CFG)) { Add-Cand ((Get-Content -LiteralPath $env:MYUCA_CFG -Raw).Trim()) 'dossier utilisé la dernière fois' }
        Add-Cand $env:MYUCA_SELFDIR 'dossier de ce script'
      }
    }
    if ($cands.Count -eq 0) {
      Write-Host (T "Je n'ai pas retrouve l'extension automatiquement." "Could not find the extension folder automatically.")
      if ($auto) { End-Journal 'échec (code 2)' 'Extension non retrouvée automatiquement'; exit 2 }
      if ($GUI) { [void][System.Windows.Forms.MessageBox]::Show((T "Je n'ai pas retrouvé l'extension toute seule. Choisis son dossier (celui affiché dans chrome://extensions, « Details »)." "Could not locate the extension automatically. Choose its folder (shown under chrome://extensions > Details)."), (T 'Mise a jour de My UCA' 'My UCA Update')) }
      $p = Pick-Folder
      if (-not $p) { End-Journal 'annulé' ''; exit 3 }
      Add-Cand $p 'dossier choisi'
      if ($cands.Count -eq 0) { Show-Result 'error' (T 'Extension introuvable' 'Extension not found') (T "Ce dossier ne contient pas l'extension My UCA (pas de manifest.json)." "This folder does not contain the My UCA extension (missing manifest.json)."); End-Journal 'échec (code 2)' 'Dossier choisi sans extension My UCA'; exit 2 }
      $dest = $cands[0].Path
    } elseif ($auto -or $mine) {
      $dest = $cands[0].Path
      Write-Host ("Dossier detecte : " + $dest + "  (" + (Names-For $dest ([bool](Get-ExtInfo $dest).browser_specific_settings)) + ")")
    } else {
      Write-Host (T ("Dossier(s) detecte(s) : " + $cands.Count + " - confirme dans la fenetre.") ("Folder(s) detected: " + $cands.Count + " - confirm in the window."))
      Show-Progress
      $latest = if ($script:publishedVersion) { $script:publishedVersion } else { [string](Get-Content -LiteralPath (Join-Path (Get-Pkg $cands[0].Firefox $cands[0].Path) 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version }
      Close-Progress
      Write-Journal 'confirmation'
      $dest = Show-Confirm $latest
      if (-not $dest) { End-Journal 'annulé' ''; exit 3 }
    }
  }

  # Ce dossier est-il charge par un navigateur ? Sinon on le dira clairement a la fin.
  $loadedDest = $false
  foreach ($c in $cands) { if ($c.Path -ieq $dest -and ($c.Browsers.Count -gt 0 -or $c.Origin -like '*profil*')) { $loadedDest = $true } }

  # memorise le dossier pour la prochaine fois
  if ($env:MYUCA_CFG) { New-Item -ItemType Directory -Force -Path (Split-Path $env:MYUCA_CFG -Parent) | Out-Null; Set-Content -LiteralPath $env:MYUCA_CFG -Value $dest -Encoding ASCII }

  $script:jrFolder = $dest
  $script:jr.browser = (@($cands | ForEach-Object { $_.Browsers }) | Select-Object -Unique) -join ', '
  Write-Journal 'dossier trouvé'
  Start-Heartbeat $dest
  Show-Progress
  Install-Pilot

  # cibles : le dossier choisi + les dossiers des autres navigateurs rangés a cote (extension_uca_chrome / _edge / _firefox...)
  $targets = New-Object System.Collections.ArrayList
  [void]$targets.Add($dest)
  if (-not $env:MYUCA_ARGDEST -and -not $env:MYUCA_BROWSER) {
    $par = Split-Path $dest -Parent
    if ($par) {
      foreach ($sd in (Get-ChildItem -LiteralPath $par -Directory -ErrorAction SilentlyContinue)) {
        if ($sd.FullName -ieq $dest) { continue }
        if ((Leaf-Browser $sd.FullName) -and (Get-ExtInfo $sd.FullName)) { [void]$targets.Add($sd.FullName); Write-Host ("Autre navigateur detecte : " + $sd.FullName) }
      }
    }
    $destFF = [bool](Get-ExtInfo $dest).browser_specific_settings
    $haveOther = $false; foreach ($t in $targets) { if ([bool](Get-ExtInfo $t).browser_specific_settings -ne $destFF) { $haveOther = $true } }
    if (-not $haveOther) { foreach ($c in $cands) { if ($c.Firefox -ne $destFF -and $targets -notcontains $c.Path) { [void]$targets.Add($c.Path); Write-Host ("Autre navigateur detecte : " + $c.Path); break } } }
  }
  $anyFF = $false; $chNames = @(); $first = $true; $firstVersion = $null
  foreach ($t in $targets) {
    $ff = [bool](Get-ExtInfo $t).browser_specific_settings
    $old = (Get-Content -LiteralPath (Join-Path $t 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json)
    $vOld = ConvertTo-Ver $old.version
    if (-not $vOld) {
      $msg = T ("La version de l'extension installee (« " + [string]$old.version + " ») est illisible : rien n'a ete modifie. Corrige ou supprime le manifest.json de ce dossier, puis relance.") ("The installed extension version (« " + [string]$old.version + " ») is unreadable: nothing was modified. Fix or delete this folder's manifest.json, then run again.")
      Write-Host $msg
      throw $msg
    }
    $vPublished = ConvertTo-Ver $script:publishedVersion
    if ($vPublished -and ($vPublished -lt $vOld)) {
      $msg = T ("Refusee : la version publiee ($($script:publishedVersion)) est plus ancienne que la version installee ($($old.version)), meme avec /force.") ("Refused: published version ($($script:publishedVersion)) is older than installed version ($($old.version)), even with /force.")
      Write-Host $msg
      throw $msg
    }
    $x = Get-Pkg $ff $t
    $new = (Get-Content -LiteralPath (Join-Path $x 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json)
    $names = Names-For $t $ff
    $script:jr.before = [string]$old.version
    $script:jr.browser = $names
    Write-Host ""
    Write-Host ((T "Dossier : " "Folder: ") + $t + "  (" + $names + ")")
    Write-Host ((T "Version installee : " "Installed version: ") + $old.version + (T "   Derniere version : " "   Latest version: ") + $new.version)
    $vNew = ConvertTo-Ver $new.version
    if (-not $vNew) { throw (T ("La version du paquet telecharge (« " + [string]$new.version + " ») est illisible : rien n'a ete modifie.") ("The downloaded package version (« " + [string]$new.version + " ») is unreadable: nothing was modified.")) }
    if ($vNew -lt $vOld) {
      $msg = T ("Refusee : la version du paquet ($($new.version)) est plus ancienne que la version installee ($($old.version)), meme avec /force.") ("Refused: package version ($($new.version)) is older than installed version ($($old.version)), even with /force.")
      Write-Host $msg
      throw $msg
    }
    if ($vNew -le $vOld -and $env:MYUCA_FORCE -ne '1') {
      Write-Host (T "Deja a jour (utilise /force pour reinstaller quand meme)." "Already up to date (use /force to reinstall anyway).")
      [void]$script:results.Add(((T "Déjà à jour : version " "Already up to date: version ") + $old.version + "  (" + $names + ")`r`n" + $t))
    } else {
      Write-Journal 'copie des fichiers'
      Update-Folder $x $t $old.version
      Get-ChildItem -LiteralPath $t -Recurse -Force -File -ErrorAction SilentlyContinue | Where-Object { 'desktop.ini','Thumbs.db','.DS_Store' -contains $_.Name } | ForEach-Object { try { $_.Attributes = 'Normal'; Remove-Item -LiteralPath $_.FullName -Force } catch {} }
      # On relit le disque : on n'annonce une reussite que si la version a vraiment change.
      $now = [string](Get-ExtInfo $t).version
      if ($now -ne [string]$new.version) { throw ((T "le dossier est reste en version " "folder remained at version ") + $now + (T " au lieu de " " instead of ") + $new.version) }
      $script:jr.after = [string]$new.version
      Write-Host ("OK : " + $old.version + " -> " + $new.version)
      [void]$script:results.Add(((T "Mise à jour : " "Updated: ") + $old.version + "  ->  " + $new.version + "  (" + $names + ")`r`n" + $t))
      $script:changed = $true
    }
    if ($ff) { $anyFF = $true } else { $chNames += ($names -split ', ') }
    if ($first) { $firstVersion = (Get-ExtInfo $t).version; $first = $false }
  }
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  Stop-Heartbeat 'termine'
  $script:jr.step = 'terminé'
  End-Journal 'réussi' ''
  if ($env:MYUCA_VERSION -and $firstVersion -ne $env:MYUCA_VERSION) { Write-Host (T ("Remarque : la version attendue etait " + $env:MYUCA_VERSION + ", le dossier contient maintenant " + $firstVersion + ".") ("Note: expected version was " + $env:MYUCA_VERSION + ", folder now has " + $firstVersion + ".")) }
  if ($loadedDest) { Open-InBrowser $firstVersion }
  else {
    Write-Host ""
    Write-Host ((T "ATTENTION : je n'ai pas trouve ce dossier parmi ceux que tes navigateurs chargent : " "WARNING: this folder was not found among those loaded by your browsers: ") + $dest)
    Write-Host (T "Si ton extension reste a l'ancienne version, ouvre chrome://extensions, ""Details"", et compare le dossier affiche." "If your extension remains outdated, open chrome://extensions > Details and compare the folder path.")
  }
  Write-Host ""
  $opens = @()
  if ($chNames.Count -gt 0) {
    Write-Host (T "Pour appliquer la mise a jour : dans chrome://extensions (edge://extensions, brave://extensions), clique sur ""Recharger"" (fleche ronde)" "To apply the update: in chrome://extensions (edge://extensions, brave://extensions), click ""Reload""")
    Write-Host (T "sur la carte de l'extension. Elle se recharge aussi toute seule a la prochaine verification." "on the extension card. It also reloads automatically at the next check.")
    foreach ($n in ($chNames | Select-Object -Unique)) { switch -Wildcard ($n) { 'Edge' { $opens += ,@('msedge', 'edge://extensions') } 'Brave' { $opens += ,@('brave', 'brave://extensions') } 'Vivaldi' { $opens += ,@('vivaldi', 'vivaldi://extensions') } 'Chromium' { $opens += ,@('chrome', 'chrome://extensions') } 'Chrome*' { $opens += ,@('chrome', 'chrome://extensions') } } }
  }
  if ($anyFF) {
    Write-Host (T "Firefox : ouvre about:debugging#/runtime/this-firefox et clique sur ""Recharger"" sur la carte de l'extension." "Firefox: open about:debugging#/runtime/this-firefox and click ""Reload"" on the extension card.")
  }
  if ($GUI) {
    $openNames = @($chNames); if ($anyFF) { $openNames += 'Firefox' }
    $script:openChoices = @(Get-OpenChoices $openNames)
    $text = ($script:results -join "`r`n`r`n")
    if ($script:changed) { $text += "`r`n`r`n" + (T "Dernière étape : dans chrome://extensions, clique sur la flèche ronde « Recharger » de My UCA (sinon l'extension le fait toute seule à sa prochaine vérification)." "Last step: in chrome://extensions, click Reload on My UCA (or it reloads automatically at the next check).") }
    if ($script:backups.Count) { $text += "`r`n`r`n" + (T "Copie de sécurité des anciens fichiers : " "Backup of previous files: ") + ($script:backups -join ', ') }
    if (-not $loadedDest) { $text += "`r`n`r`n" + (T "ATTENTION : aucun navigateur ne charge ce dossier. Compare avec le dossier affiché dans chrome://extensions, « Détails »." "WARNING: no browser loads this folder. Compare with the path in chrome://extensions > Details.") }
    if ($script:changed) { Show-Result 'ok' ((T "Extension mise à jour en version " "Extension updated to version ") + $firstVersion) $text }
    else { Show-Result 'info' ((T "Aucun changement : tu es déjà en version " "No change: already at version ") + $firstVersion) $text }
  }
  if ($anyFF -and $chNames.Count -gt 0) { exit 11 }
  if ($anyFF) { exit 10 }
  exit 0
} catch {
  Write-Host ((T "Erreur : " "Error: ") + $_.Exception.Message)
  Stop-Heartbeat 'erreur'
  End-Journal 'échec (code 1)' $_.Exception.Message
  Show-Result 'error' (T 'La mise à jour a échoué' 'Update failed') ($_.Exception.Message + "`r`n`r`n" + (T "Si une copie de sécurité a été faite, elle est indiquée dans « Voir le détail »." "If a backup was saved, it is shown under ""Show details""."))
  exit 1
}
