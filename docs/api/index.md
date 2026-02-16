---
title: API Overview
description: LIGHTMAN CMS REST API reference — authentication, response format, error codes, and conventions.
---

# API Overview

The LIGHTMAN CMS exposes a REST API on port **3001** for managing devices, content, playlists, users, and sites. All endpoints are prefixed with `/api`.

## Base URL

```
http://<server-ip>:3001/api
```

LIGHTMAN runs on a closed LAN with no internet access. Replace `<server-ip>` with the server's local IP address.

## Authentication

The API uses two authentication methods depending on the caller.

### JWT Bearer Token (Admin UI)

Used by admin users. Obtain a token via `POST /api/auth/login`, then include it in every request:

```http
Authorization: Bearer <jwt-token>
```

Tokens expire according to the server's `JWT_EXPIRY` setting (default 24h). Use `POST /api/auth/refresh` to rotate tokens before expiry.

### API Key Bearer Token (Devices)

Used by display devices and agents. Each device receives a unique 64-character hex API key at registration. Include it as a Bearer token:

```http
Authorization: Bearer <device-api-key>
```

Device API keys do not expire but can be rotated by re-registering the device.

## Response Format

All responses follow a consistent JSON envelope:

### Success

```json
{
  "success": true,
  "data": { ... }
}
```

Created resources return HTTP **201** with the same shape. Deletions return **200** with a message in `data`.

### Error

```json
{
  "success": false,
  "error": "Human-readable error message",
  "code": "ERROR_CODE"
}
```

## Error Codes

| HTTP Status | Code                | Description                                |
|-------------|---------------------|--------------------------------------------|
| 400         | `VALIDATION_ERROR`  | Request body or query params failed validation |
| 401         | `UNAUTHORIZED`      | Missing or invalid authentication          |
| 401         | `RATE_LIMITED`      | Too many login attempts (brute force protection) |
| 403         | `FORBIDDEN`         | Authenticated but insufficient permissions |
| 404         | `NOT_FOUND`         | Requested resource does not exist          |
| 409         | `CONFLICT`          | Duplicate resource (e.g., MAC address)     |
| 500         | `INTERNAL_ERROR`    | Unexpected server error                    |

## Rate Limiting

| Endpoint          | Limit              | Window  |
|-------------------|---------------------|---------|
| `POST /auth/login`| 5 requests          | 1 min   |
| All other routes  | 200 requests        | 1 min   |

Rate limit headers are included in responses (`RateLimit-*` standard headers). Exceeding the limit returns a `429` with:

```json
{ "success": false, "error": "Too many login attempts", "code": "RATE_LIMITED" }
```

### Brute Force Protection

After **10 failed login attempts** for a single email address, the account is locked for **15 minutes**.

## Pagination

Endpoints that support pagination accept query parameters:

| Parameter | Type    | Default | Description            |
|-----------|---------|---------|------------------------|
| `limit`   | integer | 50      | Max items per page (max 200) |
| `offset`  | integer | 0       | Number of items to skip |

Example:

```
GET /api/content/abc-123/versions?limit=20&offset=40
```

## Role-Based Access

Admin endpoints enforce role checks. The four roles in order of privilege:

| Role               | Description                              |
|--------------------|------------------------------------------|
| `super_admin`      | Full access to all sites and operations  |
| `site_admin`       | Full access within assigned sites        |
| `content_manager`  | Manage content and playlists             |
| `operator`         | Read access + power commands             |

Non-super-admin users are scoped to their `site_ids` array. Accessing resources outside assigned sites returns `403 FORBIDDEN`.

## Common Query Parameters

Many list endpoints require `site_id` as a required query parameter to scope results:

```
GET /api/devices?site_id=<uuid>
GET /api/content?site_id=<uuid>
GET /api/playlists?site_id=<uuid>
```

## WebSocket Endpoints

Real-time communication uses three WebSocket endpoints documented in the [WebSockets reference](./websockets):

| Path         | Auth Method  | Purpose              |
|--------------|-------------|----------------------|
| `/ws`        | API key     | Display device comms |
| `/ws/admin`  | JWT token   | Admin real-time feed |
| `/ws/agent`  | API key     | System agent comms   |
