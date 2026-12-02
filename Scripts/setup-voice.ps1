# setup-voice.ps1 - Installs the voice engines used by the HUD chat (run once per PC).
#   Speech to text: whisper.cpp (CPU build, from github.com/ggml-org/whisper.cpp) + model ggml-<size>.bin
#                   (from huggingface.co/ggerganov/whisper.cpp), into %LOCALAPPDATA%\Hollis\voice (outside the vault).
#   Text to speech: the edge-tts Python package (pip, per user). Needs Python 3 and internet when speaking.
#   ffmpeg (winget install Gyan.FFmpeg) is also needed, to convert the browser's recording to WAV.
# Usage: powershell -ExecutionPolicy Bypass -File Scripts/setup-voice.ps1 [-Model small|base|medium]
param([ValidateSet('base', 'small', 'medium')][string]$Model = 'small')

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # makes Invoke-WebRequest much faster on PowerShell 5.1
$dir = Join-Path $env:LOCALAPPDATA 'Hollis\voice'
New-Item -ItemType Directory -Force -Path "$dir\models" | Out-Null

# 1. whisper.cpp: newest release that ships the Windows x64 CPU build
$cli = Get-ChildItem -Path "$dir\whisper" -Recurse -Filter whisper-cli.exe -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $cli) {
  $rels = Invoke-RestMethod 'https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=10' -Headers @{ 'User-Agent' = 'hollis-setup' }
  $asset = $rels | ForEach-Object { $_.assets } | Where-Object { $_.name -eq 'whisper-bin-x64.zip' } | Select-Object -First 1
  if (-not $asset) { throw 'whisper-bin-x64.zip not found in the latest whisper.cpp releases.' }
  Write-Host "Downloading $($asset.name) ($([math]::Round($asset.size / 1MB, 1)) MB)..."
  $zip = Join-Path $dir 'whisper-bin-x64.zip'
  Invoke-WebRequest $asset.browser_download_url -OutFile $zip -UseBasicParsing
  Expand-Archive $zip -DestinationPath "$dir\whisper" -Force
  Remove-Item $zip
  $cli = Get-ChildItem -Path "$dir\whisper" -Recurse -Filter whisper-cli.exe | Select-Object -First 1
  if (-not $cli) { throw 'whisper-cli.exe not found after unzipping.' }
}
Write-Host "whisper-cli: $($cli.FullName)"

# 2. Model
$modelFile = Join-Path $dir "models\ggml-$Model.bin"
if (-not (Test-Path $modelFile) -or (Get-Item $modelFile).Length -lt 50MB) {
  Write-Host "Downloading ggml-$Model.bin from Hugging Face (base ~142 MB, small ~466 MB, medium ~1.5 GB)..."
  Invoke-WebRequest "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-$Model.bin" -OutFile "$modelFile.part" -UseBasicParsing
  Move-Item "$modelFile.part" $modelFile -Force
}
Write-Host "model: $modelFile ($([math]::Round((Get-Item $modelFile).Length / 1MB)) MB)"

# 3. edge-tts
$py = Get-Command python -ErrorAction SilentlyContinue
if (-not $py) { Write-Warning 'Python not found: install it (winget install Python.Python.3.13) and run this again for the spoken replies.' }
else {
  & $py.Source -m pip install --user --upgrade --quiet edge-tts
  & $py.Source -c "import edge_tts; print('edge-tts', edge_tts.__version__ if hasattr(edge_tts, '__version__') else 'ok')"
}

# 4. ffmpeg
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) { Write-Warning 'ffmpeg not found: winget install --id Gyan.FFmpeg -e' }

# Settings the HUD server reads
[pscustomobject]@{ whisper = $cli.FullName; model = $modelFile } | ConvertTo-Json | Set-Content (Join-Path $dir 'voice.json') -Encoding UTF8
Write-Host 'Voice ready. Restart the HUD: Scripts/hud.ps1 -Stop, then hud.'
