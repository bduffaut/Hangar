#!/usr/bin/env bash
# hangar-update: backs up the database, pulls the newest images, and restarts the stack. Your
# apps, settings, and data are kept; database migrations run when Hangar starts.
#   HANGAR_VERSION=x.y.z  move to that release (default: pull the current image again)
#   HANGAR_SKIP_PULL=1    use the core image already on this server (e.g. copied over SSH)
set -euo pipefail

HANGAR_DIR="${HANGAR_DIR:-/opt/hangar}"
# shellcheck source=installer/lib.sh
. "$HANGAR_DIR/lib.sh"
require_root
[ -f "$HANGAR_DIR/.env" ] || fail "Hangar is not installed in $HANGAR_DIR."

step "Running maintenance..." "Saving a backup of the database first."
backups="$HANGAR_DIR/backups"
install -d -m 0700 "$backups"
stamp=$(date +%Y%m%d-%H%M%S)
docker exec hangar-db pg_dump -U hangar hangar | gzip >"$backups/pre-update-$stamp.sql.gz"
chmod 600 "$backups/pre-update-$stamp.sql.gz"
ok "Backup saved to $backups/pre-update-$stamp.sql.gz"

step "Refueling..." "Downloading the newest images and restarting Hangar."
previous_image=$(awk -F= '/^HANGAR_IMAGE=/ {print $2}' "$HANGAR_DIR/.env")
if [ -n "${HANGAR_VERSION:-}" ]; then
  # Compose prefers these to .env, which is changed only once the new image is here: a failed
  # download leaves the version that works on record.
  export HANGAR_VERSION HANGAR_IMAGE="ghcr.io/bduffaut/hangar-core:$HANGAR_VERSION"
else
  unset HANGAR_IMAGE
fi
image="${HANGAR_IMAGE:-$previous_image}"
# An image without a registry path (installed with `pnpm ship`) exists only on this server.
case "$image" in */*) ;; *) HANGAR_SKIP_PULL=1 ;; esac
if [ "${HANGAR_SKIP_PULL:-0}" = 1 ]; then
  compose pull --quiet hangar-db hangar-proxy
else
  compose pull --quiet
fi
if [ -n "${HANGAR_VERSION:-}" ]; then
  sed -i "s|^HANGAR_VERSION=.*|HANGAR_VERSION=$HANGAR_VERSION|; s|^HANGAR_IMAGE=.*|HANGAR_IMAGE=$image|" "$HANGAR_DIR/.env"
fi
# Each release carries its own stack files (compose, proxy config, scripts); use the new ones.
staging=$(mktemp -d)
container=$(docker create "$image")
proxy_config_changed=0
if docker cp "$container:/app/installer/." "$staging" >/dev/null 2>&1; then
  # The new lib.sh knows how to set up private https:// addresses for apps (D57) and the proxy's
  # middleware (D59).
  install -m 0644 "$staging/lib.sh" "$HANGAR_DIR/lib.sh"
  # shellcheck source=installer/lib.sh
  . "$HANGAR_DIR/lib.sh"
  cmp -s "$staging/traefik.yml" "$HANGAR_DIR/traefik.yml" || proxy_config_changed=1
  install -m 0644 "$staging/docker-compose.yml" "$HANGAR_DIR/docker-compose.yml"
  # Port 443 for Let's Encrypt (D80), new in 0.5; used only with HANGAR_PUBLIC_HTTPS=1 in .env.
  [ -f "$staging/docker-compose.public.yml" ] \
    && install -m 0644 "$staging/docker-compose.public.yml" "$HANGAR_DIR/docker-compose.public.yml"
  # hangar.yml (D76), new in 0.5: root only, since it lists every app.
  install -d -m 0700 "$HANGAR_DIR/config"
  install -m 0644 "$staging/traefik.yml" "$HANGAR_DIR/traefik.yml"
  # The proxy's own middleware (D59); Traefik reads it once, at start.
  install_proxy_plugins "$staging" && proxy_config_changed=1
  install -m 0755 "$staging/update.sh" /usr/local/bin/hangar-update
  install -m 0755 "$staging/uninstall.sh" /usr/local/bin/hangar-uninstall
  # The everyday CLI (new in 0.5), passed through to hangar-core.
  [ -f "$staging/hangar.sh" ] && install -m 0755 "$staging/hangar.sh" /usr/local/bin/hangar
  install_https_helper "$staging"
  if [ -f "$staging/tailscale.sh" ]; then
    install -m 0755 "$staging/tailscale.sh" "$HANGAR_DIR/tailscale.sh"
    ln -sf "$HANGAR_DIR/tailscale.sh" /usr/local/bin/hangar-tailscale
    install -m 0755 "$staging/doctor.sh" /usr/local/bin/hangar-doctor
    [ -f "$staging/cluster.sh" ] && install -m 0755 "$staging/cluster.sh" /usr/local/bin/hangar-cluster
    [ -f "$staging/server-terminal.sh" ] \
      && install -m 0755 "$staging/server-terminal.sh" /usr/local/bin/hangar-terminal
  fi
  # Settings of the central site, which no longer exists (D40).
  sed -i '/^HANGAR_CENTRAL_URL=/d; /^HANGAR_PAIRING_CODE=/d' "$HANGAR_DIR/.env"
  ok "Refreshed the stack files from the new release"
else
  warn "This release does not include stack files; keeping the current ones."
fi
docker rm "$container" >/dev/null
rm -rf "$staging"
for network in hangar hangar-apps; do
  docker network inspect "$network" >/dev/null 2>&1 || docker network create "$network" >/dev/null
done

compose up -d --remove-orphans
# Traefik reads this file once, at start, and Compose does not notice a change inside a mount.
[ "$proxy_config_changed" = 1 ] && compose restart hangar-proxy
if ! wait_for_core; then
  printf '\n%sError:%s Hangar did not become healthy after the update.\n' "$RED$BOLD" "$RESET" >&2
  printf 'See what went wrong: docker logs hangar-core\n' >&2
  db="docker exec hangar-db"
  files="-f $HANGAR_DIR/docker-compose.yml"
  if grep -qx 'HANGAR_PUBLIC_HTTPS=1' "$HANGAR_DIR/.env"; then
    files="$files -f $HANGAR_DIR/docker-compose.public.yml"
  fi
  printf '\nTo go back to the version you had before:\n' >&2
  printf '  1. docker stop hangar-core\n' >&2
  printf '  2. In %s/.env, set HANGAR_IMAGE=%s\n' "$HANGAR_DIR" "$previous_image" >&2
  printf '  3. %s dropdb -U hangar --force hangar && %s createdb -U hangar hangar\n' "$db" "$db" >&2
  printf '  4. gunzip -c %s/pre-update-%s.sql.gz | docker exec -i hangar-db psql -q -1 -v ON_ERROR_STOP=1 -U hangar hangar\n' "$backups" "$stamp" >&2
  printf '  5. docker compose --project-directory %s %s up -d\n' "$HANGAR_DIR" "$files" >&2
  exit 1
fi
ok "Hangar is back up"
# Only now that the new version works: until here, each of these might be the way back.
prune_backups pre-update 3
printf '\n%sMaintenance complete.%s\n' "$GREEN$BOLD" "$RESET"
