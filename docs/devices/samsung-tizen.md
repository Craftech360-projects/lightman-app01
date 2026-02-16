---
title: Samsung Tizen Displays
description: Setting up Samsung commercial displays with LIGHTMAN.
---

# Samsung Tizen Displays

Samsung commercial displays (QB, QM series) use the Tizen operating system
with a built-in Chromium-based browser. LIGHTMAN uses the **URL Launcher**
feature to load the display app directly on the screen.

## Supported Models

| Model | Size | Features |
|-------|------|----------|
| QB13R / QB13R-T | 13" | Touch variant available (-T) |
| QB24C | 24" | Standard signage |
| QM32C | 32" | Standard signage |
| QM43BT | 43" | Standard signage |
| QM55BT | 55" | Standard signage |

Any Samsung commercial display with URL Launcher support will work.

## URL Launcher Setup

### One-Time Configuration

This is done physically on each display (or remotely via Samsung MDC):

1. Power on the display
2. Navigate to **Menu** > **Settings** > **System** > **Play Via**
3. Select **URL Launcher**
4. Open **URL Launcher Settings**
5. Enter the display URL:

```
http://192.168.1.10:3001/display?deviceId=<uuid>&apiKey=<key>
```

6. Press **Done** or **Save**
7. Restart the display

::: tip Getting the URL
Copy the device ID and API key from the admin UI after
[registering the device](./registration). The admin UI provides a
ready-to-paste URL on the device detail page.
:::

### Boot Behavior

After configuration, every time the display powers on:

1. Tizen OS boots (~30 seconds)
2. URL Launcher automatically opens the built-in Chromium browser
3. The browser loads the configured URL from the LIGHTMAN server
4. The display app renders full-screen with no browser chrome
5. The app connects via WebSocket and starts sending heartbeats

## Chromium Browser Capabilities

| Feature | Support |
|---------|---------|
| HTML5 | 94% of spec |
| ES6 JavaScript | 97% supported |
| CSS3 | Full support |
| Video H.264 | Hardware accelerated, up to 4K |
| Video H.265/HEVC | Hardware accelerated, up to 4K |
| Video VP8/VP9 | Supported (WebM) |
| WebSocket | Supported |
| localStorage | 5MB maximum |
| Touch | Supported on -T models |
| Hardware-accelerated transforms | Supported |

## Known Limitations

### Frozen Chromium Version

Samsung **never updates** the Chromium version on a given display model. The
browser version is frozen at the time the display firmware is released. This
means:

- **No optional chaining** (`?.`) -- not available in Chromium 56
- **No nullish coalescing** (`??`) -- not available in Chromium 56
- **No ES2017+ features** unless polyfilled
- All LIGHTMAN display code uses `var`, `indexOf()`, and explicit null checks
  for backward compatibility

::: danger Chromium 56 Constraint
The display app is compiled to be Chromium 56 safe. When writing custom
templates or modifying display code, never use `?.`, `??`, `Array.flat()`,
`Object.fromEntries()`, or other post-ES2016 syntax in client-side code.
:::

### 5MB localStorage Limit

Older Samsung models limit `localStorage` to 5MB. The display app uses
localStorage only for:

- Device ID and API key (a few hundred bytes)
- Cached configuration (typically under 10KB)

Do not store large data in localStorage on these devices.

### No 4K Images

The display app runs at 1920x1080 resolution. Only **videos** play at 4K
resolution (hardware decoded). Images are rendered at 1080p regardless of
source resolution.

### Single Tab Only

URL Launcher opens a single browser tab. There is no multi-tab support. The
display app is a single-page application that handles all navigation
internally.

### Limited GPU

Avoid heavy CSS animations and complex shader effects. Use CSS
`transform: translate3d()` and `opacity` transitions for hardware
acceleration. Avoid `filter`, `backdrop-filter`, and complex `box-shadow`
animations.

### No CORS Origin Header

Samsung Tizen browsers may not send a standard `Origin` header with requests.
The LIGHTMAN server is configured to allow cross-origin requests without
requiring an origin header.

## Power Management

Samsung commercial displays support power control via the **MDC (Multiple
Display Control)** protocol over TCP port 1515.

| Action | Method | Protocol |
|--------|--------|----------|
| Power ON | Wake-on-LAN magic packet | UDP port 9 |
| Power ON | Samsung MDC command | TCP port 1515 |
| Power OFF | Samsung MDC command `0x11` | TCP port 1515 |
| Input Switch | Samsung MDC command | TCP port 1515 |
| Volume Control | Samsung MDC command | TCP port 1515 |
| Reboot | Samsung MDC command | TCP port 1515 |

### MDC Protocol

The MDC protocol sends binary commands over TCP:

```
[Header][Command][Display ID][Data Length][Data][Checksum]
```

The LIGHTMAN server routes power commands through the device route. When you
send `POST /api/devices/:id/power` for a `samsung_display` device that has an
SSSP host configured, the server uses the SSSP REST API. Otherwise, it falls
back to the default WebSocket-based command.

### Wake-on-LAN

To use Wake-on-LAN for powering on Samsung displays:

1. Enable **Network Standby** on the display:
   - Menu > Settings > General > Network > Network Standby > **On**
2. Register the display's MAC address in LIGHTMAN
3. Use `POST /api/devices/:id/power` with `{ "action": "wake" }`

::: warning Network Standby Required
If Network Standby is disabled, the display's NIC shuts off completely during
standby and cannot receive WoL packets.
:::

## Screen Orientation

Samsung commercial displays support rotating the output:

1. **Menu** > **OnScreen Display** > **Orientation** > **Landscape** or **Portrait**
2. The display rotates the output; the app should detect orientation via CSS
   media queries or JavaScript `screen.orientation`

::: tip
For portrait installations, use CSS `@media (orientation: portrait)` to adjust
layouts. The LIGHTMAN templates are responsive and handle both orientations.
:::

## Remote Control Lockdown

For public installations, disable the IR remote to prevent visitors from
changing settings:

1. **Menu** > **Settings** > **System** > **Change PIN** (set a custom PIN)
2. **Menu** > **Settings** > **General** > **External Device Manager** > **Device Connection Manager**
3. Lock down input sources and menu access

Alternatively, use MDC to remotely lock the display controls.

## Configuration in LIGHTMAN

When registering a Samsung Tizen display, set the device `config` JSONB to
include network and SSSP information:

```json
{
  "sssp_host": "192.168.1.20",
  "sssp_port": 8001
}
```

This enables:

- Server-side SSSP polling for status updates (every 60 seconds)
- SSSP-based power control from the admin UI
- Firmware and model info displayed in the device detail page

See [Samsung SSSP](./samsung-sssp) for full details on the SSSP REST API
integration.

## Troubleshooting

### Display shows a black screen after URL Launcher loads

- Verify the server is reachable: try `http://<server>:3001/health` from a
  browser on the same network
- Check that the URL in URL Launcher Settings is correct (no trailing spaces)
- Verify the device ID and API key are valid

### Display shows "Web page not available"

- The server may not be running or the IP address is wrong
- Check network connectivity from the display (Menu > Settings > Network)
- Ensure the display is on the correct VLAN/subnet

### Content does not update

- Check WebSocket connectivity in the admin UI (device should show as "online")
- Restart URL Launcher: press and hold the power button > select Restart
- Clear the browser cache: Menu > Settings > Support > Self Diagnosis > Reset Smart Hub

### Video playback stutters

- Verify the video codec (H.264 or H.265 recommended for hardware acceleration)
- Reduce video bitrate if the network is congested
- Avoid 4K image slideshows (images are software-rendered at 1080p)
