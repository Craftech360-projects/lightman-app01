---
title: Database Schema
description: Complete PostgreSQL database schema reference for the LIGHTMAN CMS server.
---

# Database Schema

Complete PostgreSQL schema reference for the LIGHTMAN CMS server. The database uses the `pgcrypto` extension for UUID generation (`gen_random_uuid()`).

**19 tables** defined across **14 migrations**.

[[toc]]

## Entity Relationship Overview

```
sites ──< floors
  │
  ├──< devices ──< device_logs
  │       │──< device_health
  │       │──< exhibition_assignments
  │       │──< device_group_members >── device_groups
  │       └── apps
  │
  ├──< content ──< content_versions
  │       └──< playlist_items >── playlists
  │
  ├──< exhibitions ──< exhibition_assignments
  ├──< schedules
  ├──< alerts
  └──< audit_logs

users (independent, linked by site_ids UUID[])
revoked_tokens (independent)
agent_versions (independent)
```

---

## sites

Physical museum or experience center locations.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `name` | `VARCHAR(255)` | NOT NULL | -- |
| `code` | `VARCHAR(50)` | NOT NULL, UNIQUE | -- |
| `address` | `TEXT` | | -- |
| `timezone` | `VARCHAR(50)` | | `'UTC'` |
| `config` | `JSONB` | | `'{}'` |
| `is_active` | `BOOLEAN` | | `true` |
| `created_at` | `TIMESTAMP` | | `now()` |
| `updated_at` | `TIMESTAMP` | | `now()` |

**Indexes:** Primary key on `id`, unique on `code`.

---

## floors

Floor plans within a site, used for device positioning on a map.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `site_id` | `UUID` | NOT NULL, **FK** `sites.id` ON DELETE CASCADE | -- |
| `name` | `VARCHAR(255)` | NOT NULL | -- |
| `level` | `INTEGER` | | -- |
| `background_image` | `VARCHAR(500)` | | -- |
| `width` | `INTEGER` | | -- |
| `height` | `INTEGER` | | -- |
| `config` | `JSONB` | | `'{}'` |
| `created_at` | `TIMESTAMP` | | `now()` |

---

## devices

Display devices (screens, kiosks, projectors) registered in the system.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `site_id` | `UUID` | NOT NULL, **FK** `sites.id` ON DELETE CASCADE | -- |
| `floor_id` | `UUID` | **FK** `floors.id` ON DELETE SET NULL | -- |
| `app_id` | `UUID` | **FK** `apps.id` ON DELETE SET NULL | -- |
| `mac_address` | `VARCHAR(17)` | NOT NULL, UNIQUE | -- |
| `hostname` | `VARCHAR(255)` | | -- |
| `display_name` | `VARCHAR(255)` | | -- |
| `slug` | `VARCHAR(100)` | UNIQUE, NULLABLE | -- |
| `type` | `VARCHAR(50)` | NOT NULL | -- |
| `capabilities` | `JSONB` | | `'[]'` |
| `ip_address` | `INET` | | -- |
| `status` | `VARCHAR(20)` | | `'offline'` |
| `last_seen` | `TIMESTAMP` | | -- |
| `x_position` | `INTEGER` | | -- |
| `y_position` | `INTEGER` | | -- |
| `config` | `JSONB` | | `'{}'` |
| `pairing_code` | `VARCHAR(6)` | NULLABLE | -- |
| `pairing_code_expires` | `TIMESTAMP` | NULLABLE | -- |
| `agent_connected` | `BOOLEAN` | | `false` |
| `agent_version` | `VARCHAR(50)` | NULLABLE | -- |
| `last_health` | `JSONB` | NULLABLE | -- |
| `created_at` | `TIMESTAMP` | | `now()` |
| `updated_at` | `TIMESTAMP` | | `now()` |

**Indexes:** `site_id`, `status`, `mac_address`, `app_id`, `slug` (unique).

::: details Column notes
- `slug` -- URL-friendly identifier, auto-generated from `display_name` (migration 007).
- `pairing_code` -- 6-digit code for device provisioning, expires after `pairing_code_expires`.
- `agent_connected` -- Set to `true` when the LIGHTMAN agent has an active WebSocket connection.
- `last_health` -- Latest health report JSON from the agent (CPU, memory, disk, temperature).
- `config` -- Hardware-specific settings: `apiKey`, `pjlink_host`, `pjlink_port`, `pjlink_password`, `dali_gateway`, `dali_port`.
:::

---

## device_groups

Logical groupings of devices (zones, functional groups, or custom groups).

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `site_id` | `UUID` | NOT NULL, **FK** `sites.id` ON DELETE CASCADE | -- |
| `name` | `VARCHAR(255)` | NOT NULL | -- |
| `type` | `VARCHAR(50)` | NOT NULL | -- |
| `description` | `TEXT` | | -- |
| `color` | `VARCHAR(7)` | | -- |
| `config` | `JSONB` | | `'{}'` |
| `created_at` | `TIMESTAMP` | | `now()` |

**Type values:** `'zone'`, `'functional'`, `'custom'`

---

## device_group_members

Join table linking devices to groups (many-to-many).

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `group_id` | `UUID` | **PK**, **FK** `device_groups.id` ON DELETE CASCADE | -- |
| `device_id` | `UUID` | **PK**, **FK** `devices.id` ON DELETE CASCADE | -- |

**Primary key:** Composite `(group_id, device_id)`.

---

## users

Admin and operator accounts for the CMS.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `email` | `VARCHAR(255)` | NOT NULL, UNIQUE | -- |
| `password_hash` | `VARCHAR(255)` | NOT NULL | -- |
| `name` | `VARCHAR(255)` | | -- |
| `role` | `VARCHAR(50)` | NOT NULL | -- |
| `site_ids` | `UUID[]` | | -- |
| `is_active` | `BOOLEAN` | | `true` |
| `must_change_password` | `BOOLEAN` | NOT NULL | `false` |
| `token_valid_after` | `TIMESTAMP` | NULLABLE | -- |
| `last_login` | `TIMESTAMP` | | -- |
| `created_at` | `TIMESTAMP` | | `now()` |
| `updated_at` | `TIMESTAMP` | | `now()` |

**Role values:** `'super_admin'`, `'site_admin'`, `'content_manager'`, `'operator'`

::: details Column notes
- `site_ids` -- PostgreSQL UUID array. Limits site access for non-super_admin roles.
- `password_hash` -- bcrypt hash with 12 salt rounds.
- `must_change_password` -- When `true`, the user is redirected to the change-password page after login. Set for the default admin on initial setup.
- `token_valid_after` -- JWTs issued before this timestamp are rejected. Used for forced token invalidation (e.g., password change, security event).
:::

---

## content

Content items (videos, images, PDFs, apps) managed in the CMS.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `site_id` | `UUID` | NOT NULL, **FK** `sites.id` ON DELETE CASCADE | -- |
| `name` | `VARCHAR(255)` | NOT NULL | -- |
| `type` | `VARCHAR(50)` | NOT NULL | -- |
| `description` | `TEXT` | | -- |
| `current_version` | `INTEGER` | | `1` |
| `is_active` | `BOOLEAN` | | `true` |
| `created_by` | `UUID` | **FK** `users.id` | -- |
| `created_at` | `TIMESTAMP` | | `now()` |
| `updated_at` | `TIMESTAMP` | | `now()` |

**Type values:** `'video'`, `'image'`, `'pdf'`, `'app'`

**Indexes:** `site_id`, `created_by`.

---

## content_versions

Versioned files for content items. Each content item can have multiple versions.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `content_id` | `UUID` | NOT NULL, **FK** `content.id` ON DELETE CASCADE | -- |
| `version_number` | `INTEGER` | NOT NULL | -- |
| `file_path` | `VARCHAR(500)` | NOT NULL | -- |
| `file_size` | `BIGINT` | | -- |
| `hash` | `VARCHAR(64)` | | -- |
| `metadata` | `JSONB` | | `'{}'` |
| `created_by` | `UUID` | **FK** `users.id` | -- |
| `created_at` | `TIMESTAMP` | | `now()` |

**Unique constraint:** `(content_id, version_number)`

::: details Column notes
- `hash` -- SHA-256 hash of the file for integrity verification.
- `metadata` -- Stores file-specific metadata (dimensions for images, duration for videos, etc.).
:::

---

## playlists

Ordered collections of content items for sequential playback.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `site_id` | `UUID` | NOT NULL, **FK** `sites.id` ON DELETE CASCADE | -- |
| `name` | `VARCHAR(255)` | NOT NULL | -- |
| `description` | `TEXT` | | -- |
| `loop` | `BOOLEAN` | | `true` |
| `is_active` | `BOOLEAN` | | `true` |
| `created_by` | `UUID` | **FK** `users.id` | -- |
| `created_at` | `TIMESTAMP` | | `now()` |
| `updated_at` | `TIMESTAMP` | | `now()` |

---

## playlist_items

Individual items within a playlist, ordered by position.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `playlist_id` | `UUID` | NOT NULL, **FK** `playlists.id` ON DELETE CASCADE | -- |
| `content_id` | `UUID` | NOT NULL, **FK** `content.id` ON DELETE CASCADE | -- |
| `position` | `INTEGER` | NOT NULL | -- |
| `duration_sec` | `INTEGER` | | -- |
| `transition` | `VARCHAR(50)` | | `'fade'` |
| `config` | `JSONB` | | `'{}'` |

---

## exhibitions

Temporary or permanent exhibitions that map content to devices.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `site_id` | `UUID` | NOT NULL, **FK** `sites.id` ON DELETE CASCADE | -- |
| `name` | `VARCHAR(255)` | NOT NULL | -- |
| `description` | `TEXT` | | -- |
| `start_date` | `DATE` | | -- |
| `end_date` | `DATE` | | -- |
| `is_active` | `BOOLEAN` | | `true` |
| `created_at` | `TIMESTAMP` | | `now()` |

---

## exhibition_assignments

Assigns content or playlists to specific devices within an exhibition.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `exhibition_id` | `UUID` | NOT NULL, **FK** `exhibitions.id` ON DELETE CASCADE | -- |
| `device_id` | `UUID` | NOT NULL, **FK** `devices.id` ON DELETE CASCADE | -- |
| `content_id` | `UUID` | **FK** `content.id` | -- |
| `playlist_id` | `UUID` | **FK** `playlists.id` | -- |
| `config` | `JSONB` | | `'{}'` |

**CHECK constraint:** `content_id IS NOT NULL OR playlist_id IS NOT NULL` -- at least one must be set.

---

## schedules

Scheduled actions (power, content changes, maintenance) triggered by cron expressions.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `site_id` | `UUID` | NOT NULL, **FK** `sites.id` ON DELETE CASCADE | -- |
| `name` | `VARCHAR(255)` | NOT NULL | -- |
| `type` | `VARCHAR(50)` | NOT NULL | -- |
| `target_type` | `VARCHAR(50)` | NOT NULL | -- |
| `target_ids` | `UUID[]` | NOT NULL | -- |
| `action` | `VARCHAR(50)` | NOT NULL | -- |
| `cron_expression` | `VARCHAR(100)` | NOT NULL | -- |
| `payload` | `JSONB` | | `'{}'` |
| `is_enabled` | `BOOLEAN` | | `true` |
| `created_by` | `UUID` | **FK** `users.id` | -- |
| `created_at` | `TIMESTAMP` | | `now()` |

**Type values:** `'power'`, `'content'`, `'maintenance'`

**Target type values:** `'device'`, `'group'`, `'zone'`

---

## alerts

System alerts for device issues, connection problems, and other events.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `site_id` | `UUID` | NOT NULL, **FK** `sites.id` ON DELETE CASCADE | -- |
| `device_id` | `UUID` | **FK** `devices.id` ON DELETE CASCADE | -- |
| `type` | `VARCHAR(50)` | NOT NULL | -- |
| `severity` | `VARCHAR(20)` | NOT NULL | -- |
| `message` | `TEXT` | NOT NULL | -- |
| `is_acknowledged` | `BOOLEAN` | | `false` |
| `acknowledged_by` | `UUID` | **FK** `users.id` | -- |
| `acknowledged_at` | `TIMESTAMP` | | -- |
| `created_at` | `TIMESTAMP` | | `now()` |

**Severity values:** `'low'`, `'medium'`, `'high'`, `'critical'`

**Indexes:** `site_id`, `is_acknowledged`.

---

## audit_logs

Immutable audit trail for all administrative actions.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `user_id` | `UUID` | **FK** `users.id` | -- |
| `site_id` | `UUID` | **FK** `sites.id` | -- |
| `action` | `VARCHAR(100)` | NOT NULL | -- |
| `entity_type` | `VARCHAR(50)` | | -- |
| `entity_id` | `UUID` | | -- |
| `details` | `JSONB` | | `'{}'` |
| `ip_address` | `INET` | | -- |
| `created_at` | `TIMESTAMP` | | `now()` |

**Indexes:** `created_at`.

---

## apps

Application instances configured from display templates, linked to devices.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `site_id` | `UUID` | NOT NULL, **FK** `sites.id` ON DELETE CASCADE | -- |
| `name` | `VARCHAR(255)` | NOT NULL | -- |
| `template_type` | `VARCHAR(50)` | NOT NULL | -- |
| `config` | `JSONB` | NOT NULL | `'{}'` |
| `is_active` | `BOOLEAN` | NOT NULL | `true` |
| `created_by` | `UUID` | **FK** `users.id` | -- |
| `created_at` | `TIMESTAMP` | | `now()` |
| `updated_at` | `TIMESTAMP` | | `now()` |

**Indexes:** `site_id`.

::: details Template types
`slideshow`, `video-loop`, `iframe`, `image-static`, `welcome-board`, `directory-board`, `menu-board`, `countdown`, `weather`, `quote`, `meeting-room`, `mqtt-trigger`

Note: The `slideshow-idle` and `video-loop-idle` variants were merged into their base types in migration 006. Idle configuration is now a nested `idle` key within `config`.
:::

---

## device_logs

Log entries forwarded from display apps and agents running on devices.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `device_id` | `UUID` | NOT NULL, **FK** `devices.id` ON DELETE CASCADE | -- |
| `site_id` | `UUID` | NOT NULL, **FK** `sites.id` ON DELETE CASCADE | -- |
| `level` | `VARCHAR(10)` | NOT NULL | -- |
| `message` | `TEXT` | NOT NULL | -- |
| `context` | `JSONB` | | `'{}'` |
| `source` | `VARCHAR(20)` | | `'display'` |
| `device_timestamp` | `BIGINT` | NOT NULL | -- |
| `created_at` | `TIMESTAMP` | | `now()` |

**Source values:** `'display'`, `'agent'`

**Indexes:** `device_id`, `created_at`, `source`, composite `(device_id, created_at DESC)`.

---

## device_health

Time-series health snapshots aggregated from agent reports (5-minute intervals, 7-day TTL).

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `device_id` | `UUID` | NOT NULL, **FK** `devices.id` ON DELETE CASCADE | -- |
| `cpu_usage` | `FLOAT` | NULLABLE | -- |
| `mem_percent` | `FLOAT` | NULLABLE | -- |
| `disk_percent` | `FLOAT` | NULLABLE | -- |
| `cpu_temp` | `FLOAT` | NULLABLE | -- |
| `uptime` | `FLOAT` | NULLABLE | -- |
| `recorded_at` | `TIMESTAMP` | NOT NULL | `now()` |

**Indexes:** Composite `(device_id, recorded_at)`.

---

## revoked_tokens

Database-backed JWT revocation list with LRU cache and hourly cleanup.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `jti` | `VARCHAR` | **PK** | -- |
| `expires_at` | `TIMESTAMP` | NOT NULL | -- |
| `revoked_at` | `TIMESTAMP` | NOT NULL | `now()` |

**Indexes:** `jti` (primary key + additional index for performance).

::: info Cleanup
An hourly background job deletes rows where `expires_at < now()` to prevent unbounded growth.
:::

---

## agent_versions

OTA update packages uploaded for the LIGHTMAN agent.

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `id` | `UUID` | **PK** | `gen_random_uuid()` |
| `filename` | `TEXT` | NOT NULL | -- |
| `version` | `TEXT` | NOT NULL | -- |
| `platform` | `TEXT` | | `'linux'` |
| `checksum` | `TEXT` | NOT NULL | -- |
| `file_size` | `BIGINT` | NOT NULL | -- |
| `uploaded_by` | `UUID` | **FK** `users.id` ON DELETE SET NULL | -- |
| `created_at` | `TIMESTAMP` | | `now()` |

---

## Migration History

| # | File | Description |
|---|------|-------------|
| 001 | `20260211_001_initial_schema.ts` | Core schema: sites, floors, devices, device_groups, device_group_members, users, content, content_versions, playlists, playlist_items, exhibitions, exhibition_assignments, schedules, alerts, audit_logs |
| 002 | `20260211_002_add_users_updated_at.ts` | Add `updated_at` to users |
| 003 | `20260211_003_device_logs.ts` | Create device_logs table |
| 004 | `20260211_004_add_token_valid_after.ts` | Add `token_valid_after` to users |
| 005 | `20260214_005_add_apps_table.ts` | Create apps table, add `app_id` to devices, migrate template config |
| 006 | `20260215_006_merge_idle_variants.ts` | Merge `slideshow-idle` and `video-loop-idle` into base types |
| 007 | `20260215_007_add_device_slug.ts` | Add `slug`, `pairing_code`, `pairing_code_expires` to devices |
| 008 | `20260216_008_add_agent_columns.ts` | Add `agent_connected`, `agent_version`, `last_health` to devices |
| 009 | `20260216_009_device_health_table.ts` | Create device_health table |
| 010 | `20260216_010_revoked_tokens.ts` | Create revoked_tokens table |
| 011 | `20260216_011_must_change_password.ts` | Add `must_change_password` to users |
| 012 | `20260216_012_device_logs_source.ts` | Add `source` column to device_logs |
| 013 | `20260216_013_agent_versions.ts` | Create agent_versions table |
| 014 | `20260216_014_add_performance_indexes.ts` | Add performance indexes on revoked_tokens, device_logs, content |

---

## PostgreSQL Extensions

| Extension | Purpose |
|-----------|---------|
| `pgcrypto` | Provides `gen_random_uuid()` for UUID primary key generation |

## PostgreSQL-Specific Types

| Type | Used In | Purpose |
|------|---------|---------|
| `UUID[]` | `users.site_ids`, `schedules.target_ids` | Array of UUIDs for multi-value references |
| `INET` | `devices.ip_address`, `audit_logs.ip_address` | IPv4/IPv6 address storage |
| `JSONB` | Multiple tables | Structured configuration and metadata |
