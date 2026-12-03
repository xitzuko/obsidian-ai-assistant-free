# install.ps1 - Instalador automatico del asistente personal (Obsidian + IA).
#
# Uso, en PowerShell normal (no hace falta admin):
#   irm https://raw.githubusercontent.com/xitzuko/obsidian-ai-assistant-free/main/install.ps1 | iex
#
# Que hace:
#   1. Descarga la plantilla del vault en la carpeta que elijas (nunca escribe en una carpeta con archivos).
#   2. Deja Obsidian configurado: plugins Templater, Dataview y Tasks, notas diarias y adjuntos.
#   3. Instala lo que falte con winget: Obsidian y Node.js + Gemini CLI.
#   4. Opcional: el "morning" automatico al iniciar sesion.
#
# Opciones (si lo corres como archivo):  .\install.ps1 -Path D:\MiVault -SkipApps -NoMorning
# Este archivo es ASCII a proposito (PowerShell 5.1 lee mal los acentos sin BOM).
param(
  [string]$Path,
  [switch]$SkipApps,     # no instalar programas, solo crear el vault
  [switch]$NoMorning,    # no preguntar por el morning automatico
  [switch]$NoOpen        # no abrir Obsidian al final
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Edition = 'free'   # pro | free
$Repo    = 'xitzuko/obsidian-ai-assistant-free'
$AiName  = if ($Edition -eq 'pro') { 'Claude Code' } else { 'Gemini CLI' }
$AiCmd   = if ($Edition -eq 'pro') { 'claude' } else { 'gemini' }

function Say([string]$t, [string]$c = 'Gray') { Write-Host $t -ForegroundColor $c }
function Step([string]$t) { Write-Host ''; Write-Host "==> $t" -ForegroundColor Cyan }
function Ask([string]$q, [string]$def) {
  $a = Read-Host "$q [$def]"
  if ([string]::IsNullOrWhiteSpace($a)) { $def } else { $a.Trim() }
}
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Has([string]$cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Install-App([string]$id, [string]$name) {
  if (-not (Has 'winget')) { Say "  winget no esta disponible. Instala $name a mano." 'Yellow'; return }
  Say "  Instalando $name con winget..."
  & winget install --id $id -e --source winget
  Refresh-Path
}

Say ''
Say "  Asistente personal con Obsidian + $AiName" 'Green'
Say "  Edicion: $Edition   Plantilla: github.com/$Repo"

# ---- 1. Carpeta --------------------------------------------------------------
Step 'Carpeta del vault'
if (-not $Path) { $Path = Ask 'Donde lo creo?' (Join-Path $env:USERPROFILE 'Asistente') }
$Path = [IO.Path]::GetFullPath($Path)
if ((Test-Path -LiteralPath $Path) -and (Get-ChildItem -LiteralPath $Path -Force | Select-Object -First 1)) {
  Say "  $Path ya existe y tiene archivos. No toco nada; elige otra carpeta." 'Red'
  return
}
New-Item -ItemType Directory -Force -Path $Path | Out-Null

# ---- 2. Plantilla ---------------------------------------------------------------
Step 'Descargando la plantilla'
$tmp = Join-Path $env:TEMP ('asistente-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  $zip = Join-Path $tmp 'repo.zip'
  Invoke-WebRequest -UseBasicParsing "https://github.com/$Repo/archive/refs/heads/main.zip" -OutFile $zip
  Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force
  $src = Get-ChildItem -LiteralPath $tmp -Directory | Select-Object -First 1
  Get-ChildItem -LiteralPath $src.FullName -Force | Where-Object { $_.Name -ne 'install.ps1' } |
    Move-Item -Destination $Path
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
Say "  Plantilla en $Path" 'Green'

# ---- 3. Obsidian: configuracion y plugins ------------------------------------
Step 'Configurando Obsidian'
$obs = Join-Path $Path '.obsidian'
New-Item -ItemType Directory -Force -Path (Join-Path $obs 'plugins') | Out-Null
$utf8 = New-Object Text.UTF8Encoding($false)
function Put([string]$rel, [string]$text) { [IO.File]::WriteAllText((Join-Path $obs $rel), $text, $utf8) }

$plugins = @(
  @{ id = 'templater-obsidian';    repo = 'SilentVoid13/Templater' },
  @{ id = 'dataview';              repo = 'blacksmithgu/obsidian-dataview' },
  @{ id = 'obsidian-tasks-plugin'; repo = 'obsidian-tasks-group/obsidian-tasks' }
)
$ok = @()
foreach ($p in $plugins) {
  $dir = Join-Path $obs "plugins\$($p.id)"
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  try {
    foreach ($f in 'main.js', 'manifest.json') {
      Invoke-WebRequest -UseBasicParsing "https://github.com/$($p.repo)/releases/latest/download/$f" -OutFile (Join-Path $dir $f)
    }
    try { Invoke-WebRequest -UseBasicParsing "https://github.com/$($p.repo)/releases/latest/download/styles.css" -OutFile (Join-Path $dir 'styles.css') } catch {}
    $ok += $p.id
    Say "  Plugin $($p.id) listo"
  } catch {
    Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
    Say "  No pude bajar $($p.id); instalalo desde Obsidian (Community plugins)." 'Yellow'
  }
}
Put 'community-plugins.json' ('[' + (($ok | ForEach-Object { '"' + $_ + '"' }) -join ',') + ']')
Put 'daily-notes.json' '{"folder":"Daily","format":"YYYY-MM-DD","template":"Templates/Nota diaria"}'
Put 'app.json' '{"attachmentFolderPath":"Raw/assets","alwaysUpdateLinks":true}'
# Dashboard.md usa consultas dataviewjs; el snippet asistente-hud le da estilo.
if ($ok -contains 'dataview') { Put 'plugins\dataview\data.json' '{"enableDataviewJs":true,"enableInlineDataviewJs":false}' }
Put 'appearance.json' '{"enabledCssSnippets":["asistente-hud"]}'
if ($ok -contains 'templater-obsidian') {
  Put 'plugins\templater-obsidian\data.json' '{"templates_folder":"Templates","trigger_on_file_creation":true}'
}

# Registra el vault en Obsidian para poder abrirlo directo (solo si Obsidian esta cerrado).
$vaultName = Split-Path $Path -Leaf
$registered = $false
try {
  if (-not $NoOpen -and -not (Get-Process Obsidian -ErrorAction SilentlyContinue)) {
    $cfgDir = Join-Path $env:APPDATA 'obsidian'
    $cfg = Join-Path $cfgDir 'obsidian.json'
    $json = if (Test-Path -LiteralPath $cfg) { [IO.File]::ReadAllText($cfg) | ConvertFrom-Json } else { [pscustomobject]@{} }
    if (-not $json.vaults) { $json | Add-Member -NotePropertyName vaults -NotePropertyValue ([pscustomobject]@{}) -Force }
    $id = [guid]::NewGuid().ToString('N').Substring(0, 16)
    $ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $json.vaults | Add-Member -NotePropertyName $id -NotePropertyValue ([pscustomobject]@{ path = $Path; ts = $ts }) -Force
    New-Item -ItemType Directory -Force -Path $cfgDir | Out-Null
    [IO.File]::WriteAllText($cfg, (ConvertTo-Json -InputObject $json -Depth 6 -Compress), $utf8)
    $registered = $true
  }
} catch { $registered = $false }

# ---- 4. Programas ---------------------------------------------------------------
if (-not $SkipApps) {
  Step 'Programas'
  $obsExe = Join-Path $env:LOCALAPPDATA 'Programs\obsidian\Obsidian.exe'
  if (Test-Path -LiteralPath $obsExe) { Say '  Obsidian ya esta instalado.' } else { Install-App 'Obsidian.Obsidian' 'Obsidian' }

  if ($Edition -eq 'pro') {
    if ((Has 'claude') -or (Test-Path (Join-Path $env:USERPROFILE '.local\bin\claude.exe'))) { Say '  Claude Code ya esta instalado.' }
    else {
      Say '  Instalando Claude Code (instalador oficial de claude.ai)...'
      Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
      Refresh-Path
    }
  } else {
    if (-not (Has 'node')) { Install-App 'OpenJS.NodeJS.LTS' 'Node.js LTS' }
    if (Has 'gemini') { Say '  Gemini CLI ya esta instalado.' }
    elseif (Has 'npm.cmd') {
      # npm.cmd, no npm: npm.ps1 lo bloquea la politica de scripts por defecto de Windows
      Say '  Instalando Gemini CLI (npm)...'
      & npm.cmd install -g '@google/gemini-cli'
      Refresh-Path
    } else { Say '  No encontre npm. Cierra y abre PowerShell y corre: npm.cmd install -g @google/gemini-cli' 'Yellow' }
  }
}

# npm instala "gemini" como script de PowerShell (gemini.ps1). Windows bloquea los scripts por defecto,
# asi que escribir "gemini" daria el error "running scripts is disabled". Se pregunta antes de cambiar nada.
if ($Edition -eq 'free') {
  $eff = [string](Get-ExecutionPolicy)
  if (@('Restricted', 'AllSigned', 'Undefined') -contains $eff) {
    Step 'Permiso para scripts de PowerShell'
    Say '  Windows bloquea los scripts de PowerShell y "gemini" es uno (lo instala npm).'
    Say '  Opcion recomendada: RemoteSigned solo para tu usuario. Permite scripts instalados en tu PC;'
    Say '  los descargados de internet siguen necesitando firma. No requiere admin.'
    if ((Ask 'Lo cambio? (s/n)' 's') -match '^[sSyY]') {
      try {
        Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned -Force
        Say '  Listo: politica RemoteSigned para tu usuario.' 'Green'
      } catch { Say '  No se pudo cambiar (quiza una politica de la empresa). Usa "gemini.cmd" en lugar de "gemini".' 'Yellow'; $AiCmd = 'gemini.cmd' }
    } else { Say '  Ok, no cambio nada. Abre Gemini con "gemini.cmd" en lugar de "gemini".'; $AiCmd = 'gemini.cmd' }
  }
}

# ---- 4b. API key de Gemini (edicion free) -------------------------------------------
# Desde el 2026-06-18 Gemini CLI ya no acepta el login gratis con cuenta de Google; el camino gratis es una
# API key de Google AI Studio. Se guarda en la variable de usuario GEMINI_API_KEY, nunca en el vault.
if ($Edition -eq 'free') {
  Step 'API key de Gemini (gratis, de Google AI Studio)'
  Say '  Gemini CLI ya no deja entrar gratis con la cuenta de Google; ahora usa una API key gratuita.'
  if ((Ask 'La configuro ahora? Abre la pagina de AI Studio (s/n)' 's') -match '^[sSyY]') {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Path 'Scripts\set-gemini-key.ps1')
  } else { Say '  Ok. Hazlo despues con Scripts\set-gemini-key.ps1' }
}

# ---- Enlace hud:// ----------------------------------------------------------------
Step 'Enlace hud://open'
Say '  Abre el dashboard desde el navegador (marcador hud://open), y arranca su servidor si esta apagado.'
Say '  Solo agrega una entrada para tu usuario de Windows; se quita con Scripts\register-hud-link.ps1 -Remove'
if ((Ask 'Lo registro? (s/n)' 's') -match '^[sSyY]') {
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Path 'Scripts\register-hud-link.ps1')
} else { Say '  Ok. Puedes hacerlo despues con Scripts\register-hud-link.ps1' }

# ---- 5. Morning automatico ------------------------------------------------------
if (-not $NoMorning) {
  Step 'Morning automatico'
  Say '  Al iniciar sesion en Windows, la IA escribe tu briefing del dia y abre la nota.'
  Say "  Necesita que antes inicies sesion en $AiName una vez (abajo te digo como)$(if ($Edition -eq 'free') { ' y la API key guardada' })."
  if ((Ask 'Lo activo? (s/n)' 'n') -match '^[sSyY]') {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Path 'Scripts\install-morning-task.ps1')
  } else { Say '  Ok. Puedes activarlo despues con Scripts\install-morning-task.ps1' }
}

# ---- 6. Listo ---------------------------------------------------------------------
Step 'Listo'
Say "  Tu vault: $Path" 'Green'
Say ''
Say '  Siguientes pasos:'
Say "   1. Abre una terminal NUEVA y corre:   cd `"$Path`"; $AiCmd"
Say "      La primera vez te pide iniciar sesion$(if ($Edition -eq 'pro') { ' (Claude Pro/Max o API key de la Console)' } else { ': elige "Use Gemini API Key"' })."
Say '   2. Escribe:   entrevistame para llenar About Me'
Say '   3. Despues:   morning'
Say '   Dashboard: escribe   hud , o abre hud://open en el navegador. En Obsidian: abre la nota Dashboard.'
Say '  En Obsidian, si pregunta "Trust author and enable plugins", elige confiar (los plugins son Templater, Dataview y Tasks).'
if (-not $NoOpen) {
  if ($registered) { Start-Process ('obsidian://open?vault=' + [uri]::EscapeDataString($vaultName)) }
  else { Say '  En Obsidian: "Open folder as vault" y elige la carpeta de arriba.' }
}
