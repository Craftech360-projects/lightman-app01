---
title: Agent Commands
---

# Agent Commands API

Send commands to the LIGHTMAN agent running on a device, query agent info, and retrieve health history. Commands are delivered over the agent WebSocket connection.

## Endpoints

### `POST /api/devices/:id/agent-command`

Send a command to a device's agent. Optionally wait for the response.

**Auth:** JWT required -- `super_admin`, `site_admin`, or `operator`

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `id` | UUID | Target device ID |

**Request body:**

```json
{
  "command": "display:brightness",
  "args": { "level": 80 },
  "timeout": 10000,
  "await_response": true
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| `command` | string | Yes | Command name (must be in the allowlist) |
| `args` | object | No | Command arguments |
| `timeout` | integer | No | Timeout in ms (max: 120000, default: 30000 for awaited) |
| `await_response` | boolean | No | If `true`, wait for agent response before replying |

**Response (fire-and-forget):**

```json
{
  "success": true,
  "data": {
    "commandId": "uuid",
    "command": "display:brightness",
    "delivered": true
  }
}
```

**Response (await_response=true):**

```json
{
  "success": true,
  "data": {
    "commandId": "uuid",
    "command": "display:brightness",
    "delivered": true,
    "result": { "success": true, "brightness": 80 }
  }
}
```

### Command Allowlist

Only the following commands are accepted. Any other value is rejected with a validation error.

| Category | Commands |
|---|---|
| **General** | `ping`, `status`, `restart-agent` |
| **System** | `system:shutdown`, `system:reboot`, `system:suspend`, `system:shutdown-delayed`, `system:cancel-shutdown` |
| **Display** | `display:brightness`, `display:power`, `display:rotate`, `display:volume`, `display:info` |
| **Kiosk** | `kiosk:launch`, `kiosk:kill`, `kiosk:navigate`, `kiosk:restart`, `kiosk:status`, `kiosk:screenshot` |
| **Network** | `network:ping`, `network:bandwidth`, `network:dns`, `network:interfaces` |
| **Maintenance** | `maintenance:cleanup`, `maintenance:status` |
| **Updates** | `agent:update`, `agent:rollback`, `agent:update-status` |

---

### `GET /api/devices/:id/agent`

Get agent connection info, version, capabilities, and last health report for a device.

**Auth:** JWT required (any authenticated role with site access)

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `id` | UUID | Device ID |

**Response:**

```json
{
  "success": true,
  "data": {
    "agent_connected": true,
    "agent_version": "1.2.0",
    "capabilities": ["screenshot", "display", "kiosk", "network"],
    "last_health": {
      "cpu": 23.5,
      "mem": 62.1,
      "disk": 45.0,
      "cpuTemp": 55.2,
      "uptime": 86400
    }
  }
}
```

---

### `GET /api/devices/:id/health`

Get health history snapshots for a device from the `device_health` table (5-minute aggregations, 7-day TTL).

**Auth:** JWT required (any authenticated role with site access)

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `id` | UUID | Device ID |

**Query parameters:**

| Param | Type | Required | Description |
|---|---|---|---|
| `limit` | integer | No | Max results (default: 100, max: 500) |

**Response:**

```json
{
  "success": true,
  "data": [
    {
      "cpu_usage": 23.5,
      "mem_percent": 62.1,
      "disk_percent": 45.0,
      "cpu_temp": 55.2,
      "uptime": 86400,
      "recorded_at": "2026-01-15T10:30:00Z"
    }
  ]
}
```

## Errors

| Code | Condition |
|---|---|
| 400 | Agent not connected (`AGENT_NOT_CONNECTED`) |
| 401 | Missing or invalid JWT |
| 403 | Insufficient role or no site access |
| 404 | Device not found |
| 422 | Invalid command or args |
| 504 | Command timed out (`COMMAND_TIMEOUT`, only with `await_response`) |
