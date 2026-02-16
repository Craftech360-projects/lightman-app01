---
title: Device Setup Overview
description: Supported device types, lifecycle, and connection methods in LIGHTMAN.
---

# Device Setup Overview

LIGHTMAN manages a heterogeneous fleet of display devices, projectors, and
controllers across a closed-LAN museum network. This section covers every
device type supported, from registration through daily operation.

## Supported Device Types

| Type | DB Value | Typical Hardware | Connection |
|------|----------|------------------|------------|
| Samsung Tizen | `samsung_display` | QB13R, QB24C, QM32C, QM43BT, QM55BT | URL Launcher + SSSP REST API |
| LG webOS | `lg_display` | 86BH5F, 105TR5WP | IPK package + RS-232 |
| Windows PC | `windows_pc` | Dell Pro Max Micro FCM2250, Dell Pro Micro QCM1250 | Chrome kiosk + LIGHTMAN Agent |
| Raspberry Pi | `raspberry_pi` | RPi 4, RPi 5 | Chromium kiosk + LIGHTMAN Agent |
| Projector | `projector` | Epson EB-PU2220B, Epson 800B/810E | PJLink Class 1 (via connected PC) |
| Samsung SSSP | `samsung_display` | Samsung commercial displays with SSSP API | REST API (server-side) |
| ESP32 MCU | `esp32_mcu` | Custom monophone, button panel, proximity sensor | MQTT |
| DALI Lighting | `lighting_dali` | DALI-compatible fixtures via gateway | TCP/IP to DALI gateway |
| Generic Browser | Any | Any device with a modern browser | URL pointed at display app |

## Device Lifecycle

Every device in LIGHTMAN follows the same five-stage lifecycle:

```mermaid
flowchart LR
    A[Create] --> B[Provision]
    B --> C[Connect]
    C --> D[Monitor]
    D --> E[Manage]
    E --> D
```

### 1. Create

An administrator registers the device in the admin UI (or via the REST API).
The system generates a UUID, an API key, and optionally a slug and pairing
code. The device starts with status `offline`.

### 2. Provision

The device receives its credentials (device ID + API key) through one of
three methods: URL parameters, slug-based pairing, or manual configuration.
See [Provisioning](./provisioning) for details.

### 3. Connect

Once provisioned, the device establishes persistent connections to the server:

- **Display App** connects via WebSocket at `/ws?apiKey=<key>`
- **LIGHTMAN Agent** connects via WebSocket at `/ws/agent?apiKey=<key>`
- **ESP32 controllers** connect via MQTT at `mqtt://<server>:1883`
- **SSSP displays** are polled by the server via REST (no outbound connection)
- **Projectors** are controlled by the server via PJLink TCP

### 4. Monitor

The server continuously tracks device health:

- **Heartbeats** from the display app (every 30 seconds)
- **Health reports** from the agent (CPU, memory, disk, temperature)
- **SSSP polling** every 60 seconds for Samsung displays
- **PJLink polling** every 5 minutes for projectors
- **Offline detection** triggers alerts after missed heartbeats

### 5. Manage

Operators manage devices through the admin UI:

- Power on/off/restart
- Deploy content and playlists
- Change display URL or assigned app
- Send agent commands (screenshot, kiosk restart, system update)
- View logs and health history

## Connection Architecture

```mermaid
flowchart TB
    subgraph Server["LIGHTMAN Server :3001"]
        WS_D["/ws — Display WS"]
        WS_A["/ws/agent — Agent WS"]
        WS_ADMIN["/ws/admin — Admin WS"]
        REST["REST API"]
        MQTT["Mosquitto :1883"]
        PJLINK["PJLink Client"]
        SSSP["SSSP Client"]
    end

    subgraph Displays["Display Devices"]
        T[Samsung Tizen]
        L[LG webOS]
        W[Windows PC - Chrome]
        R[Raspberry Pi - Chromium]
    end

    subgraph Agents["Agent Instances"]
        WA[Windows Agent]
        RA[RPi Agent]
        LA[Linux Agent]
    end

    subgraph HW["Hardware"]
        P[Projectors]
        S[Samsung SSSP]
        E[ESP32 MCUs]
    end

    subgraph Admin["Admin UI"]
        AU[Admin Browser]
    end

    T -->|WebSocket| WS_D
    L -->|WebSocket| WS_D
    W -->|WebSocket| WS_D
    R -->|WebSocket| WS_D

    WA -->|WebSocket| WS_A
    RA -->|WebSocket| WS_A
    LA -->|WebSocket| WS_A

    AU -->|WebSocket| WS_ADMIN
    AU -->|HTTP| REST

    E -->|MQTT| MQTT

    PJLINK -->|TCP :4352| P
    SSSP -->|HTTP :8001| S
```

## Connection Methods Summary

| Method | Protocol | Direction | Used By |
|--------|----------|-----------|---------|
| Display WebSocket | `ws://<server>:3001/ws` | Device &rarr; Server | All display devices |
| Agent WebSocket | `ws://<server>:3001/ws/agent` | Agent &rarr; Server | Windows PC, RPi, Linux |
| MQTT | `mqtt://<server>:1883` | Bidirectional | ESP32 controllers |
| PJLink | TCP port 4352 | Server &rarr; Projector | Epson projectors |
| SSSP REST | HTTP port 8001 | Server &rarr; Display | Samsung commercial displays |
| Admin WebSocket | `ws://<server>:3001/ws/admin` | Admin &rarr; Server | Admin UI |

## Power Control Methods

Different device types use different protocols for power management:

| Device Type | Power On | Power Off | Restart |
|-------------|----------|-----------|---------|
| Samsung Tizen | WoL / SSSP | SSSP REST / MDC | SSSP REST |
| LG webOS | WoL / RS-232 | RS-232 | RS-232 |
| Windows PC | Wake-on-LAN | Agent `system:shutdown` | Agent `system:reboot` |
| Raspberry Pi | WoL (if supported) | Agent `system:shutdown` | Agent `system:reboot` |
| Projector | PJLink `%1POWR 1` | PJLink `%1POWR 0` | Power cycle |

## Network Requirements

All devices and the server must be on the same closed LAN. Required ports:

| Port | Protocol | Service |
|------|----------|---------|
| 3001 | TCP | HTTP + WebSocket (server) |
| 1883 | TCP | MQTT broker |
| 4352 | TCP | PJLink projector control |
| 8001 | TCP | Samsung SSSP REST API |
| 1515 | TCP | Samsung MDC control |
| 9 | UDP | Wake-on-LAN |

::: tip Closed-LAN Deployment
LIGHTMAN is designed for air-gapped networks. All assets (HTML, JS, CSS,
fonts, media) are served from the local server. There is no internet
dependency.
:::

## Next Steps

- [Register a device](./registration) in the admin UI
- [Provision credentials](./provisioning) on the device
- Set up a specific device type:
  - [Samsung Tizen](./samsung-tizen)
  - [LG webOS](./lg-webos)
  - [Windows PC](./windows-pc)
  - [Raspberry Pi](./raspberry-pi)
  - [Projectors (PJLink)](./projectors)
  - [Samsung SSSP](./samsung-sssp)
