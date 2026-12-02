# git-sync.ps1 - Background GitHub sync for the HUD. server.ps1 starts it; not meant to be run by hand.
# 1. Commits only the files the HUD wrote (list in -ListFile), never anything else.
# 2. Fetches; if GitHub has new commits and the tree is clean, rebases onto them. On conflict it aborts the
#    rebase (local commits stay intact, nothing is discarded) and reports "conflict".
# 3. Pushes what is ahead. Never force-pushes.
# Writes the result as JSON to -StateFile. Exit: 0 ok/waiting, 2 conflict/offline/push error, 3 busy (retry), 4 commit failed (retry).
# Keep this file ASCII-only (PowerShell 5.1 reads it as ANSI).
param([string]$ListFile, [string]$StateFile)

$ErrorActionPreference = 'Continue'
$env:GIT_TERMINAL_PROMPT = '0'
$vault = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
Set-Location -LiteralPath $vault
$script:gitOut = ''

function Invoke-Git {
  $out = & git.exe @args 2>&1 | Out-String
  $script:gitOut = $out.Trim()
  return $LASTEXITCODE
}

function Save-State([string]$state, [string]$msg, [int]$code) {
  $head = (& git.exe rev-parse --short HEAD 2>$null | Out-String).Trim()
  if ($msg.Length -gt 400) { $msg = $msg.Substring(0, 400) }
  $obj = [pscustomobject]@{ state = $state; msg = $msg; time = (Get-Date).ToString('s'); head = $head }
  if ($StateFile) { [IO.File]::WriteAllText($StateFile, (ConvertTo-Json -InputObject $obj -Compress), (New-Object Text.UTF8Encoding($false))) }
  exit $code
}

if (Test-Path -LiteralPath '.git\index.lock') { Save-State 'busy' 'git ocupado (Obsidian Git?), reintento' 3 }
if ((Test-Path -LiteralPath '.git\rebase-merge') -or (Test-Path -LiteralPath '.git\rebase-apply') -or (Test-Path -LiteralPath '.git\MERGE_HEAD')) {
  Save-State 'conflict' 'Hay un merge o rebase a medias en el repo. Pidale a su asistente que lo revise.' 2
}

# 1. Commit the HUD's files
$files = @()
if ($ListFile -and (Test-Path -LiteralPath $ListFile)) {
  $files = @([IO.File]::ReadAllLines($ListFile, [Text.Encoding]::UTF8) | Where-Object { $_.Trim() } | Select-Object -Unique)
}
$sent = 0
if ($files.Count) {
  $ok = @()
  foreach ($f in $files) { if ((Invoke-Git add -A -- $f) -eq 0) { $ok += $f } }
  if ($ok.Count) {
    & git.exe diff --cached --quiet -- @ok 2>$null
    if ($LASTEXITCODE -eq 1) {
      $names = ($ok | ForEach-Object { [IO.Path]::GetFileNameWithoutExtension($_) }) -join ', '
      if ($names.Length -gt 60) { $names = $names.Substring(0, 57) + '...' }
      if ((Invoke-Git commit -q -m "hud: $names" -- @ok) -ne 0) {
        if (Test-Path -LiteralPath '.git\index.lock') { Save-State 'busy' 'git ocupado, reintento' 3 }
        Save-State 'error' "commit: $gitOut" 4
      }
      $sent = 1
    }
  }
}

# 2. Pull (rebase) if GitHub is ahead
if ((Invoke-Git fetch -q origin) -ne 0) { Save-State 'offline' 'Sin conexion con GitHub; los cambios quedan en local' 2 }
$behind = [int](& git.exe rev-list --count 'HEAD..@{u}' 2>$null | Out-String).Trim()
$pulled = 0
if ($behind -gt 0) {
  $dirty = (& git.exe status --porcelain --untracked-files=no 2>$null | Out-String).Trim()
  if ($dirty) {
    Save-State 'waiting' "GitHub tiene $behind cambio(s) nuevos, pero hay notas sin commit; espero a que Obsidian Git las suba" 0
  }
  if ((Invoke-Git rebase -q '@{u}') -ne 0) {
    $why = $gitOut
    Invoke-Git rebase --abort | Out-Null
    Save-State 'conflict' "Conflicto al bajar de GitHub; no toque nada. $why" 2
  }
  $pulled = $behind
}

# 3. Push
$ahead = [int](& git.exe rev-list --count '@{u}..HEAD' 2>$null | Out-String).Trim()
if ($ahead -gt 0) {
  if ((Invoke-Git push -q origin HEAD) -ne 0) { Save-State 'error' "push: $gitOut" 2 }
}

$parts = @()
if ($ahead -gt 0) { $parts += "subidos $ahead" }
if ($pulled -gt 0) { $parts += "bajados $pulled" }
Save-State 'ok' ($parts -join ', ') 0
