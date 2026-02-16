---
title: Users API
description: User management CRUD (super_admin only, with self-edit exceptions).
---

# Users API

User management for the LIGHTMAN CMS. Most operations are restricted to `super_admin`. Users can update their own name and password via the PUT endpoint.

Passwords are hashed with bcrypt (12 rounds). The `password_hash` field is never included in responses.

## Roles

| Role              | Description                              |
|-------------------|------------------------------------------|
| `super_admin`     | Full system access across all sites       |
| `site_admin`      | Full access within assigned sites         |
| `content_manager` | Content and floor management              |
| `operator`        | Read access plus device control           |

## Endpoints

### `GET /api/users`

List all users.

**Auth:** `super_admin` only

**Response:** `200` -- array of user objects:

```json
{
  "id": "uuid",
  "email": "admin@lightman.local",
  "name": "Admin",
  "role": "super_admin",
  "site_ids": ["uuid", "uuid"],
  "is_active": true,
  "created_at": "...",
  "last_login": "..."
}
```

---

### `POST /api/users`

Create a new user.

**Auth:** `super_admin` only

**Request body:**

| Field      | Type   | Required | Description                                              |
|------------|--------|----------|----------------------------------------------------------|
| `email`    | string | yes      | Valid email address                                       |
| `password` | string | yes      | Min 8 characters                                          |
| `name`     | string | yes      | Display name                                              |
| `role`     | enum   | yes      | `super_admin`, `site_admin`, `content_manager`, `operator` |
| `site_ids` | UUID[] | no       | Assigned sites (not needed for super_admin)                |

**Response:** `201` -- created user object (without `password_hash`).

---

### `GET /api/users/:id`

Get a single user by ID.

**Auth:** `super_admin` only

**Response:** `200` -- user object with `updated_at` and `last_login`.

---

### `PUT /api/users/:id`

Update a user. Super admins can update any field on any user. Non-super_admin users can only update their own `name` and `password`.

**Auth:** `super_admin` (all fields) or own profile (name/password only)

**Request body (all optional):**

| Field       | Type    | Who can set       | Description                     |
|-------------|---------|-------------------|---------------------------------|
| `name`      | string  | any (own profile) | Display name                     |
| `password`  | string  | any (own profile) | New password (min 8 chars)       |
| `email`     | string  | super_admin       | Email address                    |
| `role`      | enum    | super_admin       | User role                        |
| `site_ids`  | UUID[]  | super_admin       | Assigned sites                   |
| `is_active` | boolean | super_admin       | Active status                    |

::: info
Changing a password invalidates all existing JWT tokens for that user by setting `token_valid_after` to the current timestamp.
:::

**Response:** `200` -- updated user object (without `password_hash`).

---

### `DELETE /api/users/:id`

Soft delete a user (sets `is_active = false`). The user record is preserved but cannot log in.

**Auth:** `super_admin` only

**Response:** `200` -- `{ "message": "User deactivated successfully" }`
