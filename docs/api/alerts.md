---
title: Alerts
---

# Alerts API

Manage system alerts for devices. Alerts are generated automatically by the server (e.g., offline detection, high temperature) and can be filtered, listed, and acknowledged by admin users.

## Endpoints

### `GET /api/alerts`

List alerts with filters. Results are paginated and sorted by newest first.

**Auth:** JWT required (any authenticated role with site access)

**Query parameters:**

| Param | Type | Required | Description |
|---|---|---|---|
| `site_id` | UUID | Yes | Filter by site |
| `device_id` | UUID | No | Filter by device |
| `severity` | `low` \| `medium` \| `high` \| `critical` | No | Filter by severity |
| `is_acknowledged` | `true` \| `false` | No | Filter by acknowledgement status |
| `type` | string | No | Filter by alert type |
| `from_date` | ISO date | No | Start of date range (`created_at >= from_date`) |
| `to_date` | ISO date | No | End of date range (`created_at <= to_date`) |
| `limit` | integer | No | Max results (default: 50, max: 200) |
| `offset` | integer | No | Pagination offset (default: 0) |

**Response:**

```json
{
  "success": true,
  "data": {
    "alerts": [
      {
        "id": "uuid",
        "site_id": "uuid",
        "device_id": "uuid",
        "type": "device_offline",
        "severity": "high",
        "message": "Device went offline",
        "is_acknowledged": false,
        "acknowledged_by": null,
        "acknowledged_at": null,
        "created_at": "2026-01-15T10:30:00Z"
      }
    ],
    "total": 42
  }
}
```

---

### `GET /api/alerts/summary`

Get unacknowledged alert counts grouped by severity. Used for dashboard badges.

**Auth:** JWT required (any authenticated role with site access)

**Query parameters:**

| Param | Type | Required | Description |
|---|---|---|---|
| `site_id` | UUID | Yes | Site to summarize |

**Response:**

```json
{
  "success": true,
  "data": {
    "low": 3,
    "medium": 1,
    "high": 2,
    "critical": 0,
    "total": 6
  }
}
```

---

### `POST /api/alerts/:id/ack`

Acknowledge an alert. This operation is idempotent -- acknowledging an already-acknowledged alert returns success without modification.

**Auth:** JWT required (any authenticated role with site access)

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `id` | UUID | Alert ID |

**Request body:** None

**Response:**

```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "is_acknowledged": true,
    "acknowledged_by": "user-uuid",
    "acknowledged_at": "2026-01-15T11:00:00Z"
  }
}
```

**Side effects:** Pushes `alert:acknowledged` event to connected admin WebSocket clients.

## Errors

| Code | Condition |
|---|---|
| 401 | Missing or invalid JWT |
| 403 | User does not have access to the alert's site |
| 404 | Alert ID not found (on acknowledge) |
