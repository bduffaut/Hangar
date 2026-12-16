# Hangar charter watcher: tells Hangar's agent in WSL2 whether someone is using this PC.
#
# WSL2 cannot see the keyboard, the mouse or the lock screen, so this runs in the signed-in
# person's Windows session. Once a second it writes activity.json, which holds only:
#   at           when this was written (UTC)
#   idleSeconds  seconds since the last keyboard or mouse input (never which key, or where)
#   locked       whether the session is locked
#   fullScreen   whether a full-screen app or game is showing
#   signedInAt   the last sign-in or unlock (UTC)
# While a file named keep-awake sits in the same folder, it also stops Windows from sleeping.
# It never uses the network and writes nothing else.
param([string]$Folder = "$env:ProgramData\hangar-charter")

$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class Charter {
    [StructLayout(LayoutKind.Sequential)]
    struct LastInput { public uint Size; public uint Time; }

    // WTSINFOEXW: the level, then WTSINFOEX_LEVEL1_W, which Windows aligns to 8 bytes.
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct SessionInfo { public int Level; public SessionDetail Detail; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct SessionDetail {
        public int SessionId, State, Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 33)] public string Station;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 21)] public string User;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 18)] public string Domain;
        public long LogonTime, ConnectTime, DisconnectTime, LastInputTime, CurrentTime;
        public int InBytes, OutBytes, InFrames, OutFrames, InCompressed, OutCompressed;
    }

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool GetLastInputInfo(ref LastInput info);
    [DllImport("shell32.dll")]
    static extern int SHQueryUserNotificationState(out int state);
    [DllImport("wtsapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool WTSQuerySessionInformationW(IntPtr server, int session, int what, out IntPtr data, out int size);
    [DllImport("wtsapi32.dll")]
    static extern void WTSFreeMemory(IntPtr data);
    [DllImport("kernel32.dll")]
    static extern uint SetThreadExecutionState(uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool MoveFileExW(string from, string to, int flags);

    public static int IdleSeconds() {
        var info = new LastInput { Size = 8 };
        if (!GetLastInputInfo(ref info)) throw new Win32Exception();
        // Unsigned, so it stays right when the tick counter wraps every 49.7 days.
        return (int)(unchecked((uint)Environment.TickCount - info.Time) / 1000);
    }

    // 2: a full-screen app, 3: a full-screen Direct3D game, 4: presentation mode.
    public static bool FullScreen() {
        int state;
        Marshal.ThrowExceptionForHR(SHQueryUserNotificationState(out state));
        return state >= 2 && state <= 4;
    }

    public static void Session(out bool locked, out DateTime logon) {
        IntPtr data; int size;
        // -1: this session, 25: WTSSessionInfoEx
        if (!WTSQuerySessionInformationW(IntPtr.Zero, -1, 25, out data, out size)) throw new Win32Exception();
        try {
            var info = (SessionInfo)Marshal.PtrToStructure(data, typeof(SessionInfo));
            locked = info.Detail.Flags == 0;
            logon = DateTime.FromFileTimeUtc(info.Detail.LogonTime);
        } finally { WTSFreeMemory(data); }
    }

    // ES_CONTINUOUS, plus ES_SYSTEM_REQUIRED to stay awake. Windows drops it if this program ends.
    public static uint KeepAwake(bool on) {
        return SetThreadExecutionState(on ? 0x80000001u : 0x80000000u);
    }

    // One step, so a reader sees the old file or the new one, never half of one.
    public static void Replace(string from, string to) {
        if (!MoveFileExW(from, to, 1)) throw new Win32Exception();
    }
}
'@

$file = Join-Path $Folder 'activity.json'
$keepAwake = Join-Path $Folder 'keep-awake'
New-Item -ItemType Directory -Force $Folder | Out-Null

$locked = $false
$signedInAt = [datetime]::MinValue
[Charter]::Session([ref]$locked, [ref]$signedInAt)

# After a restart of this script, carry on from the last file so an earlier unlock is not lost.
$wasLocked = $locked
try {
    $last = Get-Content -Raw $file | ConvertFrom-Json
    $lastSignIn = ([datetime]$last.signedInAt).ToUniversalTime()
    if ($lastSignIn -gt $signedInAt) { $signedInAt = $lastSignIn }
    $wasLocked = $last.locked
} catch { }

while ($true) {
    # A failed second (say, the file was being read) is skipped; the next one tries again.
    try {
        [Charter]::KeepAwake((Test-Path $keepAwake)) | Out-Null

        $logon = [datetime]::MinValue
        [Charter]::Session([ref]$locked, [ref]$logon)
        $now = [datetime]::UtcNow
        if ($wasLocked -and -not $locked) { $signedInAt = $now }
        $wasLocked = $locked

        $json = [ordered]@{
            at          = $now.ToString('s') + 'Z'
            idleSeconds = [Charter]::IdleSeconds()
            locked      = $locked
            fullScreen  = [Charter]::FullScreen()
            signedInAt  = $signedInAt.ToString('s') + 'Z'
        } | ConvertTo-Json -Compress
        [IO.File]::WriteAllText("$file.tmp", $json) # UTF-8 without BOM
        [Charter]::Replace("$file.tmp", $file)
    } catch { Write-Warning $_ }
    Start-Sleep -Seconds 1
}
