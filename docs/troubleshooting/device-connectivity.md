---
title: Device Connectivity
description: Troubleshooting device connection problems — WebSocket failures, offline devices, API key mismatches, MQTT, Samsung MDC, and PJLink.
---

# Device Connectivity

This page covers problems with devices failing to connect to or communicate with the LIGHTMAN CMS server. Devices connect via WebSocket (display app and agent), MQTT (ESP32 sensors), REST polling (Samsung SSSP), or TCP (PJLink projectors).

## WebSocket Connection Refused

**Symptom:** Display or agent logs show `WebSocket connection to 'ws://server:3001/ws' failed` or `ECONNREFUSED`.

**Diagnosis:**

```bash
# 1. Is the server running and listening?
curl http://server-ip:3001/api/health

# 2. Test WebSocket connectivity with wscat
npx wscat -c ws://server-ip:3001/ws?apiKey=DEVICE_API_KEY

# 3. Check if nginx is proxying WebSocket correctly
# Look for these directives in the nginx config:
#   proxy_http_version 1.1;
#   proxy_set_header Upgrade $http_upgrade;
#   proxy_set_header Connection "upgrade";
```

**Common fixes:**

| Cause | Fix |
|-------|-----|
| Server not running | Start the server: `pm2 start lightman-server` |
| Firewall blocking port 3001 | `sudo ufw allow 3001/tcp` |
| nginx not forwarding WebSocket upgrade | Add `Upgrade` and `Connection` headers to the proxy config |
| Wrong server IP in device config | Update the device's `SERVER_URL` setting |

::: tip
WebSocket connections require HTTP/1.1 upgrade headers. If you are using nginx as a reverse proxy, ensure the location block for `/ws`, `/ws/admin`, and `/ws/agent` includes the WebSocket proxy directives.
:::

## Device Shows "Offline" in Admin

**Symptom:** The device is powered on and the display app is running, but the admin dashboard shows the device as "offline".

The offline detector marks a device as offline if no heartbeat is received within **2 minutes**.

**Check these in order:**

1. **Network connectivity** -- Can the device reach the server?
   ```bash
   # From the device
   ping server-ip
   curl http://server-ip:3001/api/health
   ```

2. **Heartbeat sending** -- Is the display app sending heartbeats?
   - Open Chromium DevTools on the device (if accessible)
   - Check the Network tab for `POST /api/devices/:id/heartbeat` calls
   - These should fire every 30 seconds

3. **API key valid** -- Does the device have the correct API key?
   ```bash
   # Query the device record from the database
   psql -d lightman_db -c "SELECT id, name, api_key, status FROM devices WHERE id = 'DEVICE_UUID';"
   ```

4. **Clock skew** -- Is the device clock drastically wrong?
   - The offline detector compares `last_heartbeat` timestamps
   - Large clock skew can cause premature offline detection

::: warning Agent vs Display Heartbeat
The **display app** sends heartbeats via HTTP POST. The **agent** maintains a persistent WebSocket connection and sends health reports. If the agent is connected but the display app is not sending heartbeats, the device may appear online in the Agent tab but offline in the Overview tab.
:::

## API Key Mismatch

**Symptom:** Device receives `401 Unauthorized` on heartbeat or WebSocket connection.

```bash
# 1. Check the API key stored on the device
# For URL-provisioned devices, check the query parameters:
# http://server:3001/display/?deviceId=DEVICE_UUID&apiKey=API_KEY

# 2. Compare with the database
psql -d lightman_db -c "SELECT id, config->>'api_key' AS api_key FROM devices WHERE id = 'DEVICE_UUID';"

# 3. If mismatched, update the device config in the admin UI
# Admin > Devices > [device] > Edit > regenerate API key
```

::: danger
API keys are stored in the device's JSONB `config` column. If you regenerate a key in the admin UI, you must also update it on the device (either via URL parameters or the agent's provisioning config).
:::

## MQTT Not Connecting

**Symptom:** ESP32 sensor events are not appearing in the admin dashboard, or the server log shows `MQTT: connection failed`.

### Broker Not Running

```bash
# Check if Mosquitto is running
sudo systemctl status mosquitto

# Start it
sudo systemctl start mosquitto

# Verify it is listening on port 1883
ss -tlnp | grep 1883
```

### Wrong Port or Protocol

| Client | Port | Protocol |
|--------|------|----------|
| ESP32 controllers | 1883 | MQTT over TCP |
| Browser clients (if any) | 1884 | MQTT over WebSocket |
| LIGHTMAN server | 1883 | MQTT over TCP |

```bash
# Check the MQTT_URL in server/.env
grep MQTT_URL server/.env
# Should be: mqtt://localhost:1883
```

### Testing MQTT End-to-End

```bash
# Terminal 1: Subscribe to all LIGHTMAN topics
mosquitto_sub -h localhost -t 'lightman/#' -v

# Terminal 2: Publish a test event
mosquitto_pub -h localhost -t 'lightman/devices/test-esp32/events' \
  -m '{"type":"button:press","controllerId":"test-esp32","timestamp":1708000000,"buttonId":1}'

# You should see the message in Terminal 1
# And a hardware:event in the admin WebSocket
```

::: tip
If `MQTT_URL` is not set in `server/.env`, the MQTT client is intentionally skipped. The server logs `MQTT: skipped (no MQTT_URL)` at startup. This is normal if your deployment does not use ESP32 sensors.
:::

## Device Not Appearing After Registration

**Symptom:** You registered a device through the admin UI, but it does not appear in the device list or the display app cannot find it.

1. **Check the database directly:**
   ```bash
   psql -d lightman_db -c "SELECT id, name, status, site_id FROM devices ORDER BY created_at DESC LIMIT 5;"
   ```

2. **Site filter in admin UI** -- The device list is filtered by the logged-in user's assigned sites. A `super_admin` sees all devices; a `site_admin` only sees devices in their sites.

3. **Display app provisioning** -- The display needs either:
   - URL parameters: `?deviceId=UUID&apiKey=KEY`
   - Agent-based provisioning via pairing code

::: warning
If you create a device in the admin UI but never provision the physical display with the device ID and API key, the device will remain in "offline" status indefinitely.
:::

## Samsung MDC / SSSP Unreachable

**Symptom:** Power commands to Samsung displays fail or SSSP status shows "unreachable" in the admin UI.

**Samsung SSSP (Smart Signage Platform):**

```bash
# Test REST connectivity to the Samsung display
curl http://DISPLAY_IP:8001/api/v2/

# Check if the SSSP monitor is running (polls every 60 seconds)
pm2 logs lightman-server | grep "SSSP"
```

**Common issues:**

| Issue | Fix |
|-------|-----|
| Display not on the same VLAN | Verify network segmentation; displays and server must be on the same subnet |
| SSSP API disabled on display | Enable "URL Launcher" and "Device API" in the Samsung display settings |
| Firewall on display | Samsung Tizen displays sometimes have a built-in firewall; check display network settings |

## PJLink Projector Timeout

**Symptom:** Projector power commands time out or the projector status shows "error" in the admin dashboard.

PJLink uses TCP on port **4352** (default).

```bash
# Test TCP connectivity to the projector
nc -zv PROJECTOR_IP 4352

# Send a raw PJLink status query
echo -n "%1POWR ?" | nc PROJECTOR_IP 4352
```

**Common fixes:**

| Issue | Fix |
|-------|-----|
| Projector in standby with network off | Enable "Network Standby" in the projector's OSD menu |
| Wrong PJLink password | Update the password in the device config: Admin > Devices > [projector] > PJLink settings |
| Port 4352 blocked | Ensure no firewall between the server and the projector subnet |
| Projector not responding to polls | The projector monitor polls every 5 minutes; check `pm2 logs` for PJLink errors |

::: tip
PJLink v1 requires the projector to support Class 1 commands. Verify your projector model supports PJLink by checking the manufacturer's documentation.
:::

## Still Stuck?

1. Check network connectivity: `ping`, `curl`, `nc -zv` from the server to the device
2. Inspect WebSocket frames in browser DevTools (Network > WS tab)
3. Review server logs for connection/authentication errors
4. See [Logs & Diagnostics](./logs-diagnostics) for log locations and debugging tools
