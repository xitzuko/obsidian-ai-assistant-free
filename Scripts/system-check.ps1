# system-check.ps1: quick health report for the assistant. Read-only.
$ErrorActionPreference = 'SilentlyContinue'

Write-Output "=== SYSTEM CHECK $(Get-Date -Format 'yyyy-MM-dd HH:mm') ==="

# Uptime
$os = Get-CimInstance Win32_OperatingSystem
$up = (Get-Date) - $os.LastBootUpTime
Write-Output ("Uptime: {0}d {1}h {2}m" -f $up.Days, $up.Hours, $up.Minutes)

# Battery
$bat = Get-CimInstance Win32_Battery
if ($bat) {
    $status = switch ($bat.BatteryStatus) { 1 {'On battery'} 2 {'Plugged in'} 3 {'Fully charged'} 6 {'Charging'} 7 {'Charging (high)'} 8 {'Charging (low)'} 9 {'Charging (critical)'} default {"Status $($bat.BatteryStatus)"} }
    Write-Output "Battery: $($bat.EstimatedChargeRemaining)% - $status"
} else {
    Write-Output "Battery: none detected"
}

# Memory
$totalGB = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
$freeGB  = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
$usedPct = [math]::Round((1 - $os.FreePhysicalMemory / $os.TotalVisibleMemorySize) * 100)
Write-Output "Memory: $usedPct% used ($freeGB GB free of $totalGB GB)"

# CPU load
$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
Write-Output "CPU load: $cpu%"

# Disks
Write-Output ""
Write-Output "--- Disks ---"
Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {
    $free = [math]::Round($_.FreeSpace / 1GB, 1)
    $size = [math]::Round($_.Size / 1GB, 1)
    $pct  = if ($_.Size) { [math]::Round($_.FreeSpace / $_.Size * 100) } else { 0 }
    $flag = if ($pct -lt 10) { '  <-- LOW' } else { '' }
    Write-Output "$($_.DeviceID) $free GB free of $size GB ($pct% free)$flag"
}

# Heaviest processes
Write-Output ""
Write-Output "--- Top 8 processes by memory ---"
Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 |
    ForEach-Object { "{0,-30} {1,8:N0} MB" -f $_.ProcessName, ($_.WorkingSet64 / 1MB) } | Write-Output

Write-Output ""
Write-Output "--- Top 8 processes by total CPU time ---"
Get-Process | Where-Object { $_.CPU } | Sort-Object CPU -Descending | Select-Object -First 8 |
    ForEach-Object { "{0,-30} {1,10:N0} s" -f $_.ProcessName, $_.CPU } | Write-Output
