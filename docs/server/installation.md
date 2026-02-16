---
title: Installation
description: Setting up the LIGHTMAN CMS Server — automated setup, manual steps, and production deployment
---

# Installation

## Prerequisites

| Requirement | Minimum Version | Notes |
|------------|----------------|-------|
| Node.js | 20.0.0+ | LTS recommended |
| npm | 10+ | Ships with Node.js 20 |
| PostgreSQL | 14+ | With `pgcrypto` extension |
| Mosquitto | 2.0+ | Optional, for MQTT hardware events |

## Quick Setup (Recommended)

The project includes an automated setup script at the repository root:

```bash
bash setup.sh
```

### What `setup.sh` Does

1. **Checks prerequisites** -- verifies `node`, `npm`, and `psql` are installed and Node.js >= 20
2. **Creates database** -- runs `createdb lightman` if the database does not exist
3. **Installs dependencies** -- runs `npm install` in `server/`, `admin/`, and `display/`
4. **Creates `.env`** -- copies `server/.env.example` to `server/.env` if it does not exist
5. **Runs migrations** -- executes `npm run migrate` in the server directory
6. **Runs seeds** -- creates default admin user and sample site via `npm run seed`
7. **Builds front-ends** -- builds the admin UI and display app for production serving

::: warning
After setup, edit `server/.env` to set a strong `JWT_SECRET` and your actual database credentials. The default `.env` values are not suitable for production.
:::

### Default Credentials

After seeding, you can log in with:

- **Email:** `admin@lightman.local`
- **Password:** `admin123`

The default admin account has `must_change_password` set to `true`, so you will be prompted to change the password on first login.

## Manual Setup

If you prefer to set things up step by step:

### 1. Create the Database

```bash
createdb lightman

# Or via psql:
psql -c "CREATE DATABASE lightman;"
```

### 2. Install Server Dependencies

```bash
cd server
npm install
```

### 3. Configure Environment

```bash
cp .env.example .env
```

Edit `server/.env` with your values. See [Configuration](./configuration.md) for the full reference.

### 4. Run Migrations

```bash
cd server
npm run migrate
```

This runs all 14 Knex migrations to create the database schema.

### 5. Seed Default Data

```bash
cd server
npm run seed
```

Creates:
- A default site ("Wipro Museum", code `wipro-museum`, timezone `Asia/Kolkata`)
- A default floor ("Ground Floor")
- A super admin user (`admin@lightman.local` / `admin123`)

### 6. Build Front-ends (for Production Serving)

```bash
cd admin && npm install && npm run build
cd display && npm install && npm run build
```

The server serves the built admin UI from `admin/dist/` and the display app from `display/dist/`.

## Running the Server

### Development Mode

```bash
cd server
npm run dev
```

This uses `tsx watch` for hot-reloading. The server runs on port `3401` by default in development.

### Production Mode

```bash
cd server
npm run build    # Compile TypeScript to dist/
npm start        # Or: node dist/index.js
```

::: tip
In production, set `NODE_ENV=production` in your `.env` file. This enforces a strong JWT secret (32+ characters) and uses `combined` logging format.
:::

## Production Deployment

### systemd Service

The project includes a systemd unit file at `server/deploy/lightman.service`:

```ini
[Unit]
Description=LIGHTMAN CMS Server
After=network.target postgresql.service mosquitto.service
Wants=postgresql.service

[Service]
Type=simple
User=lightman
Group=lightman
WorkingDirectory=/opt/lightman/server
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production
EnvironmentFile=/opt/lightman/server/.env

# Security hardening
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/lightman/server/storage /opt/lightman/server/backups /opt/lightman/server/logs

[Install]
WantedBy=multi-user.target
```

To install:

```bash
# Create system user
sudo useradd -r -s /bin/false lightman

# Copy project files
sudo mkdir -p /opt/lightman
sudo cp -r . /opt/lightman/
sudo chown -R lightman:lightman /opt/lightman

# Install and start service
sudo cp server/deploy/lightman.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable lightman
sudo systemctl start lightman

# Check status
sudo systemctl status lightman
sudo journalctl -u lightman -f
```

::: info
The systemd service includes security hardening: `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome=true`. Only the `storage`, `backups`, and `logs` directories are writable.
:::

### Using nginx

For TLS termination, WebSocket proxying, and static file caching, place nginx in front of the Node.js server. See the [Nginx](./nginx.md) page for the full configuration.

## NPM Scripts Reference

| Script | Command | Description |
|--------|---------|-------------|
| `dev` | `tsx watch src/index.ts` | Development mode with hot reload |
| `build` | `tsc` | Compile TypeScript to `dist/` |
| `start` | `node dist/index.js` | Run compiled production server |
| `migrate` | `knex migrate:latest` | Run pending database migrations |
| `migrate:rollback` | `knex migrate:rollback` | Rollback last migration batch |
| `seed` | `knex seed:run` | Run database seed files |
| `typecheck` | `tsc --noEmit` | Type-check without emitting |
| `test` | `vitest run` | Run test suite (143 tests) |
| `test:watch` | `vitest` | Run tests in watch mode |
