# downloads-report.ps1: report on the Downloads folder. Read-only, deletes nothing.
param(
    [string]$Path = "$env:USERPROFILE\Downloads",
    [int]$OlderThanDays = 90
)
$ErrorActionPreference = 'SilentlyContinue'
$files = Get-ChildItem -Path $Path -File -Recurse -Force
$totalMB = [math]::Round(($files | Measure-Object Length -Sum).Sum / 1MB, 1)
Write-Output "Downloads: $($files.Count) files, $totalMB MB total"

Write-Output ""
Write-Output "--- By type ---"
$files | Group-Object { if ($_.Extension) { $_.Extension.ToLower() } else { '(none)' } } |
    Sort-Object { ($_.Group | Measure-Object Length -Sum).Sum } -Descending | Select-Object -First 10 |
    ForEach-Object { "{0,-10} {1,5} files {2,10:N1} MB" -f $_.Name, $_.Count, (($_.Group | Measure-Object Length -Sum).Sum / 1MB) } |
    Write-Output

$cutoff = (Get-Date).AddDays(-$OlderThanDays)
$old = $files | Where-Object { $_.LastWriteTime -lt $cutoff }
$oldMB = [math]::Round(($old | Measure-Object Length -Sum).Sum / 1MB, 1)
Write-Output ""
Write-Output "--- Older than $OlderThanDays days: $($old.Count) files, $oldMB MB ---"
$old | Sort-Object Length -Descending | Select-Object -First 15 |
    ForEach-Object { "{0,10:N1} MB  {1}  {2}" -f ($_.Length / 1MB), $_.LastWriteTime.ToString('yyyy-MM-dd'), $_.Name } |
    Write-Output
