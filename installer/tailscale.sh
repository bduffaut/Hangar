#!/usr/bin/env bash
# Puts the Control Tower on the owner's private Tailscale network (D40). Sourced by install.sh,
# and installed as `hangar-tailscale` to run again on its own: after turning on HTTPS for the
# tailnet, after renaming the machine, or to add Tailscale to an install made without it.
#
# What it does:
#   1. Installs Tailscale if it is missing, and signs this machine in (a link to open, once).
#   2. Makes Hangar listen on this machine's Tailscale address only, so nothing else reaches it.
#   3. Gives the Control Tower HTTPS at https://<machine>.<tailnet>.ts.net with `tailscale serve`
#      when the tailnet allows it; otherwise it answers at http://<machine>.<tailnet>.ts.net.
#   4. Lets Docker publish on the Tailscale address before Tailscale is up at boot.
#
# It never restarts Docker itself, so other containers on this machine keep running.
#
# Settings (environment variables):
#   HANGAR_TAILSCALE_AUTHKEY  sign in with an auth key instead of a link (unattended installs)
#   HANGAR_TAILSCALE_NAME     the machine's name on a new sign-in (default: hangar)

# Reads one field of this machine's Tailscale status (state, dns, or certs) with plain shell
# tools: no jq or Python, which minimal systems may not have. With --peers=false the only DNSName
# is this machine's.
ts_status_field() {
  local json
  json=$(tailscale status --json --peers=false 2>/dev/null) || return 0
  case "$1" in
    state) printf '%s\n' "$json" | sed -n 's/^ *"BackendState": *"\([^"]*\)".*/\1/p' | head -1 ;;
    dns) printf '%s\n' "$json" | sed -n 's/^ *"DNSName": *"\([^"]*\)".*/\1/p' | head -1 | sed 's/\.$//' ;;
    # Empty when HTTPS certificates are off ("CertDomains": null).
    certs) printf '%s\n' "$json" | tr -d '\n ' | sed -n 's/.*"CertDomains":\["\([^"]*\)".*/\1/p' ;;
  esac
}

tailscale_install() {
  if command -v tailscale >/dev/null 2>&1; then
    ok "$(tailscale version | head -1 | sed 's/^/Tailscale /')"
    return
  fi
  curl -fsSL https://tailscale.com/install.sh | sh >/dev/null 2>&1 \
    || fail "Could not install Tailscale." "Install it by hand (tailscale.com/download/linux), then run: sudo hangar-tailscale"
  systemctl enable --now tailscaled >/dev/null 2>&1 || true
  ok "Installed Tailscale"
}

tailscale_sign_in() {
  if [ "$(ts_status_field state)" = Running ]; then
    ok "Signed in to Tailscale as $(ts_status_field dns)"
    return
  fi
  local name="${HANGAR_TAILSCALE_NAME:-hangar}"
  if [ -n "${HANGAR_TAILSCALE_AUTHKEY:-}" ]; then
    tailscale up --hostname="$name" --auth-key="$HANGAR_TAILSCALE_AUTHKEY" >/dev/null \
      || fail "Tailscale did not accept that auth key."
  else
    printf '\n  %sSign this machine in to your Tailscale account:%s\n' "$BOLD" "$RESET"
    printf '  Open the link below on any device, sign in, and approve the machine.\n'
    printf '  Use the same Tailscale account as on your phone or laptop.\n\n'
    tailscale up --hostname="$name" --timeout=15m \
      || fail "Tailscale sign-in did not finish." "Run it again when you are ready: sudo hangar-tailscale"
  fi
  ok "Signed in to Tailscale as $(ts_status_field dns)"
}

# Docker publishes Hangar on the Tailscale address; at boot that address may not exist yet.
# Allowing non-local binds lets Docker bind it anyway, and the drop-in starts Docker after
# Tailscale. Both apply from the next boot on; Docker is not restarted now.
tailscale_boot_order() {
  printf 'net.ipv4.ip_nonlocal_bind = 1\n' >/etc/sysctl.d/90-hangar.conf
  sysctl -q -p /etc/sysctl.d/90-hangar.conf >/dev/null 2>&1 || true
  install -d -m 0755 /etc/systemd/system/docker.service.d
  cat >/etc/systemd/system/docker.service.d/hangar-tailscale.conf <<'UNIT'
# Hangar listens on this machine's Tailscale address: start Docker after Tailscale.
[Unit]
After=tailscaled.service
Wants=tailscaled.service
UNIT
  systemctl daemon-reload >/dev/null 2>&1 || true
  ok "Hangar comes back on the Tailscale address after a reboot"
}

# Sets HANGAR_BIND_IP, HANGAR_LAN_IP, HANGAR_TAILSCALE_HOSTNAME and HANGAR_TAILSCALE_HTTPS in
# $ENV_FILE. Prints nothing on success but `ok` lines.
tailscale_configure() {
  local ip dns https=0
  ip=$(tailscale ip -4 2>/dev/null | head -1)
  dns=$(ts_status_field dns)
  [ -n "$ip" ] && [ -n "$dns" ] || fail "Tailscale is running but has no address yet." "Check: tailscale status"

  set_env HANGAR_BIND_IP "$ip"
  set_env HANGAR_LAN_IP "$ip"
  set_env HANGAR_TAILSCALE_HOSTNAME "$dns"

  # HTTPS needs "HTTPS certificates" turned on for the tailnet (one switch in Tailscale's admin).
  if [ -n "$(ts_status_field certs)" ]; then
    if tailscale serve --bg --https=443 http://127.0.0.1:8443 >/dev/null 2>&1; then
      https=1
      ok "HTTPS on https://$dns"
    else
      warn "Tailscale could not serve HTTPS. The Control Tower answers on http://$dns for now."
    fi
  else
    warn "HTTPS certificates are off for your tailnet, so the Control Tower uses plain HTTP over Tailscale."
    printf '    Turn them on at https://login.tailscale.com/admin/dns (HTTPS Certificates),\n'
    printf '    then run: sudo hangar-tailscale\n'
  fi
  set_env HANGAR_TAILSCALE_HTTPS "$https"
  TAILSCALE_URL="$([ "$https" = 1 ] && echo https || echo http)://$dns"
  ok "Hangar listens on $ip, your Tailscale address, only"
}

# Gives each app that wants one a private https:// address (D57): for every port Hangar listed in
# $HANGAR_DIR/state/https-ports, `tailscale serve` ends TLS on the Tailscale name at that port and
# passes the request to the proxy's loopback port of the same number. Only ports 8401-8420 are
# touched: the Control Tower's own 443 and anything else on `tailscale serve` stay exactly as they
# are. What happened to each port goes to the https-status file, for the app's page to show.
tailscale_sync_https() {
  local dir="$HANGAR_DIR/state" wanted port out line status
  wanted=$(cat "$dir/https-ports" 2>/dev/null || true)
  status=$(mktemp)
  for port in $(seq 8401 8420); do
    if printf '%s\n' "$wanted" | grep -qx "$port"; then
      if out=$(tailscale serve --bg --https="$port" "http://127.0.0.1:$port" 2>&1); then
        printf '%s ok\n' "$port" >>"$status"
      else
        case "$out" in
          *HTTPS*enable* | *"not enabled"* | *certificate*)
            line="HTTPS certificates are off for your Tailscale network. Turn them on at login.tailscale.com/admin/dns, then run: sudo hangar-tailscale" ;;
          *) line=$(printf '%s' "$out" | tr '\n' ' ' | cut -c1-200) ;;
        esac
        printf '%s %s\n' "$port" "$line" >>"$status"
      fi
    else
      tailscale serve --https="$port" off >/dev/null 2>&1 || true
    fi
  done
  install -d -m 0755 "$dir"
  install -m 0644 "$status" "$dir/https-status"
  rm -f "$status"
}

# Adds a KEY=value line to the .env, or replaces it.
set_env() {
  if grep -q "^$1=" "$ENV_FILE"; then
    sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"
  else
    printf '%s=%s\n' "$1" "$2" >>"$ENV_FILE"
  fi
}

# Run on its own (`sudo hangar-tailscale`): set up Tailscale, then restart Hangar on the new
# address.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  set -euo pipefail
  # shellcheck source=installer/lib.sh
  . "${HANGAR_DIR:-/opt/hangar}/lib.sh"
  require_root
  ENV_FILE="$HANGAR_DIR/.env"
  # `hangar-tailscale sync`: run by the hangar-https service when Hangar changes its list.
  if [ "${1:-}" = sync ]; then
    tailscale_sync_https
    exit 0
  fi
  [ -f "$ENV_FILE" ] || fail "Hangar is not installed here." "Install it first: see https://hangar.benduffaut.com/install"
  step "Joining your private network..." "Putting the Control Tower on your Tailscale network."
  tailscale_install
  tailscale_sign_in
  tailscale_boot_order
  tailscale_configure
  compose up -d hangar-proxy hangar-core >/dev/null 2>&1
  wait_for_core || fail "Hangar did not come back within 3 minutes." "See what went wrong: docker logs hangar-core"
  # The database owns the address after the first start; give it the Tailscale one too, so the
  # tower and every app's address follow.
  lan_ip=$(awk -F= '/^HANGAR_LAN_IP=/ {print $2}' "$ENV_FILE")
  docker exec hangar-core hangar-admin set-lan-ip "$lan_ip" >/dev/null 2>&1 \
    && ok "Server address set to $lan_ip" \
    || warn "Could not apply the address $lan_ip. Run: sudo hangar-admin set-lan-ip $lan_ip"
  printf '\n  Control Tower:  %s%s%s\n\n' "$BOLD" "$TAILSCALE_URL" "$RESET"
fi
