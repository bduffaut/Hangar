#!/usr/bin/env python3
"""Tells Hangar whether this computer is free (D90). Hangar decides what to do about it.

On Windows (WSL2), watcher.ps1 writes what it sees of the keyboard, mouse and screen to a file
this reads. When that file is old and someone is signed in, or it cannot be told whether anyone
is, the computer counts as in use. Standard library only.
"""
import json
import os
import re
import shutil
import subprocess
import time
import urllib.request
from datetime import datetime, timezone

WINDOWS = "/mnt/c/ProgramData/hangar-charter"
ACTIVITY = os.path.join(WINDOWS, "activity.json")
KEEP_AWAKE = os.path.join(WINDOWS, "keep-awake")
# keeper.ps1 writes this when Windows starts, from the task that keeps WSL running.
BOOT = os.path.join(WINDOWS, "boot.json")
SERVICES = ("tailscaled", "k3s-agent", "hangar-charter", "hangar-terminal")
FRESH_SECONDS = 10
JOBS = "/var/lib/hangar-jobs"
JOB_ID = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")


def run(*command):
    try:
        done = subprocess.run(command, capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return done.stdout if done.returncode == 0 else None


def is_wsl():
    with open("/proc/version") as f:
        return "microsoft" in f.read().lower()


def signed_in_windows():
    """True unless Windows says plainly that nobody has a desktop open."""
    listed = run("/mnt/c/Windows/System32/tasklist.exe", "/FI", "IMAGENAME eq explorer.exe", "/NH")
    # Silence is not an answer either: only a reply that leaves it out means nobody is there.
    return not (listed or "").strip() or "explorer.exe" in listed.lower()


def read(path, attempts=3):
    """The watcher replaces the file every second, so one failed open is worth another try."""
    for attempt in range(attempts):
        try:
            with open(path, encoding="utf-8-sig") as f:
                return json.load(f)
        except (OSError, ValueError):
            if attempt == attempts - 1:
                raise
            time.sleep(0.1)


def activity(path=ACTIVITY, now=None, wsl=None, signed_in=signed_in_windows):
    """What to report about the person at the computer."""
    nobody = {"idleSeconds": None, "signedIn": False, "fullScreen": False, "signedInAt": None}
    if not (is_wsl() if wsl is None else wsl):
        return nobody  # A spare Linux machine has no one at it.
    try:
        seen = read(path)
        at = datetime.fromisoformat(seen["at"].replace("Z", "+00:00"))
        age = ((now or datetime.now(timezone.utc)) - at).total_seconds()
        if age <= FRESH_SECONDS:
            return {
                "idleSeconds": max(0, int(seen["idleSeconds"])),
                "signedIn": True,
                "fullScreen": bool(seen["fullScreen"]),
                "signedInAt": seen.get("signedInAt"),
            }
    except (OSError, ValueError, KeyError, TypeError):
        pass
    if signed_in():
        return {**nobody, "signedIn": True}
    return nobody


def hardware():
    with open("/proc/meminfo") as f:
        total_kb = int(f.readline().split()[1])
    smi = "/usr/lib/wsl/lib/nvidia-smi" if os.path.exists("/usr/lib/wsl/lib/nvidia-smi") else "nvidia-smi"
    gpu = run(smi, "--query-gpu=name", "--format=csv,noheader")
    return {
        "cores": os.cpu_count() or 1,
        "memoryGb": round(total_kb / 1024 / 1024, 1),
        "gpu": gpu.strip().splitlines()[0][:100] if gpu and gpu.strip() else None,
    }


def present(seen):
    """Someone is at the computer right now, as far as this can tell."""
    if not seen["signedIn"]:
        return False
    return seen["fullScreen"] or seen["idleSeconds"] is None or seen["idleSeconds"] < 60


def stop_jobs():
    """For when Hangar cannot be reached and so cannot stop them itself."""
    ids = run("k3s", "crictl", "ps", "-q", "--label", "io.kubernetes.pod.namespace=hangar-jobs")
    if ids and ids.split():
        run("k3s", "crictl", "rm", "-f", *ids.split())


def clean_jobs(keep, root=JOBS):
    """Deletes the kept folders of jobs that were deleted in Hangar."""
    if not isinstance(keep, list):
        return
    try:
        names = os.listdir(root)
    except OSError:
        return
    for name in names:
        path = os.path.join(root, name)
        if JOB_ID.fullmatch(name) and name not in keep and not os.path.islink(path):
            shutil.rmtree(path, ignore_errors=True)


def keep_awake(on):
    try:
        if on:
            # Ordinary users can write here, so never follow a link or empty what is there.
            os.close(os.open(KEEP_AWAKE, os.O_CREAT | os.O_WRONLY | os.O_NOFOLLOW, 0o644))
        else:
            os.remove(KEEP_AWAKE)
    except OSError:
        pass


def iso(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def service(name):
    shown = run("systemctl", "show", "-p", "ActiveState", "-p", "NRestarts", name) or ""
    values = dict(line.split("=", 1) for line in shown.splitlines() if "=" in line)
    restarts = values.get("NRestarts", "0")
    return {
        "name": name,
        "running": values.get("ActiveState") == "active",
        "restarts": int(restarts) if restarts.isdigit() else 0,
    }


def health(now=None, wsl=None, boot=BOOT, uptime="/proc/uptime"):
    """When this computer last started and whether each part Hangar needs is running."""
    now = time.time() if now is None else now
    wsl = is_wsl() if wsl is None else wsl
    linux = None
    try:
        with open(uptime) as f:
            linux = iso(now - float(f.read().split()[0]))
    except (OSError, ValueError, IndexError):
        pass
    windows, keeper = None, None
    if wsl:
        try:
            seen = read(boot, attempts=1)
        except (OSError, ValueError):
            seen = {}
        seen = seen if isinstance(seen, dict) else {}
        windows = seen.get("windowsStartedAt") if isinstance(seen.get("windowsStartedAt"), str) else None
        keeper = bool(seen.get("keeper"))
    return {
        "windowsStartedAt": windows,
        "linuxStartedAt": linux,
        "startsWithWindows": keeper,
        "services": [service(name) for name in SERVICES],
    }


def send(url, key, report):
    request = urllib.request.Request(
        url + "/api/m/cluster/agent/report",
        data=json.dumps(report).encode(),
        headers={"content-type": "application/json", "authorization": "Bearer " + key, "origin": url},
    )
    with urllib.request.urlopen(request, timeout=10) as response:
        return json.load(response)


def main():
    url = os.environ["HANGAR_URL"].rstrip("/")
    key = os.environ["HANGAR_KEY"]
    machine = hardware()
    sent_at, last, reached_at = 0.0, None, time.monotonic()
    checked_at, state = 0.0, None
    cleaned_at = time.monotonic()
    while True:
        seen = activity()
        joined = run("systemctl", "is-active", "k3s-agent") is not None
        # Sent at once when someone comes or goes, and every 5 seconds otherwise.
        changed = last != (present(seen), seen["signedIn"], seen["fullScreen"], joined)
        if changed or time.monotonic() - sent_at >= 5:
            sent_at = time.monotonic()
            last = (present(seen), seen["signedIn"], seen["fullScreen"], joined)
            if time.monotonic() - checked_at >= 30:
                checked_at, state = time.monotonic(), health()
            try:
                reply = send(url, key, {**seen, **machine, "joined": joined, "health": state})
                reached_at = time.monotonic()
                keep_awake(reply["keepAwake"])
                if time.monotonic() - cleaned_at >= 600:
                    cleaned_at = time.monotonic()
                    clean_jobs(reply.get("keepJobs"))
            except (OSError, ValueError, KeyError) as error:
                print("Could not reach Hangar:", error, flush=True)
                if time.monotonic() - reached_at > 30:
                    keep_awake(False)
                    if present(seen):
                        stop_jobs()
        time.sleep(1)


if __name__ == "__main__":
    main()
