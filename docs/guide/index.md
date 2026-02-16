---
title: Overview
description: What is LIGHTMAN and how its components fit together.
---

# Overview

**LIGHTMAN** is a Museum & Experience Center Content Management System built for the Wipro museum. It manages displays, content playlists, device health, lighting, and projectors across an entire venue from a single platform.

LIGHTMAN is designed for **closed-LAN deployments** with no internet access. All assets, media, and application code are served from a local server. Devices communicate over the local network via HTTP, WebSockets, and MQTT.

## Architecture

```mermaid
graph TB
    subgraph Admin["Admin Workstation"]
        AdminUI["Admin UI<br/>(React 19 + Vite)"]
    end

    subgraph Server["CMS Server"]
        Express["Express API<br/>Port 3401"]
        PG[(PostgreSQL)]
        Storage["File Storage<br/>(SSD)"]
        MQTT["MQTT Broker<br/>(Mosquitto)"]
    end

    subgraph Devices["Display Devices"]
        Display1["Display App<br/>(React + Vite)"]
        Display2["Display App"]
        DisplayN["Display App"]
    end

    subgraph Agents["Device Agents"]
        Agent1["Agent<br/>(Node.js)"]
        Agent2["Agent"]
        AgentN["Agent"]
    end

    subgraph Hardware["Hardware Integrations"]
        PJLink["PJLink Projectors"]
        DALI["DALI/DMX Lighting"]
        ESP32["ESP32 Sensors"]
        SSSP["Samsung SSSP"]
    end

    AdminUI -->|"REST + WS /ws/admin"| Express
    Display1 -->|"REST + WS /ws"| Express
    Display2 -->|"REST + WS"| Express
    DisplayN -->|"REST + WS"| Express
    Agent1 -->|"WS /ws/agent"| Express
    Agent2 -->|"WS"| Express
    AgentN -->|"WS"| Express
    Express --> PG
    Express --> Storage
    Express -->|"PJLink TCP"| PJLink
    Express -->|"TCP Gateway"| DALI
    Express -->|"REST Polling"| SSSP
    ESP32 -->|"MQTT Publish"| MQTT
    MQTT --> Express
```

## Components

LIGHTMAN consists of four main components, each living in its own directory within the monorepo:

### Display App (`display/`)

The display application runs on each screen device (Samsung Tizen, LG webOS, Windows PC, Raspberry Pi). It is a **React + Vite** single-page application compiled to ES5-compatible JavaScript for Chromium 56 compatibility.

- Connects to the CMS server via WebSocket for real-time playlist updates
- Supports 12 built-in templates (image, video, HTML overlay, split-screen, etc.)
- Operates in offline mode with locally cached content when the server is unreachable
- Can be provisioned via URL query parameters (`?deviceId=xxx&apiKey=yyy`)

### CMS Server (`server/`)

The backend is an **Express 4 + TypeScript** application using **Knex.js** for database access and **PostgreSQL** for persistence. It runs on port 3401 (production) or 3001 (legacy references).

- 17 route files covering devices, content, playlists, exhibitions, schedules, users, sites, alerts, and more
- 10 services: display WebSocket, admin WebSocket, agent WebSocket, MQTT client, scheduler, offline detector, alert monitor, audit logger, PJLink controller, DALI controller
- 16 database tables managed through 13 migrations
- JWT authentication for admin users, API key authentication for devices
- Role-based access control with four roles: `super_admin`, `site_admin`, `content_manager`, `operator`

### Admin UI (`admin/`)

The administration interface is a **React 19 + Vite** single-page application using **TailwindCSS v4**, **React Router**, **Zustand** for state management, and **React Query** for server state.

- 16 pages covering dashboard, devices, content, playlists, exhibitions, schedules, users, and agent management
- Real-time device health monitoring via WebSocket push
- Agent control panel with remote commands, screenshots, and health gauges
- Auto JWT refresh (14-minute background cycle with 401 retry)
- Production build: 563KB JS + 43KB CSS, served by Express in production

### Agent (`agent/`)

The agent is a **Node.js + TypeScript** daemon that runs on each display machine. It communicates with the CMS server over a persistent WebSocket connection.

- Health monitoring: CPU, memory, disk, GPU temperature, network interfaces
- Remote commands: power control, display brightness, kiosk management, screenshots
- Kiosk management with crash-loop detection and automatic restart
- OTA updates with SHA-256 verification, atomic swap installation, and rollback
- Log forwarding to the server in 30-second batches
- Watchdog: self-healing for high memory, high disk, kiosk crashes, and WebSocket disconnects
- Platform support: Linux (systemd), Windows (node-windows service), Raspberry Pi (hardware monitoring)

## Integrations

| Integration | Protocol | Purpose |
|---|---|---|
| **PJLink Projectors** | TCP (PJLink v1) | Power on/off, input switching, lamp hour queries, 5-minute status polling |
| **DALI/DMX Lighting** | TCP (via gateway) | Scene recall, dimming, color temperature control |
| **MQTT Sensors** | MQTT (Mosquitto) | ESP32 sensor triggers (motion, proximity) for interactive exhibits |
| **Samsung SSSP** | REST API | Power control and status polling for Samsung Smart Signage Platform displays |

## Deployment Model

::: tip Closed-LAN Architecture
LIGHTMAN is designed to run on an isolated local network with no internet gateway. All application code, media assets, and dependencies are stored on the server's SSD and served to devices over the LAN.
:::

- **Server**: Single Ubuntu 22.04 machine running PostgreSQL, the CMS server (Express), and optionally Mosquitto
- **Devices**: Display screens running the display app in Chromium kiosk mode, each with an agent daemon
- **Admin**: Operator workstations access the admin UI through a web browser on the same LAN
- **No CDN, no cloud**: All static assets (JS, CSS, media files) are served from the server's local filesystem
- **Backup**: Automated PostgreSQL dumps and media file backup scripts are included

## Test Coverage

The project maintains **238 automated tests** across two suites:

- **143 server tests** (Vitest + supertest): middleware, routes, and service integration
- **95 agent tests** (Vitest): commands, services, and platform modules
