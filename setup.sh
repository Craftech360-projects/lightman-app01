#!/usr/bin/env bash
set -euo pipefail

echo "========================================="
echo "  LIGHTMAN Setup"
echo "========================================="
echo ""

# --- Check prerequisites ---

check_cmd() {
  if ! command -v "$1" &>/dev/null; then
    echo "ERROR: $1 is not installed."
    exit 1
  fi
}

check_cmd node
check_cmd npm
check_cmd psql

NODE_VERSION=$(node -v | sed 's/v//' | cut -d. -f1)
if [ "$NODE_VERSION" -lt 20 ]; then
  echo "ERROR: Node.js >= 20 required (found v$(node -v))"
  exit 1
fi

echo "[ok] Node.js $(node -v)"
echo "[ok] npm $(npm -v)"
echo "[ok] psql $(psql --version | head -1)"
echo ""

# --- Create database if not exists ---

echo "Checking PostgreSQL database..."
if psql -lqt 2>/dev/null | cut -d \| -f 1 | grep -qw lightman; then
  echo "[ok] Database 'lightman' already exists"
else
  echo "Creating database 'lightman'..."
  createdb lightman 2>/dev/null || echo "WARN: Could not create database. Create it manually: createdb lightman"
fi
echo ""

# --- Install dependencies ---

echo "Installing server dependencies..."
(cd server && npm install)
echo ""

echo "Installing admin dependencies..."
(cd admin && npm install)
echo ""

echo "Installing display dependencies..."
(cd display && npm install)
echo ""

# --- Server .env ---

if [ ! -f server/.env ]; then
  echo "Creating server/.env from .env.example..."
  cp server/.env.example server/.env
  echo "IMPORTANT: Edit server/.env with your database credentials and JWT secret."
else
  echo "[ok] server/.env already exists"
fi
echo ""

# --- Run migrations + seeds ---

echo "Running database migrations..."
(cd server && npm run migrate)
echo ""

echo "Running database seeds..."
(cd server && npm run seed)
echo ""

# --- Build ---

echo "Building admin UI..."
(cd admin && npm run build)
echo ""

echo "Building display app..."
(cd display && npm run build)
echo ""

echo "========================================="
echo "  Setup complete!"
echo "========================================="
echo ""
echo "  Server:  http://localhost:3401"
echo "  Admin:   http://localhost:3402 (dev) or http://localhost:3401 (production)"
echo "  Display: http://localhost:3403 (dev) or http://localhost:3401/display (production)"
echo ""
echo "  Default login: admin@lightman.local / admin123"
echo ""
echo "  Run 'npm run dev' to start all services in development mode."
echo ""
