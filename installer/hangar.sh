#!/bin/sh
# hangar on the computer (D76): passes every command to the hangar CLI inside hangar-core, except
# the two that need this side. `exec` runs `docker exec -it` here so a shell inside an app gets a
# real terminal; `config edit` opens hangar.yml in your editor and checks it when you save.
#
# From another machine: ssh you@server hangar status
set -eu
HANGAR_DIR="${HANGAR_DIR:-/opt/hangar}"
CONFIG="$HANGAR_DIR/config/hangar.yml"

in_core() {
  if [ -t 0 ] && [ -t 1 ]; then exec docker exec -it hangar-core hangar "$@"; fi
  exec docker exec -i hangar-core hangar "$@"
}

case "${1:-}" in
  exec)
    shift
    app="${1:-}"
    [ -n "$app" ] || in_core exec
    shift
    part=""
    if [ "${1:-}" = "--part" ] && [ "$#" -ge 2 ]; then part="$2"; shift 2; fi
    [ "${1:-}" = "--" ] && shift
    [ "$#" -gt 0 ] || set -- sh
    if [ -n "$part" ]; then
      ref=$(docker exec hangar-core hangar container "$app" --part "$part") || exit 1
    else
      ref=$(docker exec hangar-core hangar container "$app") || exit 1
    fi
    if [ -t 0 ] && [ -t 1 ]; then exec docker exec -it "$ref" "$@"; fi
    exec docker exec -i "$ref" "$@"
    ;;
  config)
    if [ "${2:-}" = "edit" ]; then
      [ -f "$CONFIG" ] || { echo "There is no $CONFIG yet. Start Hangar once to write it." >&2; exit 1; }
      draft=$(mktemp "${TMPDIR:-/tmp}/hangar.XXXXXX.yml")
      started=$(mktemp "${TMPDIR:-/tmp}/hangar.XXXXXX.yml")
      trap 'rm -f "$draft" "$started"' EXIT
      cp "$CONFIG" "$draft"
      cp "$CONFIG" "$started"
      while :; do
        "${VISUAL:-${EDITOR:-vi}}" "$draft"
        if cmp -s "$draft" "$CONFIG"; then echo "No changes." >&2; exit 0; fi
        if docker exec -i hangar-core hangar config validate - <"$draft"; then break; fi
        printf 'Edit it again? [Y/n] ' >&2
        read -r answer || answer=n
        case "$answer" in [nN]*) echo "Left hangar.yml as it was." >&2; exit 1 ;; esac
      done
      # Hangar writes this file too, after every change in the dashboard.
      if ! cmp -s "$started" "$CONFIG"; then
        kept="$CONFIG.edit-$(date +%Y%m%d-%H%M%S)"
        ( umask 077; cat "$draft" >"$kept" )
        echo "hangar.yml changed while you were editing, so nothing was saved over it." >&2
        echo "Your edit is in $kept. Run hangar config edit again and copy it across." >&2
        exit 1
      fi
      # Written in place, so the file keeps its owner and mode and the server sees one change.
      cat "$draft" >"$CONFIG"
      echo "Saved. Hangar applies it within a few seconds; see: hangar config history" >&2
      exit 0
    fi
    in_core "$@"
    ;;
  *) in_core "$@" ;;
esac
