---
title: Configuration
description: Full environment variable reference for the LIGHTMAN CMS Server
---

# Configuration

The LIGHTMAN CMS Server is configured via environment variables loaded from `server/.env`. The file `server/.env.example` provides a template. All variables are validated at startup using **Zod** (in `server/src/lib/env.ts`).

## Setup

```bash
cd server
cp .env.example .env
# Edit .env with your values
```

## Environment Variable Reference

| Variable | Type | Default | Required | Description |
|----------|------|---------|----------|-------------|
| `NODE_ENV` | `'development'` \| `'production'` \| `'test'` | `'development'` | No | Application environment. Controls logging format, JWT secret strength enforcement, and Morgan output. |
| `PORT` | string (numeric) | `'3401'` | No | HTTP server port. The `.env.example` uses `3001` for production. |
| `DATABASE_URL` | string | -- | **Yes** | PostgreSQL connection string. Format: `postgresql://user:password@host:port/dbname` |
| `JWT_SECRET` | string (min 16 chars) | -- | **Yes** | Secret key for signing JWT tokens. Must be at least 16 characters. In production, must be 32+ characters and not the default placeholder value. |
| `JWT_EXPIRY` | string | `'24h'` | No | JWT token expiration duration. Uses [ms](https://github.com/vercel/ms) format: `'24h'`, `'7d'`, `'1h'`, etc. |
| `STORAGE_PATH` | string | `'./storage'` | No | Directory for uploaded media files. Created automatically on startup if it does not exist. |
| `CORS_ORIGIN` | string | `'http://localhost:3402'` | No | Comma-separated list of allowed CORS origins. Example: `'http://localhost:3402,http://localhost:3403'` |
| `MQTT_URL` | string | -- | No | MQTT broker URL. If not set, MQTT client is skipped. Example: `'mqtt://localhost:1883'` |
| `BACKUP_DIR` | string | `'./backups'` | No | Directory for database backup files. Used by the backup script. |

## Example `.env` File

```ini
# Server
NODE_ENV=production
PORT=3001
CORS_ORIGIN=http://localhost:3001

# Database (PostgreSQL)
DATABASE_URL=postgresql://lightman:CHANGE_ME@localhost:5432/lightman

# Authentication
JWT_SECRET=CHANGE_ME_TO_A_STRONG_RANDOM_STRING_AT_LEAST_32_CHARS
JWT_EXPIRY=24h

# Storage
STORAGE_PATH=./storage

# MQTT (optional - leave empty if not using Mosquitto)
MQTT_URL=mqtt://localhost:1883

# Backups
BACKUP_DIR=./backups
```

## Validation Rules

The server validates all environment variables at startup using a Zod schema. If validation fails, the server prints the errors and exits immediately.

### Startup Checks

1. **`DATABASE_URL`** must be a non-empty string
2. **`JWT_SECRET`** must be at least 16 characters
3. **Production mode** enforces additional rules:
   - `JWT_SECRET` must be 32+ characters
   - `JWT_SECRET` must not be the placeholder value `'change-me-in-production'`

::: danger
If `JWT_SECRET` is weak in production mode, the server will print a `FATAL` error and exit with code 1. This is an intentional security safeguard.
:::

## Runtime Behavior by Environment

| Behavior | `development` | `production` | `test` |
|----------|--------------|-------------|--------|
| Logging format | `dev` (colorized) | `combined` (Apache-style) | disabled |
| JWT secret min length | 16 chars | 32 chars | 16 chars |
| Rate limiter | active (200/min) | active (200/min) | active (200/min) |
| Storage auto-create | yes | yes | yes |

## Generating a Strong JWT Secret

```bash
# Using Node.js
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"

# Using OpenSSL
openssl rand -hex 48
```

## Database Connection Pool

The Knex connection pool is configured in `server/src/lib/knexfile.ts`:

```typescript
pool: {
  min: 2,
  max: 10,
}
```

For high-traffic deployments, increase `max` by setting a custom knexfile or adjusting the connection pool parameters. PostgreSQL's `max_connections` should be set accordingly (default is 100).

## CORS Configuration

The `CORS_ORIGIN` variable accepts a comma-separated list of origins:

```ini
# Single origin
CORS_ORIGIN=http://localhost:3001

# Multiple origins
CORS_ORIGIN=http://localhost:3001,http://localhost:3402,http://192.168.1.100:3001
```

::: tip
On a closed LAN deployment, set `CORS_ORIGIN` to match the server's IP address or hostname that clients will use. For example: `CORS_ORIGIN=http://192.168.1.10:3001`
:::
