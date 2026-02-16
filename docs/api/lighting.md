---
title: Lighting (DALI)
---

# Lighting API

Control DALI-compatible lighting fixtures connected to devices. Each device must have DALI gateway configuration in its `config` JSONB column. All lighting commands are audit-logged.

## Endpoints

### `POST /api/lighting/:deviceId/scene`

Activate a DALI lighting scene on a group.

**Auth:** JWT required -- `super_admin`, `site_admin`, or `content_manager`

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `deviceId` | UUID | Target device ID |

**Request body:**

```json
{
  "group": 0,
  "scene": 5
}
```

| Field | Type | Constraints | Description |
|---|---|---|---|
| `group` | integer | 0--15 | DALI group number |
| `scene` | integer | 0--15 | Scene number to activate |

**Response:**

```json
{
  "success": true,
  "data": { "success": true }
}
```

If DALI is not configured for the device:

```json
{
  "success": true,
  "data": { "success": false, "error": "DALI not configured for this device" }
}
```

---

### `POST /api/lighting/:deviceId/dim`

Set the dimming level for a DALI address.

**Auth:** JWT required -- `super_admin`, `site_admin`, or `content_manager`

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `deviceId` | UUID | Target device ID |

**Request body:**

```json
{
  "address": 1,
  "level": 75
}
```

| Field | Type | Constraints | Description |
|---|---|---|---|
| `address` | integer | >= 0 | DALI short address |
| `level` | number | 0--100 | Brightness percentage |

**Response:**

```json
{
  "success": true,
  "data": { "success": true }
}
```

---

### `POST /api/lighting/:deviceId/color-temp`

Set the color temperature for a DALI address (tunable white fixtures).

**Auth:** JWT required -- `super_admin`, `site_admin`, or `content_manager`

**Path parameters:**

| Param | Type | Description |
|---|---|---|
| `deviceId` | UUID | Target device ID |

**Request body:**

```json
{
  "address": 1,
  "kelvin": 4000
}
```

| Field | Type | Constraints | Description |
|---|---|---|---|
| `address` | integer | >= 0 | DALI short address |
| `kelvin` | number | 2700--6500 | Color temperature in Kelvin |

**Response:**

```json
{
  "success": true,
  "data": { "success": true }
}
```

## Notes

- The DALI client is created per device using the `config` JSONB field (expects `dali_host`, `dali_port`, etc.).
- If the device does not have DALI configured, commands return `{ "success": false, "error": "DALI not configured" }` with HTTP 200.
- All three commands perform site access checks -- users can only control lighting for devices in their assigned sites.

## Errors

| Code | Condition |
|---|---|
| 401 | Missing or invalid JWT |
| 403 | Insufficient role or no site access |
| 404 | Device not found |
| 422 | Validation error (out-of-range values) |
