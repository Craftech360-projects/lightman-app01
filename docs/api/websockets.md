---
title: WebSocket API
description: Real-time WebSocket endpoints for display devices, admin UI, and system agents.
---

# WebSocket API

LIGHTMAN uses three WebSocket endpoints for real-time communication. All WebSockets run on the same HTTP server (port 3001).

## Connection Overview

| Path         | Auth Parameter      | Purpose                     |
|--------------|--------------------|-----------------------------|
| `/ws`        | `?apiKey=<key>`    | Display device communication |
| `/ws/admin`  | `?token=<jwt>`     | Admin UI real-time events    |
| `/ws/agent`  | `?apiKey=<key>`    | System agent communication   |

All endpoints use ping/pong keepalive at **30-second intervals**. Connections with no pong response within **60 seconds** are terminated.

## Message Format

All messages are JSON with this structure:

```json
{
  "type": "event:name",
  "payload": { ... },
  "timestamp": 1700000000000
}
```

---

## Display WebSocket (`/ws`)

Used by the Next.js display app running on screens. Authenticates via the device's API key.

### Connecting

```
ws://<server>:3001/ws?apiKey=<64-char-hex-key>
```

The server validates the API key against `devices.config->>'apiKey'`. Invalid keys receive close code **4001**. If a device reconnects, the previous connection is replaced (close code **4000**).

### Server-to-Client Messages

| Type               | Payload                                   | Description                      |
|--------------------|-------------------------------------------|----------------------------------|
| `connected`        | `{ deviceId, message }`                   | Sent on successful connection    |
| `command:navigate` | `{ url }`                                 | Navigate to a new app URL        |
| `command:idle`     | `{ action }`                              | Return to idle screen            |
| `command:activate` | `{ action }`                              | Activate display (power on)      |
| `command:reload`   | `{ action }`                              | Reload the current page          |
| `config:updated`   | `{ config }`                              | App configuration changed        |
| `content:updated`  | `{ contentId, version }`                  | Content version changed          |

### Client-to-Server Messages

| Type        | Payload                                     | Description                          |
|-------------|---------------------------------------------|--------------------------------------|
| `register`  | `{ instanceId, templateType }`              | Register current app instance        |
| `heartbeat` | `{}`                                        | Update `last_seen` timestamp         |
| `error`     | `{ message, stack?, ... }`                  | Report a client-side error           |

### Connection Lifecycle

1. Client connects with `?apiKey=...`
2. Server validates key, sets device `status: 'online'`, sends `connected` message
3. Client sends `register` with current app info
4. Periodic `heartbeat` messages keep `last_seen` fresh
5. Server sends commands as admin triggers them
6. On disconnect, the offline detector marks the device offline after a 2-minute grace period

---

## Admin WebSocket (`/ws/admin`)

Used by the React admin UI for real-time event streaming. Authenticates via JWT token.

### Connecting

```
ws://<server>:3001/ws/admin?token=<jwt-token>
```

The server verifies the JWT signature and expiry. Expired tokens receive close code **4001**.

### Server-to-Client Messages

| Type                    | Payload                                        | Description                           |
|-------------------------|------------------------------------------------|---------------------------------------|
| `connected`             | `{ userId, email, message }`                   | Sent on successful connection         |
| `device:status`         | `{ deviceId, status, displayName }`            | Device came online/offline            |
| `device:alert`          | `{ deviceId, type, ... }`                      | Device error forwarded from display   |
| `playlist:updated`      | `{ playlistId }`                               | Playlist items changed                |
| `content:updated`       | `{ contentId, action, version }`               | Content version changed (rollback)    |
| `agent:status`          | `{ deviceId, connected }`                      | Agent connected/disconnected          |
| `agent:health`          | `{ deviceId, cpu, memory, disk, ... }`         | Real-time health metrics from agent   |
| `agent:command_result`  | `{ deviceId, id, command, success, ... }`      | Agent command execution result        |

### Client-to-Server Messages

| Type                  | Payload           | Description                           |
|-----------------------|-------------------|---------------------------------------|
| `subscribe:device`    | `{ deviceId }`    | Subscribe to events for a device      |
| `unsubscribe:device`  | `{ deviceId }`    | Unsubscribe from device events        |

### Site Scoping

Broadcast events (like `device:status`) are filtered by the admin's `site_ids`. Super admins receive all events. Site admins only receive events for their assigned sites.

Device-specific events (`agent:health`, `agent:command_result`, `device:alert`) are sent only to admins who have explicitly subscribed via `subscribe:device`.

---

## Agent WebSocket (`/ws/agent`)

Used by the LIGHTMAN system agent running on device hardware. Authenticates via the device's API key (same key as display WebSocket).

### Connecting

```
ws://<server>:3001/ws/agent?apiKey=<64-char-hex-key>
```

On connect, the server sets `agent_connected: true` in the database and notifies subscribed admins.

### Server-to-Client Messages

| Type            | Payload                              | Description                       |
|-----------------|--------------------------------------|-----------------------------------|
| `connected`     | `{ deviceId, message }`              | Sent on successful connection     |
| `agent:config`  | `{ heartbeat_interval, ... }`        | Configuration sent after register |
| `command`       | `{ id, command, args? }`             | Execute a command on the device   |

### Client-to-Server Messages

| Type                    | Payload                                         | Description                            |
|-------------------------|-------------------------------------------------|----------------------------------------|
| `agent:register`        | `{ agentVersion, capabilities }`                | Register agent version and capabilities |
| `agent:health`          | `{ cpu, memory, disk, uptime, ... }`            | Report system health metrics            |
| `agent:command_result`  | `{ id, command, success, data?, error? }`       | Return result of an executed command    |
| `agent:logs`            | `{ entries: [{ timestamp, level, message, source }] }` | Batch-forward log entries        |

### Command Flow

1. Admin triggers a command via REST API (`POST /api/devices/:id/agent`)
2. Server sends `command` message to agent with a unique `id`
3. Agent executes the command and sends `agent:command_result` with matching `id`
4. Server resolves the pending command promise (30s timeout) and forwards result to subscribed admins

### Supported Agent Commands

Commands are dispatched through the agent command allowlist. Categories include:

- **Power:** `system:shutdown`, `system:reboot`
- **Display:** brightness, rotation, resolution
- **Kiosk:** URL navigation, reload, clear cache
- **Screenshot:** capture current screen
- **Network:** ping, bandwidth, DNS, interfaces
- **Maintenance:** clear temp, restart services
- **Updates:** check, download, install, rollback

## Close Codes

| Code | Meaning                              |
|------|--------------------------------------|
| 4000 | Replaced by new connection           |
| 4001 | Authentication failed (invalid key/token) |
| 4500 | Server error during connection setup |
| 1001 | Server shutting down                 |
