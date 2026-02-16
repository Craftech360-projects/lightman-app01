---
title: Environment Variables
description: Configuration reference for the CMS server, display app, and agent.
---

# Environment Variables

LIGHTMAN components are configured through environment variables (server), URL parameters (display), and a JSON config file (agent).

## CMS Server

The server reads its configuration from `server/.env`. A template is provided at `server/.env.example`.

### Server Variables

| Variable | Default | Required | Description |
|---|---|---|---|
| `NODE_ENV` | `production` | No | Environment mode. Set to `development` for verbose logging and stack traces in error responses. |
| `PORT` | `3001` | No | HTTP port the Express server listens on. The `dev.sh` script may override this to `3401`. |
| `CORS_ORIGIN` | `http://localhost:3001` | No | Allowed CORS origin for the admin UI. In production, set this to the actual admin hostname (e.g., `http://admin.museum.local:3401`). |

### Database

| Variable | Default | Required | Description |
|---|---|---|---|
| `DATABASE_URL` | `postgresql://lightman:CHANGE_ME@localhost:5432/lightman` | **Yes** | PostgreSQL connection string. Format: `postgresql://user:password@host:port/database`. |

::: danger Change the Default Password
The `.env.example` file uses `CHANGE_ME` as the database password. You **must** change this to a real password before running the server. Create a PostgreSQL role with a strong password:

```sql
CREATE ROLE lightman WITH LOGIN PASSWORD 'your-strong-password';
CREATE DATABASE lightman OWNER lightman;
```
:::

### Authentication

| Variable | Default | Required | Description |
|---|---|---|---|
| `JWT_SECRET` | `CHANGE_ME_TO_A_STRONG_RANDOM_STRING_AT_LEAST_32_CHARS` | **Yes** | Secret key used to sign and verify JWT tokens. Must be at least 32 characters of random data. |
| `JWT_EXPIRY` | `24h` | No | JWT token lifetime. Accepts values like `1h`, `24h`, `7d`. The admin UI refreshes tokens every 14 minutes regardless. |

::: warning Generate a Strong Secret
Use a cryptographically random string for `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Never use dictionary words, the project name, or other guessable values.
:::

### Storage

| Variable | Default | Required | Description |
|---|---|---|---|
| `STORAGE_PATH` | `./storage` | No | Directory where uploaded media files (images, videos, PDFs) are stored. Relative paths are resolved from the `server/` directory. |
| `BACKUP_DIR` | `./backups` | No | Directory for automated PostgreSQL backup dumps. |

### MQTT

| Variable | Default | Required | Description |
|---|---|---|---|
| `MQTT_URL` | `mqtt://localhost:1883` | No | Mosquitto MQTT broker URL. Leave empty or omit if not using MQTT sensor integration. The server will skip MQTT initialization if this is not set. |

::: tip MQTT Is Optional
MQTT is only needed if you are integrating ESP32 sensors for interactive exhibit triggers. If your museum does not use motion/proximity sensors, you can safely omit this variable.
:::

### Complete `.env.example`

For reference, here is the full template from `server/.env.example`:

```ini
# LIGHTMAN CMS Server Configuration
# Copy to .env and customize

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

## Display App

The display app does not use a `.env` file. It is configured through **URL query parameters** at launch time and persists configuration in the browser's `localStorage`.

### URL Provisioning Parameters

| Parameter | Example | Description |
|---|---|---|
| `deviceId` | `a1b2c3d4-...` | UUID of the registered device. Stored in `localStorage` as `lightman_device_id`. |
| `apiKey` | `sk_live_abc123...` | Device API key for authentication. Stored in `localStorage` as `lightman_api_key`. |

Example provisioning URL:

```
http://server-ip:3401/display?deviceId=550e8400-e29b-41d4-a716-446655440000&apiKey=sk_live_abc123def456
```

::: tip Chromium 56 Safe
The URL provisioning mechanism is compatible with Chromium 56 (Samsung Tizen 2016). No optional chaining (`?.`) or nullish coalescing (`??`) operators are used in the client-side code.
:::

### Server Connection

The display app determines the CMS server URL from its own origin. If the display is loaded from `http://192.168.1.100:3401/display`, it will connect to the API at `http://192.168.1.100:3401/api` and the WebSocket at `ws://192.168.1.100:3401/ws`.

## Agent Configuration

The agent uses a **JSON configuration file** (`agent.config.json`) instead of environment variables. Environment variables can be used as overrides.

### `agent.config.json`

```json
{
  "serverUrl": "http://localhost:3001",
  "deviceSlug": "dev-display-01",
  "healthIntervalMs": 60000,
  "logLevel": "debug",
  "logFile": "agent.log",
  "identityFile": ".lightman-identity.json"
}
```

### Configuration Fields

| Field | Type | Default | Description |
|---|---|---|---|
| `serverUrl` | `string` (URL) | -- | **Required.** CMS server URL the agent connects to via WebSocket. |
| `deviceSlug` | `string` | -- | **Required.** Unique device identifier used during provisioning. |
| `healthIntervalMs` | `number` | `60000` | Interval in milliseconds between health report submissions. Minimum: 5000. |
| `logLevel` | `string` | `info` | Log verbosity. One of: `debug`, `info`, `warn`, `error`. |
| `logFile` | `string` | `agent.log` | Path to the agent log file. |
| `identityFile` | `string` | `.lightman-identity.json` | Path to the file where the agent stores its provisioned device ID and API key. |

### Optional Kiosk Settings

If the agent manages a Chromium kiosk browser, add a `kiosk` section:

```json
{
  "kiosk": {
    "browserPath": "chromium-browser",
    "defaultUrl": "http://localhost:3401/display",
    "extraArgs": ["--disable-gpu"],
    "pollIntervalMs": 10000,
    "maxCrashesInWindow": 10,
    "crashWindowMs": 300000
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `kiosk.browserPath` | `string` | `chromium-browser` | Path to the Chromium executable. |
| `kiosk.defaultUrl` | `string` (URL) | `http://localhost:3401/display` | URL to load in kiosk mode. |
| `kiosk.extraArgs` | `string[]` | `[]` | Additional command-line arguments for Chromium. |
| `kiosk.pollIntervalMs` | `number` | `10000` | Interval to check if the kiosk process is alive. Minimum: 1000. |
| `kiosk.maxCrashesInWindow` | `number` | `10` | Maximum allowed crashes within the crash window before the agent stops restarting. |
| `kiosk.crashWindowMs` | `number` | `300000` | Time window (in ms) for counting crashes. Default: 5 minutes. |

### Optional Screenshot Settings

```json
{
  "screenshot": {
    "captureCommand": "scrot",
    "quality": 80,
    "uploadEndpoint": "/api/devices/{deviceId}/screenshot"
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `screenshot.captureCommand` | `string` | `scrot` | System command used to capture screenshots. |
| `screenshot.quality` | `number` | `80` | JPEG quality (1-100). |
| `screenshot.uploadEndpoint` | `string` | `/api/devices/{deviceId}/screenshot` | Server endpoint for uploading screenshots. `{deviceId}` is replaced at runtime. |

### Environment Variable Overrides

The agent config file values can be overridden with environment variables:

| Environment Variable | Overrides |
|---|---|
| `LIGHTMAN_SERVER_URL` | `serverUrl` |
| `LIGHTMAN_DEVICE_SLUG` | `deviceSlug` |
| `LIGHTMAN_HEALTH_INTERVAL` | `healthIntervalMs` |
| `LIGHTMAN_LOG_LEVEL` | `logLevel` |
| `LIGHTMAN_LOG_FILE` | `logFile` |
| `LIGHTMAN_IDENTITY_FILE` | `identityFile` |

Environment variables take precedence over values in `agent.config.json`. This is useful for containerized deployments or when running the agent via systemd with `Environment=` directives.
