#!/usr/bin/env bash
# Site UX audit harness: build the checked-out site against the mock backend and run the audit. Run it in WSL / Linux
# (Windows blocks the build tool natively); see README.md.
#   bash scripts/audit/run.sh [all|build|up|scan|report|down|routes] [options]
#     all      build, up, scan, report, down (the default); options go to scan
#     build    copy the repo to $AUDIT_WORK/src, npm ci, vite build against the mock backend
#     up       start the mock + static server in the background
#     scan     run matrix.mjs (every pass, -j parallel jobs) and the keyboard path; options go to matrix.mjs (--pass main -j 6)
#     report   print the summary (summary.mjs; --strict exits 1 on a hard failure)
#     down     stop the server
#     routes   compare src/App.tsx with routes.json
# Environment: AUDIT_WORK (default ~/vigo-audit), AUDIT_OUT (default $AUDIT_WORK/out). The ports are free ones picked at `build`
# (the API port is baked into the build) and kept in $AUDIT_WORK/ports; set AUDIT_SITE_PORT and AUDIT_API_PORT to choose them.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
WORK="${AUDIT_WORK:-$HOME/vigo-audit}"
OUT="${AUDIT_OUT:-$WORK/out}"
SRC="$WORK/src"; TOOLS="$WORK/tools"; PIDFILE="$WORK/server.pid"

need() { command -v "$1" >/dev/null || { echo "missing: $1 ($2)" >&2; exit 1; }; }

free_port() { node -e 'const s=require("net").createServer().listen(0,()=>{console.log(s.address().port);s.close()})'; }

# Other tools share this machine and its ports, so no fixed port is safe: take free ones and remember them.
pick_ports() {
  mkdir -p "$WORK"
  AUDIT_SITE_PORT="${AUDIT_SITE_PORT:-$(free_port)}"
  AUDIT_API_PORT="${AUDIT_API_PORT:-$(free_port)}"
  printf 'AUDIT_SITE_PORT=%s\nAUDIT_API_PORT=%s\n' "$AUDIT_SITE_PORT" "$AUDIT_API_PORT" > "$WORK/ports"
  export AUDIT_SITE_PORT AUDIT_API_PORT
}

load_ports() {
  if [ -z "${AUDIT_SITE_PORT:-}" ] || [ -z "${AUDIT_API_PORT:-}" ]; then
    [ -f "$WORK/ports" ] || { echo "no ports yet: run 'run.sh build' first" >&2; exit 1; }
    # shellcheck disable=SC1091
    . "$WORK/ports"
  fi
  export AUDIT_SITE_PORT AUDIT_API_PORT
}

sync_tools() {
  # The tools run from a copy, so npm never writes Linux node_modules into a checkout that Windows also uses.
  mkdir -p "$TOOLS"
  rsync -a --delete --exclude=node_modules --exclude=out "$HERE/" "$TOOLS/"
  if [ ! -d "$TOOLS/node_modules/playwright" ] || ! cmp -s "$TOOLS/package-lock.json" "$TOOLS/node_modules/.audit-lock" 2>/dev/null; then
    (cd "$TOOLS" && npm ci --no-audit --no-fund && cp package-lock.json node_modules/.audit-lock)
  fi
  (cd "$TOOLS" && npx --no-install playwright install chromium >/dev/null)
}

cmd_build() {
  need node "Node 20+"; need npm "npm"; need rsync "apt install rsync"
  pick_ports
  mkdir -p "$SRC"
  # .env* stays out: the build must point at the mock, never at a real project.
  rsync -a --delete --exclude=node_modules --exclude=.git --exclude=dist --exclude='.env*' --exclude=.claude --exclude=.vite "$REPO/" "$SRC/"
  if [ ! -d "$SRC/node_modules" ] || ! cmp -s "$SRC/package-lock.json" "$SRC/node_modules/.audit-lock" 2>/dev/null; then
    (cd "$SRC" && npm ci --no-audit --no-fund && cp package-lock.json node_modules/.audit-lock)
  fi
  # The flags are the ones the public site is built with, so the car cards, the vault inbox and the car location show.
  (cd "$SRC" && VITE_SUPABASE_URL="http://localhost:$AUDIT_API_PORT" VITE_SUPABASE_ANON_KEY=audit-anon-key \
    VITE_CAR_REMOTE=1 VITE_CAR_LOCATION=1 VITE_VAULT_INBOX=1 npx vite build)
  sync_tools
  echo "built $REPO into $SRC/dist (site port $AUDIT_SITE_PORT, mock port $AUDIT_API_PORT)"
}

# Only our own server, by pid: other tools on the machine run servers of their own.
cmd_down() {
  if [ -f "$PIDFILE" ]; then kill "$(cat "$PIDFILE")" 2>/dev/null || true; rm -f "$PIDFILE"; fi
}

cmd_up() {
  load_ports
  sync_tools
  cmd_down
  (cd "$TOOLS" && AUDIT_PIDFILE="$PIDFILE" nohup setsid node server.mjs "$SRC/dist" > "$WORK/server.log" 2>&1 < /dev/null &)
  for _ in $(seq 1 30); do
    if curl -fs "http://localhost:$AUDIT_API_PORT/__seen" >/dev/null 2>&1 && curl -fs "http://localhost:$AUDIT_SITE_PORT/vigo-uy/" >/dev/null 2>&1; then
      cat "$WORK/server.log"; return
    fi
    sleep 0.5
  done
  echo "server did not come up; see $WORK/server.log" >&2; exit 1
}

cmd_scan() {
  load_ports
  rm -rf "$OUT"; mkdir -p "$OUT"
  (cd "$TOOLS" && node matrix.mjs --out "$OUT" "$@")
}

cmd_report() { (cd "$TOOLS" && node summary.mjs --out "$OUT" "$@"); }

cmd_routes() { sync_tools; (cd "$TOOLS" && node check-routes.mjs "$REPO/src/App.tsx"); }

CMD="${1:-all}"
[ $# -gt 0 ] && shift
case "$CMD" in
  build) cmd_build ;;
  up) cmd_up ;;
  down) cmd_down ;;
  scan) cmd_scan "$@" ;;
  report) cmd_report "$@" ;;
  routes) cmd_routes ;;
  all)
    trap cmd_down EXIT
    cmd_build; cmd_up; cmd_scan "$@"; cmd_report
    echo "output: $OUT (summary.txt, scan_*.json, focus.json, seen.json, *.png)"
    ;;
  *) sed -n '2,14p' "${BASH_SOURCE[0]}"; exit 2 ;;
esac
