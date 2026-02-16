---
title: Samsung SSSP
description: Managing Samsung displays via the Smart Signage Platform REST API.
---

# Samsung SSSP

Samsung commercial displays (Tizen-based) expose a local HTTP REST API called
the **Samsung Smart Signage Platform (SSSP)**. LIGHTMAN uses this API for
server-side device management including power control, brightness adjustment,
URL deployment, and screenshots.

## What is SSSP?

SSSP is Samsung's REST API built into their commercial displays. Unlike URL
Launcher (which loads a web page on the display), SSSP allows the **server**
to control the display remotely over HTTP without requiring a client-side
app.

| Feature | URL Launcher | SSSP REST API |
|---------|-------------|---------------|
| Who initiates | Display loads URL on boot | Server sends HTTP requests |
| Direction | Display &rarr; Server | Server &rarr; Display |
| Use case | Running the display app | Remote management |
| Can coexist | Yes | Yes |

In LIGHTMAN, both are used together: URL Launcher loads the display app, and
SSSP provides server-side management.

## SSSP REST API

The SSSP API is exposed on **HTTP port 8001** at the display's IP address:

```
Base URL: http://<display-ip>:8001/api/v2
```

### Available Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/device/info` | Device model, firmware, serial, MAC, power state |
| POST | `/device/power` | Power on/off |
| POST | `/device/reboot` | Restart the display |
| GET | `/device/brightness` | Get current brightness level |
| PUT | `/device/brightness` | Set brightness (0-100) |
| GET | `/app/url-launcher` | Get current URL Launcher URL |
| POST | `/app/url-launcher` | Set URL Launcher URL |
| GET | `/device/screenshot` | Capture current screen (binary image) |

## Device Information

The server queries device info during each polling cycle:

```typescript
const info = await client.getDeviceInfo();
// Returns:
{
  modelName: "QM55BT",
  firmwareVersion: "T-HKMLAKUC-1401.5",
  serialNumber: "XXXXXXXXXX",
  macAddress: "AA:BB:CC:DD:EE:FF",
  ipAddress: "192.168.1.20",
  powerState: "on"  // "on" | "standby" | "unknown"
}
```

## Power Control

### Power On

```typescript
await client.powerOn();
// POST /api/v2/device/power { "power": "on" }
```

### Power Off

```typescript
await client.powerOff();
// POST /api/v2/device/power { "power": "off" }
```

### Restart

```typescript
await client.restart();
// POST /api/v2/device/reboot
```

### Power via Admin UI

From the admin UI:

1. Go to **Devices** > select the Samsung display
2. Click **Power** > choose an action

The server detects the device type (`samsung_display`) and the presence of
`sssp_host` in the config, then routes the power command through the SSSP
client instead of the default WebSocket path.

## URL Deployment

Remotely set or change the URL Launcher URL without physically accessing the
display:

### Get Current URL

```bash
curl http://192.168.1.20:8001/api/v2/app/url-launcher
# Response: { "url": "http://192.168.1.10:3001/display?deviceId=..." }
```

### Set New URL

```bash
curl -X POST http://192.168.1.20:8001/api/v2/app/url-launcher \
  -H "Content-Type: application/json" \
  -d '{"url": "http://192.168.1.10:3001/display?deviceId=<uuid>&apiKey=<key>"}'
```

This is useful for:
- Initial provisioning without physical access to the display
- Changing the display app URL during maintenance

## Brightness Control

Adjust display brightness remotely (useful for ambient light changes or
energy saving schedules):

### Get Brightness

```bash
curl http://192.168.1.20:8001/api/v2/device/brightness
# Response: { "level": 75 }
```

### Set Brightness

```bash
curl -X PUT http://192.168.1.20:8001/api/v2/device/brightness \
  -H "Content-Type: application/json" \
  -d '{"level": 50}'
```

The LIGHTMAN SSSP client clamps the value to 0-100 and rounds to the nearest
integer.

## Screenshots

Capture the current display output as an image:

```typescript
const result = await client.getScreenshot();
// GET /api/v2/device/screenshot
// Returns binary image data (Buffer)
```

This is useful for verifying that the correct content is showing without
physical access to the display.

## 60-Second Polling Monitor

The LIGHTMAN server runs an **SSSP monitor** that polls all Samsung displays
every 60 seconds:

### Polling Cycle

1. Query all devices with `type: 'samsung_display'` from the database
2. For each device with a valid `sssp_host` in its config:
   a. Call `getDeviceInfo()` via the SSSP REST API
   b. If successful: update device status, `last_seen`, and store SSSP metadata
   c. If unreachable: mark device as `offline` and create an alert
3. Push status updates to the admin UI via WebSocket

### Data Stored Per Poll

On each successful poll, the following fields are merged into the device's
`config` JSONB:

```json
{
  "sssp_power": "on",
  "sssp_model": "QM55BT",
  "sssp_firmware": "T-HKMLAKUC-1401.5"
}
```

### Offline Detection

If a device that was previously `online` becomes unreachable via SSSP:

1. The device status is set to `offline`
2. A `sssp_unreachable` alert is created (severity: `high`)
3. An admin WebSocket message is sent with the status change

The alert is only created once per incident (it checks for existing
unacknowledged alerts of the same type).

## Configuration in LIGHTMAN

When registering a Samsung display that supports SSSP, add the SSSP connection
details to the device config:

```json
{
  "sssp_host": "192.168.1.20",
  "sssp_port": 8001
}
```

| Field | Required | Default | Description |
|-------|----------|---------|-------------|
| `sssp_host` | Yes | -- | IP address of the Samsung display |
| `sssp_port` | No | `8001` | HTTP port for the SSSP API |

### Setting Config via API

```bash
curl -X PUT http://192.168.1.10:3001/api/devices/<device-id> \
  -H "Authorization: Bearer <jwt>" \
  -H "Content-Type: application/json" \
  -d '{
    "config": {
      "sssp_host": "192.168.1.20",
      "sssp_port": 8001
    }
  }'
```

The config update uses JSONB merge (`config || ?::jsonb`), so existing fields
like `apiKey` are preserved.

## SSSP + URL Launcher Together

A typical Samsung display in LIGHTMAN uses both features:

| Feature | Purpose |
|---------|---------|
| URL Launcher | Loads the LIGHTMAN display app (content playback) |
| SSSP REST API | Server-side management (power, monitoring, screenshots) |

The flow:

1. **Registration:** Device created with `sssp_host` in config
2. **URL Launcher:** Configured to load the display app URL
3. **Daily operation:** Display runs the app via URL Launcher; server monitors
   via SSSP polling every 60 seconds
4. **Power schedule:** Server uses SSSP to power on/off the display; URL
   Launcher auto-loads the app on power-on

## REST API Error Handling

The SSSP client handles errors gracefully:

| Scenario | Response |
|----------|----------|
| Display unreachable | `{ success: false, error: "SSSP request failed: ..." }` |
| HTTP error (4xx/5xx) | `{ success: false, error: "HTTP 404: Not Found" }` |
| Request timeout (10s) | `{ success: false, error: "SSSP request failed: The operation was aborted" }` |

The default timeout is 10 seconds (`timeoutMs = 10_000`), configurable per
client instance.

## Troubleshooting

### SSSP API is unreachable

- Verify the display is powered on and connected to the network
- Ping the display: `ping 192.168.1.20`
- Test the API manually: `curl http://192.168.1.20:8001/api/v2/device/info`
- Check that port 8001 is not blocked by network configuration
- Some Samsung models require SSSP to be explicitly enabled in the display
  settings

### Power command returns SSSP_NOT_CONFIGURED

- The device config is missing `sssp_host`
- Update the device config via the admin UI or API to include the SSSP host

### Status shows offline despite display being on

- The SSSP API may be temporarily unresponsive (try a manual curl)
- Check that the `sssp_host` IP matches the display's current IP
- Restart the display to reset the SSSP API

### Screenshot returns empty or fails

- Some Samsung display models require the display to be fully booted with
  content showing before screenshots work
- Wait at least 60 seconds after power-on before attempting a screenshot
- Verify the display is not in standby mode
