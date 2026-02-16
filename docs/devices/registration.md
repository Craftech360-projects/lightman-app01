---
title: Device Registration
description: How to register a new device in the LIGHTMAN admin UI.
---

# Device Registration

Before a device can connect to LIGHTMAN, it must be registered in the system.
Registration creates a device record in the database with a unique ID, API
key, and configuration object.

## Creating a Device in the Admin UI

1. Log in to the admin UI at `http://<server>:3001/admin`
2. Navigate to **Devices** in the sidebar
3. Click **Add Device**
4. Fill in the required fields (see below)
5. Click **Create**

The system generates a UUID (`id`), an API key, and sets the initial status to
`offline`.

## Required Fields

| Field | Type | Description |
|-------|------|-------------|
| `mac_address` | String | Device MAC address in `XX:XX:XX:XX:XX:XX` format. Must be unique across all devices. |
| `site_id` | UUID | The site this device belongs to. Required for all devices. |
| `type` | Enum | One of: `samsung_display`, `lg_display`, `windows_pc`, `raspberry_pi`, `projector`, `esp32_mcu`, `lighting_dali` |

## Optional Fields

| Field | Type | Description |
|-------|------|-------------|
| `display_name` | String | Human-readable name shown in the admin UI (e.g., "Lobby Video Wall"). Defaults to hostname or MAC address. |
| `hostname` | String | Device hostname on the network. |
| `ip_address` | String | Static IP address. Used for auto-provisioning by IP match. |
| `capabilities` | String[] | Array of capability tags (e.g., `["touch", "audio"]`). |

## What Gets Generated

When you create a device, the server automatically generates:

### UUID

A standard v4 UUID that uniquely identifies the device across the system. This
is the `id` field in the `devices` table and is used in all API calls.

```
Example: 3f7c8a2e-1b9d-4e5f-a6c2-8d4e7f9b1a3c
```

### API Key

A 64-character hex string generated from 32 random bytes. This key is stored
in the device's `config` JSONB column and is the device's authentication
credential for all API and WebSocket connections.

```
Example: a1b2c3d4e5f6...  (64 hex characters)
```

::: warning API Key Security
The API key is only returned in the creation response. It is stored in the
device's `config` JSONB column as `config->>'apiKey'`. If you lose the key, you
must generate a new one by updating the device config.
:::

### Initial Status

All newly created devices start with `status: 'offline'`. The status changes
to `online` once the device connects and sends its first heartbeat.

## Device Types Explained

| Type | Use Case |
|------|----------|
| `samsung_display` | Samsung Tizen commercial displays (QB, QM series). Also used for Samsung SSSP-enabled panels. |
| `lg_display` | LG webOS commercial signage displays. |
| `windows_pc` | Dell or other Windows PCs running Chrome/Edge in kiosk mode with the LIGHTMAN agent. |
| `raspberry_pi` | Raspberry Pi 4 or 5 running Chromium in kiosk mode with the LIGHTMAN agent. |
| `projector` | Epson or other PJLink-compatible projectors. Controlled via a connected Windows PC. |
| `esp32_mcu` | ESP32 microcontrollers for monophones, button panels, and proximity sensors. Connected via MQTT. |
| `lighting_dali` | DALI lighting fixtures controlled through a TCP/IP gateway. |

## REST API

You can also create devices programmatically via the REST API.

### `POST /api/devices`

**Authentication:** JWT (admin user with `super_admin` or `site_admin` role)

**Request Body:**

```json
{
  "mac_address": "AA:BB:CC:DD:EE:FF",
  "site_id": "550e8400-e29b-41d4-a716-446655440000",
  "type": "samsung_display",
  "display_name": "Lobby Video Wall",
  "hostname": "lobby-vw-01",
  "ip_address": "192.168.1.20",
  "capabilities": ["video", "touch"]
}
```

**Response (201 Created):**

```json
{
  "success": true,
  "data": {
    "id": "3f7c8a2e-1b9d-4e5f-a6c2-8d4e7f9b1a3c",
    "mac_address": "AA:BB:CC:DD:EE:FF",
    "site_id": "550e8400-e29b-41d4-a716-446655440000",
    "type": "samsung_display",
    "display_name": "Lobby Video Wall",
    "hostname": "lobby-vw-01",
    "ip_address": "192.168.1.20",
    "status": "offline",
    "config": {
      "apiKey": "a1b2c3d4e5f6..."
    },
    "created_at": "2026-02-16T10:30:00.000Z",
    "updated_at": "2026-02-16T10:30:00.000Z"
  }
}
```

## Validation Rules

The server validates all input with Zod schemas:

- `mac_address` must match the pattern `XX:XX:XX:XX:XX:XX` (hex pairs separated by colons)
- `mac_address` must be unique (a `23505` constraint violation returns a `409 Conflict` error)
- `site_id` must be a valid UUID referencing an existing site
- `type` must be one of the allowed enum values

## Site Access Control

Device creation is gated by site access:

- **Super admins** can create devices in any site
- **Site admins** can only create devices in sites they have access to (checked via `site_ids` on their user record)
- **Content managers** and **operators** cannot create devices

## After Registration

Once a device is registered, the next step is **provisioning** -- getting the
device ID and API key onto the physical device so it can authenticate with the
server.

See [Provisioning](./provisioning) for the three available methods.
