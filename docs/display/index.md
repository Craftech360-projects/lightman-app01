---
title: Display App Overview
description: Architecture and usage of the LIGHTMAN Display App — a React + Vite application that renders content on museum screens.
---

# Display App Overview

The LIGHTMAN Display App is a **React + Vite** single-page application that runs on museum display screens. It renders content using configurable templates and connects to the CMS server for real-time updates.

## Architecture

```
display/
  src/
    App.tsx                    # Root component — URL parsing, provisioning gate
    main.tsx                   # Entry point — mounts React to #root
    index.css                  # TailwindCSS v4 styles
    lib/
      config.ts                # Device credentials (localStorage) + env config
      ws.ts                    # WebSocketManager singleton — connect, reconnect, queue
      mqtt.ts                  # MqttManager singleton — ESP32 hardware events
      types.ts                 # All TypeScript interfaces (configs, events, MQTT)
      templates.ts             # Template registry (12 slugs, metadata)
      cache.ts                 # IndexedDB cache (configs, playlists, content)
      offlineCache.ts          # Generic IDB cache with in-memory fallback
      preload.ts               # Media preloader (images + videos, concurrency limit)
      browser-compat.ts        # Chromium version detection + capability checks
      polyfills.ts             # Chromium 56 polyfills (Array.flat, AbortController, etc.)
    components/
      core/
        AppShell.tsx           # Outer shell — config fetch, WS commands, error boundary
        LoadingScreen.tsx      # Full-screen loading indicator
        ErrorScreen.tsx        # Error display with auto-retry countdown
        IdleScreen.tsx         # Idle overlay (image or video)
        VideoPlayer.tsx        # Video element wrapper (loop, fit, error handling)
        ImageSlide.tsx         # Full-screen image with object-fit
        TransitionLayer.tsx    # Fade/slide transitions between content
      interactive/
        InteractiveMap.tsx     # Hotspot map for NavMapTemplate
        MediaViewer.tsx        # Lightbox viewer for MediaExplorerTemplate
      TemplateRouter.tsx       # Maps templateType string to template component
      ProvisioningScreen.tsx   # Device pairing flow (slug-based or query params)
    templates/                 # 10 template components (see templates.md)
    hooks/
      useWebSocket.ts          # React hook wrapping wsManager
      useMqtt.ts               # MQTT hooks: useMonophone, useButtonPanel, useProximity
      useIdleTimer.ts          # Inactivity + schedule-based idle detection
      useHeartbeat.ts          # Periodic heartbeat reporting to server
      useLogger.ts             # Structured client-side logging
      useWatchdog.ts           # Crash detection + page reload
      usePerformanceMonitor.ts # Memory + frame rate monitoring
```

## How It Works

The Display App follows a linear boot sequence:

```mermaid
flowchart TD
    A[Browser loads /display/device-slug] --> B{Credentials in localStorage?}
    B -->|No| C[Check URL query params]
    C -->|Has deviceId + apiKey| D[Store credentials]
    C -->|Missing| E[ProvisioningScreen]
    E -->|Auto-provision by slug| F[Poll for pairing code]
    F --> D
    B -->|Yes| G[AppShell mounts]
    D --> G
    G --> H[Fetch device config from API]
    H -->|Success| I[TemplateRouter selects template]
    H -->|Failure| J[Retry 3x then show error]
    I --> K[Template renders content]
    K --> L[WebSocket connects for live updates]
```

## URL Structure

The app is served at the `/display/` base path by Vite (dev) or Express (production).

| URL Pattern | Purpose |
|---|---|
| `/display/{slug}` | Load device by slug, fetch config from server |
| `/display/{slug}?deviceId=xxx&apiKey=yyy` | Direct provisioning via query params |

The slug is extracted from the URL path using `window.location.pathname`. Query parameter parsing is done manually (no `URLSearchParams`) for Chromium 56 compatibility.

## Provisioning

Devices go through a provisioning flow before they can display content:

1. **Auto-provision** -- The app calls `GET /api/devices/provision/{slug}` to get credentials by slug.
2. **Pairing code** -- If the device needs manual pairing, the server returns a numeric code. The display shows the code on screen and polls `GET /api/devices/provision/{slug}/status?code=XXXX` every 3 seconds until the admin pairs it.
3. **Query param shortcut** -- For scripted deployments, pass `?deviceId=xxx&apiKey=yyy` directly in the URL.

Credentials are stored in `localStorage` under `lightman_device_id` and `lightman_api_key`.

## AppShell

The `AppShell` component is the outer wrapper for all templates. It handles:

- **Config fetching** from `GET /api/devices/{deviceId}/config` with retry logic (3 attempts, 5s delay)
- **WebSocket connection** for real-time commands (`command:reload`, `command:restart`, `command:idle`, `command:activate`, `config:updated`)
- **Error boundary** with auto-retry (10s countdown, max 3 retries) and rapid-error detection (3 errors in 60s triggers page reload)
- **Fullscreen mode** via the Fullscreen API
- **Watchdog** for crash recovery

The AppShell provides context to all child templates via `useAppShell()`, exposing `instanceId`, `templateType`, `config`, `isIdle`, `connectionState`, and `send()`.

## WebSocket Events

| Event | Direction | Description |
|---|---|---|
| `register` | Client -> Server | Identifies device after WS connect |
| `heartbeat` | Client -> Server | Periodic status ping (30s interval) |
| `command:reload` | Server -> Client | Triggers `window.location.reload()` |
| `command:restart` | Server -> Client | Re-fetches config, resets template |
| `command:idle` | Server -> Client | Activates idle screen overlay |
| `command:activate` | Server -> Client | Deactivates idle screen |
| `config:updated` | Server -> Client | Hot-swaps template configuration |
| `content:updated` | Server -> Client | Signals content file changed |
| `playlist:updated` | Server -> Client | Signals playlist items changed |

## Build & Dev

```bash
# Development (port 3403, proxies API to :3401)
cd display && npm run dev

# Production build (ES2015 target, terser minification)
cd display && npm run build
# Output: display/dist/ (~570KB JS + 43KB CSS)
```

::: info Production Serving
In production, the Express server at port 3001 serves the built `display/dist/` directory at the `/display/` path. There is no separate display server process.
:::

## Configuration

The app reads its environment from `config()` which auto-detects the server origin:

| Setting | Value | Source |
|---|---|---|
| `apiUrl` | `{origin}/api` | Auto from `window.location` |
| `wsUrl` | `{ws-origin}/ws` | Auto (http -> ws) |
| `mqttUrl` | `{ws-origin}:1884` | Auto |
| `heartbeatInterval` | 30000ms | Hardcoded |
| `reconnectMaxDelay` | 30000ms | Hardcoded |
| `idleTimeout` | 300000ms (5min) | Hardcoded |

## Tech Stack

| Layer | Technology |
|---|---|
| UI Framework | React 19 |
| Build Tool | Vite |
| Styling | TailwindCSS v4 |
| Language | TypeScript (ES2015 target) |
| WebSocket | Native browser WebSocket |
| MQTT | `mqtt` npm package (via Vite node polyfills) |
| Caching | IndexedDB + in-memory fallback |
| Testing | Vitest |
