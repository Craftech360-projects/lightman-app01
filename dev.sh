#!/usr/bin/env bash
set -euo pipefail

echo "========================================="
echo "  LIGHTMAN Dev Server"
echo "========================================="
echo ""
echo "  Server:  http://localhost:3401"
echo "  Admin:   http://localhost:3402"
echo "  Display: http://localhost:3403"
echo ""
echo "  Press Ctrl+C to stop all services."
echo ""

# Track child PIDs for cleanup
PIDS=()

cleanup() {
  echo ""
  echo "Stopping all services..."
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null
  echo "All services stopped."
}

trap cleanup EXIT INT TERM

# Start server
(cd server && npm run dev) &
PIDS+=($!)

# Start admin
(cd admin && npm run dev) &
PIDS+=($!)

# Start display
(cd display && npm run dev) &
PIDS+=($!)

# Wait for any child to exit
wait
