$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$env:PATH = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer;" + $env:PATH
$instPath = & $vswhere -latest -products * -property installationPath
$vcvars = Join-Path $instPath "VC\Auxiliary\Build\vcvars64.bat"
cmd.exe /c "`"$vcvars`" && set" | ForEach-Object {
    if ($_ -match '^([^=]+)=(.*)$') {
        [System.Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process')
    }
}
$env:PATH = ($env:PATH -split ';' | Where-Object { $_ -notmatch 'Git\\usr\\bin$|Git\\bin$' }) -join ';'
python -I -X utf8 package_frontend.py
Set-Location "src-tauri"
cargo tauri build

