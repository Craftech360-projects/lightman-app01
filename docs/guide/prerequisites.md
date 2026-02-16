---
title: Prerequisites
description: Software and hardware requirements for running LIGHTMAN.
---

# Prerequisites

Before setting up LIGHTMAN, ensure the following software is installed on your development or production machine.

## Required Software

| Software | Version | Purpose |
|---|---|---|
| **Node.js** | 20+ (LTS recommended) | Runtime for server, agent, and build tools |
| **npm** | 10+ (ships with Node.js 20) | Package management |
| **PostgreSQL** | 14+ | Primary database |
| **Git** | 2.30+ | Source code management |

::: tip Node.js Version
The setup script (`setup.sh`) will verify that Node.js 20 or later is installed and exit with an error if the version is too old. Use [nvm](https://github.com/nvm-sh/nvm) or [fnm](https://github.com/Schniz/fnm) to manage Node.js versions.
:::

## Optional Software

| Software | Version | Purpose |
|---|---|---|
| **Mosquitto** | 2.0+ | MQTT broker for ESP32 sensor triggers |
| **nginx** | 1.18+ | Reverse proxy with TLS termination (production) |
| **PM2** | 5+ | Process manager for production deployments |

## Operating System Support

### Linux (Production)

**Ubuntu 22.04 LTS** is the recommended production operating system. The deployment scripts (`systemd` unit files, `logrotate` configuration, `nginx` reverse proxy config) are all tested on Ubuntu.

Other Debian-based distributions should work without modification. RHEL/Fedora-based distributions will require adapting the systemd service file paths.

### macOS (Development)

macOS is fully supported for local development. Install PostgreSQL via Homebrew:

```bash
brew install postgresql@16 node
brew services start postgresql@16
```

### Windows (Agent Only)

The LIGHTMAN agent can run on Windows display machines using the `node-windows` service wrapper. The CMS server and admin UI are not tested on Windows and should run on Linux or macOS.

The agent installer script for Windows is located at `agent/install-windows.ps1`.

## Device-Specific Requirements

### Samsung Tizen (URL Launcher)

For deploying the display app to Samsung Tizen commercial displays:

- **Tizen Studio** with the TV Extensions SDK (optional, only needed for `.wgt` packaging)
- Samsung display firmware with **URL Launcher** app support
- The display app URL is configured in the Samsung display's URL Launcher settings

::: info
Most deployments simply point the Samsung URL Launcher at the display app URL (e.g., `http://server-ip:3401/display?deviceId=xxx&apiKey=yyy`) and do not require Tizen Studio at all.
:::

### Samsung SSSP

Samsung Smart Signage Platform (SSSP) displays are controlled via REST API polling from the CMS server. No special tooling is required beyond network access to the display's management interface.

### Raspberry Pi

For Raspberry Pi display devices:

- **Raspbian Bookworm** (or later)
- Chromium browser (pre-installed on Raspbian Desktop)
- The agent installer script is at `agent/install-rpi.sh`
- GPU temperature and throttle detection are supported via `vcgencmd`

### LG webOS

LG commercial displays with webOS support loading URLs directly via the built-in browser or the webOS Signage platform. No additional tooling is required.

## Network Requirements

LIGHTMAN runs on a **closed LAN** with no internet access. Ensure the following ports are available on the server machine:

| Port | Protocol | Service |
|---|---|---|
| **3401** | TCP | CMS Server (HTTP + WebSocket) |
| **1883** | TCP | MQTT broker (Mosquitto, if used) |
| **5432** | TCP | PostgreSQL (localhost only, unless remote access needed) |

::: warning Firewall
In production, only ports 3401 and 1883 should be exposed on the LAN interface. PostgreSQL should be bound to `localhost` or protected by firewall rules.
:::

## Hardware Recommendations

### Server

| Component | Minimum | Recommended |
|---|---|---|
| CPU | 2 cores | 4+ cores |
| RAM | 4 GB | 8+ GB |
| Storage | 50 GB SSD | 256+ GB SSD (for media files) |
| Network | 100 Mbps | 1 Gbps |

### Display Devices

Any device capable of running Chromium 56 or later in kiosk mode. The display app is compiled to ES5 for maximum compatibility. Typical devices include:

- Samsung Tizen commercial displays (2016+)
- LG webOS commercial displays
- Windows PCs with Chrome/Chromium
- Raspberry Pi 3B+ or later with Raspbian
