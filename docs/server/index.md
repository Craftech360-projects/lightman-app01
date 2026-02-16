---
title: CMS Server Overview
description: LIGHTMAN CMS Server architecture — Express 4, TypeScript 5, Knex.js, PostgreSQL
---

# CMS Server Overview

The LIGHTMAN CMS Server is the central backend for managing museum displays, content, schedules, and hardware integrations. It runs on **Express 4** with **TypeScript 5**, uses **Knex.js** as the query builder, and stores data in **PostgreSQL**.

## Architecture at a Glance

| Component | Technology |
|-----------|-----------|
| Runtime | Node.js 20+ |
| Framework | Express 4.21 |
| Language | TypeScript 5.7 |
| Database | PostgreSQL 14+ via Knex.js 3.1 |
| Auth | JWT (admin) + API key (devices) |
| WebSocket | `ws` 8.x (3 separate hubs) |
| MQTT | `mqtt` 5.x (optional, for ESP32 sensors) |
| Port | `3401` (dev) / `3001` (production) |

## What the Server Serves

The CMS server handles four categories of traffic:

1. **REST API** at `/api/*` -- CRUD for all CMS entities, auth, health checks
2. **WebSocket endpoints** -- three separate hubs for real-time communication
3. **Static files** -- pre-built admin UI at `/`, display SPA at `/display`
4. **File storage** -- uploaded media at `/storage/*`

## WebSocket Endpoints

| Path | Auth | Purpose |
|------|------|---------|
| `/ws` | API key (query string) | Display devices -- receive content updates, commands |
| `/ws/admin` | JWT (query string) | Admin UI -- real-time alerts, device status, command results |
| `/ws/agent` | API key (query string) | Device agents -- health reports, commands, log forwarding |

## Route Files (22 total)

The Express app mounts the following route modules in `server/src/app.ts`:

| Route | Path | Description |
|-------|------|-------------|
| `health` | `/api/health` | Server health check |
| `auth` | `/api/auth` | Login, refresh, logout, password change |
| `users` | `/api/users` | User CRUD (admin only) |
| `storage` | `/storage` | File upload/download (10-min timeout) |
| `sites` | `/api/sites` | Site management |
| `floors` | `/api/floors` | Floor plans |
| `devices` | `/api/devices` | Device CRUD + power control |
| `heartbeat` | `/api/devices` | Device heartbeat endpoint |
| `groups` | `/api/groups` | Device group management |
| `content` | `/api/content` | Content CRUD + upload |
| `contentVersions` | `/api/content` | Content version history |
| `playlists` | `/api/playlists` | Playlist management |
| `exhibitions` | `/api/exhibitions` | Exhibition management |
| `schedules` | `/api/schedules` | Cron-based scheduling |
| `alerts` | `/api/alerts` | Alert CRUD + acknowledgment |
| `auditLogs` | `/api/audit-logs` | Audit trail (read-only) |
| `lighting` | `/api/lighting` | DALI/DMX lighting control |
| `apps` | `/api/apps` | Display app configurations |
| `screenshots` | `/api/devices` | Agent screenshot capture |
| `agentCommands` | `/api/devices` | Send commands to device agents |
| `deviceLogs` | `/api/devices` | Device log retrieval + crash reports |
| `agentUpdates` | `/api/agent` | Agent OTA update management |

## Background Services

The server starts these services on boot (see `server/src/index.ts`):

| Service | Interval | Purpose |
|---------|----------|---------|
| `displayWs` | persistent | WebSocket hub for display devices |
| `adminWs` | persistent | WebSocket hub for admin UI |
| `agentWs` | persistent | WebSocket hub for device agents |
| `offlineDetector` | 60s | Marks devices offline after 2-min heartbeat gap |
| `alertMonitor` | 5 min | Monitors disk space, generates alerts |
| `scheduler` | cron-based | Executes scheduled actions (power, content, config) |
| `mqttClient` | persistent | Subscribes to ESP32 hardware events |
| `projectorMonitor` | 5 min | Polls PJLink projectors for status |
| `ssspMonitor` | 60s | Polls Samsung SSSP displays |
| `healthAggregator` | 5 min | Snapshots agent health data, 7-day TTL |
| `tokenRevocation` | 1 hour | Cleans up expired revoked JWT tokens |

## Middleware Stack

Requests pass through these middleware layers (in order):

1. **Helmet** -- security headers
2. **CORS** -- configurable origins via `CORS_ORIGIN`
3. **Rate limiter** -- 200 requests/min per IP on `/api/*`
4. **Body parser** -- JSON + URL-encoded, 1 MB limit
5. **Morgan** -- request logging (`combined` in production, `dev` in development)
6. **Request timeout** -- 30s for API, 10 min for uploads
7. **Auth middleware** -- JWT or API key (per route)
8. **Error handler** -- standardized error responses

## Authentication

- **Admin users** authenticate via JWT tokens (24h expiry by default). Tokens contain `id`, `email`, `role`, and `site_ids`. JWT revocation is DB-backed with an LRU cache.
- **Devices** authenticate via API keys stored in the device's JSONB `config` column. Used for WebSocket connections and heartbeat endpoints.
- **Roles**: `super_admin`, `site_admin`, `content_manager`, `operator`

## Source Location

All server source code lives in:

```
server/
  src/
    app.ts          # Express app factory
    index.ts        # Server entry point, service startup
    lib/            # Database, env, errors, knexfile
    middleware/     # Auth, error handler, timeout
    routes/         # 22 route files
    services/       # 16 service modules
  migrations/       # 14 Knex migrations
  seeds/            # Default data + demo apps
  deploy/           # nginx.conf, systemd service
  scripts/          # Backup & restore scripts
```
