---
title: Exhibitions API
description: CRUD operations for exhibitions, assignments, and activation control.
---

# Exhibitions API

Exhibitions group device-content assignments for a site. Activating an exhibition pushes configuration to all assigned devices via WebSocket.

All endpoints require JWT authentication. Site-scoped access is enforced -- non-super_admin users can only access exhibitions within their assigned sites.

## Endpoints

### `GET /api/exhibitions`

List exhibitions for a site. Includes `assignment_count` per exhibition.

**Auth:** any authenticated user (site access enforced)

**Query params:**

| Param     | Type   | Required | Description |
|-----------|--------|----------|-------------|
| `site_id` | UUID   | yes      | Filter by site |

**Response:** `200` -- array of exhibition objects with `assignment_count`.

---

### `POST /api/exhibitions`

Create a new exhibition.

**Auth:** `super_admin`, `site_admin`

**Request body:**

| Field         | Type    | Required | Description              |
|---------------|---------|----------|--------------------------|
| `site_id`     | UUID    | yes      | Parent site              |
| `name`        | string  | yes      | Exhibition name           |
| `description` | string  | no       | Optional description      |
| `start_date`  | string  | no       | ISO date string           |
| `end_date`    | string  | no       | ISO date string           |

**Response:** `201` -- created exhibition object.

---

### `GET /api/exhibitions/:id`

Get a single exhibition with its assignments. Each assignment includes joined device, content, and playlist info.

**Auth:** any authenticated user (site access enforced)

**Response:** `200` -- exhibition object with `assignments[]` array. Each assignment contains:
- `id`, `deviceId`, `device` (name, type, status)
- `content` (id, name, type) or `null`
- `playlist` (id, name) or `null`
- `config`

---

### `PUT /api/exhibitions/:id`

Update exhibition fields.

**Auth:** `super_admin`, `site_admin`

**Request body (all optional):**

| Field         | Type    | Description                    |
|---------------|---------|--------------------------------|
| `name`        | string  | Exhibition name                 |
| `description` | string  | Description                     |
| `start_date`  | string  | ISO date (nullable)             |
| `end_date`    | string  | ISO date (nullable)             |
| `is_active`   | boolean | Active status                   |

**Response:** `200` -- updated exhibition object.

---

### `DELETE /api/exhibitions/:id`

Hard delete an exhibition. CASCADE removes all assignments.

**Auth:** `super_admin` only

**Response:** `200` -- `{ "message": "Exhibition deleted successfully" }`

---

### `POST /api/exhibitions/:id/assignments`

Add a device-content assignment to an exhibition. The device, content, and playlist must belong to the same site as the exhibition.

**Auth:** `super_admin`, `site_admin`

**Request body:**

| Field         | Type   | Required | Description                                      |
|---------------|--------|----------|--------------------------------------------------|
| `device_id`   | UUID   | yes      | Target device                                     |
| `content_id`  | UUID   | no       | Content to assign (one of content/playlist needed) |
| `playlist_id` | UUID   | no       | Playlist to assign                                |
| `config`      | object | no       | Assignment-specific config                        |

::: warning
At least one of `content_id` or `playlist_id` must be provided.
:::

**Response:** `201` -- created assignment object.

---

### `PUT /api/exhibitions/:id/assignments/:assignmentId`

Update an existing assignment.

**Auth:** `super_admin`, `site_admin`

**Request body (all optional):**

| Field         | Type   | Description                    |
|---------------|--------|--------------------------------|
| `content_id`  | UUID   | Content ID (nullable)           |
| `playlist_id` | UUID   | Playlist ID (nullable)          |
| `config`      | object | Override config                  |

After update, at least one of `content_id` / `playlist_id` must remain non-null.

**Response:** `200` -- updated assignment object.

---

### `DELETE /api/exhibitions/:id/assignments/:assignmentId`

Remove an assignment from an exhibition.

**Auth:** `super_admin`, `site_admin`

**Response:** `200` -- `{ "message": "Assignment removed successfully" }`

---

### `POST /api/exhibitions/:id/activate`

Activate an exhibition. Merges exhibition config into each assigned device's JSONB config and pushes `config:updated` via WebSocket. Notifies admins via `exhibition:activated`.

**Auth:** `super_admin`, `site_admin`

**Response:** `200` -- `{ "activated": true, "devices_updated": <number> }`

---

### `POST /api/exhibitions/:id/deactivate`

Deactivate an exhibition. Strips exhibition-related keys (`activeExhibition`, `assignedContent`, `assignedPlaylist`, `exhibitionConfig`) from all assigned device configs. Pushes `config:updated` to devices.

**Auth:** `super_admin`, `site_admin`

**Response:** `200` -- `{ "deactivated": true, "devices_updated": <number> }`
