---
title: Health Check
---

# Health Check API

Server health and diagnostics endpoints. The basic endpoint is public; the detailed endpoint requires super_admin access.

## Endpoints

### `GET /api/health`

Public health check. Returns server status, uptime, database connectivity, and memory usage.

**Auth:** None

**Response:**

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "uptime": 86400,
    "timestamp": "2026-01-15T10:30:00Z",
    "database": "connected",
    "memory": {
      "rss": 128,
      "heapUsed": 64,
      "heapTotal": 96
    },
    "version": "1.0.0"
  }
}
```

| Field | Description |
|---|---|
| `status` | `ok` if database is connected, `degraded` otherwise |
| `uptime` | Server process uptime in seconds |
| `database` | `connected` or `disconnected` |
| `memory.rss` | Resident set size in MB |
| `memory.heapUsed` | V8 heap used in MB |
| `memory.heapTotal` | V8 heap total in MB |
| `version` | Server version from `package.json` |

---

### `GET /api/health/detailed`

Extended diagnostics including MQTT, WebSocket, disk, scheduler, and system information.

**Auth:** JWT required -- `super_admin` only

**Response:**

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "uptime": 86400,
    "timestamp": "2026-01-15T10:30:00Z",
    "version": "1.0.0",
    "node": "v20.11.0",
    "platform": "linux",
    "services": {
      "database": "connected",
      "mqtt": "connected",
      "websocket": {
        "display": 12,
        "admin": 3
      }
    },
    "scheduler": {
      "activeJobs": 5
    },
    "memory": {
      "rss": 128,
      "heapUsed": 64,
      "heapTotal": 96
    },
    "disk": {
      "storagePath": "/data/lightman",
      "freeGB": 45,
      "totalGB": 100
    },
    "system": {
      "hostname": "lightman-server",
      "cpus": 4,
      "totalMemoryGB": 16,
      "freeMemoryGB": 8,
      "loadAvg": [0.5, 0.7, 0.6]
    }
  }
}
```

| Section | Description |
|---|---|
| `services.database` | PostgreSQL connection status |
| `services.mqtt` | MQTT broker connection status |
| `services.websocket.display` | Number of connected display devices |
| `services.websocket.admin` | Number of connected admin WebSocket clients |
| `scheduler.activeJobs` | Number of active scheduled jobs |
| `disk.storagePath` | Configured `STORAGE_PATH` |
| `disk.freeGB` / `totalGB` | Storage volume disk space in GB |
| `system.loadAvg` | 1, 5, and 15 minute load averages |

## Use Cases

- **Monitoring:** Point uptime monitoring tools at `GET /api/health` and alert on non-`ok` status.
- **Dashboard:** The admin UI uses `GET /api/health/detailed` to display server diagnostics.
- **Load balancing:** Use the public endpoint as a health check target for reverse proxies.

## Errors

| Code | Condition |
|---|---|
| 401 | Missing or invalid JWT (detailed endpoint only) |
| 403 | Not super_admin (detailed endpoint only) |
