---
title: LG webOS Displays
description: Setting up LG webOS commercial displays with LIGHTMAN.
---

# LG webOS Displays

LG commercial displays run webOS, a Linux-based operating system with a
built-in Chromium browser. Unlike Samsung Tizen (which uses URL Launcher), LG
uses **IPK packages** -- installable web applications that run locally on the
display.

## Supported Models

| Model | Size | Features |
|-------|------|----------|
| LG 86BH5F | 86" | Ultra-stretch display |
| LG 105TR5WP | 105" | All-in-one LED |

Any LG webOS signage display with SI Server support will work.

## Key Difference from Samsung Tizen

| Aspect | Samsung Tizen | LG webOS |
|--------|--------------|----------|
| App Loading | URL-based (browser loads URL every boot) | Package-based (IPK installed locally) |
| Offline Resilience | Requires server on every boot | App shell runs even if server is briefly down |
| Update Method | Change URL or force reload | Push new IPK version |
| App Format | Standard web page | IPK package (similar to .deb) |

The LG approach gives better offline resilience: the app shell runs locally on
the display and fetches content from the server. If the server is briefly
unavailable, the app shows cached content instead of a blank screen.

## IPK App Deployment

### Building the IPK Package

The LIGHTMAN display app is packaged as an IPK using the LG webOS IDE or CLI
tools:

1. **Install the webOS CLI** (from the LG developer site, cached on the LAN
   for offline use):

   ```bash
   # Install ares-cli tools
   npm install -g @aspect-build/aspect-ares-cli
   ```

2. **Package the display app** into an IPK:

   ```bash
   ares-package ./display/out --output ./dist/lightman-display.ipk
   ```

3. **Host the IPK** on the LIGHTMAN server at a known URL:

   ```
   http://192.168.1.10:3001/static/lightman-display.ipk
   ```

### Installing via SI Server

1. On the LG display, navigate to:
   - **Settings** > **EZ Setting** > **SI Server Setting**
2. Set **Application Launch Mode** to **Local**
3. Set the server URL:

   ```
   http://192.168.1.10:3001/static/lightman-display.ipk
   ```

4. The display downloads and installs the IPK
5. Restart the display to launch the app

### Installing via CLI (for development)

```bash
# Discover the display on the network
ares-setup-device --list

# Install the IPK
ares-install --device <display-name> lightman-display.ipk

# Launch the app
ares-launch --device <display-name> com.lightman.display
```

## Configuring the Server URL

Once the IPK is installed, the app needs to know where the LIGHTMAN server is.
Configure this using URL parameters appended to the app's launch URL, or
embed the server URL in the IPK build.

### Option 1: URL Parameters (Recommended)

If the LG display supports URL-based launch (newer models), configure:

```
http://192.168.1.10:3001/display?deviceId=<uuid>&apiKey=<key>
```

### Option 2: Embed in IPK Build

For older models, embed the server URL in the app configuration during the
build process. Edit `appinfo.json` in the IPK source:

```json
{
  "id": "com.lightman.display",
  "version": "1.0.0",
  "type": "web",
  "main": "index.html",
  "largeIcon": "icon_130.png",
  "vendor": "LIGHTMAN",
  "serverUrl": "http://192.168.1.10:3001"
}
```

## Chromium Version Compatibility

LG **never updates** the Chromium version for a given webOS release:

| webOS Version | Chromium | Year | Notes |
|--------------|----------|------|-------|
| webOS 2.x | Chromium 34 | Legacy | Very limited -- avoid |
| webOS 3.0+ | Chromium 38+ | Legacy | Better but still old |
| webOS 4.x | Chromium 53 | 2018 | Decent ES6 support |
| webOS 5.x | Chromium 68 | 2020 | Good modern support |
| webOS 6.x | Chromium 79+ | 2021+ | Nearly full modern support |

::: warning Code for the Oldest
Your display app code must work on the **oldest deployed Chromium version**.
If you have any webOS 4.x displays, target Chromium 53. Follow the same
Chromium 56 safe coding practices described in
[Samsung Tizen](./samsung-tizen#known-limitations).
:::

## Power Control

LG commercial displays support power control via **RS-232** serial commands:

| Action | Method | Protocol |
|--------|--------|----------|
| Power ON | RS-232 command or Web Triggers API | Serial / HTTP |
| Power OFF | RS-232 command or Web Triggers `ScreenOff` | Serial / HTTP |
| Screen On/Off | Web Triggers API via POST | HTTP |

### RS-232 Serial Control

RS-232 is the most reliable method for commercial LG display installations:

- **Baud rate:** 9600
- **Data bits:** 8
- **Parity:** None
- **Stop bits:** 1

```
Power ON:  ka 00 01\r
Power OFF: ka 00 00\r
```

Where `00` is the display ID (use `00` for broadcast to all displays in a
daisy chain).

### RS-232-to-IP Adapter

For network-based control, use an RS-232-to-IP serial adapter:

1. Connect the adapter to the display's RS-232 port
2. Configure the adapter with a static IP on the LAN
3. LIGHTMAN connects to the adapter via TCP and sends RS-232 commands
   over the network

### Web Triggers API

Newer LG webOS displays expose an HTTP API for basic control:

```bash
# Screen off
curl -X POST http://192.168.1.50:8080/api/screen/off

# Screen on
curl -X POST http://192.168.1.50:8080/api/screen/on
```

## webOS Signage Mode

For permanent installations, enable signage mode to lock down the display:

1. **Settings** > **General** > **Signage Mode** > **On**
2. This disables:
   - Home button on the remote
   - USB media playback prompt
   - Software update notifications
3. Set a **lock password** to prevent unauthorized settings changes

### SI Server Configuration

| Setting | Value |
|---------|-------|
| Application Launch Mode | Local |
| Fully Qualified Domain Name | `192.168.1.10` |
| Application Type | IPK |
| Server URL | `http://192.168.1.10:3001/static/lightman-display.ipk` |

## Configuration in LIGHTMAN

When registering an LG webOS display, set the device type to `lg_display`.
Optionally set RS-232 adapter details in the config:

```json
{
  "rs232_host": "192.168.1.51",
  "rs232_port": 4001,
  "display_id": "00"
}
```

## Troubleshooting

### IPK fails to install

- Verify the IPK file is accessible from the display's network
- Check that the display has enough storage (Settings > General > Storage)
- Re-package the IPK and verify the `appinfo.json` is valid

### App launches but shows blank screen

- Check network connectivity: Settings > Network > Wired Connection
- Verify the server URL is reachable from the display
- Check the app's embedded server URL configuration

### Display does not respond to RS-232 commands

- Verify cable wiring (TX/RX may need to be crossed)
- Check baud rate settings match (9600, 8N1)
- Try broadcast ID `00` if the specific display ID is unknown
- If using RS-232-to-IP, verify the adapter's IP and port

### Content is stale or not updating

- Check WebSocket connectivity in the admin UI
- Restart the app: Settings > General > Reset to Initial Settings (app only)
- Re-install the IPK with the latest version
