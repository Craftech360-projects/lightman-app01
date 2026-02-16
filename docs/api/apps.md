---
title: Apps API
description: App template management -- create and configure display apps.
---

# Apps API

Apps represent configured instances of display templates. Each app is tied to a site, uses one of the built-in template types, and stores its configuration as JSONB. Devices are assigned to apps via their `app_id` foreign key.

All endpoints require JWT authentication with site-scoped access. Changes are recorded in the audit log.

## Template Types

| Template          | Description                              |
|-------------------|------------------------------------------|
| `video-loop`      | Continuous video playback                 |
| `slideshow`       | Image/media slideshow                     |
| `media-explorer`  | Interactive media browser                 |
| `button-audio`    | Button-triggered audio playback           |
| `monophone-audio` | Handset/monophone audio player            |
| `video-sync`      | Multi-screen synchronized video           |
| `proximity`       | Proximity-sensor triggered content        |
| `touch-scroll`    | Touch-based scrollable content            |
| `nav-map`         | Interactive navigation map                |
| `multi-screen`    | Coordinated multi-display layout          |
| `diagnostics`     | System diagnostics dashboard              |

## Endpoints

### `GET /api/apps`

List apps for a site with assigned device count.

**Auth:** any authenticated user (site access enforced)

**Query params:**

| Param     | Type | Required | Description    |
|-----------|------|----------|----------------|
| `site_id` | UUID | yes      | Filter by site |

**Response:** `200` -- array of app objects with `device_count`.

---

### `POST /api/apps`

Create a new app. Logged in audit trail as `app.created`.

**Auth:** `super_admin`, `site_admin`, `content_manager`

**Request body:**

| Field           | Type   | Required | Description                        |
|-----------------|--------|----------|------------------------------------|
| `site_id`       | UUID   | yes      | Parent site                         |
| `name`          | string | yes      | App display name (max 255 chars)    |
| `template_type` | enum   | yes      | One of the template types above     |
| `config`        | object | no       | Template configuration (JSONB)      |

**Response:** `201` -- created app object.

---

### `GET /api/apps/:id`

Get a single app with its assigned device count.

**Auth:** any authenticated user (site access enforced)

**Response:** `200` -- app object with `device_count`.

---

### `PUT /api/apps/:id`

Update an app's name, config, or active status. If `config` is changed, a `config:updated` WebSocket message is broadcast to all devices assigned to this app. Logged as `app.updated`.

**Auth:** `super_admin`, `site_admin`, `content_manager`

**Request body (all optional):**

| Field       | Type    | Description                                           |
|-------------|---------|-------------------------------------------------------|
| `name`      | string  | App display name                                       |
| `config`    | object  | Template configuration (triggers WebSocket broadcast)  |
| `is_active` | boolean | Active status                                          |

**Response:** `200` -- updated app object.

---

### `DELETE /api/apps/:id`

Soft delete an app (sets `is_active = false`). Logged as `app.deleted`.

**Auth:** `super_admin` only

**Response:** `200` -- `{ "message": "App deactivated", "app": { ... } }`
