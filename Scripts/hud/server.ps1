# server.ps1 - Local web server for the Hollis HUD.
# Serves the page, /api/vault (all vault notes as JSON, read fresh on every request),
# the banner images in hud/banner/, and /api/habit (the only write: the "habitos::" line of a Daily note).
# Listens only on localhost. Stops by itself after $IdleMinutes without requests, or via /api/stop.
# Start it with Scripts/hud.ps1, not directly. Keep this file ASCII-only (PowerShell 5.1 reads it as ANSI).
param([int]$Port = 7777, [int]$IdleMinutes = 30)

$ErrorActionPreference = 'Stop'
$web       = $PSScriptRoot
$vault     = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$bannerDir = Join-Path $web 'banner'
$iconDir   = Join-Path $web 'icon'
$dashFile  = Join-Path $web 'dashboard.json'
$layoutFile = Join-Path $web 'layout.json'   # pages and widget grid, written by the page (edit mode)
$imgRe     = '^\.(jpe?g|png|webp|gif|avif)$'

$static = @{
  '/'           = 'index.html'
  '/index.html' = 'index.html'
  '/app.js'     = 'app.js'
  '/pages.js'   = 'pages.js'
  '/style.css'  = 'style.css'
}
$types = @{
  '.html' = 'text/html; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.png'  = 'image/png'
  '.webp' = 'image/webp'
  '.gif'  = 'image/gif'
  '.avif' = 'image/avif'
  '.pdf'  = 'application/pdf'
  '.mp4'  = 'video/mp4'
  '.webm' = 'video/webm'
  '.mov'  = 'video/quicktime'
  '.mp3'  = 'audio/mpeg'
  '.wav'  = 'audio/wav'
  '.txt'  = 'text/plain; charset=utf-8'
  '.md'   = 'text/plain; charset=utf-8'
}

function Get-Banners {
  if (-not (Test-Path -LiteralPath $bannerDir)) { return @() }
  @(Get-ChildItem -LiteralPath $bannerDir -File | Where-Object { $_.Extension -match $imgRe } | Sort-Object Name | ForEach-Object { $_.Name })
}

# Profile-photo icon: the first image in hud/icon/ (empty = use the text icon from dashboard.json).
function Get-IconFile {
  if (-not (Test-Path -LiteralPath $iconDir)) { return '' }
  $f = Get-ChildItem -LiteralPath $iconDir -File | Where-Object { $_.Extension -match $imgRe } | Sort-Object Name | Select-Object -First 1
  if ($f) { $f.Name } else { '' }
}

function Get-VaultJson {
  $files = Get-ChildItem -Path $vault -Recurse -File -Filter *.md |
    Where-Object { $_.FullName -notmatch '\\\.(git|obsidian|trash)\\' }
  $list = foreach ($f in $files) {
    [pscustomobject]@{
      path    = $f.FullName.Substring($vault.Length + 1).Replace('\', '/')
      mtime   = $f.LastWriteTime.ToString('o')
      content = [IO.File]::ReadAllText($f.FullName, [Text.Encoding]::UTF8)
    }
  }
  # dashboard.json goes as a raw string; the page parses it (avoids PS 5.1 JSON quirks)
  $dash = if (Test-Path -LiteralPath $dashFile) { [IO.File]::ReadAllText($dashFile, [Text.Encoding]::UTF8) } else { '{}' }
  $layout = if (Test-Path -LiteralPath $layoutFile) { [IO.File]::ReadAllText($layoutFile, [Text.Encoding]::UTF8) } else { '' }
  $voiceInfo = [pscustomobject]@{ eleven = [bool](Get-ElevenKey) }
  $obj = [pscustomobject]@{ generated = (Get-Date).ToString('s'); vaultName = (Split-Path $vault -Leaf); dash = $dash; layout = $layout; banners = @(Get-Banners); iconImg = (Get-IconFile); voice = $voiceInfo; files = @($list) }
  ConvertTo-Json -InputObject $obj -Depth 4 -Compress
}

# Adds or removes one habit id on the "habitos:: a, b" line of Daily/<date>.md.
# Never creates the note (that is the morning routine's job). Keeps BOM and line endings as they were.
function Set-Habit([string]$date, [string]$id, [bool]$on) {
  if ($date -notmatch '^\d{4}-\d{2}-\d{2}$') { return 400, 'bad date' }
  if ($id -notmatch '^[a-z0-9-]{1,40}$') { return 400, 'bad habit' }
  $cfg = [IO.File]::ReadAllText($dashFile, [Text.Encoding]::UTF8) | ConvertFrom-Json
  $ids = @($cfg.habits | Where-Object { -not $_.auto } | ForEach-Object { $_.id })
  if ($ids -notcontains $id) { return 400, 'unknown habit' }
  $file = Join-Path $vault "Daily\$date.md"
  if (-not (Test-Path -LiteralPath $file)) { return 404, 'no daily note for that date' }

  $bytes = [IO.File]::ReadAllBytes($file)
  $bom   = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
  $text  = [IO.File]::ReadAllText($file, [Text.Encoding]::UTF8)
  $nl    = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
  $word  = 'h' + [char]0xE1 + 'bitos'
  $m     = ([regex]'(?im)^h.bitos::[ \t]*([^\r\n]*)').Match($text)

  $cur = @()
  if ($m.Success) { $cur = @($m.Groups[1].Value -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ }) }
  $cur = @($cur | Where-Object { $_ -ne $id })
  if ($on) { $cur += $id }
  $line = "${word}:: " + ($cur -join ', ')

  if ($m.Success) { $text = $text.Substring(0, $m.Index) + $line + $text.Substring($m.Index + $m.Length) }
  else { $text = $text.TrimEnd() + $nl + $nl + '## H' + [char]0xE1 + 'bitos' + $nl + $line + $nl }
  [IO.File]::WriteAllText($file, $text, (New-Object Text.UTF8Encoding($bom)))
  return 200, 'ok'
}

# ---- Note editing (the web editor) ----------------------------------------
# Paths are vault-relative .md files. Raw/ (immutable), Wiki/ (Hollis only), Scripts/ and hidden folders are refused.
$writes = @('/api/habit', '/api/task', '/api/sync/now', '/api/note/save','/api/note/rename', '/api/note/trash', '/api/config/music', '/api/layout', '/api/chat/send', '/api/chat/poll', '/api/chat/stop', '/api/chat/upload', '/api/voice/stt', '/api/voice/tts')

function Read-Body {
  $sr = New-Object IO.StreamReader($req.InputStream, [Text.Encoding]::UTF8)
  $t = $sr.ReadToEnd(); $sr.Close()
  if ([string]::IsNullOrWhiteSpace($t)) { return $null }
  $t | ConvertFrom-Json
}

function Resolve-NotePath([string]$rel) {
  if ([string]::IsNullOrWhiteSpace($rel)) { return $null }
  $rel = $rel.Replace('\', '/').Trim()
  if ($rel -notmatch '\.md$' -or $rel.StartsWith('/')) { return $null }
  if ($rel -match '(^|/)\.' -or $rel -match '[:*?"<>|#^\[\]]' -or $rel -match '//') { return $null }
  if ($rel -match '^(Raw|Wiki|Scripts)/') { return $null }
  $full = [IO.Path]::GetFullPath((Join-Path $vault $rel))
  if (-not $full.StartsWith($vault + '\', [StringComparison]::OrdinalIgnoreCase)) { return $null }
  return $full
}

function Get-Mtime($full) { (Get-Item -LiteralPath $full).LastWriteTime.ToString('o') }

# { path, content, mtime?, create? }. mtime = the version the editor loaded; if the file changed since, 409.
function Save-Note($b) {
  $full = Resolve-NotePath ([string]$b.path)
  if (-not $full) { return 400, 'path not allowed' }
  $exists = Test-Path -LiteralPath $full -PathType Leaf
  if ($b.create -and $exists) { return 409, 'exists' }
  if (-not $b.create -and -not $exists) { return 404, 'not found' }
  $bom = $false; $nl = "`n"
  if ($exists) {
    if ($b.mtime -and (Get-Mtime $full) -ne [string]$b.mtime) { return 409, 'changed' }
    $bytes = [IO.File]::ReadAllBytes($full)
    $bom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
    if ([IO.File]::ReadAllText($full, [Text.Encoding]::UTF8).Contains("`r`n")) { $nl = "`r`n" }
  } else {
    New-Item -ItemType Directory -Force -Path (Split-Path $full) | Out-Null
  }
  $content = ([string]$b.content).Replace("`r`n", "`n")
  if ($nl -eq "`r`n") { $content = $content.Replace("`n", "`r`n") }
  [IO.File]::WriteAllText($full, $content, (New-Object Text.UTF8Encoding($bom)))
  return 200, (Get-Mtime $full)
}

# { path, raw, line?, done } -> ticks or unticks one task line. raw = the exact line the page saw; line = hint.
# If the line moved, the nearest identical line is used; if it no longer exists, 409 (the page reloads).
# Done adds " <check> YYYY-MM-DD" (Obsidian Tasks style); undone removes it. Killed tasks [-] are left alone.
function Set-Task($b) {
  $full = Resolve-NotePath ([string]$b.path)
  if (-not $full -or -not (Test-Path -LiteralPath $full -PathType Leaf)) { return 400, 'path not allowed' }
  $raw = ([string]$b.raw).TrimEnd("`r")
  $taskRe = '^(\s*[-*+] \[)(.)(\] )(.*)$'
  if ($raw -notmatch $taskRe) { return 400, 'not a task' }
  $bytes = [IO.File]::ReadAllBytes($full)
  $bom   = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
  $text  = [IO.File]::ReadAllText($full, [Text.Encoding]::UTF8)
  $nl    = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
  $lines = $text -split "`r?`n"
  $hint = -1
  if ($null -ne $b.line) { $hint = [int]$b.line }
  $idx = -1
  if ($hint -ge 0 -and $hint -lt $lines.Count -and $lines[$hint] -ceq $raw) { $idx = $hint }
  else {
    $best = [int]::MaxValue
    for ($i = 0; $i -lt $lines.Count; $i++) {
      if ($lines[$i] -ceq $raw) { $d = [Math]::Abs($i - $hint); if ($d -lt $best) { $best = $d; $idx = $i } }
    }
  }
  if ($idx -lt 0) { return 409, 'changed' }
  $m = [regex]::Match($lines[$idx], $taskRe)
  if ($m.Groups[2].Value -eq '-') { return 409, 'killed' }
  $check = [string][char]0x2705
  $body = [regex]::Replace($m.Groups[4].Value, '\s*' + $check + '\s*\d{4}-\d{2}-\d{2}', '').TrimEnd()
  if ($b.done) { $lines[$idx] = $m.Groups[1].Value + 'x' + $m.Groups[3].Value + $body + ' ' + $check + ' ' + (Get-Date -Format 'yyyy-MM-dd') }
  else { $lines[$idx] = $m.Groups[1].Value + ' ' + $m.Groups[3].Value + $body }
  [IO.File]::WriteAllText($full, ($lines -join $nl), (New-Object Text.UTF8Encoding($bom)))
  Request-Sync @([string]$b.path) 3
  return 200, (Get-Mtime $full)
}

# { from, to }
function Rename-Note($b) {
  $from = Resolve-NotePath ([string]$b.from)
  $to   = Resolve-NotePath ([string]$b.to)
  if (-not $from -or -not $to) { return 400, 'path not allowed' }
  if (-not (Test-Path -LiteralPath $from -PathType Leaf)) { return 404, 'not found' }
  $caseOnly = $from -ieq $to
  if ((Test-Path -LiteralPath $to) -and -not $caseOnly) { return 409, 'exists' }
  New-Item -ItemType Directory -Force -Path (Split-Path $to) | Out-Null
  if ($caseOnly) { $tmp = "$from.renaming"; Move-Item -LiteralPath $from -Destination $tmp; Move-Item -LiteralPath $tmp -Destination $to }
  else { Move-Item -LiteralPath $from -Destination $to }
  return 200, (Get-Mtime $to)
}

# { path } -> moved to the vault's .trash/ (Obsidian's own trash folder), never deleted
function Remove-Note($b) {
  $full = Resolve-NotePath ([string]$b.path)
  if (-not $full -or -not (Test-Path -LiteralPath $full -PathType Leaf)) { return 400, 'path not allowed' }
  $trash = Join-Path $vault '.trash'
  New-Item -ItemType Directory -Force -Path $trash | Out-Null
  $dest = Join-Path $trash (Split-Path $full -Leaf)
  if (Test-Path -LiteralPath $dest) {
    $dest = Join-Path $trash ("{0} ({1}).md" -f [IO.Path]::GetFileNameWithoutExtension($full), (Get-Date -Format 'yyyyMMdd-HHmmss'))
  }
  Move-Item -LiteralPath $full -Destination $dest
  return 200, 'ok'
}

# { url } -> the "music" key of dashboard.json (YouTube Music, YouTube or Spotify link; empty clears it)
function Set-Music($b) {
  $url = ([string]$b.url).Trim()
  if ($url -and $url -notmatch '^https://(open\.spotify\.com|music\.youtube\.com|(www\.|m\.)?youtube\.com|youtu\.be)/[A-Za-z0-9_\-./?=&%]*$') { return 400, 'unsupported link' }
  $raw = [IO.File]::ReadAllText($dashFile, [Text.Encoding]::UTF8)
  if ($raw -match '"music"\s*:\s*"[^"]*"') { $raw = [regex]::Replace($raw, '"music"\s*:\s*"[^"]*"', { param($m) '"music": "' + $url + '"' }) }
  else { $raw = [regex]::Replace($raw, '^\s*\{', { param($m) "{`n  `"music`": `"$url`"," }) }
  [IO.File]::WriteAllText($dashFile, $raw, (New-Object Text.UTF8Encoding($false)))
  return 200, 'ok'
}

# Raw JSON body -> layout.json (pages + widget grid). Must parse, have a pages array, and stay small.
function Save-Layout {
  $sr = New-Object IO.StreamReader($req.InputStream, [Text.Encoding]::UTF8)
  $t = $sr.ReadToEnd(); $sr.Close()
  if ($t.Length -gt 500000) { return 413, 'layout too large' }
  try { $o = $t | ConvertFrom-Json } catch { return 400, 'bad json' }
  if (-not $o -or $null -eq $o.pages) { return 400, 'no pages' }
  [IO.File]::WriteAllText($layoutFile, $t, (New-Object Text.UTF8Encoding($false)))
  return 200, 'ok'
}

# ---- Chat with Hollis: headless Claude Code in the vault -------------------
# Each message starts `claude -p` (stream-json) through cmd.exe, with the message in a file on stdin and the
# output in a file. The page polls that file, so this single-threaded server never blocks on Claude.
# Permissions come from dashboard.json -> chat (only default, acceptEdits or plan; never bypass).
$chatDir  = Join-Path (Split-Path $web -Parent) 'logs\chat'
$chatJobs = @{}

function Get-GeminiExe {
  # gemini.cmd, not gemini.ps1: the .ps1 shim is blocked by the default script policy
  $c = Get-Command gemini.cmd -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $p = Join-Path $env:APPDATA 'npm\gemini.cmd'
  if (Test-Path -LiteralPath $p) { return $p }
  return $null
}

# Gemini CLI: plain-text output, no session to resume. The page sends the last turns as "history";
# they go, with chat-prompt.md and the new message, into one prompt on stdin.
function Start-GeminiChat($b, $cfg) {
  $exe = Get-GeminiExe
  if (-not $exe) { return 500, 'gemini.cmd not found (npm.cmd install -g @google/gemini-cli)' }
  $mode = switch ([string]$cfg.permissionMode) { 'acceptEdits' { 'auto_edit' } default { 'default' } }
  $a = @('--approval-mode', $mode)
  if ([string]$cfg.model -match '^[\w.\-]+$') { $a += @('-m', [string]$cfg.model) }
  $sb = New-Object Text.StringBuilder
  $prompt = Join-Path $web 'chat-prompt.md'
  if (Test-Path -LiteralPath $prompt) { [void]$sb.AppendLine([IO.File]::ReadAllText($prompt, [Text.Encoding]::UTF8)).AppendLine() }
  $hist = @($b.history | Where-Object { $_ -and $_.text })
  if ($hist.Count) {
    [void]$sb.AppendLine('--- Conversacion previa en este chat (contexto) ---')
    foreach ($h in $hist) { [void]$sb.AppendLine($(if ($h.role -eq 'user') { 'Usuario: ' } else { 'Asistente: ' }) + [string]$h.text) }
    [void]$sb.AppendLine('--- Mensaje nuevo ---')
  }
  [void]$sb.Append([string]$b.message)
  $id  = [guid]::NewGuid().ToString('N').Substring(0, 12)
  $in  = Join-Path $chatDir "$id.in.txt"
  $out = Join-Path $chatDir "$id.out.txt"
  $err = Join-Path $chatDir "$id.err.txt"
  [IO.File]::WriteAllText($in, $sb.ToString(), (New-Object Text.UTF8Encoding($false)))
  $line = ($a | ForEach-Object { '"' + $_ + '"' }) -join ' '
  $psi = New-Object Diagnostics.ProcessStartInfo 'cmd.exe', ("/d /s /c `"`"$exe`" $line < `"$in`" > `"$out`" 2> `"$err`"`"")
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.WorkingDirectory = $vault
  $chatJobs[$id] = @{ proc = [Diagnostics.Process]::Start($psi); out = $out; err = $err; plain = $true }
  return 200, $id
}

function Get-ClaudeExe {
  $c = Get-Command claude -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $p = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
  if (Test-Path -LiteralPath $p) { return $p }
  return $null
}

# { message, session? } -> job id
function Start-Chat($b) {
  foreach ($j in $chatJobs.Values) { if (-not $j.proc.HasExited) { return 409, 'busy' } }
  $text = [string]$b.message
  if ([string]::IsNullOrWhiteSpace($text)) { return 400, 'empty message' }
  New-Item -ItemType Directory -Force -Path $chatDir | Out-Null
  Get-ChildItem -LiteralPath $chatDir -File | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-2) } | Remove-Item -ErrorAction SilentlyContinue

  $dashCfg = [IO.File]::ReadAllText($dashFile, [Text.Encoding]::UTF8) | ConvertFrom-Json
  $cfg = $dashCfg.chat
  if ([string]$dashCfg.ai -eq 'gemini') { return Start-GeminiChat $b $cfg }
  $exe = Get-ClaudeExe
  if (-not $exe) { return 500, 'claude.exe not found' }
  $mode = [string]$cfg.permissionMode
  if (@('default', 'acceptEdits', 'plan') -notcontains $mode) { $mode = 'default' }
  $a = @('-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-mode', $mode)
  if ([string]$cfg.model -match '^[\w.\-\[\]]+$') { $a += @('--model', [string]$cfg.model) }
  $tools = @($cfg.allowedTools | Where-Object { [string]$_ -match '^[\w*():./\- ]+$' })
  if ($tools.Count) { $a += '--allowedTools'; $a += $tools }
  $prompt = Join-Path $web 'chat-prompt.md'
  if (Test-Path -LiteralPath $prompt) { $a += @('--append-system-prompt-file', $prompt) }
  if ([string]$b.session -match '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') { $a += @('--resume', [string]$b.session) }

  $id  = [guid]::NewGuid().ToString('N').Substring(0, 12)
  $in  = Join-Path $chatDir "$id.in.txt"
  $out = Join-Path $chatDir "$id.out.jsonl"
  $err = Join-Path $chatDir "$id.err.txt"
  [IO.File]::WriteAllText($in, $text, (New-Object Text.UTF8Encoding($false)))
  $line = ($a | ForEach-Object { '"' + $_ + '"' }) -join ' '
  $psi = New-Object Diagnostics.ProcessStartInfo 'cmd.exe', ("/d /s /c `"`"$exe`" $line < `"$in`" > `"$out`" 2> `"$err`"`"")
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.WorkingDirectory = $vault
  $chatJobs[$id] = @{ proc = [Diagnostics.Process]::Start($psi); out = $out; err = $err }
  return 200, $id
}

# { id, offset } -> {"offset":n,"done":bool,"exit":n,"err":"","lines":["{...}", ...]} (complete lines only)
function Read-Chat($b) {
  $job = $chatJobs[[string]$b.id]
  if (-not $job) { return 404, 'unknown chat' }
  $offset = [long]$b.offset
  $done = $job.proc.HasExited
  $lines = @(); $next = $offset
  if (Test-Path -LiteralPath $job.out) {
    $fs = [IO.File]::Open($job.out, 'Open', 'Read', 'ReadWrite')
    try {
      if ($fs.Length -gt $offset) {
        $fs.Seek($offset, 'Begin') | Out-Null
        $buf = New-Object byte[] ($fs.Length - $offset)
        $n = $fs.Read($buf, 0, $buf.Length)
        $cut = [Array]::LastIndexOf($buf, [byte]10, $n - 1)
        if ($done -and $n -gt 0) { $cut = $n - 1 }
        if ($cut -ge 0) {
          $chunk = [Text.Encoding]::UTF8.GetString($buf, 0, $cut + 1)
          if ($job.plain) {
            # plain text keeps its blank lines (paragraphs); drop only the empty piece after the final newline
            $lines = @($chunk -split "`r?`n")
            if ($lines.Count -and $lines[$lines.Count - 1] -eq '') { $lines = @($lines | Select-Object -First ($lines.Count - 1)) }
          } else {
            $lines = @($chunk -split "`r?`n" | Where-Object { $_.Trim() })
          }
          $next = $offset + $cut + 1
        }
      }
    } finally { $fs.Close() }
  }
  # Gemini writes plain text: wrap it in the same events Claude's stream-json uses, so the page needs no changes
  if ($job.plain) {
    $ev = New-Object Collections.ArrayList
    foreach ($l in $lines) {
      $o = @{ type = 'stream_event'; event = @{ type = 'content_block_delta'; delta = @{ type = 'text_delta'; text = ($l + "`n") } } }
      [void]$ev.Add((ConvertTo-Json -InputObject $o -Depth 5 -Compress))
    }
    if ($done) {
      $fail = $job.proc.ExitCode -ne 0
      $msg = ''
      if ($fail -and (Test-Path -LiteralPath $job.err)) { $msg = [IO.File]::ReadAllText($job.err, [Text.Encoding]::UTF8); if ($msg.Length -gt 1500) { $msg = $msg.Substring(0, 1500) } }
      [void]$ev.Add((ConvertTo-Json -InputObject @{ type = 'result'; is_error = $fail; result = $msg } -Compress))
    }
    $lines = @($ev)
  }
  $errText = ''
  if ($done -and $job.proc.ExitCode -ne 0 -and (Test-Path -LiteralPath $job.err)) {
    $errText = [IO.File]::ReadAllText($job.err, [Text.Encoding]::UTF8)
    if ($errText.Length -gt 2000) { $errText = $errText.Substring(0, 2000) }
  }
  $exit = if ($done) { $job.proc.ExitCode } else { $null }
  $obj = [pscustomobject]@{ offset = $next; done = $done; exit = $exit; err = $errText; lines = $lines }
  return 200, (ConvertTo-Json -InputObject $obj -Depth 3 -Compress)
}

# Chat attachments: raw request body -> Scripts/logs/chat/uploads/<date>/<name> (local, gitignored).
# Videos also get 6 still frames (jpg, via ffmpeg) so Hollis can look at them with Read.
$uploadDir = Join-Path $chatDir 'uploads'
$maxUpload = 300MB

function Get-VideoFrames([string]$file) {
  $ErrorActionPreference = 'Continue'   # ffmpeg writes to stderr; that must not stop the server
  $ff = Get-Command ffmpeg -ErrorAction SilentlyContinue
  $fp = Get-Command ffprobe -ErrorAction SilentlyContinue
  if (-not $ff -or -not $fp) { return [pscustomobject]@{ duration = $null; frames = @() } }
  $inv = [Globalization.CultureInfo]::InvariantCulture
  $dur = [double]0
  $o = & $fp.Source -v error -show_entries format=duration -of default=nw=1:nk=1 $file 2>$null | Select-Object -First 1
  [void][double]::TryParse([string]$o, [Globalization.NumberStyles]::Float, $inv, [ref]$dur)
  $base = Join-Path (Split-Path $file) ([IO.Path]::GetFileNameWithoutExtension($file))
  $frames = @()
  $n = 6
  for ($k = 0; $k -lt $n; $k++) {
    $t = if ($dur -gt 0) { $dur * ($k + 0.5) / $n } else { $k * 2 }
    $jpg = "$base.frame$($k + 1).jpg"
    & $ff.Source -v error -y -ss $t.ToString('0.###', $inv) -i $file -frames:v 1 -vf 'scale=768:-2' $jpg 2>$null | Out-Null
    if (Test-Path -LiteralPath $jpg) {
      $frames += [pscustomobject]@{ path = $jpg.Substring($vault.Length + 1).Replace('\', '/'); t = [math]::Round($t, 1) }
    }
  }
  [pscustomobject]@{ duration = $(if ($dur -gt 0) { [math]::Round($dur, 1) } else { $null }); frames = @($frames) }
}

function Save-Upload {
  if ($req.ContentLength64 -gt $maxUpload) { return 413, 'file too large (max 300 MB)' }
  $name = [IO.Path]::GetFileName([string]$req.QueryString['name'])
  $clean = ($name -replace '[^A-Za-z0-9._ \-]', '_').Trim().Trim('.')
  if (-not $clean) { $clean = 'archivo' }
  $dir = Join-Path $uploadDir (Get-Date -Format 'yyyy-MM-dd')
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $stem = [IO.Path]::GetFileNameWithoutExtension($clean)
  $ext  = [IO.Path]::GetExtension($clean).ToLower()
  $dest = Join-Path $dir "$stem$ext"
  $i = 1
  while (Test-Path -LiteralPath $dest) { $dest = Join-Path $dir ("{0} ({1}){2}" -f $stem, $i, $ext); $i++ }
  $fs = [IO.File]::Create($dest)
  try { $req.InputStream.CopyTo($fs) } finally { $fs.Close() }
  $frames = New-Object Collections.ArrayList
  $duration = $null
  if ($ext -match '^\.(mp4|mov|webm|mkv|avi|m4v)$') {
    $video = Get-VideoFrames $dest
    $duration = $video.duration
    foreach ($f in $video.frames) { [void]$frames.Add($f) }
  }
  $obj = [pscustomobject]@{
    path     = $dest.Substring($vault.Length + 1).Replace('\', '/')
    name     = Split-Path $dest -Leaf
    size     = (Get-Item -LiteralPath $dest).Length
    duration = $duration
    frames   = $frames
  }
  return 200, (ConvertTo-Json -InputObject $obj -Depth 4 -Compress)
}

# ---- Voice: speech to text (whisper.cpp, local) and text to speech (edge-tts) ----
# Installed by Scripts/setup-voice.ps1 into %LOCALAPPDATA%\Hollis\voice (voice.json has the paths).
$voiceDir = Join-Path (Split-Path $web -Parent) 'logs\voice'

function Get-VoiceCfg {
  $f = Join-Path $env:LOCALAPPDATA 'Hollis\voice\voice.json'
  if (-not (Test-Path -LiteralPath $f)) { return $null }
  [IO.File]::ReadAllText($f, [Text.Encoding]::UTF8) | ConvertFrom-Json
}

# Raw request body (the browser's webm/ogg recording) -> transcribed text. ?lang=es|en|auto
function Convert-Speech {
  $ErrorActionPreference = 'Continue'   # ffmpeg and whisper write progress to stderr
  $vc = Get-VoiceCfg
  if (-not $vc -or -not (Test-Path -LiteralPath $vc.whisper) -or -not (Test-Path -LiteralPath $vc.model)) { return 503, 'voice not installed: run Scripts/setup-voice.ps1' }
  $ff = Get-Command ffmpeg -ErrorAction SilentlyContinue
  if (-not $ff) { return 503, 'ffmpeg not found' }
  if ($req.ContentLength64 -gt 50MB) { return 413, 'recording too long' }
  New-Item -ItemType Directory -Force -Path $voiceDir | Out-Null
  $id   = [guid]::NewGuid().ToString('N').Substring(0, 12)
  $raw  = Join-Path $voiceDir "$id.audio"
  $wav  = Join-Path $voiceDir "$id.wav"
  $base = Join-Path $voiceDir $id
  try {
    $fs = [IO.File]::Create($raw)
    try { $req.InputStream.CopyTo($fs) } finally { $fs.Close() }
    & $ff.Source -v error -y -i $raw -ar 16000 -ac 1 -c:a pcm_s16le $wav 2>$null | Out-Null
    if (-not (Test-Path -LiteralPath $wav)) { return 400, 'could not read the recording' }
    $dur = ((Get-Item -LiteralPath $wav).Length - 44) / 32000.0
    if ($dur -lt 0.4) { return 200, '' }
    # Whisper always encodes a 30 s window; shrinking it to the clip makes short phrases ~4x faster
    $ac = 0
    if ($dur -lt 25) { $ac = [int]([Math]::Ceiling(($dur + 1.5) * 50 / 64) * 64); if ($ac -lt 256) { $ac = 256 } }
    $lang = [string]$req.QueryString['lang']
    if (@('es', 'en', 'auto') -notcontains $lang) { $lang = 'es' }
    $threads = [Math]::Min(8, [Environment]::ProcessorCount)
    & $vc.whisper -m $vc.model -f $wav -t $threads -l $lang -bs 1 -bo 1 -ac $ac -nt -np -otxt -of $base 2>$null | Out-Null
    $txtFile = "$base.txt"
    if (-not (Test-Path -LiteralPath $txtFile)) { return 500, 'transcription failed' }
    $text = ([IO.File]::ReadAllText($txtFile, [Text.Encoding]::UTF8) -replace '\s+', ' ').Trim()
    # Whisper's usual hallucinations on silence
    if ($text -match '^\W*(subt.tulos?|gracias por ver|thanks? for watching|amara\.org|\[.*\]|\(.*\))') { $text = '' }
    return 200, $text
  } finally {
    Remove-Item -LiteralPath $raw, $wav, "$base.txt" -ErrorAction SilentlyContinue
  }
}

# ElevenLabs API key: the file %LOCALAPPDATA%\Hollis\voice\elevenlabs.key wins (a HUD-only key, e.g. with its
# own credit limit), else the env var ELEVENLABS_API_KEY (shared with the ChessExpress video generator).
# Both live outside the vault, so the key never reaches git. The user saves it; the HUD only reads it.
function Get-ElevenKey {
  $f = Join-Path $env:LOCALAPPDATA 'Hollis\voice\elevenlabs.key'
  if (Test-Path -LiteralPath $f) { $k = ([IO.File]::ReadAllText($f)).Trim(); if ($k) { return $k } }
  if ($env:ELEVENLABS_API_KEY) { return $env:ELEVENLABS_API_KEY.Trim() }
  return $null
}

function Get-ElevenSpeech([string]$text, $b) {
  $key = Get-ElevenKey
  if (-not $key) { return 503, 'ElevenLabs key missing' }
  $vid = [string]$b.voice
  if ($vid -notmatch '^[A-Za-z0-9]{10,40}$') { $vid = 'JBFqnCBsd6RMkjVDRZzb' }
  $model = [string]$b.model
  if (@('eleven_flash_v2_5', 'eleven_multilingual_v2', 'eleven_turbo_v2_5') -notcontains $model) { $model = 'eleven_flash_v2_5' }
  $payload = @{ text = $text; model_id = $model }
  if ($model -ne 'eleven_multilingual_v2' -and @('es', 'en') -contains [string]$b.lang) { $payload.language_code = [string]$b.lang }
  $json = ConvertTo-Json -InputObject $payload -Compress
  New-Item -ItemType Directory -Force -Path $voiceDir | Out-Null
  $out = Join-Path $voiceDir ([guid]::NewGuid().ToString('N').Substring(0, 12) + '.mp3')
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  try {
    Invoke-WebRequest -UseBasicParsing -Method Post -TimeoutSec 60 `
      -Uri "https://api.elevenlabs.io/v1/text-to-speech/$vid`?output_format=mp3_44100_128" `
      -Headers @{ 'xi-api-key' = $key; 'Accept' = 'audio/mpeg' } `
      -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json)) -OutFile $out
    $bytes = [IO.File]::ReadAllBytes($out)
    return 200, $bytes
  } catch {
    $status = $null
    try { $status = [int]$_.Exception.Response.StatusCode } catch {}
    $detail = [string]$_.ErrorDetails.Message
    if ($detail.Length -gt 300) { $detail = $detail.Substring(0, 300) }
    $why = switch ($status) { 401 { 'invalid key' } 402 { 'no credits left' } 429 { 'quota or rate limit' } default { 'request failed' } }
    return 502, "ElevenLabs: $why ($status) $detail"
  } finally {
    Remove-Item -LiteralPath $out -ErrorAction SilentlyContinue
  }
}

# { engine: edge|eleven, text, voice?, rate?, model?, lang? } -> mp3 bytes
function Get-Speech($b) {
  $ErrorActionPreference = 'Continue'
  $text = ([string]$b.text).Trim()
  if (-not $text) { return 400, 'empty text' }
  if ($text.Length -gt 2500) { $text = $text.Substring(0, 2500) }
  if ([string]$b.engine -eq 'eleven') { return Get-ElevenSpeech $text $b }
  $voice = [string]$b.voice
  if ($voice -notmatch '^[a-z]{2,3}-[A-Z]{2}-[A-Za-z]+Neural$') { $voice = 'es-MX-JorgeNeural' }
  $rate = [string]$b.rate
  if ($rate -notmatch '^[+-]\d{1,2}%$') { $rate = '+0%' }
  $py = Get-Command python -ErrorAction SilentlyContinue
  if (-not $py) { return 503, 'python not found' }
  New-Item -ItemType Directory -Force -Path $voiceDir | Out-Null
  $id  = [guid]::NewGuid().ToString('N').Substring(0, 12)
  $in  = Join-Path $voiceDir "$id.tts.txt"
  $out = Join-Path $voiceDir "$id.mp3"
  try {
    [IO.File]::WriteAllText($in, $text, (New-Object Text.UTF8Encoding($false)))
    & $py.Source -m edge_tts --voice $voice "--rate=$rate" --file $in --write-media $out 2>$null | Out-Null
    if (-not (Test-Path -LiteralPath $out) -or (Get-Item -LiteralPath $out).Length -eq 0) { return 502, 'speech failed (no internet?)' }
    $bytes = [IO.File]::ReadAllBytes($out)
    return 200, $bytes
  } finally {
    Remove-Item -LiteralPath $in, $out -ErrorAction SilentlyContinue
  }
}

function Stop-Chat($b) {
  $job = $chatJobs[[string]$b.id]
  if (-not $job) { return 404, 'unknown chat' }
  if (-not $job.proc.HasExited) { & taskkill.exe /PID $job.proc.Id /T /F | Out-Null }
  return 200, 'stopped'
}

# ---- GitHub sync (near real time) ------------------------------------------
# Every write the HUD makes queues its file; a few seconds later git-sync.ps1 runs in the background:
# commits only those files, pulls (rebase) and pushes. While a page is open (it polls /api/sig), it also
# pulls every $pullSeconds so changes from the other PC show up. Status: Scripts/logs/hud-sync.json.
$logDir      = Join-Path (Split-Path $web -Parent) 'logs'
$syncScript  = Join-Path $web 'git-sync.ps1'
$syncList    = Join-Path $logDir 'hud-sync-files.txt'
$syncState   = Join-Path $logDir 'hud-sync.json'
$syncFiles   = New-Object 'Collections.Generic.HashSet[string]'
$syncSent    = @()
$syncDue     = $null
$syncProc    = $null
$lastPull    = [datetime]::MinValue
$lastPoll    = [datetime]::MinValue
$pullSeconds = 30
$hasRemote   = $false
if (Test-Path -LiteralPath (Join-Path $vault '.git')) {
  try { $hasRemote = [bool](& git.exe -C $vault remote 2>$null) } catch { $hasRemote = $false }
}

function Request-Sync([string[]]$rels, [int]$delay) {
  foreach ($r in $rels) { if ($r) { [void]$script:syncFiles.Add($r.Replace('\', '/')) } }
  $script:syncDue = (Get-Date).AddSeconds($delay)
}

function Invoke-SyncTick {
  if (-not $script:hasRemote) { return }   # vault without git or without a GitHub remote: nothing to sync
  if ($script:syncProc) {
    if (-not $script:syncProc.HasExited) { return }
    $code = $script:syncProc.ExitCode
    $script:syncProc = $null
    if ($code -eq 3 -or $code -eq 4) {   # git busy or commit failed: keep the files and retry soon
      foreach ($r in $script:syncSent) { [void]$script:syncFiles.Add($r) }
      if (-not $script:syncDue) { $script:syncDue = (Get-Date).AddSeconds(10) }
    }
    $script:syncSent = @()
  }
  $now = Get-Date
  $push = $script:syncDue -and $now -ge $script:syncDue
  $pull = ($now - $script:lastPoll).TotalSeconds -lt 90 -and ($now - $script:lastPull).TotalSeconds -ge $pullSeconds
  if (-not $push -and -not $pull) { return }
  New-Item -ItemType Directory -Force -Path $logDir | Out-Null
  $script:syncSent = @($script:syncFiles)
  [IO.File]::WriteAllLines($syncList, [string[]]$script:syncSent, (New-Object Text.UTF8Encoding($false)))
  $script:syncFiles.Clear()
  $script:syncDue = $null
  $script:lastPull = $now
  $psi = New-Object Diagnostics.ProcessStartInfo 'powershell.exe', ("-NoProfile -ExecutionPolicy Bypass -File `"$syncScript`" -ListFile `"$syncList`" -StateFile `"$syncState`"")
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.WorkingDirectory = $vault
  try { $script:syncProc = [Diagnostics.Process]::Start($psi) } catch { $script:syncProc = $null }
}

# Cheap signature of every note (count + paths + mtimes), skipping hidden folders (.git, .obsidian, .trash).
function Get-VaultSig {
  $n = 0; [long]$sum = 0; [long]$max = 0
  $all = @([IO.Directory]::GetFiles($vault, '*.md'))
  foreach ($d in [IO.Directory]::GetDirectories($vault)) {
    if ((Split-Path $d -Leaf).StartsWith('.')) { continue }
    $all += [IO.Directory]::GetFiles($d, '*.md', [IO.SearchOption]::AllDirectories)
  }
  foreach ($f in $all) {
    $t = [IO.File]::GetLastWriteTimeUtc($f).Ticks
    $n++; $sum += ($t % 1000000007) + $f.Length
    if ($t -gt $max) { $max = $t }
  }
  $lt = if (Test-Path -LiteralPath $layoutFile) { [IO.File]::GetLastWriteTimeUtc($layoutFile).Ticks } else { 0 }
  "$n-$max-$sum-$lt"
}

# GET /api/sig -> {"sig":"...","pending":n,"running":bool,"sync":{state,msg,time,head}|null}
function Get-SigJson {
  $script:lastPoll = Get-Date
  $st = 'null'
  if (Test-Path -LiteralPath $syncState) { $st = [IO.File]::ReadAllText($syncState, [Text.Encoding]::UTF8).Trim(); if (-not $st) { $st = 'null' } }
  $running = if ($script:syncProc -and -not $script:syncProc.HasExited) { 'true' } else { 'false' }
  '{"sig":"' + (Get-VaultSig) + '","pending":' + $script:syncFiles.Count + ',"running":' + $running + ',"sync":' + $st + '}'
}

$listener = New-Object Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
$last = Get-Date
$stopAfter = $false

while ($listener.IsListening) {
  $pending = $listener.GetContextAsync()
  while (-not $pending.AsyncWaitHandle.WaitOne(1000)) {
    Invoke-SyncTick
    if (((Get-Date) - $last).TotalMinutes -ge $IdleMinutes -and -not $syncDue -and -not $syncProc) { $listener.Stop(); return }
  }
  $ctx = $pending.Result
  $last = Get-Date
  $req = $ctx.Request
  $res = $ctx.Response
  try {
    $path = $req.Url.AbsolutePath
    $res.Headers.Add('Cache-Control', 'no-store')
    if ($static.ContainsKey($path)) {
      $file = Join-Path $web $static[$path]
      $bytes = [IO.File]::ReadAllBytes($file)
      $res.ContentType = $types[[IO.Path]::GetExtension($file)]
    } elseif ($path.StartsWith('/banner/') -or $path.StartsWith('/icon/')) {
      $isIcon = $path.StartsWith('/icon/')
      $name = [Uri]::UnescapeDataString($path.Substring($(if ($isIcon) { 6 } else { 8 })))
      $file = Join-Path $(if ($isIcon) { $iconDir } else { $bannerDir }) $name
      $ext  = [IO.Path]::GetExtension($name).ToLower()
      if ($name -match '[\\/]|\.\.' -or $ext -notmatch $imgRe -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
        $res.StatusCode = 404
        $bytes = [Text.Encoding]::UTF8.GetBytes('not found')
      } else {
        $bytes = [IO.File]::ReadAllBytes($file)
        $res.ContentType = $types[$ext]
      }
    } elseif ($path -eq '/chat-file') {
      # Files attached in the chat (thumbnails and previews). Only inside the uploads folder.
      $rel = [string]$req.QueryString['p']
      $file = if ($rel) { [IO.Path]::GetFullPath((Join-Path $vault $rel)) } else { '' }
      if (-not $file -or -not $file.StartsWith($uploadDir + '\', [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
        $res.StatusCode = 404
        $bytes = [Text.Encoding]::UTF8.GetBytes('not found')
      } else {
        $ext = [IO.Path]::GetExtension($file).ToLower()
        $res.ContentType = if ($types.ContainsKey($ext)) { $types[$ext] } else { 'application/octet-stream' }
        $bytes = [IO.File]::ReadAllBytes($file)
      }
    } elseif ($path -eq '/api/vault') {
      $bytes = [Text.Encoding]::UTF8.GetBytes((Get-VaultJson))
      $res.ContentType = 'application/json; charset=utf-8'
    } elseif ($writes -contains $path) {
      # POST + custom header: a foreign web page cannot send this without a CORS preflight, which is never granted
      if ($req.HttpMethod -ne 'POST' -or $req.Headers['X-Hollis'] -ne '1') {
        $code, $msg = 405, 'method not allowed'
      } elseif ($path -eq '/api/habit') {
        $q = $req.QueryString
        $code, $msg = Set-Habit $q['date'] $q['id'] ($q['on'] -eq '1')
        if ($code -eq 200) { Request-Sync @("Daily/$($q['date']).md") 3 }
      } elseif ($path -eq '/api/sync/now') {
        $syncDue = Get-Date
        $code, $msg = 200, 'ok'
      } elseif ($path -eq '/api/chat/upload') {
        $code, $msg = Save-Upload
        if ($code -eq 200) { $res.ContentType = 'application/json; charset=utf-8' }
      } elseif ($path -eq '/api/voice/stt') {
        $code, $msg = Convert-Speech
      } elseif ($path -eq '/api/layout') {
        $code, $msg = Save-Layout
        if ($code -eq 200) { Request-Sync @('Scripts/hud/layout.json') 15 }
      } else {
        $b = Read-Body
        if (-not $b) { $code, $msg = 400, 'empty body' }
        else {
          switch ($path) {
            '/api/task'        { $code, $msg = Set-Task $b }
            '/api/note/save'   { $code, $msg = Save-Note $b; if ($code -eq 200) { Request-Sync @([string]$b.path) 20 } }
            '/api/note/rename' { $code, $msg = Rename-Note $b; if ($code -eq 200) { Request-Sync @([string]$b.from, [string]$b.to) 5 } }
            '/api/note/trash'  { $code, $msg = Remove-Note $b; if ($code -eq 200) { Request-Sync @([string]$b.path) 5 } }
            '/api/config/music' { $code, $msg = Set-Music $b }
            '/api/chat/send'   { $code, $msg = Start-Chat $b }
            '/api/chat/poll'   { $code, $msg = Read-Chat $b; if ($code -eq 200) { $res.ContentType = 'application/json; charset=utf-8' } }
            '/api/chat/stop'   { $code, $msg = Stop-Chat $b }
            '/api/voice/tts'   { $code, $msg = Get-Speech $b; if ($code -eq 200) { $res.ContentType = 'audio/mpeg' } }
          }
        }
      }
      $res.StatusCode = $code
      if ($msg -is [byte[]]) { $bytes = $msg }
      else { $bytes = [Text.Encoding]::UTF8.GetBytes([string]$msg) }
      if (-not $res.ContentType) { $res.ContentType = 'text/plain; charset=utf-8' }
    } elseif ($path -eq '/api/sig') {
      $bytes = [Text.Encoding]::UTF8.GetBytes((Get-SigJson))
      $res.ContentType = 'application/json; charset=utf-8'
    } elseif ($path -eq '/api/ping') {
      $bytes = [Text.Encoding]::UTF8.GetBytes('ok')
      $res.ContentType = 'text/plain'
    } elseif ($path -eq '/api/stop') {
      $bytes = [Text.Encoding]::UTF8.GetBytes('stopping')
      $res.ContentType = 'text/plain'
      $stopAfter = $true
    } else {
      $res.StatusCode = 404
      $bytes = [Text.Encoding]::UTF8.GetBytes('not found')
    }
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch {
    try {
      $res.StatusCode = 500
      $b = [Text.Encoding]::UTF8.GetBytes("error: $($_.Exception.Message)")
      $res.OutputStream.Write($b, 0, $b.Length)
    } catch {}
  } finally {
    $res.Close()
  }
  Invoke-SyncTick
  if ($stopAfter) { $listener.Stop(); return }
}
