---
title: Commands Reference
description: Full reference for all LIGHTMAN Agent commands — power, display, kiosk, screenshot, network, maintenance, and OTA update.
---

# Commands Reference

The agent registers 40+ commands across 8 categories. Commands are dispatched by the `CommandExecutor` when the server sends a `{ type: "command" }` WebSocket message.

**Server endpoint:** `POST /api/devices/:id/agent-command`

```json
{
  "command": "kiosk:restart",
  "args": {},
  "timeout": 30000,
  "await_response": true
}
```

Set `await_response: true` to wait for the agent's result (up to `timeout`). Otherwise the server returns immediately after delivery.

## Command Lifecycle

1. Server sends `{ type: "command", payload: { id, command, args, timeout } }`
2. Agent sends `agent:command_ack` with the command ID
3. Agent executes the handler (with timeout, default 30s)
4. Agent sends `agent:command_result` with `{ id, command, success, data?, error?, durationMs }`

---

## Built-in Commands

| Command | Args | Returns | Description |
|---------|------|---------|-------------|
| `ping` | -- | `{ pong: true, timestamp }` | Connectivity check |
| `status` | -- | `{ connected, health: HealthReport }` | Agent status + full health data |
| `restart-agent` | -- | `{ restarting: true }` | Exit process (systemd restarts) |

---

## Power Commands

Source: `agent/src/commands/power.ts`

All power commands use `execFile` (no shell) and are cross-platform (Linux, Windows, macOS).

| Command | Args | Returns | Description |
|---------|------|---------|-------------|
| `system:shutdown` | -- | `{ delayed: true, delayMs: 5000 }` | Graceful shutdown with 5s delay |
| `system:reboot` | -- | `{ delayed: true, delayMs: 5000 }` | Graceful reboot with 5s delay |
| `system:suspend` | -- | `{ suspended: true }` | Immediate suspend/sleep |
| `system:shutdown-delayed` | `{ delayMs?: number }` | `{ delayed: true, delayMs }` | Shutdown after configurable delay (5s--24h) |
| `system:cancel-shutdown` | -- | `{ cancelled: boolean }` | Cancel a pending delayed shutdown |

**Platform commands:**

| Platform | Shutdown | Reboot | Suspend |
|----------|----------|--------|---------|
| Linux | `shutdown -h now` | `shutdown -r now` | `systemctl suspend` |
| Windows | `shutdown /s /t 0` | `shutdown /r /t 0` | `rundll32.exe powrprof.dll,SetSuspendState` |
| macOS | `shutdown -h now` | `shutdown -r now` | `pmset sleepnow` |

---

## Display Commands

Source: `agent/src/commands/display.ts`

Linux only. Uses `xrandr`, `cec-client`, and `amixer`.

| Command | Args | Returns | Description |
|---------|------|---------|-------------|
| `display:brightness` | `{ level: 0-100 }` | `{ level }` | Set screen brightness via xrandr |
| `display:power` | `{ state: "on"\|"off"\|"standby" }` | `{ state }` | Control display power via HDMI-CEC |
| `display:rotate` | `{ rotation: "normal"\|"left"\|"right"\|"inverted" }` | `{ rotation }` | Rotate display output via xrandr |
| `display:volume` | `{ level: 0-100 }` | `{ level }` | Set audio volume via amixer |
| `display:info` | -- | `{ raw: string }` | Query display info from xrandr |

---

## Kiosk Commands

Source: `agent/src/commands/kiosk.ts`

| Command | Args | Returns | Description |
|---------|------|---------|-------------|
| `kiosk:launch` | `{ url?: string }` | `KioskStatus` | Launch browser in kiosk mode (optional URL) |
| `kiosk:kill` | -- | `{ killed: true }` | Kill the kiosk browser process |
| `kiosk:navigate` | `{ url: string }` | `{ navigated: true, url }` | Navigate to a new URL (kills and relaunches) |
| `kiosk:restart` | -- | `KioskStatus` | Restart the kiosk browser |
| `kiosk:status` | -- | `KioskStatus` | Get current kiosk status |

**KioskStatus shape:**

```typescript
{
  running: boolean;
  pid: number | null;
  url: string | null;
  crashCount: number;
  crashLoopDetected: boolean;
  uptimeMs: number | null;
}
```

URL validation: only `http://` and `https://` URLs are accepted (Zod `refine`).

---

## Screenshot Commands

Source: `agent/src/commands/screenshot.ts`

| Command | Args | Returns | Description |
|---------|------|---------|-------------|
| `kiosk:screenshot` | `{ serverUrl?, deviceId?, apiKey?, quality? }` | `{ captured, size, uploaded }` | Capture screenshot and optionally upload |

**Capture tools** (allowlisted, no shell injection):

| Platform | Tool | Command |
|----------|------|---------|
| Linux | `scrot` (preferred) | `scrot -q <quality> <tmpfile>` |
| Linux | `import` (fallback) | `import -window root -quality <quality> <tmpfile>` |
| macOS | `screencapture` | `screencapture -x -t jpg <tmpfile>` |

If `serverUrl`, `deviceId`, and `apiKey` are provided in args, the screenshot is uploaded to the server via multipart POST. The temporary file is always cleaned up.

---

## Network Commands

Source: `agent/src/commands/network.ts`

| Command | Args | Returns | Description |
|---------|------|---------|-------------|
| `network:ping` | -- | `{ latency_ms, reachable, host, port }` | TCP ping to CMS server |
| `network:bandwidth` | -- | `{ speed_mbps, duration_ms, bytes }` | Download speed test (1MB from server) |
| `network:dns` | -- | `{ resolved, addresses, time_ms, hostname }` | DNS resolution of server hostname |
| `network:interfaces` | -- | `{ interfaces: [...] }` | List non-internal network interfaces |

`network:ping` uses a raw TCP socket connection (not ICMP) to the server's host and port. `network:bandwidth` downloads from `GET /api/agent/bandwidth-test` and calculates throughput in Mbps.

---

## Maintenance Commands

Source: `agent/src/commands/maintenance.ts`

| Command | Args | Returns | Description |
|---------|------|---------|-------------|
| `maintenance:cleanup` | -- | `{ freedBytes, deletedFiles }` | Run disk cleanup (remove `lightman-*` files in `/tmp` older than 7 days) |
| `maintenance:status` | -- | `{ stats, cooldowns }` | Get watchdog recovery stats and active cooldowns |

---

## Update Commands

Source: `agent/src/commands/update.ts`

| Command | Args | Returns | Description |
|---------|------|---------|-------------|
| `agent:update` | `{ url, version, checksum }` | `{ success, version, restarting }` | Full OTA update: download, verify, install, restart |
| `agent:rollback` | -- | `{ success, restarting }` | Rollback to previous backup version |
| `agent:update-status` | -- | `{ phase, version?, progress?, error? }` | Get current update status |

The `agent:update` command validates:
- `url` -- must be a valid `http://` or `https://` URL
- `version` -- non-empty string
- `checksum` -- 64-character hex string (SHA256)

See [OTA Updates](./ota-updates) for the full update flow.

---

## Server-Side Command Allowlist

The CMS server (`server/src/routes/agentCommands.ts`) enforces an allowlist. Only these commands can be sent to agents:

```typescript
const ALLOWED_COMMANDS = [
  'ping', 'status', 'restart-agent',
  'system:shutdown', 'system:reboot', 'system:suspend',
  'system:shutdown-delayed', 'system:cancel-shutdown',
  'display:brightness', 'display:power', 'display:rotate',
  'display:volume', 'display:info',
  'kiosk:launch', 'kiosk:kill', 'kiosk:navigate',
  'kiosk:restart', 'kiosk:status',
  'kiosk:screenshot',
  'network:ping', 'network:bandwidth', 'network:dns', 'network:interfaces',
  'maintenance:cleanup', 'maintenance:status',
  'agent:update', 'agent:rollback', 'agent:update-status',
];
```

Roles required to send commands: `super_admin`, `site_admin`, or `operator`.

## Security

- All command binaries use `execFile` / `execFileSync` -- never `exec()` or shell strings
- Screenshot tools are restricted to an allowlist (`scrot`, `import`, `screencapture`)
- URLs are validated to `http://` or `https://` protocol only
- Command IDs are UUIDs generated server-side
- Device access is verified against the user's site permissions
