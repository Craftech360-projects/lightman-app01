---
title: Configuration
description: LIGHTMAN Agent configuration reference — agent.config.json fields, Zod schema, and environment variable overrides.
---

# Configuration

The agent reads its configuration from `agent.config.json` in the working directory. All fields are validated at startup using Zod; invalid configuration causes the agent to exit with an error.

**Source:** `agent/src/lib/config.ts`

## Minimal Configuration

```json
{
  "serverUrl": "http://192.168.1.100:3001",
  "deviceSlug": "lobby-screen-01"
}
```

## Full Configuration

```json
{
  "serverUrl": "http://192.168.1.100:3001",
  "deviceSlug": "lobby-screen-01",
  "healthIntervalMs": 60000,
  "logLevel": "info",
  "logFile": "agent.log",
  "identityFile": ".lightman-identity.json",
  "kiosk": {
    "browserPath": "chromium-browser",
    "defaultUrl": "http://192.168.1.100:3401/display",
    "extraArgs": ["--disable-gpu"],
    "pollIntervalMs": 10000,
    "maxCrashesInWindow": 10,
    "crashWindowMs": 300000
  },
  "screenshot": {
    "captureCommand": "scrot",
    "quality": 80,
    "uploadEndpoint": "/api/devices/{deviceId}/screenshot"
  }
}
```

## Field Reference

### Root Fields

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `serverUrl` | `string` (URL) | **required** | CMS server base URL (e.g., `http://192.168.1.100:3001`) |
| `deviceSlug` | `string` | **required** | Unique device identifier used for provisioning |
| `healthIntervalMs` | `number` | `60000` | Health report interval in milliseconds (min: 5000) |
| `logLevel` | `enum` | `"info"` | Log verbosity: `"debug"`, `"info"`, `"warn"`, `"error"` |
| `logFile` | `string` | `"agent.log"` | Path to the log file |
| `identityFile` | `string` | `".lightman-identity.json"` | Path to the cached device identity file |
| `kiosk` | `object` | _optional_ | Kiosk browser configuration (see below) |
| `screenshot` | `object` | _optional_ | Screenshot capture configuration (see below) |

### Kiosk Configuration

The `kiosk` section is optional. If omitted, the agent uses defaults when the kiosk is launched via command.

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `browserPath` | `string` | `"chromium-browser"` | Path to the browser executable |
| `defaultUrl` | `string` | `"http://localhost:3401/display"` | URL to open when no URL is specified |
| `extraArgs` | `string[]` | `[]` | Additional browser command-line flags |
| `pollIntervalMs` | `number` | `10000` | Process alive check interval (min: 1000ms) |
| `maxCrashesInWindow` | `number` | `10` | Crash count threshold for crash loop detection (min: 1) |
| `crashWindowMs` | `number` | `300000` | Sliding window for crash counting in ms (min: 10000) |

The browser is always launched with these flags: `--kiosk --noerrdialogs --disable-infobars --disable-session-crashed-bubble`, plus any `extraArgs`.

### Screenshot Configuration

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `captureCommand` | `string` | `"scrot"` | Screenshot tool (allowlisted: `scrot`, `import`, `screencapture`) |
| `quality` | `number` | `80` | JPEG quality (1--100) |
| `uploadEndpoint` | `string` | `"/api/devices/{deviceId}/screenshot"` | Server endpoint for screenshot upload |

## Environment Variable Overrides

Environment variables take precedence over the config file. This is useful for containerized deployments or per-device overrides without modifying the config file.

| Environment Variable | Overrides | Example |
|---------------------|-----------|---------|
| `LIGHTMAN_SERVER_URL` | `serverUrl` | `http://10.0.0.5:3001` |
| `LIGHTMAN_DEVICE_SLUG` | `deviceSlug` | `gallery-wall-02` |
| `LIGHTMAN_HEALTH_INTERVAL` | `healthIntervalMs` | `30000` |
| `LIGHTMAN_LOG_LEVEL` | `logLevel` | `debug` |
| `LIGHTMAN_LOG_FILE` | `logFile` | `/var/log/lightman/agent.log` |
| `LIGHTMAN_IDENTITY_FILE` | `identityFile` | `/opt/lightman/.identity.json` |

Example usage with systemd:

```ini
# /etc/systemd/system/lightman-agent.service.d/override.conf
[Service]
Environment=LIGHTMAN_SERVER_URL=http://10.0.0.5:3001
Environment=LIGHTMAN_LOG_LEVEL=debug
```

## Zod Schema

The configuration is validated using the following Zod schema (from `agent/src/lib/config.ts`):

```typescript
const kioskSchema = z.object({
  browserPath: z.string().default('chromium-browser'),
  defaultUrl: z.string().url().default('http://localhost:3401/display'),
  extraArgs: z.array(z.string()).default([]),
  pollIntervalMs: z.number().int().min(1000).default(10_000),
  maxCrashesInWindow: z.number().int().min(1).default(10),
  crashWindowMs: z.number().int().min(10_000).default(300_000),
});

const screenshotSchema = z.object({
  captureCommand: z.string().default('scrot'),
  quality: z.number().int().min(1).max(100).default(80),
  uploadEndpoint: z.string().default('/api/devices/{deviceId}/screenshot'),
});

const configSchema = z.object({
  serverUrl: z.string().url(),
  deviceSlug: z.string().min(1),
  healthIntervalMs: z.number().int().min(5000).default(60000),
  logLevel: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  logFile: z.string().default('agent.log'),
  identityFile: z.string().default('.lightman-identity.json'),
  kiosk: kioskSchema.optional(),
  screenshot: screenshotSchema.optional(),
});
```

## Runtime Configuration

The server can change the agent's log level at runtime by sending an `agent:config` WebSocket message:

```json
{
  "type": "agent:config",
  "payload": { "log_level": "debug" },
  "timestamp": 1700000000000
}
```

Valid runtime log levels: `debug`, `info`, `warn`, `error`.

## Identity File

After provisioning, the agent persists its identity to the `identityFile` path (default `.lightman-identity.json`):

```json
{
  "deviceId": "550e8400-e29b-41d4-a716-446655440000",
  "apiKey": "ak_xxxxxxxxxxxxxxxxxxxxx"
}
```

On subsequent boots, the agent reads this file and skips the provisioning step. Delete this file to force re-provisioning.
