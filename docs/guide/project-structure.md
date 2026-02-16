---
title: Project Structure
description: Monorepo layout and directory guide for the LIGHTMAN codebase.
---

# Project Structure

LIGHTMAN is organized as a monorepo with four main packages and shared tooling at the root level.

## Top-Level Layout

```
App01/
├── display/          # React display app (runs on screens)
├── server/           # Express CMS server
├── admin/            # React admin UI
├── agent/            # Node.js device agent
├── docs/             # VitePress documentation (this site)
├── demo-media/       # Sample media files for testing
├── setup.sh          # Initial setup script
├── dev.sh            # Development launcher (starts all services)
├── package.json      # Root orchestration scripts
├── PRD.md            # Product requirements document
├── DEVICE-DELIVERY.md # Device delivery checklist
└── README.md         # Project readme
```

## `display/` -- Display App

The display application runs in kiosk-mode browsers on Samsung Tizen, LG webOS, Windows, and Raspberry Pi devices. Built with **React + Vite + TailwindCSS v4**, compiled to ES5 for Chromium 56 compatibility.

```
display/
├── src/
│   ├── app/              # Route pages (4 routes)
│   ├── components/       # Template components (12 templates)
│   ├── lib/              # Config, API client, WebSocket client
│   └── main.tsx          # Application entry point
├── public/               # Static assets
├── vite.config.ts        # Vite configuration (ES5 target, polyfills)
├── tsconfig.json         # TypeScript configuration
├── tailwind.config.ts    # TailwindCSS configuration
└── package.json          # Dependencies (React 19, mqtt, vite)
```

Key files:
- `src/lib/config.ts` -- Device provisioning (localStorage + URL query params)
- `src/lib/ws.ts` -- WebSocket client for real-time playlist updates
- `src/components/` -- 12 display templates (image, video, HTML overlay, split-screen, etc.)

## `server/` -- CMS Server

The backend API built with **Express 4 + TypeScript 5 + Knex.js + PostgreSQL**. Handles authentication, content management, device orchestration, and hardware integrations.

```
server/
├── src/
│   ├── routes/           # 17 route files (REST API endpoints)
│   ├── services/         # 10 services (WS, MQTT, scheduler, PJLink, DALI, etc.)
│   ├── middleware/        # Auth, error handling, rate limiting
│   ├── lib/              # Database config, Knex instance, helpers
│   └── index.ts          # Server entry point
├── migrations/           # 13 Knex migration files (16 tables)
├── seeds/                # Database seed files
├── storage/              # Uploaded media files (created at runtime)
├── backups/              # Database backups (created at runtime)
├── .env.example          # Environment variable template
├── knexfile.ts           # Knex configuration
├── tsconfig.json         # TypeScript configuration
├── vitest.config.ts      # Test configuration
└── package.json          # Dependencies (Express, Knex, pg, ws, mqtt, zod)
```

Key directories:
- `src/routes/` -- REST endpoints: auth, devices, content, playlists, exhibitions, schedules, users, sites, floors, groups, alerts, audit logs, health, storage, screenshots, agent commands, agent updates, device logs
- `src/services/` -- Long-running services: `displayWs` (device WebSocket), `adminWs` (admin WebSocket), `agentWs` (agent WebSocket), `mqttClient`, `scheduler`, `offlineDetector`, `alertMonitor`, `auditLog`, `pjlink`, `dali`
- `migrations/` -- Incremental schema changes: `001_initial` through `013_agent_versions`

## `admin/` -- Admin UI

The administration interface built with **React 19 + Vite + TailwindCSS v4 + React Router + Zustand + React Query**. In production, the built files are served by the Express server.

```
admin/
├── src/
│   ├── pages/            # 16 page components
│   ├── components/       # 9 UI components (tables, dialogs, gauges, etc.)
│   ├── stores/           # 3 Zustand stores (auth, UI, notifications)
│   ├── hooks/            # Custom hooks (useAgentHealth, etc.)
│   ├── lib/              # API client, agent API, utilities
│   ├── App.tsx           # Root component with routing
│   └── main.tsx          # Application entry point
├── public/               # Static assets
├── vite.config.ts        # Vite configuration
├── tsconfig.json         # TypeScript configuration
└── package.json          # Dependencies (React 19, React Router, Zustand, React Query)
```

Key files:
- `src/stores/auth.ts` -- JWT storage in sessionStorage, auto-refresh logic
- `src/lib/api.ts` -- Axios-like fetch wrapper with auth headers and 401 retry
- `src/lib/agentApi.ts` -- Agent-specific API calls (commands, health, screenshots)
- `src/components/AgentTab.tsx` -- Device agent control panel with health gauges and command dialog

## `agent/` -- Device Agent

The agent is a **Node.js + TypeScript** daemon that runs on each display machine, providing health monitoring, remote command execution, kiosk management, and OTA updates.

```
agent/
├── src/
│   ├── commands/         # Command handlers (power, display, kiosk, screenshot, rpi, network)
│   ├── services/         # Core services (WsClient, HealthMonitor, CommandExecutor, Provisioning, KioskManager)
│   ├── lib/              # Config loader, logger, types, updater, watchdog, rpi, winService
│   └── index.ts          # Agent entry point
├── agent.config.json     # Default configuration file
├── install-linux.sh      # Linux systemd installer
├── uninstall-linux.sh    # Linux uninstaller
├── install-windows.ps1   # Windows service installer
├── uninstall-windows.ps1 # Windows service uninstaller
├── install-rpi.sh        # Raspberry Pi installer
├── lightman-agent.service # systemd unit file
├── tsconfig.json         # TypeScript configuration
├── vitest.config.ts      # Test configuration
└── package.json          # Dependencies (ws, systeminformation, zod)
```

Key files:
- `agent.config.json` -- JSON configuration (server URL, device slug, health interval, log level)
- `src/services/WsClient.ts` -- Persistent WebSocket connection to the CMS server with auto-reconnect
- `src/services/HealthMonitor.ts` -- Periodic system health collection (CPU, memory, disk, GPU temp)
- `src/services/KioskManager.ts` -- Chromium kiosk process management with crash-loop detection
- `src/lib/updater.ts` -- OTA update handler (download, SHA-256 verify, atomic install, rollback)
- `src/lib/watchdog.ts` -- Self-healing watchdog (memory pressure, disk space, kiosk health)

## `docs/` -- Documentation

This documentation site, built with **VitePress**. Run `npm run docs:dev` from the root to start the dev server.

```
docs/
├── .vitepress/
│   ├── config.ts         # VitePress configuration (nav, sidebar, search)
│   └── theme/            # Custom theme overrides
├── guide/                # Getting started guides
├── security/             # Security documentation
├── api/                  # API reference pages
├── server/               # Server-specific docs
├── admin/                # Admin UI docs
├── display/              # Display app docs
├── agent/                # Agent docs
├── devices/              # Device setup guides
├── index.md              # Homepage
└── package.json          # VitePress dependency
```

## Root `package.json` Scripts

The root `package.json` provides orchestration scripts that delegate to the individual packages:

```json
{
  "scripts": {
    "dev": "bash dev.sh",
    "setup": "bash setup.sh",
    "dev:display": "cd display && npm run dev",
    "dev:admin": "cd admin && npm run dev",
    "dev:server": "cd server && npm run dev",
    "dev:agent": "cd agent && npm run dev",
    "build": "npm run build:display && npm run build:admin && npm run build:server && npm run build:agent && npm run build:docs",
    "migrate": "cd server && npm run migrate",
    "seed": "cd server && npm run seed",
    "test": "cd display && npx vitest run && cd ../agent && npx vitest run",
    "docs:dev": "cd docs && npm run dev",
    "docs:build": "cd docs && npm run build"
  }
}
```

::: tip Build Order
The `build` script runs packages sequentially: display, admin, server, agent, docs. The admin and display builds are independent, but the server build must run before production deployment since it serves the admin UI's built files.
:::
