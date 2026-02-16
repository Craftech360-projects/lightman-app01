---
title: Storage
---

# Storage API

Serve stored content files to display devices. This endpoint is intentionally **unauthenticated** because display devices fetch media files without JWT tokens on the closed LAN.

## Endpoints

### `GET /storage/:siteId/:contentType/:contentId/v:version/:filename`

Serve a stored file with HTTP Range request and ETag caching support.

**Auth:** None (public on LAN)

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `siteId` | string | Site UUID |
| `contentType` | string | Content category (e.g., `image`, `video`, `document`) |
| `contentId` | string | Content UUID |
| `version` | string | Content version number |
| `filename` | string | Original filename |

**Example URL:**

```
/storage/abc123-site-uuid/video/def456-content-uuid/v3/intro.mp4
```

**Response headers:**

```
Content-Type: video/mp4
Content-Length: 52428800
Accept-Ranges: bytes
Cache-Control: public, max-age=86400
ETag: "1700000000000-52428800"
```

**Supported content types:**

| Extension | MIME Type |
|---|---|
| `.mp4` | `video/mp4` |
| `.webm` | `video/webm` |
| `.jpg` / `.jpeg` | `image/jpeg` |
| `.png` | `image/png` |
| `.webp` | `image/webp` |
| `.pdf` | `application/pdf` |
| `.zip` | `application/zip` |
| Other | `application/octet-stream` |

## Features

### ETag Caching

The server generates an ETag from the file's modification time and size. If the client sends an `If-None-Match` header matching the current ETag, the server responds with `304 Not Modified`.

### Range Requests

Supports HTTP Range requests for streaming video and resuming interrupted downloads.

```
Range: bytes=0-1048575
```

Returns `206 Partial Content` with the requested byte range:

```
Content-Range: bytes 0-1048575/52428800
Content-Length: 1048576
```

### Path Traversal Protection

The resolved file path is checked against the storage root directory. Any path that escapes the storage root is rejected with `400 Invalid path`.

## Storage Directory Structure

```
$STORAGE_PATH/
  <siteId>/
    <contentType>/
      <contentId>/
        v<version>/
          <filename>
  screenshots/
    <deviceId>/
      <timestamp>.jpg
  agent-updates/
    <timestamp>-<filename>.tar.gz
```

## Errors

| Code | Condition |
|---|---|
| 400 | Path traversal attempt |
| 404 | File not found |
| 416 | Range not satisfiable |
