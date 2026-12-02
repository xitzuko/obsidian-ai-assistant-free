# morning-auto.ps1
# Corre la rutina "morning" con Gemini CLI sin supervisión, una vez al día, al iniciar sesión en Windows.
# La dispara la tarea programada "Assistant - Morning" (créala con Scripts/install-morning-task.ps1).
# Log: Scripts/logs/morning-YYYY-MM-DD.log
# Gemini solo puede editar archivos (approval-mode auto_edit); los comandos de git los corre este script.

param(
    [string]$Language = 'español'   # idioma del briefing
)

$ErrorActionPreference = 'Stop'
$vault = Split-Path $PSScriptRoot -Parent
$vaultName = Split-Path $vault -Leaf
$today = Get-Date -Format 'yyyy-MM-dd'
$logDir = Join-Path $vault 'Scripts\logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir "morning-$today.log"
$marker = Join-Path $logDir "morning-$today.done"
$openNote = "obsidian://open?vault=$([uri]::EscapeDataString($vaultName))&file=Daily%2F$today"

# Una vez al día: si hoy ya corrió bien, no hace nada.
if (Test-Path $marker) { exit 0 }

# Da tiempo a Windows y a la red después de iniciar sesión.
Start-Sleep -Seconds 45

$gemini = (Get-Command gemini.cmd -ErrorAction SilentlyContinue).Source   # .cmd: gemini.ps1 puede estar bloqueado
if (-not $gemini) { $gemini = Join-Path $env:APPDATA 'npm\gemini.cmd' }
if (-not (Test-Path $gemini)) { "gemini CLI no encontrado (npm install -g @google/gemini-cli)" | Out-File $log -Append -Encoding utf8; exit 1 }

Set-Location $vault
$useGit = (Test-Path (Join-Path $vault '.git')) -and (git remote)

# Si usas git en varias PCs: trae primero los cambios de la otra.
if ($useGit) { git pull --rebase 2>&1 | Out-File $log -Append -Encoding utf8 }

# Si otra PC ya hizo el morning de hoy, solo abre la nota.
$note = Join-Path $vault "Daily\$today.md"
if ((Test-Path $note) -and (Select-String -Path $note -Pattern '^## .*Briefing' -Quiet)) {
    "[$(Get-Date -Format 'HH:mm:ss')] el briefing ya existe; se omite" | Out-File $log -Append -Encoding utf8
    New-Item -ItemType File -Force $marker | Out-Null
    Start-Process $openNote
    exit 0
}

# Corre aquí el chequeo del wiki y pásale el resultado a Gemini (sin supervisión no puede correr comandos).
$wikiStatus = (& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $vault 'Scripts\wiki-status.ps1') 2>&1 | Out-String).Trim()

$prompt = @"
morning

Output of Scripts/wiki-status.ps1 (already run for you; do not run it again):
$wikiStatus

Run the "morning" routine from GEMINI.md exactly. This is an unattended run at startup:
- Do not ask questions. Where the routine says to offer or ask (e.g. ingest raw files), just mention it in the briefing.
- Write the full briefing (top 3 priorities, overdue, birthdays within 7 days, the thing I'm likely forgetting,
  pending raw files) at the TOP of today's Daily note under a heading "## Briefing (auto)". Keep it short.
- LANGUAGE: write the briefing and any task text you add ENTIRELY IN $($Language.ToUpper()).
- Do not delete or rewrite anything else in my notes.
- Do not run shell commands or git; only read and edit files. The script commits for you.
"@

"[$(Get-Date -Format 'HH:mm:ss')] inicio" | Out-File $log -Append -Encoding utf8
# El prompt va por stdin (un argumento de varias líneas se rompe al pasar por gemini.cmd).
$OutputEncoding = New-Object Text.UTF8Encoding($false)
$prompt | & $gemini --approval-mode auto_edit 2>&1 | Out-File $log -Append -Encoding utf8
$code = $LASTEXITCODE
"[$(Get-Date -Format 'HH:mm:ss')] exit $code" | Out-File $log -Append -Encoding utf8

if ($code -eq 0) {
    if ($useGit) {
        git add -A 2>&1 | Out-File $log -Append -Encoding utf8
        git commit -m "morning: $today (auto)" 2>&1 | Out-File $log -Append -Encoding utf8
        git push 2>&1 | Out-File $log -Append -Encoding utf8
    }
    New-Item -ItemType File -Force $marker | Out-Null
    Start-Process $openNote
}
