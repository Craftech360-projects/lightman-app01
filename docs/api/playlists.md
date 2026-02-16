---
title: Playlists API
description: Playlist management endpoints — CRUD, item management, and reordering.
---

# Playlists API

Manage content playlists for sequential media playback on display devices. All routes are under `/api/playlists`.

## Endpoints

| Method | Path                                     | Auth        | Description              |
|--------|------------------------------------------|-------------|--------------------------|
| GET    | `/api/playlists`                         | JWT         | List playlists by site   |
| POST   | `/api/playlists`                         | JWT (edit)  | Create a playlist        |
| GET    | `/api/playlists/:id`                     | JWT or key  | Get playlist with items  |
| PUT    | `/api/playlists/:id`                     | JWT (edit)  | Update playlist metadata |
| DELETE | `/api/playlists/:id`                     | JWT (admin) | Soft delete playlist     |
| POST   | `/api/playlists/:id/items`               | JWT (edit)  | Add item to playlist     |
| PUT    | `/api/playlists/:id/items/reorder`       | JWT (edit)  | Batch reorder items      |
| PUT    | `/api/playlists/:id/items/:itemId`       | JWT (edit)  | Update a playlist item   |
| DELETE | `/api/playlists/:id/items/:itemId`       | JWT (edit)  | Remove item from playlist|

*"edit" = `super_admin`, `site_admin`, `content_manager`*
*"admin" = `super_admin`, `site_admin`*
*"key" = device API key*

---

### `GET /api/playlists`

List playlists for a site, including a computed `item_count` for each.

**Auth:** JWT Bearer (any role)

**Query parameters:**

| Parameter | Type | Required | Description    |
|-----------|------|----------|----------------|
| `site_id` | UUID | Yes      | Filter by site |

**Response (200):**

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "site_id": "uuid",
      "name": "Lobby Rotation",
      "description": "Main lobby content loop",
      "loop": true,
      "is_active": true,
      "created_by": "uuid",
      "created_at": "2024-01-15T10:00:00Z",
      "updated_at": "2024-03-20T14:30:00Z",
      "item_count": 5
    }
  ]
}
```

Results are sorted by `updated_at` descending.

---

### `POST /api/playlists`

Create a new playlist.

**Auth:** JWT Bearer (`super_admin`, `site_admin`, `content_manager`)

**Request body:**

```json
{
  "site_id": "uuid",
  "name": "Lobby Rotation",
  "description": "Main lobby content loop",
  "loop": true
}
```

| Field         | Type    | Required | Default | Description               |
|---------------|---------|----------|---------|---------------------------|
| `site_id`     | UUID    | Yes      | --      | Target site               |
| `name`        | string  | Yes      | --      | Playlist name (min 1 char)|
| `description` | string  | No       | null    | Optional description      |
| `loop`        | boolean | No       | true    | Loop playback when done   |

**Response (201):** Full playlist record.

---

### `GET /api/playlists/:id`

Get a playlist with all its items, including content details and storage URLs.

**Auth:** JWT Bearer (any role) **or** API key Bearer (device, same site)

**Response (200):**

```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "site_id": "uuid",
    "name": "Lobby Rotation",
    "description": "Main lobby content loop",
    "loop": true,
    "is_active": true,
    "created_by": "uuid",
    "created_at": "2024-01-15T10:00:00Z",
    "updated_at": "2024-03-20T14:30:00Z",
    "items": [
      {
        "id": "item-uuid",
        "contentId": "content-uuid",
        "content": {
          "name": "Welcome Video",
          "type": "video"
        },
        "position": 0,
        "duration": 30,
        "transition": "fade",
        "url": "/storage/site-id/video/content-id/v3/welcome.mp4",
        "config": null
      },
      {
        "id": "item-uuid-2",
        "contentId": "content-uuid-2",
        "content": {
          "name": "Gallery Image",
          "type": "image"
        },
        "position": 1,
        "duration": 10,
        "transition": "slide-left",
        "url": "/storage/site-id/image/content-id/v1/gallery.jpg",
        "config": { "fit": "cover" }
      }
    ]
  }
}
```

Items are sorted by `position` ascending. Each item's `url` is built from the content's current version file path.

---

### `PUT /api/playlists/:id`

Update playlist metadata.

**Auth:** JWT Bearer (`super_admin`, `site_admin`, `content_manager`)

**Request body:**

```json
{
  "name": "Updated Playlist Name",
  "description": "New description",
  "loop": false,
  "is_active": true
}
```

| Field         | Type    | Required | Description               |
|---------------|---------|----------|---------------------------|
| `name`        | string  | No       | Min 1 character           |
| `description` | string  | No       | Free text                 |
| `loop`        | boolean | No       | Toggle loop playback      |
| `is_active`   | boolean | No       | Activate/deactivate       |

**Response (200):** Updated playlist record.

---

### `DELETE /api/playlists/:id`

Soft delete a playlist by setting `is_active: false`.

**Auth:** JWT Bearer (`super_admin`, `site_admin`)

**Response (200):**

```json
{ "success": true, "data": { "message": "Playlist deactivated successfully" } }
```

---

## Item Management

### `POST /api/playlists/:id/items`

Add a content item to a playlist. The content must belong to the same site as the playlist.

**Auth:** JWT Bearer (`super_admin`, `site_admin`, `content_manager`)

**Request body:**

```json
{
  "content_id": "content-uuid",
  "position": 2,
  "duration_sec": 15,
  "transition": "slide-left",
  "config": { "fit": "contain" }
}
```

| Field          | Type    | Required | Default  | Description                       |
|----------------|---------|----------|----------|-----------------------------------|
| `content_id`   | UUID    | Yes      | --       | Content to add                    |
| `position`     | integer | No       | Auto     | Position in playlist (0-based)    |
| `duration_sec` | integer | No       | null     | Display duration in seconds       |
| `transition`   | string  | No       | `fade`   | Transition effect                 |
| `config`       | object  | No       | null     | Item-specific configuration       |

**Transition values:** `fade`, `slide-left`, `slide-right`, `dissolve`, `none`

If `position` is omitted, the item is appended at the end (max position + 1).

Triggers a `playlist:updated` WebSocket event to connected admins.

**Response (201):**

```json
{
  "success": true,
  "data": {
    "id": "item-uuid",
    "contentId": "content-uuid",
    "content": { "name": "Welcome Video", "type": "video" },
    "position": 2,
    "duration": 15,
    "transition": "slide-left",
    "url": "/storage/site-id/video/content-id/v3/welcome.mp4",
    "config": { "fit": "contain" }
  }
}
```

---

### `PUT /api/playlists/:id/items/reorder`

Batch reorder all items in a playlist. Uses a database transaction to update positions atomically.

**Auth:** JWT Bearer (`super_admin`, `site_admin`, `content_manager`)

**Request body:**

```json
{
  "items": [
    { "id": "item-uuid-1", "position": 0 },
    { "id": "item-uuid-2", "position": 1 },
    { "id": "item-uuid-3", "position": 2 }
  ]
}
```

| Field   | Type  | Required | Description                         |
|---------|-------|----------|-------------------------------------|
| `items` | array | Yes      | Min 1 item, each with `id` and `position` |

Each item object:

| Field      | Type    | Required | Description           |
|------------|---------|----------|-----------------------|
| `id`       | UUID    | Yes      | Playlist item ID      |
| `position` | integer | Yes      | New position (0-based)|

Triggers a `playlist:updated` WebSocket event.

**Response (200):**

```json
{ "success": true, "data": { "message": "Items reordered successfully" } }
```

---

### `PUT /api/playlists/:id/items/:itemId`

Update properties of a single playlist item.

**Auth:** JWT Bearer (`super_admin`, `site_admin`, `content_manager`)

**Request body:**

```json
{
  "position": 0,
  "duration_sec": 20,
  "transition": "dissolve",
  "config": { "fit": "cover" }
}
```

| Field          | Type    | Required | Description                  |
|----------------|---------|----------|------------------------------|
| `position`     | integer | No       | New position                 |
| `duration_sec` | integer | No       | Display duration (positive)  |
| `transition`   | string  | No       | Transition effect            |
| `config`       | object  | No       | Item-specific configuration  |

Triggers a `playlist:updated` WebSocket event.

**Response (200):** Updated playlist item record.

---

### `DELETE /api/playlists/:id/items/:itemId`

Remove an item from a playlist. This is a hard delete (the item row is removed).

**Auth:** JWT Bearer (`super_admin`, `site_admin`, `content_manager`)

Triggers a `playlist:updated` WebSocket event.

**Response (200):**

```json
{ "success": true, "data": { "message": "Item removed from playlist" } }
```
