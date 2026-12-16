# Keeps this PC ready for Hangar while you are away (D91): Linux (WSL) starts when Windows starts,
# before anyone signs in, and comes back after an update, a restart or a power cut. Hangar shows the
# command for it; run it in PowerShell opened as administrator:
#   & ([scriptblock]::Create((irm <hangar>/api/m/cluster/files/keeper.ps1)))
# Take it out again by adding -Remove.
#
# It adds one scheduled task, runs as you without a stored password, and stops this PC from sleeping
# while it is plugged in. It also writes boot.json, so Hangar can show when Windows last started.
param([switch]$Remove, [string]$Distro, [switch]$KeepSleep)

$ErrorActionPreference = 'Stop'
$task = 'Hangar keeps Linux running'
$folder = "$env:ProgramData\hangar-charter"
$programs = "$env:ProgramFiles\Hangar"
# Windows' own PowerShell, whichever one this runs in: PowerShell 7 has none beside it.
$powershell = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$rights = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $rights.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Open PowerShell as administrator, then run this again.'
}

if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $task
    Unregister-ScheduledTask -TaskName $task -Confirm:$false
}
if ($Remove) {
    Remove-Item "$folder\boot.json", "$programs\boot.ps1", "$programs\linux.ps1" -Force -ErrorAction SilentlyContinue
    Write-Host 'Removed. Linux now starts only when you open it, and sleep settings are as you left them.'
    return
}

if (-not $Distro) {
    $lxss = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Lxss'
    $default = (Get-ItemProperty $lxss -ErrorAction SilentlyContinue).DefaultDistribution
    if ($default) { $Distro = (Get-ItemProperty "$lxss\$default").DistributionName }
}
if (-not $Distro) { throw 'No Linux (WSL) distribution was found. Install one first, then run this again.' }

New-Item -ItemType Directory -Force $folder, $programs | Out-Null
# Written at every start, so Hangar can tell a restart from a computer that went quiet.
@'
$started = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
@{ windowsStartedAt = $started; keeper = $true } | ConvertTo-Json | Set-Content -Encoding utf8 "$env:ProgramData\hangar-charter\boot.json"
'@ | Set-Content -Encoding utf8 "$programs\boot.ps1"
# The task writes boot.json itself, as you. A copy made here would belong to administrators, and
# the task, which runs without those rights, could never update it.
Remove-Item "$folder\boot.json" -Force -ErrorAction SilentlyContinue

# A program that never ends keeps WSL from shutting itself down when idle. When WSL stops all the
# same (a crash, an update of WSL, `wsl --shutdown`), it is started again half a minute later.
@"
while (`$true) {
    & "`$env:SystemRoot\System32\wsl.exe" -d '$($Distro.Replace("'", "''"))' --exec sleep infinity
    Start-Sleep -Seconds 30
}
"@ | Set-Content -Encoding utf8 "$programs\linux.ps1"

$hidden = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass'
$register = @{
    TaskName    = $task
    Description = "Starts Linux ($Distro) with Windows and keeps it running, so Hangar can reach this PC."
    Trigger     = @(
        (New-ScheduledTaskTrigger -AtStartup),
        (New-ScheduledTaskTrigger -AtLogOn -User $me)
    )
    # S4U: runs whether or not you are signed in, with no password stored.
    Principal   = New-ScheduledTaskPrincipal -UserId $me -LogonType S4U -RunLevel Limited
    Action      = @(
        (New-ScheduledTaskAction -Execute $powershell -Argument "$hidden -File `"$programs\boot.ps1`""),
        (New-ScheduledTaskAction -Execute $powershell -Argument "$hidden -File `"$programs\linux.ps1`"")
    )
    Settings    = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit 0 `
        -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -DontStopOnIdleEnd
}
Register-ScheduledTask @register -Force | Out-Null
Start-ScheduledTask -TaskName $task

if (-not $KeepSleep) {
    # Only while plugged in. Use -KeepSleep to leave these alone.
    powercfg /change standby-timeout-ac 0
    powercfg /change hibernate-timeout-ac 0
    Write-Host 'This PC no longer sleeps or hibernates while plugged in.'
}

Write-Host "Done. Linux ($Distro) now starts with Windows, even before you sign in, and comes back by itself."
Write-Host 'Two settings only you can change are in the Guide, under Computers: restore power after a power cut'
Write-Host '(in the BIOS), and letting Windows finish updates without you.'
