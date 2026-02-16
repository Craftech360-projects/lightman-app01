---
title: Services
description: Background services and real-time hubs in the LIGHTMAN CMS Server
---

# Services

The LIGHTMAN CMS Server runs multiple background services and WebSocket hubs that are initialized on startup in `server/src/index.ts`. Each service has a `start*` and `stop*` function pair for graceful lifecycle management.

## Service Startup Order

```
Server Listen
  ├── initDisplayWs(server)     # WebSocket hub for display devices
  ├── initAdminWs(server)       # WebSocket hub for admin UI
  ├── initAgentWs(server)       # WebSocket hub for device agents
  │
  └── checkDbConnection()
       ├── startOfflineDetector()    # 60s interval
       ├── startAlertMonitor()       # 5-min interval
       ├── startScheduler()          # Cron-based
       ├── startMqttClient()         # Persistent connection
       ├── startProjectorMonitor()   # 5-min interval
       ├── startSSSPMonitor()        # 60s interval
       ├── startHealthAggregator()   # 5-min interval
       └── startTokenCleanup()       # 1-hour interval
```

All services are shut down in reverse order on `SIGTERM` or `SIGINT`, with a 10-second forced shutdown timeout.

---

## WebSocket Hubs

### displayWs -- Display Device Hub

**Source:** `server/src/services/displayWs.ts`
**Path:** `/ws`
**Auth:** API key via query string (`?apiKey=xxx`)

The display WebSocket hub manages connections from museum display screens. Each device authenticates with an API key stored in its `devices.config` JSONB column.

**Key behaviors:**
- Authenticates incoming connections by looking up the API key in the `devices` table
- Replaces existing connections for the same device (prevents duplicate connections)
- Maintains a 30-second ping/pong keepalive cycle; terminates stale connections after 60 seconds
- Updates device `status` to `online` and `last_seen` on connect
- Forwards device errors to admin subscribers via `pushToDeviceSubscribers`
- Sends a `connected` welcome message with the device ID on successful auth

**Public API:**
- `sendToDevice(deviceId, event)` -- send to a single device
- `broadcastToDevices(deviceIds, event)` -- send to multiple devices
- `broadcastToSite(siteId, event)` -- send to all devices at a site
- `broadcastToApp(appId, event)` -- send to all devices running a specific app
- `getConnectedCount()` / `getConnectedDevices()` -- connection stats

**Incoming message types:**
| Type | Description |
|------|-------------|
| `register` | Device registers its `instanceId` and `templateType` |
| `heartbeat` | Lightweight keepalive, updates `last_seen` in DB |
| `error` | Device error report, forwarded to admin subscribers |

---

### adminWs -- Admin UI Hub

**Source:** `server/src/services/adminWs.ts`
**Path:** `/ws/admin`
**Auth:** JWT via query string (`?token=jwt`)

The admin WebSocket hub pushes real-time events to connected admin users. Authentication uses the same JWT tokens as the REST API.

**Key behaviors:**
- Verifies JWT signature and extracts `id`, `email`, `role`, `site_ids`
- Site-scoped event filtering: `site_admin` users only receive events for their assigned sites; `super_admin` receives all events
- Supports device subscriptions: admins can subscribe to specific device IDs for targeted alerts
- 30-second ping/pong keepalive with 60-second stale connection timeout

**Public API:**
- `pushToAdmins(event, siteId?)` -- broadcast to all admins (optionally filtered by site access)
- `pushToDeviceSubscribers(deviceId, event)` -- send to admins watching a specific device
- `getAdminCount()` -- connection stats

**Incoming message types:**
| Type | Payload | Description |
|------|---------|-------------|
| `subscribe:device` | `{ deviceId }` | Start watching a device's events |
| `unsubscribe:device` | `{ deviceId }` | Stop watching a device |

---

### agentWs -- Device Agent Hub

**Source:** `server/src/services/agentWs.ts`
**Path:** `/ws/agent`
**Auth:** API key via query string (`?apiKey=xxx`)

The agent WebSocket hub manages connections from the LIGHTMAN device agent -- a Node.js process running on each display device that provides system management capabilities.

**Key behaviors:**
- Authenticates via the same API key mechanism as the display WebSocket
- Tracks `agent_connected`, `agent_version`, and capabilities in the `devices` table
- Supports awaited commands via `sendCommandToAgentWithResponse` (30-second timeout, Promise-based)
- Enforces a maximum of 1000 pending commands to prevent memory exhaustion
- Sends an `agent:config` message back after registration (heartbeat interval, log level)
- Bulk-inserts forwarded log entries into `device_logs` table

**Public API:**
- `sendCommandToAgent(deviceId, command)` -- fire-and-forget command
- `sendCommandToAgentWithResponse(deviceId, commandId, command, timeout?)` -- awaited command with 30s timeout
- `getAgentConnectedDevices()` -- list of connected agent device IDs
- `getAgentClient(deviceId)` -- agent version and capabilities

**Incoming message types:**
| Type | Description |
|------|-------------|
| `agent:register` | Agent reports version and capabilities; server stores in DB and replies with config |
| `agent:health` | Health report (CPU, memory, disk, temp); stored in DB and pushed to admin subscribers |
| `agent:command_result` | Result of a previously sent command; resolves pending Promise and forwards to admins |
| `agent:logs` | Batch of log entries from the agent; bulk-inserted into `device_logs` table |

---

## Background Services

### offlineDetector

**Source:** `server/src/services/offlineDetector.ts`
**Interval:** 60 seconds

Monitors device heartbeats and marks devices as offline when they stop responding.

**Logic:**
1. Finds devices where `status != 'offline'` AND `last_seen < NOW() - 2 minutes`
2. Updates their status to `offline`
3. Creates a `device_offline` alert (severity: `high`) for each newly-offline device
4. Pushes `device:status` and `device:alert` events to the admin WebSocket

---

### alertMonitor

**Source:** `server/src/services/alertMonitor.ts`
**Interval:** 5 minutes

Checks system-level health conditions and generates alerts.

**Currently monitors:**
- **Disk space** -- creates alerts when storage usage exceeds 90% (severity: `medium`) or 95% (severity: `critical`)
- Deduplicates: skips if an unacknowledged `disk_space_low` alert exists from the last 30 minutes
- Creates per-site alerts and pushes to the admin WebSocket

---

### scheduler

**Source:** `server/src/services/scheduler.ts`
**Engine:** `node-cron`

Manages cron-based scheduled actions for content delivery, power control, and device configuration.

**Supported actions:**
| Action | Description |
|--------|-------------|
| `power_on` | Sends `command:activate` to target devices |
| `power_off` | Sets device status to offline, sends `command:idle` |
| `restart` | Sends `command:reload` to target devices |
| `push_content` | Assigns content to devices and sends `config:updated` |
| `set_playlist` | Assigns playlist to devices and sends `config:updated` |
| `set_config` | Merges JSONB config into device config |

**Key behaviors:**
- Loads all enabled schedules from the database on startup
- Supports dynamic registration/unregistration when schedules are created/updated
- Resolves target types: `device` (direct IDs), `group` or `zone` (resolves via `device_group_members`)
- Creates an audit log entry for every execution
- On failure: creates an alert, pushes to admin WS, retries once after 30 seconds
- Timezone: `Asia/Kolkata` (IST)

---

### mqttClient

**Source:** `server/src/services/mqttClient.ts`
**Connection:** Persistent, auto-reconnect every 5 seconds

Connects to a Mosquitto MQTT broker and processes hardware events from ESP32 controllers. See the [MQTT page](./mqtt.md) for full details.

**Key behaviors:**
- Subscribes to `lightman/devices/+/events`
- Parses JSON hardware events (monophone, button, proximity)
- Updates controller `last_seen` and `status` in the devices table
- Forwards events to the admin WebSocket as `hardware:event` messages
- Can publish commands to `lightman/devices/{controllerId}/commands`

---

### projectorMonitor

**Source:** `server/src/services/projectorMonitor.ts`
**Interval:** 5 minutes

Polls PJLink-compatible projectors for status updates.

**Key behaviors:**
- Queries all devices with `type = 'projector'`
- Uses the PJLink client to query power state, lamp hours, and error status
- Stores projector status in the device's JSONB config (`projector_power`, `projector_lamp_hours`, `projector_error`)
- Creates `lamp_hours` alerts when hours exceed 3000 (medium) or 4000 (high)
- Creates `projector_error` alerts for non-zero error status codes

---

### ssspMonitor

**Source:** `server/src/services/ssspMonitor.ts`
**Interval:** 60 seconds

Polls Samsung SSSP (Smart Signage Platform) displays via their local REST API.

**Key behaviors:**
- Queries all devices with `type = 'samsung_display'`
- Calls `/api/v2/device/info` on each display
- Updates device status, `last_seen`, and SSSP metadata (`sssp_power`, `sssp_model`, `sssp_firmware`)
- Creates `sssp_unreachable` alerts (severity: `high`) for unreachable displays
- Pushes `device:status` events to the admin WebSocket

---

### healthAggregator

**Source:** `server/src/services/healthAggregator.ts`
**Interval:** 5 minutes (first snapshot after 30-second delay)

Creates time-series health snapshots for connected device agents.

**Key behaviors:**
- Reads `last_health` JSONB from all devices with `agent_connected = true`
- Inserts snapshots into the `device_health` table (CPU, memory, disk, temperature, uptime)
- Cleans up records older than 7 days
- Provides historical data for health trend graphs in the admin UI

---

### tokenRevocation

**Source:** `server/src/services/tokenRevocation.ts`
**Cleanup interval:** 1 hour

Manages database-backed JWT token revocation with an LRU cache for performance.

**Key behaviors:**
- `isTokenRevoked(jti)` -- checks cache first (5-minute TTL, 1000-entry LRU), falls back to database
- `revokeToken(jti, expiresAt)` -- inserts into `revoked_tokens` table and updates cache
- `cleanupExpiredTokens()` -- deletes rows where `expires_at < NOW()` (runs hourly)
- Handles duplicate key conflicts gracefully (already-revoked tokens)

---

## Graceful Shutdown

On `SIGTERM` or `SIGINT`, the server performs a clean shutdown:

1. Stops the HTTP server (no new connections)
2. Stops all interval-based services (offline detector, alert monitor, health aggregator, token cleanup, projector/SSSP monitors)
3. Stops the scheduler (cancels all cron jobs)
4. Disconnects the MQTT client
5. Disconnects all DALI lighting clients
6. Closes all WebSocket connections (display, admin, agent) with code `1001`
7. Closes the database connection pool
8. Exits with code 0

If shutdown takes longer than 10 seconds, the process is force-terminated with exit code 1.
