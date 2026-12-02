# hud.ps1 - Opens the dashboard (web HUD) in the browser, starting the local server if needed.
#   Scripts/hud.ps1         start (if not running) and open http://localhost:7777
#   Scripts/hud.ps1 -Stop   stop the server
# The server also stops by itself after 30 minutes without the page open.
param([switch]$Stop, [int]$Port = 7777)

$url = "http://localhost:$Port/"

function Test-Hud {
  try { (Invoke-WebRequest "${url}api/ping" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { $false }
}

if ($Stop) {
  try { Invoke-WebRequest "${url}api/stop" -UseBasicParsing -TimeoutSec 2 | Out-Null; 'HUD stopped.' } catch { 'HUD was not running.' }
  return
}

if (-not (Test-Hud)) {
  $server = Join-Path $PSScriptRoot 'hud\server.ps1'
  Start-Process powershell -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$server`"", '-Port', $Port)
  for ($i = 0; $i -lt 25 -and -not (Test-Hud); $i++) { Start-Sleep -Milliseconds 300 }
  if (-not (Test-Hud)) { Write-Error "The HUD server did not start on port $Port."; return }
}

Start-Process $url
"HUD running at $url"
