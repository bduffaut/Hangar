#!/usr/bin/env bash
# Puts a terminal on this server into Hangar, under Computers (D105). Run once, from your own account:
#   sudo hangar-terminal
# A small program then runs here as your account (never as root) and keeps one connection open to
# Hangar, over which admins open terminals in the browser, and Claude Code does if its key may use
# terminals. Safe to run again: it updates the program and gives it a new key.
# Undo with: sudo hangar-terminal off
set -euo pipefail

HANGAR_DIR="${HANGAR_DIR:-/opt/hangar}"
# shellcheck source=installer/lib.sh
. "$HANGAR_DIR/lib.sh"
AGENT_DIR=/opt/hangar-charter
KEY_FILE=/etc/hangar-charter.env
UNIT=/etc/systemd/system/hangar-terminal.service

require_root
[ -f "$HANGAR_DIR/.env" ] || fail "Hangar is not installed in $HANGAR_DIR."

case "${1:-}" in
  '') ;;
  off)
    systemctl disable --now hangar-terminal >/dev/null 2>&1 || true
    rm -f "$UNIT" "$KEY_FILE" "$AGENT_DIR/terminal.py"
    rmdir "$AGENT_DIR" 2>/dev/null || true
    systemctl daemon-reload
    docker exec hangar-core hangar-admin server-terminal off ||
      fail "The terminal is stopped, but Hangar still lists this server." "Remove it under Computers in Hangar."
    ok "The server's terminal is off, and Hangar has forgotten its key"
    echo "  Sessions that were open keep running. See them with: tmux ls"
    exit 0
    ;;
  *) fail "Unknown option: $1" "Use: sudo hangar-terminal, or: sudo hangar-terminal off" ;;
esac

who="${SUDO_USER:-}"
if [ -z "$who" ] || [ "$who" = root ]; then
  fail "Run this with sudo from your own account, not as root." "The terminal runs as the account that runs this."
fi
[ -d /run/systemd/system ] || fail "This needs systemd."
command -v python3 >/dev/null 2>&1 || fail "Python 3 is missing." "Install it: sudo apt-get install python3"
if ! command -v tmux >/dev/null 2>&1; then
  echo "Installing tmux…"
  apt-get install -y -qq tmux >/dev/null
fi

setting() { awk -F= -v name="$1" '$1 == name {print $2}' "$HANGAR_DIR/.env"; }
tower=$(setting HANGAR_TAILSCALE_HOSTNAME)
if [ -n "$tower" ]; then
  scheme=http
  [ "$(setting HANGAR_TAILSCALE_HTTPS)" = 1 ] && scheme=https
  url="$scheme://$tower"
else
  url="http://$(setting HANGAR_LAN_IP)"
fi
curl -fsS -o /dev/null --max-time 15 "$url/api/health" ||
  fail "This server cannot open Hangar at $url." "Check that Hangar runs: sudo hangar-doctor"

install -d -m 0755 "$AGENT_DIR"
# Whole before it replaces the old one.
new=$(mktemp)
trap 'rm -f "$new"' EXIT
docker exec hangar-core cat installer/charter/terminal.py >"$new"
[ -s "$new" ] || fail "This version of Hangar has no terminal program." "Update Hangar first: sudo hangar-update"
install -m 0644 "$new" "$AGENT_DIR/terminal.py"

key=$(docker exec hangar-core hangar-admin server-terminal add "$(hostname -s)") ||
  fail "Hangar did not add this server." "What it said is above."
( umask 077; printf 'HANGAR_URL=%s\nHANGAR_KEY=%s\n' "$url" "$key" >"$KEY_FILE" )
chmod 600 "$KEY_FILE"

cat >"$UNIT" <<SERVICE
[Unit]
Description=Hangar's terminal on this server, and the programs it keeps running
After=network-online.target tailscaled.service docker.service
StartLimitIntervalSec=0

[Service]
User=$who
EnvironmentFile=$KEY_FILE
ExecStart=/usr/bin/python3 $AGENT_DIR/terminal.py
KillMode=process
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
SERVICE
# Lets this account's tmux sessions outlive any sign-in.
loginctl enable-linger "$who" >/dev/null 2>&1 || true
systemctl daemon-reload
systemctl enable hangar-terminal >/dev/null 2>&1
systemctl restart hangar-terminal

ok "This server has a terminal in Hangar, under Computers. It runs as $who."
if [[ "$(sudo -l -U "$who" 2>/dev/null || true)" == *NOPASSWD* ]]; then
  warn "$who can use sudo here without a password, so this terminal can do anything on this server."
fi
echo "  Admins can open it over Tailscale, and so can Claude Code with a key that may use terminals."
echo "  Turn it off again with: sudo hangar-terminal off"
