---
title: Auth API
description: Authentication endpoints — login, token refresh, current user, and password change.
---

# Auth API

Authentication endpoints for admin users. All routes are under `/api/auth`.

## Endpoints

| Method | Path                      | Auth Required | Description           |
|--------|---------------------------|---------------|-----------------------|
| POST   | `/api/auth/login`         | No            | Authenticate user     |
| POST   | `/api/auth/refresh`       | Yes (JWT)     | Rotate JWT token      |
| GET    | `/api/auth/me`            | Yes (JWT)     | Get current user info |
| POST   | `/api/auth/change-password`| Yes (JWT)    | Change password       |

---

### `POST /api/auth/login`

Authenticate a user with email and password. Returns a JWT token.

**Auth:** None

**Rate limit:** 5 requests per minute per IP. Account locks after 10 failed attempts for 15 minutes.

**Request body:**

```json
{
  "email": "admin@lightman.local",
  "password": "admin123"
}
```

| Field      | Type   | Required | Validation        |
|------------|--------|----------|-------------------|
| `email`    | string | Yes      | Valid email format |
| `password` | string | Yes      | Min 1 character   |

**Response (200):**

```json
{
  "success": true,
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIs...",
    "user": {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "email": "admin@lightman.local",
      "name": "Admin User",
      "role": "super_admin"
    },
    "must_change_password": false
  }
}
```

When `must_change_password` is `true`, the client should redirect to the change-password flow before allowing other actions.

**Error responses:**

| Status | Code           | Cause                        |
|--------|----------------|------------------------------|
| 401    | `UNAUTHORIZED` | Invalid email or password    |
| 401    | `UNAUTHORIZED` | Account is inactive          |
| 401    | `UNAUTHORIZED` | Account locked (brute force) |
| 429    | `RATE_LIMITED`  | Too many login attempts      |

---

### `POST /api/auth/refresh`

Rotate the JWT token. The old token's `jti` is revoked and a new token with a fresh `jti` is issued.

**Auth:** JWT Bearer (any role)

**Request body:** None

**Response (200):**

```json
{
  "success": true,
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIs..."
  }
}
```

The old token becomes invalid immediately after refresh. Use the new token for all subsequent requests.

---

### `GET /api/auth/me`

Return the current user's information extracted from the JWT payload.

**Auth:** JWT Bearer (any role)

**Response (200):**

```json
{
  "success": true,
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "admin@lightman.local",
    "name": "Admin User",
    "role": "super_admin",
    "site_ids": null,
    "iat": 1700000000,
    "exp": 1700086400,
    "jti": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
  }
}
```

For `super_admin` users, `site_ids` is `null` (access to all sites). For other roles it is an array of UUID strings.

---

### `POST /api/auth/change-password`

Change the current user's password. Required when `must_change_password` is `true` after login. On success, all previous tokens are invalidated via `token_valid_after` and a fresh token is returned.

**Auth:** JWT Bearer (any role)

**Request body:**

```json
{
  "current_password": "admin123",
  "new_password": "N3wS3cur3Pa$$"
}
```

| Field              | Type   | Required | Validation           |
|--------------------|--------|----------|----------------------|
| `current_password` | string | Yes      | Min 1 character      |
| `new_password`     | string | Yes      | Min 8 characters     |

**Response (200):**

```json
{
  "success": true,
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIs...",
    "user": {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "email": "admin@lightman.local",
      "name": "Admin User",
      "role": "super_admin"
    }
  }
}
```

**Error responses:**

| Status | Code           | Cause                       |
|--------|----------------|-----------------------------|
| 401    | `UNAUTHORIZED` | Current password is incorrect |

## JWT Payload Structure

Tokens are signed with HS256 and contain:

```json
{
  "id": "uuid",
  "email": "user@example.com",
  "name": "User Name",
  "role": "super_admin",
  "site_ids": ["uuid1", "uuid2"],
  "jti": "unique-token-id",
  "iat": 1700000000,
  "exp": 1700086400
}
```

The `jti` (JWT ID) enables token revocation. After a refresh or password change, the old `jti` is added to a revocation list backed by the `revoked_tokens` database table with an LRU cache for fast lookups. An hourly cleanup job removes expired entries.
