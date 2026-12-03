# register-hud-link.ps1 - Registers the hud:// link for this Windows user (no admin needed).
# After this, opening hud://open (a bookmark, or typed in the address bar) starts the HUD server
# if it is not running and opens http://localhost:7777 in the browser. Run once per PC.
#   Scripts/register-hud-link.ps1            register (or update the path after moving the vault)
#   Scripts/register-hud-link.ps1 -Remove    unregister
# The first time, the browser asks to open "Windows PowerShell": tick "always allow" so it stops asking.
param([switch]$Remove)

$key = 'HKCU:\Software\Classes\hud'
if ($Remove) {
  if (Test-Path $key) { Remove-Item $key -Recurse -Force; 'hud:// link removed.' } else { 'hud:// link was not registered.' }
  return
}

$hud = Join-Path $PSScriptRoot 'hud.ps1'
$ps  = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$cmd = "`"$ps`" -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$hud`""

New-Item -Path "$key\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path $key -Name '(default)' -Value 'URL:HUD'
Set-ItemProperty -Path $key -Name 'URL Protocol' -Value ''
Set-ItemProperty -Path "$key\shell\open\command" -Name '(default)' -Value $cmd
"hud:// link registered -> $hud"
'Bookmark hud://open in your browser (or type it in the address bar).'
