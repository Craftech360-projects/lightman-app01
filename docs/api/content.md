---
title: Content API
description: Content management endpoints — upload, update, versioning, and rollback.
---

# Content API

Manage media content (videos, images, PDFs, apps) with automatic versioning. Routes are split across `/api/content` for CRUD and `/api/content/:id/versions` for version management.

## Endpoints

| Method | Path                                    | Auth        | Description                  |
|--------|-----------------------------------------|-------------|------------------------------|
| GET    | `/api/content`                          | JWT         | List content by site         |
| POST   | `/api/content`                          | JWT (edit)  | Upload new content           |
| GET    | `/api/content/:id`                      | JWT         | Get content details          |
| PUT    | `/api/content/:id`                      | JWT (edit)  | Update metadata              |
| POST   | `/api/content/:id`                      | JWT (edit)  | Upload new version           |
| DELETE | `/api/content/:id`                      | JWT (admin) | Soft delete (deactivate)     |
| GET    | `/api/content/:id/versions`             | JWT         | List versions                |
| GET    | `/api/content/:id/versions/:versionId`  | JWT         | Get version details          |
| POST   | `/api/content/:id/rollback`             | JWT (edit)  | Rollback to a version        |

*"edit" = `super_admin`, `site_admin`, `content_manager`*
*"admin" = `super_admin`, `site_admin`*

---

### `GET /api/content`

List content items with optional filters. Only active content (`is_active: true`) is returned. Results include the current version's file info.

**Auth:** JWT Bearer (any role)

**Query parameters:**

| Parameter | Type   | Required | Description                               |
|-----------|--------|----------|-------------------------------------------|
| `site_id` | UUID   | Yes      | Filter by site                            |
| `type`    | string | No       | `video`, `image`, `pdf`, `app`            |
| `search`  | string | No       | Case-insensitive name search (ILIKE)      |

**Response (200):**

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "site_id": "uuid",
      "name": "Welcome Video",
      "type": "video",
      "description": "Main lobby welcome loop",
      "current_version": 3,
      "is_active": true,
      "created_by": "uuid",
      "created_at": "2024-01-15T10:00:00Z",
      "updated_at": "2024-03-20T14:30:00Z",
      "file_path": "/storage/site-id/video/content-id/v3/welcome.mp4",
      "file_size": 52428800,
      "hash": "sha256-abc123...",
      "metadata": { "originalName": "welcome.mp4", "mimeType": "video/mp4" },
      "url": "/storage/site-id/video/content-id/v3/welcome.mp4"
    }
  ]
}
```

---

### `POST /api/content`

Upload new content as multipart form data. The content type is auto-detected from the file's MIME type. Creates both the content record and its first version.

**Auth:** JWT Bearer (`super_admin`, `site_admin`, `content_manager`)

**Request:** `multipart/form-data`

| Field         | Type   | Required | Description              |
|---------------|--------|----------|--------------------------|
| `file`        | File   | Yes      | The media file           |
| `site_id`     | UUID   | Yes      | Target site              |
| `name`        | string | Yes      | Content name             |
| `description` | string | No       | Optional description     |

**Example with curl:**

```bash
curl -X POST http://server:3001/api/content \
  -H "Authorization: Bearer <jwt>" \
  -F "file=@welcome.mp4" \
  -F "site_id=uuid" \
  -F "name=Welcome Video" \
  -F "description=Main lobby welcome loop"
```

**Response (201):**

```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "site_id": "uuid",
    "name": "Welcome Video",
    "type": "video",
    "description": "Main lobby welcome loop",
    "current_version": 1,
    "is_active": true,
    "file_path": "site-id/video/content-id/v1/welcome.mp4",
    "file_size": 52428800,
    "hash": "sha256-abc123...",
    "metadata": { "originalName": "welcome.mp4", "mimeType": "video/mp4" },
    "url": "/storage/site-id/video/content-id/v1/welcome.mp4"
  }
}
```

---

### `GET /api/content/:id`

Get a single content item with its current version's file details.

**Auth:** JWT Bearer (any role, site-scoped)

**Response (200):** Same shape as a single item from the list endpoint, including `url`, `file_size`, `hash`, and `metadata`.

---

### `PUT /api/content/:id`

Update content metadata only. Does not affect files or versions.

**Auth:** JWT Bearer (`super_admin`, `site_admin`, `content_manager`)

**Request body:**

```json
{
  "name": "Updated Video Name",
  "description": "New description",
  "is_active": true
}
```

| Field         | Type    | Required | Validation       |
|---------------|---------|----------|------------------|
| `name`        | string  | No       | Min 1 character  |
| `description` | string  | No       | Free text        |
| `is_active`   | boolean | No       | Activate/deactivate |

**Response (200):** Updated content record.

---

### `POST /api/content/:id`

Upload a new version of existing content. The uploaded file's MIME type must match the content's existing type (e.g., cannot upload an image to a video content item).

**Auth:** JWT Bearer (`super_admin`, `site_admin`, `content_manager`)

**Request:** `multipart/form-data`

| Field  | Type | Required | Description                        |
|--------|------|----------|------------------------------------|
| `file` | File | Yes      | Must match existing content type   |

The `current_version` is incremented automatically.

**Response (200):** Updated content record with new version info.

**Errors:** `400 VALIDATION_ERROR` if file type does not match.

---

### `DELETE /api/content/:id`

Soft delete content by setting `is_active: false`. The content and its files remain on disk.

**Auth:** JWT Bearer (`super_admin`, `site_admin`)

**Response (200):**

```json
{ "success": true, "data": { "message": "Content deactivated successfully" } }
```

---

## Version Endpoints

### `GET /api/content/:id/versions`

List all versions of a content item, newest first.

**Auth:** JWT Bearer (any role, site-scoped)

**Query parameters:**

| Parameter | Type    | Default | Description            |
|-----------|---------|---------|------------------------|
| `limit`   | integer | 50      | Max results (max 200)  |
| `offset`  | integer | 0       | Pagination offset      |

**Response (200):**

```json
{
  "success": true,
  "data": [
    {
      "id": "version-uuid",
      "contentId": "content-uuid",
      "version": 3,
      "url": "/storage/site-id/video/content-id/v3/welcome.mp4",
      "fileSize": 52428800,
      "hash": "sha256-abc123...",
      "metadata": { "originalName": "welcome.mp4", "mimeType": "video/mp4" },
      "isCurrent": true,
      "createdAt": "2024-03-20T14:30:00Z",
      "createdBy": "user-uuid"
    }
  ]
}
```

### `GET /api/content/:id/versions/:versionId`

Get details of a specific version.

**Auth:** JWT Bearer (any role, site-scoped)

**Response (200):** Same shape as a single version from the list endpoint.

---

### `POST /api/content/:id/rollback`

Rollback content to a previous version. Sets `current_version` to the target version number. Notifies affected devices via WebSocket `content:updated` and admins via `content:updated`.

**Auth:** JWT Bearer (`super_admin`, `site_admin`, `content_manager`)

**Request body (one of):**

```json
{ "version": 2 }
```

```json
{ "versionId": "version-uuid" }
```

| Field       | Type    | Required | Description                     |
|-------------|---------|----------|---------------------------------|
| `version`   | integer | One of   | Target version number           |
| `versionId` | UUID    | One of   | Target version ID               |

At least one of `version` or `versionId` must be provided.

**Response (200):**

```json
{
  "success": true,
  "data": {
    "content": {
      "id": "uuid",
      "name": "Welcome Video",
      "type": "video",
      "previousVersion": 3,
      "currentVersion": 2
    },
    "rollbackVersion": {
      "id": "version-uuid",
      "contentId": "content-uuid",
      "version": 2,
      "url": "/storage/site-id/video/content-id/v2/welcome.mp4",
      "fileSize": 48000000,
      "hash": "sha256-def456...",
      "metadata": { ... },
      "createdAt": "2024-02-10T09:00:00Z",
      "createdBy": "user-uuid"
    }
  }
}
```

**Errors:** `400 VALIDATION_ERROR` if already on the target version.
