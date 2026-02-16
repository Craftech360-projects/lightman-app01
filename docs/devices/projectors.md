---
title: Projector Setup (PJLink)
description: Controlling projectors via PJLink Class 1 protocol in LIGHTMAN.
---

# Projector Setup (PJLink)

LIGHTMAN controls projectors using the **PJLink Class 1** protocol, an
industry-standard TCP-based protocol for projector management. Projectors
do not run apps directly -- they display the output of a connected Windows
PC via HDMI.

## Supported Projectors

Any PJLink Class 1 compatible projector works with LIGHTMAN, including:

| Model | Type | Notes |
|-------|------|-------|
| Epson EB-PU2220B | Installation projector | High brightness |
| Epson 800B/810E | Laser projector | Long lamp life |

## Architecture

```
Windows PC ──HDMI──> Projector
    |                    |
    |                    |
  Agent WS ───> LIGHTMAN Server ───TCP:4352───> PJLink
```

The Windows PC runs the display app in Chrome kiosk mode. The projector is
just a "dumb screen" that shows the PC's HDMI output. The server controls the
projector directly via PJLink for power management and status monitoring.

## PJLink Protocol Overview

PJLink is a text-based command/response protocol over TCP port 4352:

- **Connection:** Server opens a TCP socket to the projector
- **Authentication:** Optional MD5 challenge-response (password-based)
- **Commands:** Sent as ASCII strings terminated by `\r`
- **Timeout:** 5 seconds per command

## Supported Commands

| Command | PJLink Code | Description |
|---------|-------------|-------------|
| Power On | `%1POWR 1` | Starts lamp warm-up (~30 seconds) |
| Power Off | `%1POWR 0` | Starts cooling cycle (~60-90 seconds) |
| Query Power | `%1POWR ?` | Returns power state |
| Select Input | `%1INPT <code>` | Switch to specified input |
| Mute On | `%1AVMT 31` | Shutter close (hide image + mute audio) |
| Mute Off | `%1AVMT 30` | Shutter open (show image + unmute audio) |
| Query Lamp Hours | `%1LAMP ?` | Returns lamp usage in hours |
| Query Error Status | `%1ERST ?` | Returns fan/lamp/temp/filter/cover/other errors |
| Query Name | `%1NAME ?` | Returns projector name |

### Power State Values

| Value | State | Description |
|-------|-------|-------------|
| `0` | Off | Projector is powered off |
| `1` | On | Projector is on and projecting |
| `2` | Cooling | Lamp is cooling down after power-off |
| `3` | Warm-up | Lamp is warming up after power-on |

### Input Source Codes

| Code | Input |
|------|-------|
| `11` | RGB 1 |
| `12` | RGB 2 |
| `21` | Video |
| `31` | HDMI 1 |
| `32` | HDMI 2 |

### Error Status Format

The `%1ERST ?` response is a 6-character string where each character
represents the status of a component (0=OK, 1=warning, 2=error):

```
Position: Fan  Lamp  Temp  CoverOpen  Filter  Other
Example:  0    0     0     0          0       0       = all OK
Example:  0    2     1     0          0       0       = lamp error, temp warning
```

## PJLink Authentication

If the projector has password authentication enabled, LIGHTMAN supports MD5
challenge-response authentication:

1. Server connects to the projector
2. Projector sends greeting: `PJLINK 1 <random-challenge>`
3. Server computes: `MD5(challenge + password)`
4. Server prepends the hash to the command before sending

If no authentication is required, the projector sends `PJLINK 0` and commands
are sent without a hash prefix.

::: tip Password Setup
Set the PJLink password on the projector's web interface or OSD menu. Then
store it in the device config in LIGHTMAN (see Configuration below).
:::

## 5-Minute Status Polling

The LIGHTMAN server runs a **projector monitor** that polls all registered
projectors every 5 minutes:

1. Queries each projector for power state, lamp hours, and error status
2. Updates the device's `config` JSONB with:
   - `projector_power`: current power state (`on`, `off`, `cooling`, `warmup`)
   - `projector_lamp_hours`: total lamp usage in hours
   - `projector_error`: error status string
3. Generates alerts for:
   - **Lamp hours > 3,000**: Medium severity warning
   - **Lamp hours > 4,000**: High severity warning
   - **Error status non-zero**: High severity alert

The polling interval is configured in `server/src/services/projectorMonitor.ts`
as `POLL_INTERVAL = 5 * 60 * 1000` (5 minutes).

## Configuration in LIGHTMAN

When registering a projector device, set the `type` to `projector` and include
PJLink connection details in the device `config` JSONB:

```json
{
  "pjlink_host": "192.168.1.130",
  "pjlink_port": 4352,
  "pjlink_password": "myProjectorPassword"
}
```

| Field | Required | Default | Description |
|-------|----------|---------|-------------|
| `pjlink_host` | Yes | -- | IP address of the projector |
| `pjlink_port` | No | `4352` | TCP port for PJLink (standard: 4352) |
| `pjlink_password` | No | `null` | PJLink authentication password |

::: warning PJLink Host Required
Power commands (`POST /api/devices/:id/power`) for projector-type devices will
return a `400 PJLINK_NOT_CONFIGURED` error if `pjlink_host` is not set in the
device config.
:::

## Power Control from Admin UI

### Powering On a Projector

1. Go to **Devices** > select the projector
2. Click **Power** > **Power On**
3. The server sends `%1POWR 1` via PJLink
4. The projector begins its warm-up cycle (~30 seconds)
5. Status changes from `off` to `warmup` to `on`

### Powering Off a Projector

1. Click **Power** > **Power Off**
2. The server sends `%1POWR 0` via PJLink
3. The projector begins its cooling cycle (~60-90 seconds)
4. Status changes from `on` to `cooling` to `off`

::: danger Never Cut Power During Cooling
Projectors with traditional lamps require airflow during the cooling cycle.
Cutting power while the lamp is cooling can cause lamp explosion or
significantly reduce lamp lifespan. Always wait for the cooling cycle to
complete before cutting mains power.
:::

### Power Sequencing

For installations where a projector is paired with a Windows PC, the
recommended power sequence is:

**Power ON:**
1. Wake the Windows PC via Wake-on-LAN (30-second boot)
2. Wait 60 seconds for PC to fully boot
3. Send PJLink `%1POWR 1` to projector (30-second warm-up)
4. Send PJLink `%1INPT 31` to select HDMI input
5. PC has already loaded the display app in Chrome kiosk mode

**Power OFF:**
1. Send PJLink `%1POWR 0` to projector (starts cooling)
2. Wait 90 seconds for cooling cycle to complete
3. Send shutdown command to Windows PC via agent

LIGHTMAN's scheduler handles this sequencing automatically during daily
power-on/off schedules.

## REST API

### Power Command

```bash
# Power on
curl -X POST http://192.168.1.10:3001/api/devices/<projector-id>/power \
  -H "Authorization: Bearer <jwt>" \
  -H "Content-Type: application/json" \
  -d '{"action": "power_on"}'

# Power off
curl -X POST http://192.168.1.10:3001/api/devices/<projector-id>/power \
  -H "Authorization: Bearer <jwt>" \
  -H "Content-Type: application/json" \
  -d '{"action": "power_off"}'

# Restart (sends power_off, then requires manual power_on after cooling)
curl -X POST http://192.168.1.10:3001/api/devices/<projector-id>/power \
  -H "Authorization: Bearer <jwt>" \
  -H "Content-Type: application/json" \
  -d '{"action": "restart"}'
```

### Response

```json
{
  "success": true,
  "data": {
    "message": "PJLink 'power_on' sent to projector",
    "device_id": "...",
    "action": "power_on",
    "pjlink_result": "OK"
  }
}
```

### Error Responses

| Code | Error | Cause |
|------|-------|-------|
| 400 | `PJLINK_NOT_CONFIGURED` | `pjlink_host` not set in device config |
| 502 | `PJLINK_ERROR` | Projector did not respond or returned an error |

## Lamp Hours Monitoring

The projector monitor tracks lamp hours and generates alerts at configurable
thresholds:

| Lamp Hours | Alert Severity | Action |
|------------|----------------|--------|
| < 3,000 | None | Normal operation |
| 3,000 - 4,000 | Medium | Plan lamp replacement |
| > 4,000 | High | Replace lamp soon |

Lamp hours are stored in the device config as `projector_lamp_hours` and
displayed in the device detail page in the admin UI.

::: tip Laser Projectors
Laser projectors (like the Epson 800B/810E) have much longer light source
lifespans (20,000+ hours) and do not need lamp replacement. The hour tracking
is still useful for maintenance scheduling.
:::

## Troubleshooting

### PJLink connection timeout

- Verify the projector is powered on and connected to the network
- Ping the projector: `ping 192.168.1.130`
- Check TCP port 4352 is open: `nc -zv 192.168.1.130 4352`
- Verify the projector's PJLink feature is enabled in its web interface

### Authentication failed

- Check the `pjlink_password` in the device config matches the projector's
  PJLink password
- Some projectors have separate passwords for web interface and PJLink --
  use the PJLink-specific password
- Try with `pjlink_password: null` if authentication is disabled

### Projector shows "cooling" for too long

- The cooling cycle is typically 60-90 seconds
- If it persists, the projector may have a fan error (check `%1ERST ?`)
- Do not send additional power commands during cooling

### Status shows "unknown"

- The projector may be unreachable or responding with unexpected data
- Check network connectivity and PJLink port accessibility
- Verify the projector firmware supports PJLink Class 1
