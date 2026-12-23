#!/usr/bin/env bash
# hangar-uninstall: stops and removes Hangar and the apps it runs. Asks separately before
# deleting data, so nothing is lost by accident.
set -euo pipefail

HANGAR_DIR="${HANGAR_DIR:-/opt/hangar}"
# shellcheck source=installer/lib.sh
. "$HANGAR_DIR/lib.sh"
require_root

printf 'This stops Hangar and removes the apps it deployed. Containers that Hangar did not create are not touched.\n'
confirm "Continue?" || fail "Stopped. Nothing was changed."

step "Stopping Hangar" "Removing app containers, the tunnel, and the Hangar stack."
# Core first: it starts its apps again when they go missing.
docker stop hangar-core >/dev/null 2>&1 || true
managed=$(docker ps -aq --filter label=hangar.managed=true)
[ -n "$managed" ] && docker rm -f $managed >/dev/null
# Each account's builder, with its cache.
builders=$(docker ps -aq --filter name=buildx_buildkit_hangar-builder-)
[ -n "$builders" ] && docker rm -fv $builders >/dev/null
docker volume ls -q --filter name=buildx_buildkit_hangar-builder- | xargs -r docker volume rm >/dev/null
[ -f "$HANGAR_DIR/docker-compose.yml" ] && compose down --remove-orphans
ok "Stopped"

kept_database=0
if confirm_delete "Delete the database (projects, deployments, settings, encrypted environment variables)?"; then
  docker volume rm hangar_hangar-db-data hangar_traefik-dynamic hangar_traefik-acme hangar_hangar-builds >/dev/null 2>&1 || true
  ok "Database deleted"
else
  kept_database=1
  ok "Kept the database volume (hangar_hangar-db-data)"
fi

if confirm_delete "Delete the app images Hangar built (hangar/*)?"; then
  images=$(docker images --filter reference='hangar/*' -q | sort -u)
  [ -n "$images" ] && docker rmi -f $images >/dev/null
  ok "App images deleted"
fi

# The cluster other computers joined (D90), only when hangar-cluster set it up here.
if [ -x /usr/local/bin/k3s-uninstall.sh ] && [ -f "$HANGAR_DIR/config/cluster/connection.json" ]; then
  if confirm_delete "Remove k3s, the cluster that runs jobs on your other computers?"; then
    /usr/local/bin/k3s-uninstall.sh >/dev/null 2>&1 || warn "k3s-uninstall.sh did not finish; run it again."
    if command -v ufw >/dev/null 2>&1; then
      ufw delete allow in on cni0 >/dev/null 2>&1 || true
      ufw delete allow in on flannel.1 >/dev/null 2>&1 || true
      ufw route delete allow from 10.42.0.0/16 >/dev/null 2>&1 || true
      ufw delete allow from 172.16.0.0/12 to any port 6443 proto tcp >/dev/null 2>&1 || true
    fi
    ok "Cluster removed"
  else
    warn "k3s is still installed and running. Remove it with: sudo k3s-uninstall.sh"
  fi
fi

if [ "$kept_database" = 1 ]; then
  # The kept database is useless without its password and encryption key, which live in .env.
  ok "Kept $HANGAR_DIR: its .env holds the password and key the kept database needs"
elif confirm_delete "Delete $HANGAR_DIR, including the secrets file and database backups?"; then
  rm -rf "$HANGAR_DIR"
  ok "Deleted $HANGAR_DIR"
fi

# Each account's apps have a network of their own.
docker network ls -q --filter label=hangar.managed=true | xargs -r docker network rm >/dev/null 2>&1 || true
docker network rm hangar hangar-apps >/dev/null 2>&1 || true
# The private address. Tailscale itself stays: other things on this machine may use it.
if command -v tailscale >/dev/null 2>&1; then
  tailscale serve --https=443 off >/dev/null 2>&1 || true
  # The apps' private https:// addresses (D57): only Hangar's own ports, nothing else on serve.
  for port in $(seq 8401 8420); do
    tailscale serve --https="$port" off >/dev/null 2>&1 || true
  done
fi
# The server's own terminal (D105). Its files are shared with nothing: the server never joins as a
# computer that runs jobs.
if [ -f /etc/systemd/system/hangar-terminal.service ]; then
  systemctl disable --now hangar-terminal >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/hangar-terminal.service /etc/hangar-charter.env /opt/hangar-charter/terminal.py
  rmdir /opt/hangar-charter 2>/dev/null || true
fi
systemctl disable --now hangar-https.path hangar-https.service >/dev/null 2>&1 || true
rm -f /etc/systemd/system/hangar-https.path /etc/systemd/system/hangar-https.service
rm -f /etc/systemd/system/docker.service.d/hangar-tailscale.conf /etc/sysctl.d/90-hangar.conf
systemctl daemon-reload >/dev/null 2>&1 || true
rm -f /usr/local/bin/hangar /usr/local/bin/hangar-update /usr/local/bin/hangar-uninstall /usr/local/bin/hangar-admin \
  /usr/local/bin/hangar-tailscale /usr/local/bin/hangar-doctor /usr/local/bin/hangar-cluster \
  /usr/local/bin/hangar-terminal
printf '\nHangar has been removed. Tailscale is still installed; remove it with: sudo apt-get remove tailscale\n'
