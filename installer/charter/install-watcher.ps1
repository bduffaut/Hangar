#Requires -RunAsAdministrator
# Starts Hangar's charter watcher (watcher.ps1, next to this file) whenever you sign in to Windows.
# Run it yourself, from PowerShell opened as administrator:
#   powershell -ExecutionPolicy Bypass -File install-watcher.ps1
# Take it out again with:
#   powershell -ExecutionPolicy Bypass -File install-watcher.ps1 -Remove
#
# Administrator is only for adding the task. The watcher itself runs as you, without those rights.
param([switch]$Remove)

$ErrorActionPreference = 'Stop'
$task = 'Hangar charter watcher'
$boot = 'Hangar charter start WSL'
$folder = "$env:ProgramData\hangar-charter"
$me = [Security.Principal.WindowsIdentity]::GetCurrent().Name

if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $task
    if ($Remove) { Unregister-ScheduledTask -TaskName $task -Confirm:$false }
}
if ($Remove) {
    Unregister-ScheduledTask -TaskName $boot -Confirm:$false -ErrorAction SilentlyContinue
    'watcher.ps1', 'activity.json', 'activity.json.tmp', 'keep-awake' |
        ForEach-Object { Remove-Item "$folder\$_" -Force -ErrorAction SilentlyContinue }
    Write-Host 'Removed. The watcher no longer runs on this PC.'
    return
}

# The task runs this copy, so moving or editing the original changes nothing until you reinstall.
New-Item -ItemType Directory -Force $folder | Out-Null
# Hangar's setup may have put it there already, and a file cannot be copied onto itself.
if ($PSScriptRoot -ne $folder) { Copy-Item "$PSScriptRoot\watcher.ps1" "$folder\watcher.ps1" -Force }

$register = @{
    TaskName    = $task
    Description = 'Tells Hangar when this PC is in use, so its jobs stop. Writes activity.json; no network.'
    Trigger     = New-ScheduledTaskTrigger -AtLogOn -User $me
    Principal   = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
    Action      = New-ScheduledTaskAction -Execute "$PSHOME\powershell.exe" -Argument (
        "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$folder\watcher.ps1`"")
    Settings    = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit 0 `
        -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
}
Register-ScheduledTask @register -Force | Out-Null
Start-ScheduledTask -TaskName $task
Write-Host "Installed for $me and started. It writes $folder\activity.json every second."

# After a restart, such as for Windows Update, start Linux without anyone signing in, so the PC
# can take jobs again. S4U runs it as you without saving your password. It starts your default
# WSL distribution, and .wslconfig's instanceIdleTimeout=-1 keeps that running.
$start = @{
    TaskName    = $boot
    Description = 'Starts WSL when Windows starts, so Hangar can send this PC jobs.'
    Trigger     = New-ScheduledTaskTrigger -AtStartup
    Principal   = New-ScheduledTaskPrincipal -UserId $me -LogonType S4U -RunLevel Limited
    Action      = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wsl.exe" -Argument '--exec /bin/true'
}
Register-ScheduledTask @start -Force | Out-Null
Write-Host "Also added '$boot', which starts Linux when Windows starts."
