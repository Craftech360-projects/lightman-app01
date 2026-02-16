---
title: Device Provisioning
description: Three methods for getting credentials onto a LIGHTMAN device.
---

# Device Provisioning

After a device is [registered](./registration) in the admin UI, it needs to
receive its credentials (device ID and API key) so it can authenticate with
the server. LIGHTMAN supports three provisioning methods.

## Method 1: URL Parameters (Simplest)

Pass the device ID and API key directly in the display URL as query
parameters. This is the recommended method for Samsung Tizen and LG webOS
displays where you configure a URL once.

### URL Format

```
http://<server>:3001/display?deviceId=<uuid>&apiKey=<key>
```

### Example

```
http://192.168.1.10:3001/display?deviceId=3f7c8a2e-1b9d-4e5f-a6c2-8d4e7f9b1a3c&apiKey=a1b2c3d4e5f6...
```

### How It Works

1. The display app reads `deviceId` and `apiKey` from the URL query string
2. It stores them in `localStorage` for persistence across reboots
3. On subsequent boots, the app loads credentials from `localStorage`
   (the URL parameters are only needed for the first load)
4. The app uses these credentials for all API calls and WebSocket connections

::: tip Chromium 56 Compatibility
The URL parameter parsing code uses `var` declarations and `indexOf()` instead
of optional chaining (`?.`) or nullish coalescing (`??`). This ensures
compatibility with Samsung Tizen displays running Chromium 56 or older.
:::

### Best For

- Samsung Tizen displays (configured via URL Launcher)
- LG webOS displays (configured in the IPK app or SI Server URL)
- Any device where you can set a URL once

## Method 2: Slug-Based Pairing

For devices where you do not want to paste a long URL with credentials, use
slug-based pairing. The device navigates to a short URL and displays a 6-digit
pairing code that the admin confirms.

### Flow

```mermaid
sequenceDiagram
    participant D as Device
    participant S as Server
    participant A as Admin UI

    D->>S: GET /api/devices/provision/:slug
    alt IP matches registered device IP
        S-->>D: { deviceId, apiKey }
        Note over D: Auto-provisioned!
    else IP does not match
        S-->>D: { requiresPairing: true, code: "482901" }
        Note over D: Display shows pairing code
        D->>S: GET /api/devices/provision/:slug/status?code=482901
        Note over D: Polling every 3 seconds...
        A->>S: POST /api/devices/provision/:slug/pair { code: "482901" }
        Note over S: Admin confirms code
        S-->>D: { deviceId, apiKey }
        Note over D: Provisioned!
    end
```

### Step by Step

1. **Navigate the device** to `http://<server>:3001/display?slug=<device-slug>`
2. The display app calls `GET /api/devices/provision/:slug`
3. **If the device's IP matches** the registered IP address, the server
   returns credentials immediately (auto-provision)
4. **If the IP does not match**, the server generates a 6-digit pairing code
   (valid for 10 minutes) and returns `{ requiresPairing: true, code: "482901" }`
5. The device displays the pairing code on screen
6. The device polls `GET /api/devices/provision/:slug/status?code=482901`
   every few seconds
7. The admin sees the pairing code on the device screen and confirms it in the
   admin UI via `POST /api/devices/provision/:slug/pair`
8. On the next poll, the device receives its `deviceId` and `apiKey`

### Pairing Code Details

- 6 numeric digits (e.g., `482901`)
- Expires after 10 minutes
- Generated server-side using `Math.random()` (sufficient for a closed LAN)
- Cleared from the database once the admin confirms pairing

### Best For

- Devices where typing a full UUID+API key URL is impractical
- Bulk provisioning where an admin walks the floor with a laptop
- Situations where device IP addresses are not pre-assigned

## Method 3: Manual Agent Configuration

For devices running the LIGHTMAN Agent (Windows PCs, Raspberry Pis, Linux
machines), configure the credentials directly in the agent's environment file.

### Configuration File

Edit the agent's `.env` file at the install location:

::: code-group

```ini [Linux / Raspberry Pi]
# /opt/lightman/agent/.env
LIGHTMAN_SERVER_URL=ws://192.168.1.10:3001/ws/agent
LIGHTMAN_DEVICE_ID=3f7c8a2e-1b9d-4e5f-a6c2-8d4e7f9b1a3c
LIGHTMAN_API_KEY=a1b2c3d4e5f6...
```

```ini [Windows]
# C:\Program Files\Lightman\Agent\.env
LIGHTMAN_SERVER_URL=ws://192.168.1.10:3001/ws/agent
LIGHTMAN_DEVICE_ID=3f7c8a2e-1b9d-4e5f-a6c2-8d4e7f9b1a3c
LIGHTMAN_API_KEY=a1b2c3d4e5f6...
```

:::

### How It Works

1. The agent reads `LIGHTMAN_DEVICE_ID` and `LIGHTMAN_API_KEY` from the `.env`
   file on startup
2. It connects to the server WebSocket at the configured URL, passing the API
   key as a query parameter
3. The server verifies the API key against the device's `config->>'apiKey'`
4. Once authenticated, the agent begins sending health reports and accepting
   commands

### Best For

- Windows PCs with the LIGHTMAN Agent installed
- Raspberry Pi devices with the LIGHTMAN Agent
- Any Linux machine running the agent as a systemd service

## Choosing a Provisioning Method

| Method | Devices | Difficulty | Security |
|--------|---------|------------|----------|
| URL Parameters | Samsung Tizen, LG webOS, generic browser | Easy -- paste URL once | API key visible in URL (acceptable on closed LAN) |
| Slug-Based Pairing | Any display device | Medium -- requires admin confirmation | Pairing code shown on screen, credentials never in URL |
| Manual Agent Config | Windows PC, Raspberry Pi, Linux | Easy -- edit `.env` file | Credentials in file on disk |

## Security Considerations

::: warning Closed-LAN Only
All three provisioning methods transmit credentials over unencrypted HTTP on
the local network. This is acceptable for a closed-LAN deployment where the
network is physically secured.

If LIGHTMAN is deployed on a network with untrusted participants, enable TLS
via the nginx reverse proxy and use HTTPS/WSS URLs for all provisioning.
:::

- **URL parameters**: The API key appears in the URL, which may be logged by
  reverse proxies. On a closed LAN this is acceptable.
- **Slug-based pairing**: Credentials are never embedded in a URL. The pairing
  code is ephemeral (10-minute expiry).
- **Manual config**: The `.env` file should have restricted permissions
  (`chmod 600` on Linux, NTFS ACLs on Windows).

## Verifying Provisioning

After provisioning, verify the device is connected:

1. Go to **Devices** in the admin UI
2. Find the device -- its status should change from `offline` to `online`
3. The `last_seen` timestamp should be recent
4. For agent-connected devices, the `agent_connected` field should be `true`
