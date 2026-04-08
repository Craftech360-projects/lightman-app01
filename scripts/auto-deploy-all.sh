#!/usr/bin/env bash
#
# auto-deploy-all.sh
#
# Run on the SERVER machine via cron. Pulls latest code from GitHub,
# rebuilds any component that changed (server, admin, display, agent),
# and restarts/registers as needed.
#
# Usage:
#   ./scripts/auto-deploy-all.sh
#
# Cron example (every 5 minutes):
#   */5 * * * * /opt/lightman/App01/scripts/auto-deploy-all.sh >> /var/log/lightman-deploy.log 2>&1

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
LIGHTMAN_DIR="${LIGHTMAN_DIR:-$(dirname "$SCRIPT_DIR")}"
LIGHTMAN_URL="${LIGHTMAN_URL:-http://localhost:3401}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@lightman.local}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-admin123}"
PLATFORM="${PLATFORM:-linux}"

STATE_DIR="$LIGHTMAN_DIR/.deploy-state"
mkdir -p "$STATE_DIR"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

get_hash() { git log -1 --format=%H -- "$1" 2>/dev/null || echo ""; }
get_last() { cat "$STATE_DIR/$1" 2>/dev/null || echo ""; }
save_hash() { echo "$2" > "$STATE_DIR/$1"; }

cd "$LIGHTMAN_DIR"

# ── Pull latest ──
log "Pulling latest..."
git pull --ff-only origin main 2>/dev/null || {
  log "WARNING: git pull failed. Skipping."
  exit 0
}

CHANGES=0

# ── Server ──
SERVER_HASH=$(get_hash "server/")
if [ -n "$SERVER_HASH" ] && [ "$SERVER_HASH" != "$(get_last server)" ]; then
  log "Server changed — rebuilding..."
  cd "$LIGHTMAN_DIR/server"
  npm install --silent 2>/dev/null
  npm run build 2>/dev/null || true
  # Restart server (PM2 or systemd)
  if command -v pm2 &>/dev/null && pm2 list 2>/dev/null | grep -q lightman-server; then
    pm2 restart lightman-server
    log "Server restarted via PM2"
  elif systemctl is-active --quiet lightman-server 2>/dev/null; then
    sudo systemctl restart lightman-server
    log "Server restarted via systemd"
  else
    log "WARNING: Server rebuilt but no PM2/systemd found — restart manually"
  fi
  save_hash server "$SERVER_HASH"
  CHANGES=$((CHANGES + 1))
fi

# ── Admin UI ──
ADMIN_HASH=$(get_hash "admin/")
if [ -n "$ADMIN_HASH" ] && [ "$ADMIN_HASH" != "$(get_last admin)" ]; then
  log "Admin UI changed — rebuilding..."
  cd "$LIGHTMAN_DIR/admin"
  npm install --silent 2>/dev/null
  npm run build 2>/dev/null
  log "Admin UI rebuilt (served by Express from admin/dist/)"
  save_hash admin "$ADMIN_HASH"
  CHANGES=$((CHANGES + 1))
fi

# ── Display ──
DISPLAY_HASH=$(get_hash "display/")
if [ -n "$DISPLAY_HASH" ] && [ "$DISPLAY_HASH" != "$(get_last display)" ]; then
  log "Display app changed — rebuilding..."
  cd "$LIGHTMAN_DIR/display"
  npm install --silent 2>/dev/null
  npx vite build 2>/dev/null
  log "Display app rebuilt"
  save_hash display "$DISPLAY_HASH"
  CHANGES=$((CHANGES + 1))
fi

# ── Agent (OTA) ──
AGENT_HASH=$(get_hash "agent/")
if [ -n "$AGENT_HASH" ] && [ "$AGENT_HASH" != "$(get_last agent)" ]; then
  log "Agent changed — building tarball for OTA..."
  cd "$LIGHTMAN_DIR/agent"
  npm install --omit=dev --silent 2>/dev/null || npm install --production --silent 2>/dev/null
  npm run build

  AGENT_VERSION=$(node -e "console.log(require('./package.json').version)")
  GIT_SHORT=$(cd "$LIGHTMAN_DIR" && git rev-parse --short HEAD)
  DEPLOY_VERSION="${AGENT_VERSION}+${GIT_SHORT}"

  TARBALL="/tmp/lightman-agent-${DEPLOY_VERSION}.tar.gz"
  tar -czf "$TARBALL" dist/ node_modules/ scripts/ package.json agent.config.json 2>/dev/null || true

  # Get admin token
  TOKEN=$(curl -sf "$LIGHTMAN_URL/api/auth/login" \
    -H 'Content-Type: application/json' \
    -d "{\"email\":\"${ADMIN_EMAIL}\",\"password\":\"${ADMIN_PASSWORD}\"}" \
    | node -e "process.stdin.on('data',d=>{const j=JSON.parse(d);console.log(j.data.token)})" 2>/dev/null || echo "")

  if [ -n "$TOKEN" ]; then
    RESULT=$(curl -sf "$LIGHTMAN_URL/api/agent/upload" \
      -H "Authorization: Bearer $TOKEN" \
      -F "file=@${TARBALL}" \
      -F "version=${DEPLOY_VERSION}" \
      -F "platform=${PLATFORM}" 2>/dev/null || echo '{"success":false}')

    if echo "$RESULT" | node -e "process.stdin.on('data',d=>{process.exit(JSON.parse(d).success?0:1)})" 2>/dev/null; then
      log "Agent v${DEPLOY_VERSION} uploaded — agents will auto-update"
      save_hash agent "$AGENT_HASH"
    else
      log "ERROR: Agent upload failed"
    fi
  else
    log "ERROR: Could not get admin token for agent upload"
  fi

  rm -f "$TARBALL"
  CHANGES=$((CHANGES + 1))
fi

if [ "$CHANGES" -eq 0 ]; then
  log "No changes detected."
else
  log "Deployed $CHANGES component(s)."
fi
