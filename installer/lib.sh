# Shared helpers for install.sh, update.sh, and uninstall.sh. Each themed line is followed by a
# plain description; errors and warnings are always plain.

HANGAR_DIR="${HANGAR_DIR:-/opt/hangar}"

if [ -t 1 ]; then
  BOLD=$'\033[1m'; DIM=$'\033[2m'; TEAL=$'\033[36m'; GREEN=$'\033[32m'; YELLOW=$'\033[33m'; RED=$'\033[31m'; RESET=$'\033[0m'
else
  BOLD=''; DIM=''; TEAL=''; GREEN=''; YELLOW=''; RED=''; RESET=''
fi

# step "<themed line>" "<what is actually happening>"
step() {
  printf '\n%s%s%s\n  %s%s%s\n' "$TEAL$BOLD" "$1" "$RESET" "$DIM" "$2" "$RESET"
}

ok() { printf '  %s✓%s %s\n' "$GREEN" "$RESET" "$1"; }
warn() { printf '  %s!%s %s\n' "$YELLOW" "$RESET" "$1" >&2; }
fail() {
  printf '\n%sError:%s %s\n' "$RED$BOLD" "$RESET" "$1" >&2
  [ -n "${2:-}" ] && printf '%s\n' "$2" >&2
  exit 1
}

require_root() {
  [ "$(id -u)" -eq 0 ] || fail "Run this as root." "Try: sudo bash $0"
}

# Asks a yes/no question; HANGAR_ASSUME_YES=1 answers yes for unattended runs.
confirm() {
  [ "${HANGAR_ASSUME_YES:-0}" = 1 ] && return 0
  [ -t 0 ] || return 1
  local answer
  read -r -p "$1 [y/N] " answer
  [ "$answer" = y ] || [ "$answer" = Y ]
}

# The same for deleting data, which an unattended run must ask for by name: HANGAR_DELETE_DATA=1.
confirm_delete() {
  if [ "${HANGAR_ASSUME_YES:-0}" = 1 ]; then
    [ "${HANGAR_DELETE_DATA:-0}" = 1 ]
    return
  fi
  confirm "$1"
}

# Keeps the newest `$2` files matching `$HANGAR_DIR/backups/$1-*.sql.gz`.
prune_backups() {
  ls -1t "$HANGAR_DIR/backups/$1"-*.sql.gz 2>/dev/null | tail -n +"$(($2 + 1))" | xargs -r rm -f
}

compose() {
  local files=(-f "$HANGAR_DIR/docker-compose.yml")
  # Public HTTPS on port 443 (D80), when the install asked for it.
  if [ -f "$HANGAR_DIR/.env" ] && grep -qx 'HANGAR_PUBLIC_HTTPS=1' "$HANGAR_DIR/.env" \
    && [ -f "$HANGAR_DIR/docker-compose.public.yml" ]; then
    files+=(-f "$HANGAR_DIR/docker-compose.public.yml")
  fi
  docker compose --project-directory "$HANGAR_DIR" "${files[@]}" "$@"
}

# Waits until core answers its health check (through Docker, so no hostname is needed).
wait_for_core() {
  local i
  for i in $(seq 1 90); do
    if [ "$(docker inspect -f '{{.State.Health.Status}}' hangar-core 2>/dev/null)" = healthy ]; then
      return 0
    fi
    sleep 2
  done
  return 1
}

# Sets up what private https:// addresses for apps need on this computer (D57): the folder Hangar and
# the helper share, and the systemd units that run `hangar-tailscale sync` whenever Hangar changes
# its list. `$1` is the folder holding the unit files (the installer's own). Touches nothing else.
install_https_helper() {
  local from="$1"
  install -d -m 0755 "$HANGAR_DIR/state"
  [ -f "$from/hangar-https.path" ] || return 0
  install -m 0644 "$from/hangar-https.path" /etc/systemd/system/hangar-https.path
  install -m 0644 "$from/hangar-https.service" /etc/systemd/system/hangar-https.service
  systemctl daemon-reload >/dev/null 2>&1 || true
  # The path unit wakes the helper; the service also runs at boot, to put the ports back.
  systemctl enable hangar-https.service >/dev/null 2>&1 || true
  systemctl enable --now hangar-https.path >/dev/null 2>&1 || warn "Could not start the helper for https:// app addresses (systemctl enable --now hangar-https.path)."
}

# Copies the proxy's local plugins (D59) from a release folder to $HANGAR_DIR/plugins-local.
# Succeeds (0) only when they changed, so the caller knows to restart the proxy.
install_proxy_plugins() {
  from="$1/plugins-local"
  [ -d "$from" ] || return 1
  if [ -d "$HANGAR_DIR/plugins-local" ] && diff -r "$from" "$HANGAR_DIR/plugins-local" >/dev/null 2>&1; then
    return 1
  fi
  rm -rf "$HANGAR_DIR/plugins-local.new"
  cp -R "$from" "$HANGAR_DIR/plugins-local.new"
  chmod -R a+rX,go-w "$HANGAR_DIR/plugins-local.new"
  rm -rf "$HANGAR_DIR/plugins-local"
  mv "$HANGAR_DIR/plugins-local.new" "$HANGAR_DIR/plugins-local"
  return 0
}
