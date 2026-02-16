---
title: Device Logs
---

# Device Logs API

Retrieve device logs and submit crash reports. Logs are written by both the display app and the device agent, stored in the `device_logs` table with a `source` column to distinguish origin.

## Endpoints

### `GET /api/devices/:id/logs`

List logs for a device with pagination and filters. Results are sorted by newest first.

**Auth:** JWT required (any authenticated role)

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `id` | UUID | Device ID |

**Query parameters:**

| Param | Type | Required | Default | Description |
|---|---|---|---|---|
| `page` | integer | No | 1 | Page number |
| `per_page` | integer | No | 50 | Results per page (max: 200) |
| `level` | `debug` \| `info` \| `warn` \| `error` | No | -- | Filter by log level |
| `source` | `display` \| `agent` \| `crash` | No | -- | Filter by log source |

**Response:**

```json
{
  "success": true,
  "data": {
    "logs": [
      {
        "id": "uuid",
        "device_id": "uuid",
        "site_id": "uuid",
        "level": "error",
        "message": "Crash report: kiosk exited (code: 1)",
        "source": "crash",
        "device_timestamp": 1700000000000,
        "context": "{\"process\":\"kiosk\",\"exitCode\":1}",
        "created_at": "2026-01-15T10:30:00Z"
      }
    ],
    "total": 312
  }
}
```

---

### `POST /api/devices/:id/crash-report`

Submit a crash report from a device agent. The report is stored as an `error`-level log entry with `source: "crash"`.

**Auth:** API key via `x-api-key` header (device auth)

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `id` | UUID | Device ID (must match the API key's device) |

**Request body:**

```json
{
  "process": "kiosk",
  "exitCode": 1,
  "signal": "SIGSEGV",
  "stderr": "Segmentation fault",
  "timestamp": 1700000000000
}
```

The body is free-form JSON. The `process` and `exitCode` fields are used to build the log message; all fields are stored in the `context` column.

**Response (201):**

```json
{
  "success": true,
  "data": { "received": true }
}
```

## Notes

- The crash report endpoint uses device API key auth, not JWT, since it is called by the agent process.
- A device can only submit crash reports for itself -- the API key must match the device ID in the URL.
- Logs from the agent's LogForwarder service (batched every 30 seconds over WebSocket) also appear in this table with `source: "agent"`.

## Errors

| Code | Condition |
|---|---|
| 401 | Missing or invalid JWT / API key |
| 403 | Device API key does not match the URL device ID |
| 404 | Device not found |
