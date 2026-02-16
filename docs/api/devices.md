---
title: Devices API
description: Device management endpoints — CRUD, power control, provisioning, and configuration.
---

# Devices API

Manage display devices, projectors, and IoT hardware. All routes are under `/api/devices`.

## Endpoints

| Method | Path                               | Auth        | Description                |
|--------|-------------------------------------|-------------|----------------------------|
| GET    | `/api/devices`                      | JWT         | List devices by site       |
| POST   | `/api/devices`                      | JWT (admin) | Register a new device      |
| GET    | `/api/devices/:id`                  | JWT         | Get device details         |
| PUT    | `/api/devices/:id`                  | JWT (admin) | Update device              |
| DELETE | `/api/devices/:id`                  | JWT (super) | Delete device              |
| GET    | `/api/devices/:id/config`           | API key     | Get device config          |
| POST   | `/api/devices/:id/power`            | JWT         | Send power command         |
| GET    | `/api/devices/provision/:slug`      | None        | Start provisioning         |
| GET    | `/api/devices/provision/:slug/status`| None       | Poll pairing status        |
| POST   | `/api/devices/provision/:slug/pair` | JWT         | Confirm pairing            |

---

### `GET /api/devices`

List devices filtered by site, with optional status, type, and floor filters.

**Auth:** JWT Bearer (any role)

**Query parameters:**

| Parameter  | Type   | Required | Description                |
|------------|--------|----------|----------------------------|
| `site_id`  | UUID   | Yes      | Filter by site             |
| `status`   | string | No       | `online`, `offline`, `error` |
| `type`     | string | No       | Device type (see below)    |
| `floor_id` | UUID   | No       | Filter by floor            |

**Device types:** `samsung_display`, `lg_display`, `windows_pc`, `projector`, `raspberry_pi`, `esp32_mcu`, `lighting_dali`

**Response (200):**

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "mac_address": "AA:BB:CC:DD:EE:FF",
      "site_id": "uuid",
      "display_name": "Lobby Screen 1",
      "type": "samsung_display",
      "status": "online",
      "app_name": "Welcome Display",
      "app_template_type": "media-wall",
      ...
    }
  ]
}
```

Results include joined `app_name` and `app_template_type` from the assigned app.

---

### `POST /api/devices`

Register a new device. Generates a unique 64-character hex API key stored in `config.apiKey`.

**Auth:** JWT Bearer (`super_admin`, `site_admin`)

**Request body:**

```json
{
  "mac_address": "AA:BB:CC:DD:EE:FF",
  "site_id": "uuid",
  "type": "samsung_display",
  "hostname": "lobby-screen-1",
  "display_name": "Lobby Screen 1",
  "capabilities": ["video", "touch"],
  "ip_address": "192.168.1.100"
}
```

| Field          | Type     | Required | Validation                          |
|----------------|----------|----------|-------------------------------------|
| `mac_address`  | string   | Yes      | Format `XX:XX:XX:XX:XX:XX`         |
| `site_id`      | UUID     | Yes      | Must be accessible to user          |
| `type`         | string   | Yes      | One of the device types enum        |
| `hostname`     | string   | No       | Device hostname                     |
| `display_name` | string   | No       | Defaults to hostname or MAC         |
| `capabilities` | string[] | No       | Device capability tags              |
| `ip_address`   | string   | No       | Static IP address                   |

**Response (201):** Full device record including `config.apiKey`.

**Errors:** `409 CONFLICT` if MAC address already exists.

---

### `GET /api/devices/:id`

Get full device details with floor name and app info via LEFT JOIN.

**Auth:** JWT Bearer (any role, site-scoped)

**Response (200):**

```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "mac_address": "AA:BB:CC:DD:EE:FF",
    "display_name": "Lobby Screen 1",
    "type": "samsung_display",
    "status": "online",
    "floor_name": "Ground Floor",
    "app_name": "Welcome Display",
    "app_template_type": "media-wall",
    "agent_connected": true,
    "agent_version": "1.2.0",
    ...
  }
}
```

---

### `PUT /api/devices/:id`

Update device metadata, position, config, or app assignment.

**Auth:** JWT Bearer (`super_admin`, `site_admin`)

**Request body:**

```json
{
  "display_name": "Updated Name",
  "floor_id": "uuid",
  "type": "projector",
  "x_position": 150,
  "y_position": 300,
  "status": "online",
  "config": { "brightness": 80 },
  "app_id": "uuid"
}
```

| Field          | Type           | Required | Description                      |
|----------------|----------------|----------|----------------------------------|
| `display_name` | string         | No       | Human-readable name              |
| `floor_id`     | UUID or null   | No       | Assigned floor                   |
| `type`         | string         | No       | Device type enum                 |
| `x_position`   | integer or null| No       | X coordinate on floor map        |
| `y_position`   | integer or null| No       | Y coordinate on floor map        |
| `config`       | object         | No       | Merged with existing JSONB config|
| `status`       | string         | No       | `online`, `offline`, `error`     |
| `app_id`       | UUID or null   | No       | Assigned app (triggers navigate) |

When `app_id` changes, the server sends a `command:navigate` WebSocket message to the device. Setting `app_id` to `null` sends `command:idle`. Config updates are merged (not replaced) using PostgreSQL `config || ?::jsonb`.

**Response (200):** Updated device record.

---

### `DELETE /api/devices/:id`

Hard delete a device and CASCADE remove group memberships.

**Auth:** JWT Bearer (`super_admin` only)

**Response (200):**

```json
{ "success": true, "data": { "message": "Device deleted successfully" } }
```

---

### `GET /api/devices/:id/config`

Get the device configuration shaped for the display client. Used during device boot.

**Auth:** API key Bearer (device must match `:id`)

**Response (200):**

```json
{
  "success": true,
  "data": {
    "device": {
      "id": "uuid",
      "name": "Lobby Screen 1",
      "apiKey": "64-char-hex"
    },
    "assignedApp": {
      "appId": "uuid",
      "templateType": "media-wall",
      "instanceId": "uuid",
      "url": "/apps/media-wall/uuid",
      "config": { ... }
    }
  }
}
```

---

### `POST /api/devices/:id/power`

Send a power command to a device. Routing depends on device type and agent status.

**Auth:** JWT Bearer (`super_admin`, `site_admin`, `operator`)

**Request body:**

```json
{
  "action": "power_off"
}
```

| Field    | Type   | Required | Values                                    |
|----------|--------|----------|-------------------------------------------|
| `action` | string | Yes      | `power_on`, `power_off`, `restart`, `wake` |

**Routing logic:**

| Condition              | Method              | Description                      |
|------------------------|---------------------|----------------------------------|
| `action === 'wake'`    | Wake-on-LAN         | Sends magic packet to MAC        |
| `type === 'projector'` | PJLink TCP          | PJLink protocol command          |
| `type === 'samsung_display'` | SSSP REST    | Samsung SSSP API call            |
| `agent_connected`      | Agent WebSocket     | `system:shutdown` or `system:reboot` |
| Default                | Display WebSocket   | `command:idle`, `command:activate`, or `command:reload` |

**Response (200):**

```json
{
  "success": true,
  "data": {
    "message": "Power command 'restart' sent to device",
    "device_id": "uuid",
    "action": "restart",
    "delivered": true
  }
}
```

---

## Provisioning Endpoints

These endpoints support zero-touch and pairing-code device provisioning. They do not require authentication (except the admin pair confirmation).

### `GET /api/devices/provision/:slug`

Start the provisioning flow. If the request IP matches the device's registered IP, auto-provision occurs. Otherwise, a 6-digit pairing code is generated (expires in 10 minutes).

**Response (auto-provision):**

```json
{ "deviceId": "uuid", "apiKey": "64-char-hex" }
```

**Response (pairing required):**

```json
{ "requiresPairing": true, "code": "482901" }
```

### `GET /api/devices/provision/:slug/status?code=482901`

Poll for pairing completion. Returns credentials once an admin confirms the code.

**Response (still waiting):**

```json
{ "paired": false }
```

**Response (paired):**

```json
{ "deviceId": "uuid", "apiKey": "64-char-hex" }
```

### `POST /api/devices/provision/:slug/pair`

Admin confirms a pairing code displayed on the device screen.

**Auth:** JWT Bearer (any role)

**Request body:**

```json
{ "code": "482901", "ip_address": "192.168.1.100" }
```

**Response (200):**

```json
{ "success": true, "deviceId": "uuid" }
```
