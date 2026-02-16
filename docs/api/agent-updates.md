---
title: Agent Updates
---

# Agent Updates API

Upload, list, and download agent update packages. Update tarballs are stored on disk in `$STORAGE_PATH/agent-updates/` with metadata tracked in the `agent_versions` database table.

## Endpoints

### `POST /api/agent/upload`

Upload a new agent update tarball. The server computes a SHA-256 checksum after upload and stores metadata in the database.

**Auth:** JWT required -- `super_admin` only

**Content-Type:** `multipart/form-data`

**Form fields:**

| Field | Type | Required | Description |
|---|---|---|---|
| `file` | file | Yes | Agent tarball (`.tar.gz` or `.tgz`, max 100 MB) |
| `version` | string | Yes | Semantic version string (e.g., `1.3.0`) |
| `platform` | string | No | Target platform (default: `linux`) |

**Accepted MIME types:** `application/gzip`, `application/x-gzip`, `application/x-tar`, `application/x-compressed-tar`, `application/octet-stream`

**Response (201):**

```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "filename": "1700000000000-agent-1.3.0.tar.gz",
    "version": "1.3.0",
    "platform": "linux",
    "checksum": "sha256-hex-string",
    "file_size": 5242880,
    "uploaded_by": "user-uuid",
    "created_at": "2026-01-15T10:30:00Z",
    "download_url": "/api/agent/download/uuid"
  }
}
```

---

### `GET /api/agent/versions`

List uploaded agent versions, newest first.

**Auth:** JWT required (any authenticated role)

**Query parameters:**

| Param | Type | Required | Description |
|---|---|---|---|
| `platform` | string | No | Filter by platform |
| `limit` | integer | No | Max results (default: 50, max: 100) |

**Response:**

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "filename": "1700000000000-agent-1.3.0.tar.gz",
      "version": "1.3.0",
      "platform": "linux",
      "checksum": "sha256-hex-string",
      "file_size": 5242880,
      "uploaded_by": "user-uuid",
      "created_at": "2026-01-15T10:30:00Z",
      "download_url": "/api/agent/download/uuid"
    }
  ]
}
```

---

### `GET /api/agent/download/:id`

Download an agent update tarball by version ID.

**Auth:** JWT required (any authenticated role)

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `id` | UUID | Agent version ID |

**Response:** Binary file stream with headers:

```
Content-Type: application/gzip
Content-Disposition: attachment; filename="<original-filename>"
Content-Length: <file-size>
```

## Notes

- Filenames are sanitized on upload: non-alphanumeric characters (except `.`, `-`, `_`) are replaced with `_`, and path traversal sequences (`..`) are stripped.
- The SHA-256 checksum is computed server-side after the file is written to disk. Agents use this checksum to verify integrity after download.
- To trigger an OTA update on a device, upload the tarball here, then send the `agent:update` command via the [Agent Commands API](./agent-commands).

## Errors

| Code | Condition |
|---|---|
| 400 | Missing file or version |
| 401 | Missing or invalid JWT |
| 403 | Not super_admin (upload only) |
| 404 | Version ID not found or file missing on disk |
