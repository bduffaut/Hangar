#!/usr/bin/env bash
# Makes this computer a helper that runs Hangar's queued jobs while nobody is using it (D90).
# Run inside Linux (on Windows: inside WSL2 with systemd) with the command Hangar shows under
# Computers → Add a computer:
#   curl -fsSL <hangar>/api/m/cluster/files/setup.sh | sudo bash -s -- <hangar> <key>
# Undo with: sudo k3s-agent-uninstall.sh && sudo systemctl disable --now hangar-charter hangar-terminal
set -euo pipefail

die() { echo "✗ $*" >&2; exit 1; }
URL="${1:-}"
KEY="${2:-}"
[ "$(id -u)" = 0 ] || die "Run it with sudo."
[ -n "$URL" ] && [ -n "$KEY" ] || die "Copy the whole command from Hangar, under Computers."
[ -d /run/systemd/system ] || die "This needs systemd. In WSL2, add [boot] systemd=true to /etc/wsl.conf, then run: wsl --shutdown"

if ! command -v tailscale >/dev/null 2>&1; then
  echo "Installing Tailscale…"
  curl -fsSL https://tailscale.com/install.sh | sh
fi
if ! tailscale ip -4 >/dev/null 2>&1; then
  echo "Sign this computer in to your Tailscale network with the link below."
  tailscale up
fi
IP="$(tailscale ip -4 | head -1)"
# Tailscale comes back by itself however it stopped, so Hangar can always reach this computer.
install -d /etc/systemd/system/tailscaled.service.d
printf '[Unit]\nStartLimitIntervalSec=0\n\n[Service]\nRestart=always\nRestartSec=5\n' \
  >/etc/systemd/system/tailscaled.service.d/hangar.conf

JOIN="$(curl -fsS -H "Authorization: Bearer $KEY" "$URL/api/m/cluster/agent/join")" ||
  die "Hangar did not accept this computer. Check that sudo hangar-cluster ran on the server."
field() { printf '%s' "$JOIN" | python3 -c "import json,sys; print(json.load(sys.stdin)['$1'])"; }

# A GPU needs NVIDIA's container toolkit before k3s starts, so that k3s finds it.
if [ -x /usr/lib/wsl/lib/nvidia-smi ] || command -v nvidia-smi >/dev/null 2>&1; then
  if ! command -v nvidia-container-runtime >/dev/null 2>&1; then
    echo "Installing the NVIDIA container toolkit…"
    curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey |
      gpg --dearmor --yes -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg
    curl -fsSL https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list |
      sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#' \
        >/etc/apt/sources.list.d/nvidia-container-toolkit.list
    apt-get update -qq
    apt-get install -y -qq nvidia-container-toolkit >/dev/null
  fi
fi

echo "Joining the cluster…"
curl -fsSL https://get.k3s.io |
  INSTALL_K3S_VERSION="$(field version)" K3S_URL="$(field server)" K3S_TOKEN="$(field token)" \
    sh -s - agent --node-name="$(field name)" --node-ip="$IP" --flannel-iface=tailscale0 \
    --node-taint=hangar.dev/charter=preemptible:NoSchedule \
    --kubelet-arg=system-reserved=cpu=500m,memory=1Gi

install -d -m 0755 /opt/hangar-charter
for f in charter.py terminal.py; do
  curl -fsSL "$URL/api/m/cluster/files/$f" -o "/opt/hangar-charter/$f"
done
( umask 077; printf 'HANGAR_URL=%s\nHANGAR_KEY=%s\n' "$URL" "$KEY" >/etc/hangar-charter.env )
cat >/etc/systemd/system/hangar-charter.service <<'UNIT'
[Unit]
Description=Tells Hangar when this computer is free for jobs
After=network-online.target tailscaled.service
StartLimitIntervalSec=0

[Service]
EnvironmentFile=/etc/hangar-charter.env
ExecStart=/usr/bin/python3 /opt/hangar-charter/charter.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

# The terminal runs as the person who ran this setup, never as root, and keeps its sessions in tmux.
TERMINAL_USER="${SUDO_USER:-}"
if [ -n "$TERMINAL_USER" ] && [ "$TERMINAL_USER" != root ]; then
  command -v tmux >/dev/null 2>&1 || { echo "Installing tmux…"; apt-get install -y -qq tmux >/dev/null; }
  # The key stays readable by root only; systemd hands it to the terminal when it starts.
  cat >/etc/systemd/system/hangar-terminal.service <<UNIT
[Unit]
Description=Hangar's terminal on this computer, and the programs it keeps running
After=network-online.target tailscaled.service
StartLimitIntervalSec=0

[Service]
User=$TERMINAL_USER
EnvironmentFile=/etc/hangar-charter.env
ExecStart=/usr/bin/python3 /opt/hangar-charter/terminal.py
KillMode=process
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
  # Lets this person's tmux sessions outlive any sign-in, so they keep running while nobody is here.
  loginctl enable-linger "$TERMINAL_USER" >/dev/null 2>&1 || true
else
  echo "Run this with sudo from your own account to get the terminal. It is skipped for root."
fi
systemctl daemon-reload
systemctl enable --now hangar-charter >/dev/null
if [ -f /etc/systemd/system/hangar-terminal.service ]; then
  systemctl enable hangar-terminal >/dev/null
  systemctl restart hangar-terminal
fi

if [ -d /mnt/c/ProgramData ]; then
  WIN=/mnt/c/ProgramData/hangar-charter
  install -d "$WIN"
  for f in watcher.ps1 install-watcher.ps1 keeper.ps1; do
    curl -fsSL "$URL/api/m/cluster/files/$f" -o "$WIN/$f"
  done
  echo
  echo "Two steps are left, in Windows. In PowerShell opened as administrator, run:"
  echo '  powershell -ExecutionPolicy Bypass -File C:\ProgramData\hangar-charter\install-watcher.ps1'
  echo '  powershell -ExecutionPolicy Bypass -File C:\ProgramData\hangar-charter\keeper.ps1'
  echo "The first tells Hangar when you are using this PC. Until it runs, Hangar sends it nothing."
  echo "The second starts Linux with Windows, so this PC comes back by itself after a restart."
fi
echo "✓ Done. It shows up in Hangar under Computers within a minute."
