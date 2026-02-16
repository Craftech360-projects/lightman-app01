---
title: Audit Logs
---

# Audit Logs API

Read-only access to the system audit trail. All mutating operations in the CMS are logged automatically. `super_admin` users can view all logs; `site_admin` users see only logs for their assigned sites.

## Endpoints

### `GET /api/audit-logs`

Search audit logs with filters. Results are paginated and sorted by newest first. Includes a LEFT JOIN on the users table to provide `user_name` and `user_email`.

**Auth:** JWT required -- `super_admin` or `site_admin` only

**Query parameters:**

| Param | Type | Required | Description |
|---|---|---|---|
| `site_id` | UUID | No | Filter by site (site_admin must have access) |
| `entity_type` | string | No | Filter by entity type (e.g., `device`, `playlist`, `content`) |
| `entity_id` | UUID | No | Filter by specific entity |
| `user_id` | UUID | No | Filter by acting user |
| `action` | string | No | Filter by action (e.g., `device.create`, `content.update`) |
| `from` | ISO date string | No | Start of date range |
| `to` | ISO date string | No | End of date range |
| `page` | integer | No | Page number (default: 1) |
| `per_page` | integer | No | Results per page (default: 50, max: 200) |

**Response:**

```json
{
  "success": true,
  "data": {
    "logs": [
      {
        "id": "uuid",
        "user_id": "uuid",
        "site_id": "uuid",
        "action": "device.update",
        "entity_type": "device",
        "entity_id": "uuid",
        "details": { "field": "name", "old": "Screen A", "new": "Screen B" },
        "ip_address": "192.168.1.50",
        "created_at": "2026-01-15T10:30:00Z",
        "user_name": "John Doe",
        "user_email": "john@lightman.local"
      }
    ],
    "total": 128,
    "page": 1,
    "per_page": 50
  }
}
```

## Access Rules

- **super_admin** -- sees all logs across all sites. Can filter by any `site_id`.
- **site_admin** -- sees only logs for their assigned sites. If `site_id` is omitted, results are automatically scoped to the user's `site_ids`. Requesting a site outside their access returns `403`.
- **content_manager / operator** -- no access (`403`).

## Errors

| Code | Condition |
|---|---|
| 401 | Missing or invalid JWT |
| 403 | Insufficient role or no access to requested site |
