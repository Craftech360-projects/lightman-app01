---
title: Database
description: PostgreSQL schema, migrations, seed data, and key tables for the LIGHTMAN CMS
---

# Database

The LIGHTMAN CMS uses **PostgreSQL 14+** with the `pgcrypto` extension for UUID generation. All database interactions go through **Knex.js 3.1** as the query builder.

## Connection

Configure via the `DATABASE_URL` environment variable:

```
DATABASE_URL=postgresql://lightman:password@localhost:5432/lightman
```

The Knex connection pool is set to a minimum of 2 and maximum of 10 connections (see `server/src/lib/knexfile.ts`).

## Running Migrations

```bash
cd server

# Run all pending migrations
npm run migrate

# Rollback the last batch
npm run migrate:rollback

# Create a new migration
npm run migrate:make -- <name>
```

## Migrations

The server has **14 migrations** in `server/migrations/`:

| # | Migration | Description |
|---|-----------|-------------|
| 001 | `initial_schema` | Creates 15 core tables: `sites`, `floors`, `devices`, `device_groups`, `device_group_members`, `users`, `content`, `content_versions`, `playlists`, `playlist_items`, `exhibitions`, `exhibition_assignments`, `schedules`, `alerts`, `audit_logs`. Enables `pgcrypto` extension. |
| 002 | `add_users_updated_at` | Adds `updated_at` timestamp column to `users` table |
| 003 | `device_logs` | Creates `device_logs` table for device-side log collection. Indexes on `device_id` and `created_at`. |
| 004 | `add_token_valid_after` | Adds `token_valid_after` timestamp to `users` for JWT rotation security |
| 005 | `add_apps_table` | Creates `apps` table for display app configurations. Adds `app_id` FK to `devices`. Migrates existing device template configs into app records. |
| 006 | `merge_idle_variants` | Merges `slideshow-idle` and `video-loop-idle` template types into their base types |
| 007 | `add_device_slug` | Adds `slug` (unique, URL-friendly), `pairing_code`, and `pairing_code_expires` columns to `devices`. Backfills slugs from `display_name`. |
| 008 | `add_agent_columns` | Adds `agent_connected` (boolean), `agent_version` (string), and `last_health` (JSONB) columns to `devices` |
| 009 | `device_health_table` | Creates `device_health` table for time-series health snapshots (CPU, memory, disk, temperature, uptime). Composite index on `(device_id, recorded_at)`. |
| 010 | `revoked_tokens` | Creates `revoked_tokens` table (`jti` PK, `expires_at`, `revoked_at`) for DB-backed JWT revocation |
| 011 | `must_change_password` | Adds `must_change_password` boolean to `users`. Sets `true` for the default admin user. |
| 012 | `device_logs_source` | Adds `source` column to `device_logs` (defaults to `'display'`, also used for `'agent'`). Index on `source`. |
| 013 | `agent_versions` | Creates `agent_versions` table for OTA update packages (filename, version, platform, checksum, file_size, uploaded_by) |
| 014 | `add_performance_indexes` | Adds composite indexes for query performance: `revoked_tokens(jti)`, `device_logs(device_id, created_at DESC)`, `content(created_by)` |

## Seed Data

Run seeds with:

```bash
cd server
npm run seed
```

### 001_default_data

Creates the initial data required for the system to function:

- **Site**: "Wipro Museum" (code: `wipro-museum`, timezone: `Asia/Kolkata`)
- **Floor**: "Ground Floor" (level 0, 1920x1080)
- **User**: `admin@lightman.local` / `admin123` (role: `super_admin`, `must_change_password: true`)

::: warning
The seed is idempotent -- it skips execution if any site already exists in the database.
:::

### 002_demo_apps

Creates sample display app configurations for demonstration purposes.

## Key Tables

### Core Entity Tables

| Table | PK | Description |
|-------|----|-------------|
| `sites` | UUID | Museum sites/locations. Has JSONB `config`, `timezone`, `is_active`. |
| `floors` | UUID | Floor plans within a site. FK to `sites`. |
| `devices` | UUID | Display screens, projectors, Samsung displays. FK to `sites`, `floors`, `apps`. JSONB `config` stores API key and hardware settings. |
| `device_groups` | UUID | Logical groupings (zone, functional, custom). FK to `sites`. |
| `device_group_members` | composite | Join table: `(group_id, device_id)`. |
| `users` | UUID | Admin users with bcrypt password hashes. `role` enum, `UUID[]` site_ids. |
| `apps` | UUID | Display app configurations. `template_type` + JSONB `config`. FK to `sites`. |

### Content Tables

| Table | PK | Description |
|-------|----|-------------|
| `content` | UUID | Content metadata (name, type: video/image/pdf/app). FK to `sites`. |
| `content_versions` | UUID | Versioned files. `file_path`, `file_size`, SHA-256 `hash`, JSONB `metadata`. Unique on `(content_id, version_number)`. |
| `playlists` | UUID | Ordered content playlists with loop setting. FK to `sites`. |
| `playlist_items` | UUID | Items in a playlist: `position`, `duration_sec`, `transition`. |
| `exhibitions` | UUID | Time-bounded exhibitions with start/end dates. FK to `sites`. |
| `exhibition_assignments` | UUID | Maps exhibitions to devices with content/playlist. CHECK constraint requires `content_id` or `playlist_id`. |

### Operations Tables

| Table | PK | Description |
|-------|----|-------------|
| `schedules` | UUID | Cron-based scheduled actions. `cron_expression`, `action`, `UUID[]` target_ids. |
| `alerts` | UUID | System alerts with severity levels (`low`, `medium`, `high`, `critical`). `is_acknowledged` flag. |
| `audit_logs` | UUID | Activity audit trail. `action`, `entity_type`, `entity_id`, JSONB `details`, `INET` ip_address. |
| `device_logs` | UUID | Logs from display apps and agents. `level`, `message`, `source` (display/agent). |
| `device_health` | UUID | Time-series health snapshots: `cpu_usage`, `mem_percent`, `disk_percent`, `cpu_temp`, `uptime`. |

### Auth Tables

| Table | PK | Description |
|-------|----|-------------|
| `revoked_tokens` | `jti` (string) | Revoked JWT token IDs with expiration. Hourly cleanup of expired rows. |
| `agent_versions` | UUID | OTA update packages. `filename`, `version`, `platform`, SHA-256 `checksum`, `file_size`. |

## Design Patterns

### UUID Primary Keys

All tables use UUID primary keys generated by PostgreSQL's `gen_random_uuid()` function (from the `pgcrypto` extension). This avoids sequential ID enumeration and supports distributed ID generation.

### JSONB Columns

Several tables use JSONB columns for flexible, schema-less data:

- **`devices.config`** -- API key, PJLink settings, DALI settings, SSSP settings, assigned content/playlist
- **`devices.last_health`** -- Latest agent health report (CPU, memory, disk, temperature)
- **`content_versions.metadata`** -- File-specific metadata (dimensions, duration, etc.)
- **`sites.config`** -- Site-specific configuration overrides
- **`apps.config`** -- Template-specific configuration (slideshow intervals, video URLs, etc.)

JSONB merge is done with the PostgreSQL `||` operator:

```sql
UPDATE devices SET config = config || '{"key": "value"}'::jsonb
```

### UUID Arrays

PostgreSQL's native `UUID[]` type is used for:

- **`users.site_ids`** -- sites a user has access to
- **`schedules.target_ids`** -- target devices or groups for a schedule

Knex syntax for UUID arrays:

```typescript
db.raw('?::uuid[]', ['{' + ids.join(',') + '}'])
```

### Indexes

Performance-critical indexes include:

- `devices(site_id)`, `devices(status)`, `devices(mac_address)`, `devices(app_id)`
- `content(site_id)`, `content(created_by)`
- `alerts(site_id)`, `alerts(is_acknowledged)`
- `audit_logs(created_at)`
- `device_logs(device_id, created_at DESC)` -- composite for paginated queries
- `device_health(device_id, recorded_at)` -- composite for time-series queries
