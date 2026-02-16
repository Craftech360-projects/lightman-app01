---
title: Groups API
description: Device group CRUD, member management, and bulk actions.
---

# Groups API

Groups organize devices into logical collections (zones, functional groups, or custom groups). Groups enable bulk actions like power control and content push across multiple devices at once.

All endpoints require JWT authentication with site-scoped access.

## Endpoints

### `GET /api/groups`

List groups for a site with optional type filter. Includes `member_count` per group.

**Auth:** any authenticated user (site access enforced)

**Query params:**

| Param     | Type | Required | Description                           |
|-----------|------|----------|---------------------------------------|
| `site_id` | UUID | yes      | Filter by site                         |
| `type`    | enum | no       | `zone`, `functional`, `custom`         |

**Response:** `200` -- array of group objects with `member_count`.

---

### `POST /api/groups`

Create a new device group.

**Auth:** `super_admin`, `site_admin`

**Request body:**

| Field         | Type   | Required | Description                        |
|---------------|--------|----------|------------------------------------|
| `site_id`     | UUID   | yes      | Parent site                         |
| `name`        | string | yes      | Group name                          |
| `type`        | enum   | yes      | `zone`, `functional`, `custom`      |
| `description` | string | no       | Optional description                |
| `color`       | string | no       | Hex color (`#RRGGBB`)               |
| `config`      | object | no       | Custom JSONB config                 |

**Response:** `201` -- created group object.

---

### `GET /api/groups/:id`

Get a single group with its member devices.

**Auth:** any authenticated user (site access enforced)

**Response:** `200` -- group object with `members[]` array. Each member contains:
- `id`, `display_name`, `mac_address`, `type`, `status`

---

### `PUT /api/groups/:id`

Update group properties.

**Auth:** `super_admin`, `site_admin`

**Request body (all optional):**

| Field         | Type   | Description                     |
|---------------|--------|---------------------------------|
| `name`        | string | Group name                       |
| `type`        | enum   | `zone`, `functional`, `custom`   |
| `description` | string | Description                      |
| `color`       | string | Hex color (`#RRGGBB`)            |
| `config`      | object | Custom JSONB config              |

**Response:** `200` -- updated group object.

---

### `DELETE /api/groups/:id`

Hard delete a group. CASCADE removes all memberships.

**Auth:** `super_admin` only

**Response:** `200` -- `{ "message": "Group deleted successfully" }`

---

## Member Management

### `POST /api/groups/:id/members`

Add devices to a group. All devices must exist and belong to the same site as the group. Duplicate memberships are silently ignored (`ON CONFLICT DO NOTHING`).

**Auth:** `super_admin`, `site_admin`

**Request body:**

| Field        | Type   | Required | Description                    |
|--------------|--------|----------|--------------------------------|
| `device_ids` | UUID[] | yes      | Array of device IDs (min 1)    |

**Response:** `200` -- updated array of all member devices in the group.

---

### `DELETE /api/groups/:id/members/:deviceId`

Remove a single device from a group.

**Auth:** `super_admin`, `site_admin`

**Response:** `200` -- `{ "message": "Device removed from group" }`

---

## Bulk Actions

### `POST /api/groups/:id/actions`

Execute a bulk action on all devices in a group. Power actions update device status in the database and dispatch WebSocket commands. Content push broadcasts `config:updated` to devices.

**Auth:** `super_admin`, `site_admin`, `operator`

**Request body:**

| Field     | Type   | Required | Description                                      |
|-----------|--------|----------|--------------------------------------------------|
| `action`  | enum   | yes      | `power_on`, `power_off`, `restart`, `push_content` |
| `payload` | object | no       | Action-specific data (used with `push_content`)    |

**Response:**

```json
{
  "affected_devices": 8,
  "delivered": 6,
  "action": "power_on"
}
```

The `delivered` count reflects how many devices had active WebSocket connections.
