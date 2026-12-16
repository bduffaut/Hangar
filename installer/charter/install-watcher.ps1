# Starts Hangar's charter watcher (watcher.ps1) whenever you sign in to Windows. Hangar shows the
# command for it when you add a computer; run it in PowerShell opened as administrator:
#   & ([scriptblock]::Create((irm <hangar>/api/m/cluster/files/install-watcher.ps1))) -Hangar <hangar>
# Take it out again by adding -Remove.
#
# It comes straight from your Hangar, and the watcher is kept in Program Files, where only
# administrators can change it. The watcher itself runs as you, without those rights.
param([string]$Hangar, [switch]$Remove)

$ErrorActionPreference = 'Stop'
$task = 'Hangar charter watcher'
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
    if ($Remove) { Unregister-ScheduledTask -TaskName $task -Confirm:$false }
}
if ($Remove) {
    'activity.json', 'activity.json.tmp', 'keep-awake' |
        ForEach-Object { Remove-Item "$folder\$_" -Force -ErrorAction SilentlyContinue }
    Remove-Item "$programs\watcher.ps1" -Force -ErrorAction SilentlyContinue
    Write-Host 'Removed. The watcher no longer runs on this PC.'
    return
}

if (-not $Hangar) { throw 'Copy the whole command from Hangar, with -Hangar and its address.' }
New-Item -ItemType Directory -Force $programs | Out-Null
Invoke-WebRequest -UseBasicParsing "$($Hangar.TrimEnd('/'))/api/m/cluster/files/watcher.ps1" -OutFile "$programs\watcher.ps1"

# What the watcher sees is kept here. Only you, Windows itself and administrators may touch it.
New-Item -ItemType Directory -Force $folder | Out-Null
icacls $folder /setowner $me /Q | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not take ownership of $folder." }
icacls $folder /inheritance:r /grant:r "${me}:(OI)(CI)M" '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /Q | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not set who may use $folder." }
# Scripts an earlier version kept there.
'watcher.ps1', 'install-watcher.ps1', 'keeper.ps1', 'boot.ps1' |
    ForEach-Object { Remove-Item "$folder\$_" -Force -ErrorAction SilentlyContinue }

$register = @{
    TaskName    = $task
    Description = 'Tells Hangar when this PC is in use, so its jobs stop. Writes activity.json; no network.'
    Trigger     = New-ScheduledTaskTrigger -AtLogOn -User $me
    Principal   = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
    Action      = New-ScheduledTaskAction -Execute $powershell -Argument (
        "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$programs\watcher.ps1`"")
    Settings    = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit 0 `
        -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
}
Register-ScheduledTask @register -Force | Out-Null
Start-ScheduledTask -TaskName $task
Write-Host "Installed for $me and started. It writes $folder\activity.json every second."
