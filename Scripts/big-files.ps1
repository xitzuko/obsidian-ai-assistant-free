# big-files.ps1: list the largest files in a folder. Read-only.
# Usage: powershell -ExecutionPolicy Bypass -File Scripts/big-files.ps1 -Path "$env:USERPROFILE\Downloads" -Top 20
param(
    [string]$Path = $env:USERPROFILE,
    [int]$Top = 20
)
$ErrorActionPreference = 'SilentlyContinue'
Write-Output "Largest $Top files under $Path"
Get-ChildItem -Path $Path -File -Recurse -Force |
    Sort-Object Length -Descending | Select-Object -First $Top |
    ForEach-Object { "{0,10:N1} MB  {1}  {2}" -f ($_.Length / 1MB), $_.LastWriteTime.ToString('yyyy-MM-dd'), $_.FullName } |
    Write-Output
