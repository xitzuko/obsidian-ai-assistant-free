# install-morning-task.ps1
# Registra la tarea programada "Assistant - Morning", que corre Scripts/morning-auto.ps1 al iniciar sesión.
# Uso (PowerShell normal, no admin):
#   powershell -ExecutionPolicy Bypass -File Scripts\install-morning-task.ps1
# Para quitarla:
#   Unregister-ScheduledTask -TaskName 'Assistant - Morning' -Confirm:$false

param([string]$Language = 'español')

$vault = Split-Path $PSScriptRoot -Parent
$script = Join-Path $vault 'Scripts\morning-auto.ps1'

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -Language `"$Language`"" `
    -WorkingDirectory $vault
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'Assistant - Morning' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null

Write-Host "Listo: 'Assistant - Morning' correrá $script cada vez que inicies sesión (una vez al día)." -ForegroundColor Green
Write-Host "Pruébalo ahora con: Start-ScheduledTask -TaskName 'Assistant - Morning'"
