---
title: Floors API
description: CRUD operations for building floors within a site.
---

# Floors API

Floors represent physical levels within a site. Each floor can have a background image and dimensions for map-based device placement. Devices reference floors via `floor_id`.

All endpoints require JWT authentication with site-scoped access.

## Endpoints

### `GET /api/floors`

List floors for a site, ordered by `level` ascending.

**Auth:** `super_admin`, `site_admin`, `content_manager`, `operator`

**Query params:**

| Param     | Type | Required | Description    |
|-----------|------|----------|----------------|
| `site_id` | UUID | yes      | Filter by site |

**Response:** `200` -- array of floor objects:

```json
{
  "id": "uuid",
  "site_id": "uuid",
  "name": "Ground Floor",
  "level": 0,
  "background_image": "/uploads/floor-plan.png",
  "width": 1920,
  "height": 1080,
  "config": {},
  "created_at": "..."
}
```

---

### `POST /api/floors`

Create a new floor.

**Auth:** `super_admin`, `site_admin`, `content_manager`

**Request body:**

| Field              | Type    | Required | Description                   |
|--------------------|---------|----------|-------------------------------|
| `site_id`          | UUID    | yes      | Parent site                    |
| `name`             | string  | yes      | Floor name                     |
| `level`            | integer | no       | Floor number (e.g. 0, 1, -1)  |
| `background_image` | string  | no       | URL/path to floor plan image   |
| `width`            | integer | no       | Floor plan width in pixels     |
| `height`           | integer | no       | Floor plan height in pixels    |
| `config`           | object  | no       | Custom JSONB config            |

**Response:** `201` -- created floor object.

---

### `GET /api/floors/:id`

Get a single floor by ID. Includes `device_count` for the floor.

**Auth:** any authenticated user (site access enforced)

**Response:** `200` -- floor object with `device_count` field.

---

### `PUT /api/floors/:id`

Update a floor.

**Auth:** `super_admin`, `site_admin`, `content_manager`

**Request body (all optional):**

| Field              | Type    | Description                   |
|--------------------|---------|-------------------------------|
| `name`             | string  | Floor name                     |
| `level`            | integer | Floor number                   |
| `background_image` | string  | URL/path to floor plan image   |
| `width`            | integer | Floor plan width in pixels     |
| `height`           | integer | Floor plan height in pixels    |
| `config`           | object  | Custom JSONB config            |

**Response:** `200` -- updated floor object.

---

### `DELETE /api/floors/:id`

Hard delete a floor. Devices on this floor have their `floor_id` set to NULL (CASCADE).

**Auth:** `super_admin`, `site_admin`, `content_manager`

**Response:** `204 No Content`
