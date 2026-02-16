---
title: Schedules API
description: CRUD, enable/disable, and manual execution for cron-based schedules.
---

# Schedules API

Schedules define cron-based automated actions (power, content, playlist, maintenance, events) that target devices, groups, or zones. The server registers/unregisters cron jobs as schedules are enabled or disabled.

All endpoints require JWT authentication with site-scoped access.

## Endpoints

### `GET /api/schedules`

List schedules for a site with optional type filter.

**Auth:** any authenticated user (site access enforced)

**Query params:**

| Param     | Type   | Required | Description                                             |
|-----------|--------|----------|---------------------------------------------------------|
| `site_id` | UUID   | yes      | Filter by site                                           |
| `type`    | enum   | no       | `power`, `content`, `playlist`, `maintenance`, `event`   |

**Response:** `200` -- array of schedule objects, ordered by `created_at` desc.

---

### `POST /api/schedules`

Create a new schedule. Automatically registers the cron job if `is_enabled` is true (default).

**Auth:** `super_admin`, `site_admin`

**Request body:**

| Field             | Type     | Required | Description                                                       |
|-------------------|----------|----------|-------------------------------------------------------------------|
| `site_id`         | UUID     | yes      | Parent site                                                        |
| `name`            | string   | yes      | Schedule name                                                      |
| `type`            | enum     | yes      | `power`, `content`, `playlist`, `maintenance`, `event`             |
| `target_type`     | enum     | yes      | `device`, `group`, `zone`                                          |
| `target_ids`      | UUID[]   | yes      | One or more target IDs (min 1)                                     |
| `action`          | enum     | yes      | `power_on`, `power_off`, `push_content`, `set_playlist`, `restart`, `set_config` |
| `cron_expression` | string   | yes      | Standard 5-field cron (`min hour dom month dow`)                   |
| `payload`         | object   | no       | Action-specific data                                               |
| `is_enabled`      | boolean  | no       | Defaults to `true`                                                 |

**Response:** `201` -- created schedule object.

---

### `GET /api/schedules/:id`

Get a single schedule by ID.

**Auth:** any authenticated user (site access enforced)

**Response:** `200` -- schedule object.

---

### `PUT /api/schedules/:id`

Update a schedule. Reloads the cron job after update.

**Auth:** `super_admin`, `site_admin`

**Request body:** Same fields as create (all optional, except `site_id` which cannot be changed).

**Response:** `200` -- updated schedule object.

---

### `DELETE /api/schedules/:id`

Hard delete a schedule. Unregisters the cron job.

**Auth:** `super_admin` only

**Response:** `200` -- `{ "message": "Schedule deleted successfully" }`

---

### `POST /api/schedules/:id/enable`

Enable a disabled schedule. Registers the cron job.

**Auth:** `super_admin`, `site_admin`

**Response:** `200` -- updated schedule object with `is_enabled: true`.

---

### `POST /api/schedules/:id/disable`

Disable an enabled schedule. Unregisters the cron job.

**Auth:** `super_admin`, `site_admin`

**Response:** `200` -- updated schedule object with `is_enabled: false`.

---

### `POST /api/schedules/:id/execute`

Manually execute a schedule immediately (one-time). Resolves target devices from `target_type`/`target_ids` and runs the action.

**Auth:** `super_admin`, `site_admin`

**Response:**

```json
{
  "executed": true,
  "action": "power_on",
  "target_devices": 5,
  "success": true,
  "error": null
}
```
