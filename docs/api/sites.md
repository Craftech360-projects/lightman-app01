---
title: Sites API
description: CRUD operations for museum/experience center sites.
---

# Sites API

Sites represent physical museum or experience center locations. Each site has a unique `code`, optional address and timezone, and a JSONB `config` column for custom settings.

All endpoints require JWT authentication. Non-super_admin users only see sites in their `site_ids`.

## Endpoints

### `GET /api/sites`

List all sites the user has access to. Super admins see all sites; other roles see only their assigned sites.

**Auth:** `super_admin`, `site_admin`, `content_manager`, `operator`

**Response:** `200` -- array of site objects:

```json
{
  "id": "uuid",
  "name": "Wipro Heritage Museum",
  "code": "wipro-heritage",
  "address": "Doddakannelli, Bangalore",
  "timezone": "Asia/Kolkata",
  "config": {},
  "is_active": true,
  "created_at": "...",
  "updated_at": "..."
}
```

---

### `POST /api/sites`

Create a new site. The `code` field must be unique; a `409 Conflict` is returned if it already exists.

**Auth:** `super_admin` only

**Request body:**

| Field      | Type   | Required | Description                        |
|------------|--------|----------|------------------------------------|
| `name`     | string | yes      | Site display name                   |
| `code`     | string | yes      | Unique code (max 50 chars)          |
| `address`  | string | no       | Physical address                    |
| `timezone` | string | no       | IANA timezone (default `Asia/Kolkata`) |
| `config`   | object | no       | Custom JSONB config                 |

**Response:** `201` -- created site object.

---

### `GET /api/sites/:id`

Get a single site by ID. Super admins can view any site; others must have the site in their `site_ids`.

**Auth:** any authenticated user (access check enforced)

**Response:** `200` -- site object.

---

### `PUT /api/sites/:id`

Update a site. Site admins can update sites they have access to.

**Auth:** `super_admin`, `site_admin`

**Request body (all optional):**

| Field       | Type    | Description               |
|-------------|---------|---------------------------|
| `name`      | string  | Site display name          |
| `code`      | string  | Unique code                |
| `address`   | string  | Physical address           |
| `timezone`  | string  | IANA timezone              |
| `config`    | object  | Custom JSONB config        |
| `is_active` | boolean | Active status              |

**Response:** `200` -- updated site object.

---

### `DELETE /api/sites/:id`

Soft delete a site (sets `is_active = false`). The site record is preserved.

**Auth:** `super_admin` only

**Response:** `200` -- `{ "message": "Site deactivated successfully" }`
