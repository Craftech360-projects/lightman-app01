---
title: Logs & Diagnostics
description: Where to find logs and how to run diagnostics across all LIGHTMAN components — server, agent, display, admin UI, database, and MQTT.
---

# Logs & Diagnostics

This page documents every log source in the LIGHTMAN system and how to access them for debugging.

## Server Logs

The CMS server produces logs through three channels: the process manager (PM2 or systemd), the Morgan HTTP logger, and application-level logging.

### PM2

```bash
# View live logs (stdout + stderr)
pm2 logs lightman-server

# View last 200 lines
pm2 logs lightman-server --lines 200

# View only error output
pm2 logs lightman-server --err

# Flush all logs
pm2 flush
```

PM2 log files are stored at `~/.pm2/logs/`:
- `lightman-server-out.log` -- stdout (HTTP requests, info messages)
- `lightman-server-error.log` -- stderr (errors, warnings, stack traces)

### systemd / journalctl

```bash
# View recent logs
sudo journalctl -u lightman-server -n 100 --no-pager

# Follow live output
sudo journalctl -u lightman-server -f

# Filter by time range
sudo journalctl -u lightman-server --since "2026-02-16 09:00" --until "2026-02-16 10:00"

# Filter by priority (error and above)
sudo journalctl -u lightman-server -p err
```

### Morgan HTTP Request Logs

Morgan logs every HTTP request to stdout. The format depends on the environment:

| Environment | Format | Example |
|-------------|--------|---------|
| Development | `dev` | `GET /api/health 200 3.451 ms` |
| Production | `combined` | Full Apache-style log with IP, user agent, referrer |

::: tip Filtering HTTP Logs
To isolate specific routes from the log stream:
```bash
pm2 logs lightman-server | grep "POST /api/auth"
pm2 logs lightman-server | grep " 500 "
```
:::

## Agent Logs

### Linux

The agent writes logs to `/var/log/lightman/agent.log` with logrotate configured to rotate daily and keep 14 days of history.

```bash
# View recent logs
tail -100 /var/log/lightman/agent.log

# Follow live output
tail -f /var/log/lightman/agent.log

# Search for specific events
grep "crash\|error\|watchdog" /var/log/lightman/agent.log

# View systemd journal for the agent
sudo journalctl -u lightman-agent -n 50 --no-pager
```

The logrotate config is at `/etc/logrotate.d/lightman-agent`:

```
/var/log/lightman/agent.log {
    daily
    rotate 14
    compress
    missingok
    notifempty
    copytruncate
}
```

### Windows

On Windows, agent logs are written to the Windows Event Log under the `lightman-agent` source.

```powershell
# View recent agent events
Get-EventLog -LogName Application -Source "lightman-agent" -Newest 50

# Filter by error level
Get-EventLog -LogName Application -Source "lightman-agent" -EntryType Error -Newest 20

# Export to file for analysis
Get-EventLog -LogName Application -Source "lightman-agent" -Newest 200 |
  Export-Csv C:\lightman\agent-logs.csv
```

### Log Forwarding to Server

The agent forwards logs to the CMS server via WebSocket in batches:

- **Batch interval:** 30 seconds
- **Max entries per batch:** 100
- **WebSocket message type:** `agent:logs`

Forwarded logs appear in:
- Admin UI: Devices > [device] > Logs tab
- Database: `device_logs` table
- API: `GET /api/devices/:id/logs`

::: warning Log Forwarding Requires WebSocket
If the agent's WebSocket connection is down, logs accumulate locally and are forwarded when the connection is restored (up to the batch limit). Very old logs may be dropped if the buffer exceeds capacity.
:::

## Display App Logs (Browser Console)

The display app logs to the browser's JavaScript console. Access depends on the platform.

### Chromium on Desktop / Raspberry Pi

```bash
# Launch Chromium with remote debugging
chromium --remote-debugging-port=9222 --kiosk http://server:3001/display/

# Then connect from a workstation browser:
# Navigate to http://DEVICE_IP:9222
```

### Samsung Tizen

1. Enable developer mode on the display (Settings > System > Developer Mode)
2. Note the display's IP address
3. From a workstation: open Chrome and go to `chrome://inspect`
4. Click "Configure" and add `DISPLAY_IP:9998`
5. The display app should appear under "Remote Target"

### LG webOS

1. Enable developer mode via the LG Developer portal
2. Use the webOS IDE or `ares-inspect` CLI tool to connect

::: tip What to Look For
Key console messages from the display app:
- `[WS] connected` / `[WS] disconnected` -- WebSocket state
- `[Playlist] received update` -- Content push from server
- `[Template] rendering: <template-name>` -- Active template
- `[Error] ...` -- Any error, often with a stack trace
:::

## Admin UI — Device Logs Page

The admin UI provides a built-in log viewer at **Admin > Devices > [device] > Logs**.

**Features:**

| Feature | Details |
|---------|---------|
| Pagination | 50 logs per page, with page navigation |
| Level filter | Filter by `error`, `warn`, `info`, `debug` |
| Auto-refresh | Polls every 5 seconds for new entries |
| Source indicator | Shows whether the log came from the agent, display, or server |
| Crash reports | `POST /api/devices/:id/crash-report` entries are highlighted |

**API access:**

```bash
# Fetch device logs via API (requires JWT auth)
curl -H "Authorization: Bearer YOUR_JWT" \
  "http://server:3001/api/devices/DEVICE_UUID/logs?level=error&limit=50&offset=0"

# Submit a crash report
curl -X POST -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{"message":"Display app crashed","stack":"Error: ...","level":"error"}' \
  "http://server:3001/api/devices/DEVICE_UUID/crash-report"
```

## Database — Audit Logs

Every significant action in the CMS is recorded in the `audit_logs` table. This is a fire-and-forget append-only log.

```sql
-- View recent audit entries
SELECT created_at, user_id, action, entity_type, entity_id, details
FROM audit_logs
ORDER BY created_at DESC
LIMIT 20;

-- Filter by action type
SELECT * FROM audit_logs
WHERE action = 'device.power_off'
ORDER BY created_at DESC;

-- Filter by user
SELECT * FROM audit_logs
WHERE user_id = 'USER_UUID'
AND created_at > NOW() - INTERVAL '24 hours'
ORDER BY created_at DESC;

-- Filter by entity (e.g., all actions on a specific device)
SELECT * FROM audit_logs
WHERE entity_type = 'device'
AND entity_id = 'DEVICE_UUID'
ORDER BY created_at DESC;
```

**Common audit log actions:**

| Action | Description |
|--------|-------------|
| `user.login` | Successful login |
| `user.login_failed` | Failed login attempt |
| `device.create` | New device registered |
| `device.power_on` / `device.power_off` | Power command sent |
| `playlist.update` | Playlist content changed |
| `content.upload` | New content file uploaded |
| `agent.command` | Command sent to device agent |

::: tip Accessing Audit Logs via Admin UI
The admin UI exposes audit logs at **Admin > Audit Logs**. Super admins see all entries; site admins see entries scoped to their assigned sites.
:::

## MQTT Message Debugging

Use the Mosquitto command-line tools to monitor all MQTT traffic in real time.

```bash
# Subscribe to ALL LIGHTMAN topics
mosquitto_sub -h localhost -t 'lightman/#' -v

# Subscribe to events from a specific controller
mosquitto_sub -h localhost -t 'lightman/devices/esp32-gallery-03/events' -v

# Subscribe to system topics (broker health)
mosquitto_sub -h localhost -t '$SYS/#' -v

# Useful system topics:
# $SYS/broker/clients/connected    -- Number of connected clients
# $SYS/broker/messages/received    -- Total messages received
# $SYS/broker/uptime               -- Broker uptime
```

::: warning
`mosquitto_sub` subscribes and prints messages until you press Ctrl+C. In production, use it for short debugging sessions only. For persistent monitoring, check the Mosquitto log file at `/var/log/mosquitto/mosquitto.log`.
:::

## Quick Diagnostic Commands

A summary of the most useful diagnostic commands across all components:

```bash
# ---- Server ----
curl http://localhost:3001/api/health          # Health check
pm2 logs lightman-server --lines 50            # Recent server logs
pm2 monit                                       # Live CPU/memory monitor

# ---- Database ----
psql -d lightman_db -c "SELECT count(*) FROM devices WHERE status = 'online';"
psql -d lightman_db -c "SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 5;"

# ---- Agent ----
sudo systemctl status lightman-agent           # Agent service status
tail -20 /var/log/lightman/agent.log           # Recent agent logs

# ---- MQTT ----
sudo systemctl status mosquitto                # Broker status
mosquitto_sub -t 'lightman/#' -v -C 5          # Capture next 5 messages

# ---- Network ----
ss -tlnp | grep -E "3001|1883|5432"            # Check listening ports
ping -c 3 server-ip                             # Basic connectivity
```

## Log Retention Summary

| Log Source | Retention | Location |
|-----------|-----------|----------|
| PM2 server logs | Until flushed | `~/.pm2/logs/` |
| journalctl | System default (usually 4 weeks) | systemd journal |
| Agent logs (Linux) | 14 days (logrotate) | `/var/log/lightman/agent.log` |
| Agent logs (Windows) | Windows Event Log policy | Event Viewer |
| Device logs (database) | Indefinite | `device_logs` table |
| Audit logs (database) | Indefinite | `audit_logs` table |
| Health snapshots | 7 days (TTL cleanup) | `device_health` table |
| Revoked tokens | Cleaned hourly after expiry | `revoked_tokens` table |
| MQTT broker logs | Mosquitto config | `/var/log/mosquitto/mosquitto.log` |
