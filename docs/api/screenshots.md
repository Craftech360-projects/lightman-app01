---
title: Screenshots
---

# Screenshots API

Upload and retrieve device screenshots. Agents capture screenshots on command and upload them to the server. Admin users can list available screenshots for any device they have access to.

## Endpoints

### `POST /api/devices/:id/screenshot`

Upload a screenshot from a device agent. The server stores up to 10 screenshots per device, automatically deleting the oldest when the limit is exceeded.

**Auth:** API key via `x-api-key` header (device auth, not JWT)

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `id` | UUID | Device ID (must match the API key's device) |

**Content-Type:** `multipart/form-data`

**Form fields:**

| Field | Type | Required | Description |
|---|---|---|---|
| `screenshot` | file | Yes | JPEG or PNG image (max 10 MB) |

**Response:**

```json
{
  "success": true,
  "data": {
    "filename": "1700000000000.jpg",
    "size": 245760,
    "timestamp": 1700000000000
  }
}
```

**Storage path:** `$STORAGE_PATH/screenshots/<deviceId>/<timestamp>.jpg`

---

### `GET /api/devices/:id/screenshots`

List available screenshots for a device, newest first.

**Auth:** JWT required (any authenticated role)

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `id` | UUID | Device ID |

**Response:**

```json
{
  "success": true,
  "data": [
    {
      "filename": "1700000000000.jpg",
      "size": 245760,
      "timestamp": 1700000000000,
      "url": "/storage/screenshots/<deviceId>/1700000000000.jpg"
    }
  ]
}
```

## Notes

- The device ID in the URL is validated as a UUID to prevent path traversal.
- The upload endpoint uses API key auth (not JWT) because it is called by the device agent, not by an admin user.
- The `url` field in the list response points to the [Storage API](./storage), which serves files without authentication.
- The server retains a maximum of 10 screenshots per device. Oldest files are pruned after each upload.

## Errors

| Code | Condition |
|---|---|
| 400 | Invalid device ID format, missing file, or invalid file type |
| 401 | Missing `x-api-key` header or invalid API key |
| 403 | API key does not match the device ID in the URL |
| 500 | File system error |
