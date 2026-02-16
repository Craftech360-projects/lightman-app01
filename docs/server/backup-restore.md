---
title: Backup & Restore
description: Database backup and restore procedures for the LIGHTMAN CMS
---

# Backup & Restore

LIGHTMAN provides shell scripts for PostgreSQL database backup and restore. These scripts live in `server/scripts/`.

## What Gets Backed Up

The backup script creates a compressed PostgreSQL dump that includes:

- All database tables (sites, devices, users, content metadata, playlists, schedules, alerts, audit logs, etc.)
- All data rows
- Schema definitions, indexes, and constraints

::: warning
The backup does **not** include uploaded media files in the `storage/` directory. Back up that directory separately if needed (e.g., with `rsync` or `tar`).
:::

## Backup Script

**Location:** `server/scripts/backup.sh`

```bash
#!/bin/bash
# LIGHTMAN CMS - Database Backup Script
# Usage: ./scripts/backup.sh
# Cron: 0 3 * * * /path/to/server/scripts/backup.sh

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
DB_URL="${DATABASE_URL:-postgresql://lightman:lightman@localhost:5432/lightman}"
RETENTION_DAYS=30

# Create backup directory
mkdir -p "$BACKUP_DIR"

# Generate filename with timestamp
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="$BACKUP_DIR/lightman_${TIMESTAMP}.sql.gz"

echo "[Backup] Starting database backup..."
echo "[Backup] Target: $BACKUP_FILE"

# Run pg_dump and compress
pg_dump "$DB_URL" | gzip > "$BACKUP_FILE"

# Get file size
SIZE=$(ls -lh "$BACKUP_FILE" | awk '{print $5}')
echo "[Backup] Complete: $BACKUP_FILE ($SIZE)"

# Clean up old backups
echo "[Backup] Removing backups older than ${RETENTION_DAYS} days..."
find "$BACKUP_DIR" -name "lightman_*.sql.gz" -mtime +$RETENTION_DAYS -delete

# Count remaining backups
COUNT=$(find "$BACKUP_DIR" -name "lightman_*.sql.gz" | wc -l)
echo "[Backup] $COUNT backup(s) retained"
```

### How It Works

1. Creates the backup directory if it does not exist
2. Generates a timestamped filename: `lightman_20260216_030000.sql.gz`
3. Runs `pg_dump` piped through `gzip` for compression
4. Deletes backups older than 30 days (configurable via `RETENTION_DAYS`)
5. Reports the number of retained backups

### Running Manually

```bash
cd server

# Using default settings (DATABASE_URL from .env)
source .env && ./scripts/backup.sh

# Specifying a custom backup directory
BACKUP_DIR=/mnt/backup/lightman DATABASE_URL=postgresql://... ./scripts/backup.sh
```

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `BACKUP_DIR` | `./backups` | Directory where backup files are stored |
| `DATABASE_URL` | `postgresql://lightman:lightman@localhost:5432/lightman` | PostgreSQL connection string |
| `RETENTION_DAYS` | `30` | Number of days to retain old backups (hardcoded in script) |

## Restore Script

**Location:** `server/scripts/restore.sh`

```bash
#!/bin/bash
# LIGHTMAN CMS - Database Restore Script
# Usage: ./scripts/restore.sh <backup_file>

set -euo pipefail

if [ $# -eq 0 ]; then
  echo "Usage: $0 <backup_file.sql.gz>"
  echo ""
  echo "Available backups:"
  ls -lh ./backups/lightman_*.sql.gz 2>/dev/null || echo "  No backups found"
  exit 1
fi

BACKUP_FILE="$1"
DB_URL="${DATABASE_URL:-postgresql://lightman:lightman@localhost:5432/lightman}"

if [ ! -f "$BACKUP_FILE" ]; then
  echo "Error: Backup file not found: $BACKUP_FILE"
  exit 1
fi

echo "WARNING: This will replace the current database with the backup."
echo "Backup file: $BACKUP_FILE"
read -p "Continue? (yes/no): " CONFIRM

if [ "$CONFIRM" != "yes" ]; then
  echo "Aborted."
  exit 0
fi

echo "[Restore] Restoring from $BACKUP_FILE..."
gunzip -c "$BACKUP_FILE" | psql "$DB_URL"

echo "[Restore] Complete!"
echo "[Restore] Run migrations to ensure schema is up to date:"
echo "  npm run migrate"
```

### How It Works

1. Validates the backup file argument and existence
2. Prompts for confirmation (you must type `yes` exactly)
3. Decompresses the `.sql.gz` file and pipes it into `psql`
4. Reminds you to run migrations after restore

### Running a Restore

```bash
cd server

# List available backups
./scripts/restore.sh

# Restore a specific backup
source .env && ./scripts/restore.sh ./backups/lightman_20260215_030000.sql.gz

# Run migrations after restore to apply any newer schema changes
npm run migrate
```

::: danger
The restore operation replaces the current database contents. Always create a fresh backup before restoring from an older one.
:::

## Automated Daily Backups

Set up a cron job for automatic daily backups:

```bash
# Edit crontab
crontab -e

# Add this line to run backup at 3:00 AM daily
0 3 * * * cd /opt/lightman/server && source .env && ./scripts/backup.sh >> /var/log/lightman-backup.log 2>&1
```

### Verifying Cron

```bash
# Check that the cron job is registered
crontab -l

# Check recent backup log
tail -20 /var/log/lightman-backup.log

# List backups
ls -lhS /opt/lightman/server/backups/
```

## Storage Backup

To back up uploaded media files alongside the database:

```bash
#!/bin/bash
# Full backup: database + storage
set -euo pipefail

TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_BASE="/mnt/backup/lightman"

# Database backup
cd /opt/lightman/server
source .env
./scripts/backup.sh

# Storage backup (incremental with rsync)
rsync -a --delete \
  /opt/lightman/server/storage/ \
  "$BACKUP_BASE/storage/"

echo "[Full Backup] Complete at $TIMESTAMP"
```

## Retention Considerations

| Scenario | Recommended Retention | Storage Estimate |
|----------|----------------------|------------------|
| Small museum (< 100 devices) | 30 days | ~500 MB |
| Medium museum (100-500 devices) | 14 days | ~2 GB |
| Large deployment | 7 days + weekly archive | ~5 GB |

::: tip
Database dumps compress well -- a database with 100k rows typically compresses to under 20 MB. The primary storage concern is the `storage/` directory containing uploaded media files (videos, images), which can grow to hundreds of gigabytes.
:::
