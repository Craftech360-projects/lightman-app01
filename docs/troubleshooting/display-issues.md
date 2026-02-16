---
title: Display Issues
description: Troubleshooting LIGHTMAN display app problems — blank screens, video codecs, MQTT triggers, content updates, provisioning, and Chromium compatibility.
---

# Display Issues

The LIGHTMAN display app is a React + Vite single-page application served at `/display/` on the CMS server. It runs in Chromium kiosk mode on each screen device and supports 12 built-in templates for media playback, HTML overlays, and interactive exhibits.

## Blank / White Screen on Samsung Tizen

**Symptom:** The Samsung display shows a blank white page or the Tizen "URL Launcher" splash screen instead of the LIGHTMAN display app.

**Diagnosis:**

```bash
# 1. Is the display app accessible from the server itself?
curl -o /dev/null -w "%{http_code}" http://localhost:3001/display/

# 2. Can the Samsung display reach the server?
# Use the Tizen debug console or SSH into the display
curl http://server-ip:3001/api/health
```

**Common causes:**

| Cause | Fix |
|-------|-----|
| URL Launcher not configured | Set the URL to `http://server-ip:3001/display/?deviceId=UUID&apiKey=KEY` in Tizen Settings > URL Launcher |
| DNS resolution failure | Use the server's IP address instead of a hostname (closed LAN has no DNS) |
| SSL/TLS error | LIGHTMAN uses plain HTTP on a closed LAN; ensure the URL starts with `http://`, not `https://` |
| Display app build missing | Run `cd display && npm run build` and restart the server |
| JavaScript error on load | Connect Tizen Remote DevTools to inspect console errors |

::: tip Tizen Remote Debugging
Enable developer mode on the Samsung display, then connect from a workstation:
```
chrome://inspect > Configure > DISPLAY_IP:9998
```
This gives you a full Chrome DevTools console for the Tizen browser.
:::

## Video Codec Not Supported

**Symptom:** Video templates show a black rectangle, a broken media icon, or play audio without video.

**Supported codecs by platform:**

| Platform | H.264 (AVC) | H.265 (HEVC) | VP8 | VP9 |
|----------|:-----------:|:-------------:|:---:|:---:|
| Samsung Tizen 3.0+ | Yes | Yes | Yes | No |
| LG webOS 3.0+ | Yes | Yes | No | No |
| Chromium 56+ (PC/RPi) | Yes | No | Yes | Yes |
| Windows (Edge/Chrome) | Yes | Depends | Yes | Yes |

::: warning H.265 on Chromium
Desktop Chromium does **not** support H.265 (HEVC) playback. If your content was encoded in H.265, re-encode it to H.264:
```bash
ffmpeg -i input.mp4 -c:v libx264 -crf 23 -c:a aac output.mp4
```
:::

**Best practice for maximum compatibility:**

```bash
# Encode to H.264 Baseline profile (safe for Chromium 56)
ffmpeg -i input.mp4 \
  -c:v libx264 -profile:v baseline -level 3.1 \
  -c:a aac -b:a 128k \
  -movflags +faststart \
  output.mp4
```

The `-profile:v baseline` and `-level 3.1` flags ensure compatibility with older Chromium versions found on Samsung Tizen and Raspberry Pi devices.

## MQTT Events Not Triggering Template

**Symptom:** An ESP32 sensor fires an event (button press, proximity enter) but the display does not react.

**How MQTT-triggered templates work:**

1. ESP32 publishes to `lightman/devices/{controllerId}/events`
2. Mosquitto forwards to the CMS server's MQTT client
3. Server sends a `hardware:event` message over the display WebSocket
4. Display app matches the event to a template trigger rule and switches content

**Diagnosis checklist:**

```bash
# 1. Is the MQTT broker running?
sudo systemctl status mosquitto

# 2. Is the event reaching the broker?
mosquitto_sub -t 'lightman/#' -v
# Trigger the sensor and watch for the message

# 3. Is the server connected to MQTT?
pm2 logs lightman-server | grep "MQTT"
# Should show "MQTT: connected" at startup

# 4. Is the display connected via WebSocket?
# Check Admin > Devices > [device] > Overview for "online" status
```

**Common fixes:**

| Issue | Fix |
|-------|-----|
| `MQTT_URL` not set in server `.env` | Add `MQTT_URL=mqtt://localhost:1883` and restart the server |
| Controller ID mismatch | The `controllerId` in the MQTT event must match the ID configured in the exhibit/template trigger |
| Display not subscribed to hardware events | The display must be assigned to the same site as the ESP32 controller |
| Trigger rule not configured | Admin > Exhibitions > [exhibit] > Triggers > add an MQTT trigger |

::: tip Testing Without Hardware
Simulate an ESP32 event using `mosquitto_pub`:
```bash
mosquitto_pub -t 'lightman/devices/test-sensor/events' \
  -m '{"type":"proximity:enter","controllerId":"test-sensor","timestamp":1708000000}'
```
:::

## Content Not Updating After Playlist Change

**Symptom:** You changed a playlist in the admin UI but the display still shows the old content.

**How content updates propagate:**

1. Admin saves playlist change via REST API
2. Server sends `playlist:updated` message over the display WebSocket
3. Display app receives the message and fetches the new playlist
4. Display transitions to the updated content

**Diagnosis:**

```bash
# 1. Is the display's WebSocket connected?
# Check Admin > Devices > [device] > Overview for "online" status

# 2. Check server logs for the WebSocket broadcast
pm2 logs lightman-server | grep "playlist:updated"
```

**Common causes:**

| Cause | Fix |
|-------|-----|
| Display WebSocket disconnected | Check network; display auto-reconnects |
| Playlist not assigned to device | Admin > Devices > [device] > Edit > assign the playlist |
| Content file not uploaded | Check Admin > Content for upload status; verify files exist in `server/storage/uploads/` |
| Browser cache | Hard refresh the display (Ctrl+Shift+R) or restart the kiosk via the agent |

::: warning Debounced Saves
Playlist item changes in the admin UI are debounced by **800ms**. If you make rapid changes, wait a moment for the save to complete before expecting the display to update.
:::

## "Device Not Provisioned" Error

**Symptom:** The display app shows a "Device not provisioned" message instead of content.

The display app needs a device ID and API key to authenticate with the server. These are provided via URL query parameters.

**Fix:**

```
http://server-ip:3001/display/?deviceId=DEVICE_UUID&apiKey=DEVICE_API_KEY
```

1. Get the device UUID and API key from Admin > Devices > [device] > Details
2. Update the display's URL Launcher or kiosk startup command with the correct parameters
3. Reload the display

::: tip Agent-Based Provisioning
If the LIGHTMAN agent is running on the device, it can provision the display automatically. The agent writes the device credentials to a local file that the display app reads on startup. Check `agent/state.json` for `deviceId` and `apiKey` fields.
:::

## ES2015 Compatibility Errors on Old Chromium

**Symptom:** The display app crashes with JavaScript syntax errors on Samsung Tizen or older Chromium (version 56 and below).

::: danger Critical Constraint
The LIGHTMAN display app must be compatible with **Chromium 56** (ES2015). The following JavaScript features must **never** appear in client-side code:
- Optional chaining: `obj?.prop`
- Nullish coalescing: `value ?? default`
- `Array.prototype.at()`
- `Object.hasOwn()`
- Top-level `await`
- `String.prototype.replaceAll()`
:::

**If you see syntax errors:**

1. **Check the build output** -- The Vite build should transpile to ES2015 via the legacy plugin
   ```bash
   cd display && npm run build
   # Inspect dist/assets/*.js for modern syntax
   ```

2. **Check for untranspiled dependencies** -- Some npm packages ship modern JavaScript
   ```bash
   # Search for optional chaining in the build output
   grep -r '?\.' display/dist/assets/*.js
   ```

3. **Verify the Vite config** includes the legacy plugin:
   ```typescript
   // display/vite.config.ts should include:
   import legacy from '@vitejs/plugin-legacy'

   plugins: [
     legacy({ targets: ['chrome 56'] })
   ]
   ```

**If a dependency cannot be transpiled**, replace it with an ES2015-compatible alternative or add it to Vite's `optimizeDeps.include` for pre-bundling.

## Still Stuck?

1. Connect to the display via remote debugging (Tizen: port 9998, desktop Chromium: `--remote-debugging-port=9222`)
2. Check the browser console for JavaScript errors
3. Verify the display app build: `cd display && npm run build && ls -la dist/`
4. See [Logs & Diagnostics](./logs-diagnostics) for all log access methods
