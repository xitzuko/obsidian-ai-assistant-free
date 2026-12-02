# set-gemini-key.ps1 - Guarda tu API key de Gemini (Google AI Studio) para tu usuario de Windows.
# Gemini CLI y el morning automatico la leen de la variable de entorno GEMINI_API_KEY.
# La key queda en tu perfil de Windows, NUNCA dentro del vault (asi no termina en git ni en GitHub).
#
# Uso:   powershell -ExecutionPolicy Bypass -File Scripts\set-gemini-key.ps1
# Crear la key (gratis): https://aistudio.google.com/apikey
# Quitarla:  [Environment]::SetEnvironmentVariable('GEMINI_API_KEY', $null, 'User')
# Este archivo es ASCII a proposito (PowerShell 5.1 lee mal los acentos sin BOM).
param([switch]$NoBrowser)

$cur = [Environment]::GetEnvironmentVariable('GEMINI_API_KEY', 'User')
if ($cur) { Write-Host "  Ya tienes una key guardada (termina en ...$($cur.Substring([Math]::Max(0, $cur.Length - 4))))." }

Write-Host '  1. Abre https://aistudio.google.com/apikey, inicia sesion con Google y pulsa "Create API key".'
Write-Host '  2. Copia la key y pegala aqui (no se ve mientras la pegas). Enter vacio = no cambiar nada.'
if (-not $NoBrowser) { Start-Process 'https://aistudio.google.com/apikey' }

$sec = Read-Host '  API key' -AsSecureString
$key = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)).Trim()
if (-not $key) { Write-Host '  Sin cambios.'; return }
if ($key -notmatch '^[A-Za-z0-9_\-\.]{20,}$') { Write-Host '  Eso no parece una API key. No guarde nada.' -ForegroundColor Yellow; return }

[Environment]::SetEnvironmentVariable('GEMINI_API_KEY', $key, 'User')
$env:GEMINI_API_KEY = $key
Write-Host '  Guardada para tu usuario. Abre una terminal NUEVA para que "gemini" la vea.' -ForegroundColor Green
Write-Host '  Si Gemini pregunta como autenticarse, elige "Use Gemini API Key".'
