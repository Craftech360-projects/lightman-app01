---
title: OTA Updates
description: LIGHTMAN Agent over-the-air update system — download, SHA256 verify, atomic swap install, and rollback.
---

# OTA Updates

The agent supports over-the-air updates with integrity verification, atomic installation, and automatic rollback on failure.

## Overview

```mermaid
sequenceDiagram
    participant Admin
    participant Server
    participant Agent
    participant Disk

    Admin->>Server: POST /api/agent/upload (tarball + version)
    Server->>Server: Compute SHA256, store in agent_versions table

    Admin->>Server: POST /api/devices/:id/agent-command
    Note over Admin,Server: { command: "agent:update", args: { url, version, checksum } }
    Server->>Agent: WS command

    Agent->>Server: agent:update_status { phase: "downloading" }
    Agent->>Disk: Download tarball to /opt/lightman/agent-downloads/
    Agent->>Server: agent:update_status { phase: "verifying" }
    Agent->>Disk: SHA256 hash comparison
    Agent->>Server: agent:update_status { phase: "installing" }
    Agent->>Disk: Extract to staging, atomic swap
    Agent->>Server: agent:update_status { phase: "restarting" }
    Agent->>Agent: process.exit(0) after 2s delay
    Note over Agent: Systemd restarts with new version
```

## Directory Layout

The updater operates with four directories under `/opt/lightman/`:

| Directory | Purpose |
|-----------|---------|
| `agent/` | Currently running agent (current version) |
| `agent-staging/` | Temporary directory for extracting new version |
| `agent-backup/` | Previous version (preserved for rollback) |
| `agent-downloads/` | Downloaded tarballs (keeps 3 most recent) |

## Update Flow

Source: `agent/src/services/updater.ts`

### Step 1: Download

```typescript
async download(url: string): Promise<string>
```

- Validates URL protocol (only `http:` and `https:` allowed)
- Creates the downloads directory if it does not exist
- Downloads the tarball using Node.js `http`/`https` modules
- Saves as `update-<timestamp>.tar.gz`
- 5-minute download timeout
- Returns the local file path

### Step 2: Verify (SHA256)

```typescript
async verify(filePath: string, expectedChecksum: string): Promise<boolean>
```

- Streams the file through `crypto.createHash('sha256')`
- Compares the hex digest against the expected checksum (case-insensitive)
- Returns `true` if the checksums match, `false` otherwise
- Logs a detailed error on mismatch showing expected vs. actual

### Step 3: Install (Atomic Swap)

```typescript
async install(tarballPath: string, version: string): Promise<void>
```

The install uses an atomic directory swap pattern:

1. **Clean staging** -- remove `/opt/lightman/agent-staging/` if it exists
2. **Extract** -- `tar -xzf <tarball> -C /opt/lightman/agent-staging/` (60s timeout)
3. **Remove old backup** -- delete `/opt/lightman/agent-backup/`
4. **Swap current to backup** -- `rename(agent/ -> agent-backup/)`
5. **Swap staging to current** -- `rename(agent-staging/ -> agent/)`
6. **Cleanup** -- delete the downloaded tarball

If extraction fails, the staging directory is cleaned up and the current version remains untouched.

If the swap fails mid-operation (e.g., after current is moved to backup but before staging is moved), the updater attempts automatic recovery by restoring the backup.

### Step 4: Restart

After a successful install, the agent sends `agent:update_status { phase: "restarting" }` and exits after a 2-second delay to allow the result message to be sent. Systemd (or the Windows service manager) restarts the process, which now runs the new version.

## Rollback

```typescript
async rollback(): Promise<void>
```

If an update causes problems, send the `agent:rollback` command:

1. Move current to staging (temporary)
2. Move backup to current (restore previous version)
3. Delete staging (failed new version)
4. Agent exits and restarts with the previous version

::: warning
Rollback is only available if a backup exists (i.e., at least one successful update has been performed). Attempting rollback with no backup throws an error.
:::

## Update Status

The updater tracks its current phase:

```typescript
interface UpdateStatus {
  phase: 'idle' | 'downloading' | 'verifying' | 'installing' | 'restarting' | 'error';
  version?: string;
  progress?: number;
  error?: string;
}
```

Query the status with the `agent:update-status` command at any time.

During an update, the agent sends `agent:update_status` WebSocket messages for each phase transition. The Admin UI displays these status updates in real-time.

## Graceful Shutdown During Updates

If a shutdown signal (`SIGTERM`/`SIGINT`) is received while the updater is busy:

- The agent waits up to **60 seconds** for the update to complete, polling every 500ms.
- If the update finishes in time, shutdown proceeds normally.
- If the update is still running after 60s, the agent force-exits with an error log.

This prevents partially-installed updates that could leave the agent in a broken state.

## Download Cleanup

The `cleanDownloads()` method runs automatically after a successful update. It keeps only the 3 most recent `.tar.gz` files in the downloads directory and deletes the rest.

## Server-Side Endpoints

Source: `server/src/routes/agentUpdates.ts`

### Upload Update

```
POST /api/agent/upload
```

- **Auth:** `super_admin` only
- **Body:** Multipart form with `file` (tarball), `version` (string), `platform` (string, optional, default "linux")
- **File limit:** 100MB max, `.tar.gz` / `.tgz` only
- **Response:** Version record with `download_url`

The server computes the SHA256 checksum on upload and stores it in the `agent_versions` database table. Filenames are sanitized (non-safe characters replaced, `..` sequences removed).

### List Versions

```
GET /api/agent/versions?platform=linux&limit=50
```

- **Auth:** Any authenticated user
- Returns version records sorted by upload date (newest first)

### Download Update

```
GET /api/agent/download/:id
```

- **Auth:** Any authenticated user
- Streams the tarball file with `Content-Type: application/gzip`

## Sending an Update to a Device

Complete workflow from the Admin UI or API:

```bash
# 1. Upload the new agent build
curl -X POST http://server:3001/api/agent/upload \
  -H "Authorization: Bearer <token>" \
  -F "file=@agent-v1.2.0.tar.gz" \
  -F "version=1.2.0"

# Response includes download_url and checksum

# 2. Send update command to a device
curl -X POST http://server:3001/api/devices/<device-id>/agent-command \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "command": "agent:update",
    "args": {
      "url": "http://server:3001/api/agent/download/<version-id>",
      "version": "1.2.0",
      "checksum": "a1b2c3d4...64-char-hex"
    },
    "await_response": true,
    "timeout": 120000
  }'
```
