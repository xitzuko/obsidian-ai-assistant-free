# wiki-status.ps1: health snapshot of the LLM Wiki
# Usage: powershell -ExecutionPolicy Bypass -File Scripts/wiki-status.ps1
# Reports: raw files not yet ingested, orphan wiki pages, broken links in Wiki/,
#          wiki pages missing frontmatter, and the last 5 log entries.

$root = Split-Path $PSScriptRoot -Parent
$rawDir = Join-Path $root 'Raw'
$wikiDir = Join-Path $root 'Wiki'
$special = @('index', 'log', 'lint-report')

function Get-RelPath($fullName) {
    return $fullName.Substring($root.Length + 1).Replace('\', '/')
}

function Get-LinkTargets($text) {
    $targets = @()
    foreach ($m in [regex]::Matches($text, '\[\[([^\]]+)\]\]')) {
        $t = $m.Groups[1].Value.Split('|')[0].Split('#')[0].Trim()
        if ($t -eq '') { continue }
        $targets += ($t.Split('/')[-1])
    }
    return $targets
}

# --- All vault files (for link resolution) ---
$vaultFiles = Get-ChildItem -Path $root -Recurse -File |
    Where-Object { $_.FullName -notmatch '\\\.(obsidian|git|trash)\\' }
$knownNames = @{}
foreach ($f in $vaultFiles) {
    $knownNames[$f.Name.ToLower()] = $true
    if ($f.Extension -eq '.md') { $knownNames[$f.BaseName.ToLower()] = $true }
}

# --- Pending ingest ---
$ingested = @{}
$sourcesDir = Join-Path $wikiDir 'sources'
if (Test-Path $sourcesDir) {
    foreach ($s in Get-ChildItem -Path $sourcesDir -Filter *.md -File) {
        $txt = Get-Content -Path $s.FullName -Raw -Encoding UTF8
        $m = [regex]::Match($txt, '(?m)^raw:\s*"?([^"\r\n]+?)"?\s*$')
        if ($m.Success) { $ingested[$m.Groups[1].Value.Trim().Replace('\', '/').ToLower()] = $true }
    }
}
$pending = @()
if (Test-Path $rawDir) {
    $pending = Get-ChildItem -Path $rawDir -Recurse -File |
        Where-Object { $_.FullName -notmatch '\\Raw\\assets\\' -and $_.Name -ne 'README.md' -and $_.Name -ne '.gitkeep' } |
        Where-Object { -not $ingested.ContainsKey((Get-RelPath $_.FullName).ToLower()) }
}

Write-Output '=== PENDING INGEST (Raw/ files without a Wiki/sources page) ==='
if ($pending.Count -eq 0) { Write-Output '  none' }
else { $pending | Sort-Object LastWriteTime | ForEach-Object { Write-Output ("  {0}  ({1:yyyy-MM-dd})" -f (Get-RelPath $_.FullName), $_.LastWriteTime) } }

# --- Wiki pages ---
$wikiPages = @()
if (Test-Path $wikiDir) { $wikiPages = Get-ChildItem -Path $wikiDir -Recurse -Filter *.md -File }
$contentPages = $wikiPages | Where-Object { $special -notcontains $_.BaseName }

# Inbound links from any vault note except index/log/lint-report
$inbound = @{}
foreach ($f in ($vaultFiles | Where-Object { $_.Extension -eq '.md' })) {
    if ($f.DirectoryName -eq $wikiDir -and $special -contains $f.BaseName) { continue }
    $txt = Get-Content -Path $f.FullName -Raw -Encoding UTF8
    if (-not $txt) { continue }
    foreach ($t in (Get-LinkTargets $txt | Select-Object -Unique)) {
        $key = $t.ToLower()
        if ($key -eq $f.BaseName.ToLower()) { continue }
        $inbound[$key] = 1 + [int]$inbound[$key]
    }
}

Write-Output ''
Write-Output '=== ORPHAN WIKI PAGES (no inbound links outside index/log) ==='
$orphans = $contentPages | Where-Object { -not $inbound.ContainsKey($_.BaseName.ToLower()) }
if (-not $orphans) { Write-Output '  none' } else { $orphans | ForEach-Object { Write-Output ('  ' + (Get-RelPath $_.FullName)) } }

Write-Output ''
Write-Output '=== BROKEN LINKS IN Wiki/ ==='
$broken = 0
foreach ($p in $wikiPages) {
    $txt = Get-Content -Path $p.FullName -Raw -Encoding UTF8
    if (-not $txt) { continue }
    foreach ($t in (Get-LinkTargets $txt | Select-Object -Unique)) {
        if (-not $knownNames.ContainsKey($t.ToLower())) {
            Write-Output ("  {0} -> [[{1}]]" -f (Get-RelPath $p.FullName), $t)
            $broken++
        }
    }
}
if ($broken -eq 0) { Write-Output '  none' }

Write-Output ''
Write-Output '=== MISSING FRONTMATTER (type:) ==='
$missing = $contentPages | Where-Object {
    $txt = Get-Content -Path $_.FullName -Raw -Encoding UTF8
    -not ($txt -match '^---' -and $txt -match '(?m)^type:\s*\S')
}
if (-not $missing) { Write-Output '  none' } else { $missing | ForEach-Object { Write-Output ('  ' + (Get-RelPath $_.FullName)) } }

Write-Output ''
Write-Output ("=== TOTALS: {0} wiki pages, {1} pending raw files ===" -f $contentPages.Count, $pending.Count)

Write-Output ''
Write-Output '=== LAST 5 LOG ENTRIES ==='
$logPath = Join-Path $wikiDir 'log.md'
if (Test-Path $logPath) {
    $entries = Select-String -Path $logPath -Pattern '^## \[' -Encoding UTF8 | Select-Object -Last 5
    if ($entries) { $entries | ForEach-Object { Write-Output ('  ' + $_.Line) } } else { Write-Output '  (empty)' }
} else { Write-Output '  Wiki/log.md not found' }
