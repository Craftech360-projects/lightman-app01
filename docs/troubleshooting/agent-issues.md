---
title: Agent Issues
description: Troubleshooting LIGHTMAN agent problems — provisioning, crash loops, OTA updates, memory usage, and service management.
---

# Agent Issues

The LIGHTMAN agent is a Node.js daemon that runs on each display device. It connects to the CMS server over a persistent WebSocket (`/ws/agent`), reports device health, executes remote commands, and manages the kiosk browser.

## Agent Not Provisioning

**Symptom:** The agent starts but logs `Provisioning failed` or `Device not found`. It never connects to the server WebSocket.

**How provisioning works:**

1. The agent reads its config from `agent/config.json` (or `/etc/lightman/agent.json` on Linux)
2. It sends a provisioning request with the device slug and optional pairing code
3. The server responds with the device UUID and API key
4. The agent stores these credentials and connects via WebSocket

**Diagnosis:**

```bash
# Check the agent config file
cat agent/config.json
# Look for: serverUrl, deviceSlug, pairingCode

# Verify the device slug exists in the database
psql -d lightman_db -c "SELECT id, name, slug FROM devices WHERE slug = 'your-device-slug';"
```

**Common fixes:**

| Issue | Fix |
|-------|-----|
| Wrong `deviceSlug` | Must match the slug created in the admin UI |
| Pairing code expired | Generate a new pairing code in Admin > Devices > [device] > Pair |
| `serverUrl` wrong | Must be the full URL: `http://server-ip:3001` |
| Agent already provisioned | Delete `agent/state.json` to force re-provisioning |

::: warning Pairing Code Expiry
Pairing codes are single-use and expire after 24 hours. If the agent fails to provision, generate a fresh code from the admin UI.
:::

## Crash Loop Detected

**Symptom:** The agent log shows `KioskManager: crash loop detected` and the kiosk browser keeps restarting then stopping.

The KioskManager detects a crash loop when the managed browser process crashes **10 times within 5 minutes**. When triggered, it stops attempting restarts and logs an alert.

**Diagnosis:**

```bash
# Check the agent log for crash details
tail -100 /var/log/lightman/agent.log | grep -i "crash\|kiosk\|restart"

# Check if the kiosk URL is accessible
curl http://server-ip:3001/display/
```

**Common causes:**

| Cause | Fix |
|-------|-----|
| Display app URL unreachable | Verify the server is running and `/display/` is accessible |
| Chromium out of memory | Check system RAM; the display app needs at least 512MB free |
| GPU driver crash | Update GPU drivers; check `dmesg` for GPU errors |
| Corrupt Chromium profile | Delete the profile: `rm -rf ~/.config/chromium/lightman-kiosk/` |

**Reset the crash loop counter:**

```bash
# Send a kiosk:restart command from the admin UI
# Admin > Devices > [device] > Agent tab > Quick Actions > Restart Kiosk

# Or restart the agent service entirely
sudo systemctl restart lightman-agent
```

::: danger
Do not increase the crash loop threshold (10 crashes / 5 minutes). If the kiosk is crashing that frequently, the root cause must be fixed rather than masked.
:::

## OTA Update Failures

**Symptom:** An agent update pushed from the admin UI fails at download, verification, or installation.

The OTA update process has three stages:

1. **Download** -- Agent downloads the update package from the server
2. **Verify** -- SHA-256 checksum is compared against the server-provided hash
3. **Install** -- Atomic swap: new binary replaces the old one; old version is kept for rollback

**Diagnosis by stage:**

### Download Fails

```bash
# Check network connectivity to the server
curl -o /dev/null -w "%{http_code}" http://server-ip:3001/api/agent/updates/latest

# Check disk space (agent needs 2x the update size for download + swap)
df -h /opt/lightman/
```

### Checksum Mismatch

```bash
# The agent log will show the expected vs actual SHA-256
grep "checksum" /var/log/lightman/agent.log

# This usually means the download was corrupted or incomplete
# Retry the update from the admin UI
```

::: warning
Checksum mismatches on repeated attempts may indicate network issues (packet corruption on a flaky LAN cable). Check the physical network connection.
:::

### Install Fails

```bash
# Check file permissions on the agent binary directory
ls -la /opt/lightman/agent/

# The agent process must own the directory for atomic swap
chown -R lightman:lightman /opt/lightman/agent/
```

### Rollback

If an update fails at the install stage, the agent automatically rolls back to the previous version. Verify with:

```bash
# Check current agent version
curl http://server-ip:3001/api/devices/DEVICE_UUID/agent
# Look for agent_version in the response
```

## High Memory Usage

**Symptom:** The agent watchdog triggers a `high_memory` alert or the agent process is killed by the OS OOM killer.

The watchdog triggers when the Node.js heap exceeds **500MB**.

```bash
# Check current agent memory usage
ps aux | grep lightman-agent

# Check system memory
free -h

# View watchdog events in the log
grep "watchdog\|memory" /var/log/lightman/agent.log
```

**Common causes:**

| Cause | Fix |
|-------|-----|
| Log buffer not flushing | Restart the agent; check WebSocket connectivity (logs batch every 30s) |
| Screenshot accumulation | Clear `/tmp/lightman-screenshots/`; screenshots should be cleaned after upload |
| Memory leak in long-running process | Restart the agent weekly via a scheduled command in the admin UI |
| Too many health report snapshots | Normal -- the agent only keeps the latest report in memory |

::: tip
Set a Node.js heap limit as a safety net by adding `--max-old-space-size=512` to the agent's startup command or systemd service file.
:::

## Agent Service Not Starting

### Linux (systemd)

```bash
# Check service status
sudo systemctl status lightman-agent

# View recent logs
sudo journalctl -u lightman-agent -n 50 --no-pager

# Common issues:
# 1. Node.js not found -- check ExecStart path
# 2. Config file missing -- check /etc/lightman/agent.json
# 3. Permission denied on log directory
sudo mkdir -p /var/log/lightman
sudo chown lightman:lightman /var/log/lightman
```

The systemd service file is at `/etc/systemd/system/lightman-agent.service`. After editing:

```bash
sudo systemctl daemon-reload
sudo systemctl restart lightman-agent
```

### Windows (node-windows Service)

```powershell
# Check service status
Get-Service lightman-agent

# View Windows Event Log
Get-EventLog -LogName Application -Source "lightman-agent" -Newest 20

# Reinstall the service if it is missing
cd C:\lightman\agent
node install-windows.js
```

::: warning Windows Path Issues
The Windows service must be installed with absolute paths. If the agent was installed from a different directory or the install path changed, uninstall and reinstall:
```powershell
node uninstall-windows.js
node install-windows.js
```
:::

### Raspberry Pi

```bash
# RPi-specific: check for throttling (undervoltage, temperature)
vcgencmd get_throttled
# 0x0 = no issues; any other value indicates throttling

# Check GPU temperature
vcgencmd measure_temp

# If the SD card is read-only (common failure mode)
mount | grep "on / " | grep -c "ro,"
# If 1, the SD card has gone read-only -- replace it
```

## Log Forwarding Not Working

**Symptom:** Device logs are not appearing in Admin > Devices > [device] > Logs tab.

The agent batches logs and forwards them to the server every **30 seconds** via the WebSocket `agent:logs` message, with a maximum of **100 log entries per batch**.

**Diagnosis:**

```bash
# 1. Is the agent connected via WebSocket?
# Check Admin > Devices > [device] > Agent tab for connection status

# 2. Check the agent log for forwarding errors
grep "log.*forward\|agent:logs" /var/log/lightman/agent.log

# 3. Verify the server is accepting logs
# Check server logs for agent:logs handler errors
pm2 logs lightman-server | grep "agent:logs"
```

**Common fixes:**

| Issue | Fix |
|-------|-----|
| Agent WebSocket disconnected | Check network; agent auto-reconnects every 5 seconds |
| Server migration missing `source` column | Run `npx knex migrate:latest` (migration 012) |
| Log level too restrictive | Send an `agent:config` command with `log_level: "debug"` from the admin UI |

::: tip Changing Log Level at Runtime
You can change the agent's log level without restarting it. From the admin UI, go to Devices > [device] > Agent tab > Send Command > `agent:config` with payload `{"log_level": "debug"}`. Supported levels: `error`, `warn`, `info`, `debug`.
:::

## Still Stuck?

1. SSH into the device and check `systemctl status lightman-agent`
2. Read the full agent log: `tail -200 /var/log/lightman/agent.log`
3. Test WebSocket connectivity: `npx wscat -c ws://server-ip:3001/ws/agent?apiKey=KEY`
4. See [Logs & Diagnostics](./logs-diagnostics) for all log locations
