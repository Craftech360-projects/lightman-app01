# LIGHTMAN App01 - Complete Architecture Documentation

> **Version:** 1.0
> **Date:** March 2, 2026
> **Project:** LIGHTMAN CMS - Museum & Experience Center Display Management System

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Monorepo Structure](#2-monorepo-structure)
3. [High-Level Architecture Diagram](#3-high-level-architecture-diagram)
4. [Server (Backend API)](#4-server-backend-api)
   - 4.1 [Startup Sequence](#41-startup-sequence)
   - 4.2 [Database Schema](#42-database-schema)
   - 4.3 [Authentication & Authorization](#43-authentication--authorization)
   - 4.4 [API Routes (22 Modules)](#44-api-routes-22-modules)
   - 4.5 [Middleware Stack](#45-middleware-stack)
   - 4.6 [Background Services](#46-background-services)
   - 4.7 [WebSocket Channels](#47-websocket-channels)
   - 4.8 [Storage Backend](#48-storage-backend)
5. [Admin Dashboard (Frontend)](#5-admin-dashboard-frontend)
6. [Display Client (Kiosk App)](#6-display-client-kiosk-app)
   - 6.1 [Templates](#61-templates)
   - 6.2 [Hardware Integration](#62-hardware-integration)
7. [Agent Daemon](#7-agent-daemon)
8. [Documentation Site](#8-documentation-site)
9. [API Keys & Secrets](#9-api-keys--secrets)
10. [Complete Flow Diagrams](#10-complete-flow-diagrams)
    - 10.1 [Server Startup Flow](#101-server-startup-flow)
    - 10.2 [Admin Login & Dashboard Flow](#102-admin-login--dashboard-flow)
    - 10.3 [Device Registration & Provisioning Flow](#103-device-registration--provisioning-flow)
    - 10.4 [Display Client Runtime Flow](#104-display-client-runtime-flow)
    - 10.5 [Hardware Sensor to Display (MQTT Path)](#105-hardware-sensor-to-display-mqtt-path)
    - 10.6 [Agent Daemon to Server Flow](#106-agent-daemon-to-server-flow)
    - 10.7 [Content Update Flow](#107-content-update-flow)
    - 10.8 [Scheduled Automation Flow](#108-scheduled-automation-flow)
11. [Connection & Auth Summary](#11-connection--auth-summary)
12. [Deployment & Infrastructure](#12-deployment--infrastructure)
13. [Environment Variables](#13-environment-variables)
14. [Key File Reference](#14-key-file-reference)

---

## 1. Project Overview

**LIGHTMAN App01** is a full-stack museum display management system built as a monorepo. It manages 140+ AV points across museum/experience center venues (e.g., Wipro Museum). The system provides:

- **Content Management** - Upload, version, and organize video, image, PDF, and app content
- **Device Control** - Manage Samsung Tizen, LG webOS, Windows kiosks, Raspberry Pi, projectors, and ESP32 controllers
- **Template-Based Displays** - 10 reusable display templates for different exhibit types
- **Real-Time Communication** - WebSocket + MQTT for instant updates and hardware events
- **Scheduling & Automation** - Cron-based power, content, and maintenance schedules
- **Closed LAN Operation** - Fully self-contained, no internet dependency required

**Default Credentials:** `admin@lightman.local` / `admin123`

---

## 2. Monorepo Structure

```
lightman-app01/
├── server/           Express.js REST API + WebSocket backend (TypeScript)
├── admin/            React admin dashboard (Vite + Tailwind CSS)
├── display/          React display client for kiosk screens (Vite + Tailwind CSS)
├── agent/            Node.js system daemon for display machines (TypeScript)
├── docs/             VitePress documentation site
├── demo-media/       Sample media assets (images, video)
├── Dockerfile        Multi-stage production Docker build
├── railway.toml      Railway.app deployment config
├── dev.sh            Parallel dev server startup script
├── setup.sh          First-time setup automation
├── .env.example      Environment variable template
├── PRD.md            Product Requirements Document
├── DEVICE-DELIVERY.md Technical deployment guide
└── package.json      Root monorepo scripts
```

### Root Scripts (`package.json`)

| Script | Description |
|--------|-------------|
| `npm run dev` | Start all services in parallel (server:3401, admin:3402, display:3403) |
| `npm run setup` | First-time setup (DB, deps, migrations, seeds, builds) |
| `npm run build` | Build all components for production |
| `npm run build:server` | Build server only |
| `npm run build:admin` | Build admin UI only |
| `npm run build:display` | Build display client only |
| `npm run build:agent` | Build agent daemon only |
| `npm run build:docs` | Build documentation site only |
| `npm run migrate` | Run database migrations |
| `npm run seed` | Run database seed data |
| `npm run test` | Run tests (display + agent) |

---

## 3. High-Level Architecture Diagram

```
┌──────────────────┐     JWT + REST       ┌──────────────────────────────────────┐
│   ADMIN          │<────────────────────>│                                      │
│   DASHBOARD      │<── WS /ws/admin ───>│                                      │
│   (React 19)     │    (JWT auth)        │                                      │
│   Port 3402 dev  │                      │                                      │
└──────────────────┘                      │                                      │
                                          │         EXPRESS SERVER               │
┌──────────────────┐  apiKey + REST       │          Port 3401                   │  ┌────────────┐
│   DISPLAY        │<────────────────────>│                                      │<>│ PostgreSQL │
│   CLIENT         │<── WS /ws ─────────>│   22 REST route modules              │  └────────────┘
│   (React 19)     │    (apiKey auth)     │   3 WebSocket channels              │
│   Port 3403 dev  │<── MQTT ────────┐   │   8+ background services            │  ┌────────────┐
└──────────────────┘                 │   │                                      │<>│ S3 / Local │
                                     │   │                                      │  │  Storage   │
┌──────────────────┐  apiKey + WS    │   │                                      │  └────────────┘
│   AGENT          │<── /ws/agent ──────>│                                      │
│   DAEMON         │    (apiKey auth)│   └───────────────┬──────────────────────┘
│   (Node.js)      │                 │                   │
└──────────────────┘                 │                   │ MQTT subscribe
                                     │                   v
┌──────────────────┐   MQTT publish  │   ┌──────────────────────────┐
│   ESP32 /        │─────────────────┴──>│     MQTT BROKER          │
│   Arduino        │ lightman/devices/   │     (Mosquitto)          │
│   Sensors        │ {id}/events         │     Port 1883            │
└──────────────────┘                     └──────────────────────────┘
```

---

## 4. Server (Backend API)

**Location:** `/server`
**Tech Stack:** Express.js, TypeScript, Knex.js, PostgreSQL, JWT, WebSocket, MQTT
**Port:** 3401

### 4.1 Startup Sequence

The server boots in a specific order defined in `server/src/index.ts`:

```
1. createApp()                  Express app with all routes & middleware
2. app.listen(3401)             HTTP server starts
3. initStorage()                Initialize local FS or S3 backend
4. initDisplayWs(server)        WebSocket on /ws          (display screens)
5. initAdminWs(server)          WebSocket on /ws/admin    (admin dashboard)
6. initAgentWs(server)          WebSocket on /ws/agent    (agent daemons)
7. checkDbConnection()          PostgreSQL connection check
   └── if connected:
       ├── startOfflineDetector()      Polls every 60s for stale devices
       ├── startAlertMonitor()         Polls every 5min for alert conditions
       ├── startScheduler()            Loads cron jobs from DB
       ├── startMqttClient()           Connects to Mosquitto broker
       ├── startProjectorMonitor()     PJLink protocol polling
       ├── startSSSPMonitor()          Samsung SSSP protocol polling
       ├── startHealthAggregator()     Aggregate device health metrics
       └── startTokenCleanup()         Expired JWT/JTI cleanup
```

The single HTTP server on port 3401 handles:
- REST API (`/api/*`)
- 3 WebSocket channels (`/ws`, `/ws/admin`, `/ws/agent`)
- Static file serving (`/display/*`, `/docs/*`, `/storage/*`, admin UI at `/`)

### 4.2 Database Schema

**Database:** PostgreSQL with Knex.js ORM
**Connection Pool:** min 2, max 10 connections
**Migrations:** 14 migration files in `server/migrations/`

#### Core Tables (15)

| Table | Purpose | Key Fields |
|-------|---------|------------|
| `sites` | Museum/venue locations | id, name, address, timezone |
| `floors` | Building levels | id, site_id, name, level, layout_url |
| `devices` | Display hardware | id, site_id, type, status, config (JSONB), app_id, last_seen |
| `device_groups` | Zone/functional groupings | id, site_id, name, type |
| `device_group_members` | M2M: groups <-> devices | device_group_id, device_id |
| `users` | Admin accounts | id, email, password_hash, role, site_ids |
| `content` | Media files | id, site_id, type, filename, mime_type |
| `content_versions` | Version history | id, content_id, version, sha256, storage_path |
| `playlists` | Ordered content sequences | id, site_id, name |
| `playlist_items` | M2M: playlists <-> content | playlist_id, content_id, position, transition |
| `exhibitions` | Time-bounded experiences | id, site_id, name, start_date, end_date |
| `exhibition_assignments` | Device-to-content mappings | exhibition_id, device_id, content_id |
| `schedules` | Cron-based automation | id, site_id, cron_expression, action, target_ids |
| `alerts` | System/device alerts | id, site_id, device_id, severity, message |
| `audit_logs` | Action tracking | id, user_id, action, resource, ip_address |

#### Device Types Supported

- `samsung_tizen` - Samsung commercial displays (URL Launcher, .wgt packages)
- `lg_webos` - LG commercial displays (IPK app format)
- `windows_pc` - Windows PCs in kiosk mode (Chrome)
- `raspberry_pi` - Raspberry Pi devices
- `projector` - Projectors (PJLink protocol)
- `esp32` - ESP32 microcontrollers (sensors)
- `dali_gateway` - DALI lighting controllers

#### Device Config (JSONB column)

The `devices.config` column stores device-specific configuration as JSON:

```json
{
  "apiKey": "64-char-hex-string",
  "pjlink_host": "192.168.1.50",
  "pjlink_port": 4352,
  "pjlink_password": "...",
  "dali_gateway": "192.168.1.60",
  "dali_port": 502
}
```

### 4.3 Authentication & Authorization

**File:** `server/src/middleware/auth.ts`

#### Three Auth Methods

| Method | Used By | How It Works |
|--------|---------|--------------|
| **JWT Token** | Admin users | `Authorization: Bearer {jwt}` header. Server verifies with `JWT_SECRET` |
| **Device API Key** | Display clients, Agents | `Authorization: Bearer {apiKey}` header. Server queries `devices.config->>'apiKey'` |
| **Combined** | Some endpoints | Tries JWT first, falls back to API key |

#### JWT Token Payload

```json
{
  "id": "user-uuid",
  "email": "admin@lightman.local",
  "name": "Admin",
  "role": "super_admin",
  "site_ids": ["site-uuid-1", "site-uuid-2"],
  "jti": "unique-token-id",
  "iat": 1709337600,
  "exp": 1709424000
}
```

#### Roles & Permissions

| Role | Access Level |
|------|-------------|
| `super_admin` | Full system access, all sites, user management |
| `site_admin` | Manage specific site(s), devices, content |
| `content_manager` | Upload and manage content, playlists |
| `operator` | View-only or limited operations |

#### Security Features

- **Brute force protection:** 10 failed attempts -> 15min lockout per IP
- **Rate limiting:** 5 login attempts/min per IP, 200 req/min global
- **Password hashing:** bcryptjs with 12 salt rounds
- **Token rotation:** JTI-based revocation prevents replay attacks
- **Password change invalidation:** Changing password invalidates ALL existing tokens via `token_valid_after` timestamp
- **JWT_SECRET enforcement:** Server exits fatally in production if secret is weak (<32 chars)

### 4.4 API Routes (22 Modules)

**File:** `server/src/app.ts`

#### Core Management

| Route | File | Auth | Purpose |
|-------|------|------|---------|
| `POST /api/auth/login` | `routes/auth.ts` | Public | Email + password -> JWT |
| `POST /api/auth/refresh` | `routes/auth.ts` | JWT | Rotate token (invalidates old JTI) |
| `GET /api/auth/me` | `routes/auth.ts` | JWT | Current user info |
| `POST /api/auth/change-password` | `routes/auth.ts` | JWT | Change password, invalidate tokens |
| `/api/sites` | `routes/sites.ts` | JWT (super_admin) | CRUD sites |
| `/api/floors` | `routes/floors.ts` | JWT (site_admin+) | CRUD floors |
| `/api/devices` | `routes/devices.ts` | JWT | CRUD devices, pairing, wake-on-LAN |
| `/api/groups` | `routes/groups.ts` | JWT | Device grouping/zones |
| `/api/users` | `routes/users.ts` | JWT (super_admin) | CRUD users |

#### Content Management

| Route | File | Auth | Purpose |
|-------|------|------|---------|
| `/api/content` | `routes/content.ts` | JWT | CRUD content with versioning |
| `/api/content/versions` | `routes/contentVersions.ts` | JWT | Version history, comparison |
| `/api/playlists` | `routes/playlists.ts` | JWT | CRUD playlists with item reordering |
| `/api/exhibitions` | `routes/exhibitions.ts` | JWT | Time-bounded experiences + assignments |
| `/api/apps` | `routes/apps.ts` | JWT | Custom template apps (HTML/CSS/JS) |

#### Operations

| Route | File | Auth | Purpose |
|-------|------|------|---------|
| `/api/schedules` | `routes/schedules.ts` | JWT | Cron-based automation |
| `/api/alerts` | `routes/alerts.ts` | JWT | Real-time alerts + acknowledgment |
| `/api/audit-logs` | `routes/auditLogs.ts` | JWT | Action history with filtering |
| `/api/devices/:id/commands` | `routes/agentCommands.ts` | JWT | Send commands to agent daemons |
| `/api/agent/updates` | `routes/agentUpdates.ts` | JWT | Manage agent version updates |
| `/api/devices/:id/logs` | `routes/deviceLogs.ts` | Device API Key | Capture device debug logs |
| `/api/lighting` | `routes/lighting.ts` | JWT | DALI lighting control |

#### Monitoring

| Route | File | Auth | Purpose |
|-------|------|------|---------|
| `GET /api/health` | `routes/health.ts` | Public | Basic health check |
| `GET /api/health/detailed` | `routes/health.ts` | JWT (super_admin) | Extended diagnostics |
| `POST /api/devices/:id/heartbeat` | `routes/heartbeat.ts` | Device API Key | Device keep-alive |

#### File Serving

| Route | Auth | Purpose |
|-------|------|---------|
| `/storage/:siteId/:contentType/:contentId/v:version/:filename` | Public | Content files with range requests, ETags, 86400s cache |
| `/api/devices/:id/screenshots` | Device API Key | Screenshot upload/retrieval |

### 4.5 Middleware Stack

**Request processing order in `server/src/app.ts`:**

```
Incoming Request
    │
    ├── helmet()                  HTTP security headers
    ├── cors()                    CORS with configurable origins
    ├── rateLimit (200 req/min)   Global rate limiting
    ├── express.json (1MB limit)  Body parsing
    ├── morgan                    Request logging (dev/combined)
    ├── requestTimeout            30s for API, 10min for uploads
    │
    ├── Route Handler
    │   ├── auth middleware        JWT or API key validation
    │   ├── validate middleware    Zod schema validation (body/query/params)
    │   └── handler logic         Business logic
    │
    ├── 404 Handler               Endpoint not found
    └── errorHandler              Centralized error responses
```

#### Custom Error Classes (`server/src/lib/errors.ts`)

| Class | Status Code | Use Case |
|-------|------------|----------|
| `AppError` | variable | Base class |
| `NotFoundError` | 404 | Resource not found |
| `ValidationError` | 400 | Input validation failure |
| `UnauthorizedError` | 401 | Missing or invalid auth |
| `ForbiddenError` | 403 | Insufficient permissions |
| `ConflictError` | 409 | Duplicate or conflicting resource |

### 4.6 Background Services

| Service | File | Interval | Purpose |
|---------|------|----------|---------|
| Offline Detector | `services/offlineDetector.ts` | 60s | Marks devices offline if no heartbeat |
| Alert Monitor | `services/alertMonitor.ts` | 5min | Polls for alert conditions |
| Scheduler | `services/scheduler.ts` | Cron-based | Executes power/content/maintenance schedules |
| MQTT Client | `services/mqttClient.ts` | Always-on | Receives hardware events from sensors |
| Projector Monitor | `services/projectorMonitor.ts` | Periodic | PJLink protocol polling for projector status |
| SSSP Monitor | `services/ssspMonitor.ts` | Periodic | Samsung SSSP protocol polling |
| Health Aggregator | `services/healthAggregator.ts` | Periodic | Aggregates device health metrics |
| Token Cleanup | `services/tokenRevocation.ts` | Periodic | Cleans expired JTI revocation entries |
| DALI Lighting | `services/dali.ts` | On-demand | DALI lighting protocol control |
| Audit Logger | `services/auditLog.ts` | Fire-and-forget | Async audit log writing |

### 4.7 WebSocket Channels

All three WebSocket servers share the single HTTP server on port 3401. They differentiate by URL path during the HTTP Upgrade handshake.

#### Display WebSocket (`/ws`)

**File:** `server/src/services/displayWs.ts`
**Auth:** `?apiKey=xxx` query parameter
**Purpose:** Real-time communication with museum display screens

| Direction | Message Type | Purpose |
|-----------|-------------|---------|
| Server -> Display | `connected` | Connection acknowledgment |
| Server -> Display | `config:updated` | App configuration changed |
| Server -> Display | `content:updated` | Content file updated |
| Server -> Display | `playlist:updated` | Playlist items changed |
| Server -> Display | `command:reload` | Reload the page |
| Server -> Display | `command:restart` | Re-fetch config from scratch |
| Server -> Display | `command:idle` | Enter idle screen |
| Server -> Display | `command:activate` | Exit idle screen |
| Server -> Display | `command:navigate` | Navigate to different content |
| Display -> Server | `register` | Register instanceId + templateType |
| Display -> Server | `heartbeat` | Keep-alive, updates last_seen |
| Display -> Server | `error` | Error report (forwarded to admin) |

**Key behaviors:**
- 30s ping/pong keepalive
- 60s timeout = connection terminated
- Same device reconnects replace the old connection
- On connect: device marked `online` in DB, admin notified via admin WS

#### Admin WebSocket (`/ws/admin`)

**File:** `server/src/services/adminWs.ts`
**Auth:** `?token=JWT` query parameter
**Purpose:** Real-time updates for admin dashboard

| Direction | Message Type | Purpose |
|-----------|-------------|---------|
| Server -> Admin | `device:status` | Device came online/offline |
| Server -> Admin | `device:alert` | Device error or alert |
| Server -> Admin | `hardware:event` | MQTT hardware event forwarded |
| Server -> Admin | `schedule:executed` | Schedule ran successfully |
| Server -> Admin | `agent:health` | Agent health report |
| Admin -> Server | `subscribe` | Subscribe to device updates |
| Admin -> Server | `unsubscribe` | Unsubscribe from device |

**Key behaviors:**
- Admins subscribe to specific device IDs for targeted updates
- Site-scoped: admins only receive events from their assigned sites
- `pushToAdmins()` broadcasts to all admins for a site
- `pushToDeviceSubscribers()` sends only to admins watching a specific device

#### Agent WebSocket (`/ws/agent`)

**File:** `server/src/services/agentWs.ts`
**Auth:** `?apiKey=xxx` query parameter
**Purpose:** Communication with agent daemons on display machines

| Direction | Message Type | Purpose |
|-----------|-------------|---------|
| Server -> Agent | `connected` | Connection acknowledgment |
| Server -> Agent | `command` | Execute command (screenshot, restart, etc.) |
| Server -> Agent | `update` | Agent OTA update available |
| Agent -> Server | `health` | CPU, memory, disk, temperature, uptime |
| Agent -> Server | `command:result` | Result of executed command |
| Agent -> Server | `capabilities` | Agent capabilities registration |

**Key behaviors:**
- Pending command system with timeout and promise resolution
- Max 1000 pending commands
- Command results forwarded to admin via device subscribers

### 4.8 Storage Backend

**File:** `server/src/services/storageBackend.ts`

The storage layer is abstracted to support two backends:

| Backend | When Used | File |
|---------|-----------|------|
| **Local Filesystem** | Default (`STORAGE_PATH=./storage`) | `services/fsBackend.ts` |
| **S3-Compatible** | When `S3_ENDPOINT` is set | `services/s3Backend.ts` |

**Storage path pattern:** `{siteId}/{contentType}/{contentId}/v{version}/{filename}`

**S3-compatible services supported:**
- AWS S3
- MinIO
- Cloudflare R2
- Railway Buckets

**File serving features:**
- HTTP Range requests (streaming video)
- ETag caching
- 86400s (24h) cache headers
- Content-Type detection

---

## 5. Admin Dashboard (Frontend)

**Location:** `/admin`
**Tech Stack:** React 19, Vite 7, TypeScript, Tailwind CSS v4, TanStack Query, Zustand, React Router v7, Lucide Icons
**Port:** 3402 (dev) / served from server at `/` (production)

### Component Structure

```
admin/src/
├── main.tsx                    React entry point
├── App.tsx                     Router setup, protected routes, QueryClient
├── index.css                   Tailwind config + custom theme colors
├── components/
│   ├── agent/                  Agent health, commands, screenshots
│   ├── ui/                     Badge, Button, ConfirmDialog, EmptyState, Spinner, Toast
│   ├── AssignToDeviceDialog    Assign apps/content to devices
│   ├── ContentPickerModal      Content selection modal
│   └── TemplateConfigPanel     Template configuration editor
├── pages/                      22+ page components
│   ├── Dashboard.tsx           Overview with device stats
│   ├── Devices.tsx             Device list view
│   ├── DeviceDetail.tsx        Single device management
│   ├── DeviceCreate.tsx        New device form
│   ├── Content.tsx             Content library
│   ├── Playlists.tsx           Playlist management
│   ├── PlaylistDetail.tsx      Playlist editor with drag-reorder
│   ├── Exhibitions.tsx         Exhibition scheduling
│   ├── Schedules.tsx           Cron schedule management
│   ├── FloorMap.tsx            Floor layout visualization
│   ├── Alerts.tsx              Alert viewer + acknowledgment
│   ├── AuditLogs.tsx           Audit log viewer
│   ├── Users.tsx               User management
│   ├── Groups.tsx              Device group management
│   ├── Settings.tsx            System settings
│   ├── Apps.tsx                App template management
│   └── Login.tsx               Login page
├── layouts/
│   └── MainLayout.tsx          Navigation sidebar, site selector, header
├── hooks/
│   └── useAgentHealth.ts       Agent health polling hook
├── stores/
│   ├── auth.ts                 Zustand: JWT token, user, auto-refresh
│   ├── site.ts                 Zustand: selected site, multi-site
│   └── toast.ts                Zustand: toast notifications
└── lib/
    ├── api.ts                  ApiClient class with token refresh
    ├── ws.ts                   AdminWebSocket with reconnection
    ├── types.ts                TypeScript interfaces
    └── utils.ts                Utility functions
```

### State Management

| Store | Purpose | Persistence |
|-------|---------|-------------|
| `auth.ts` (Zustand) | JWT token, user info, login/logout | `sessionStorage` |
| `site.ts` (Zustand) | Selected site, multi-site switching | `sessionStorage` |
| `toast.ts` (Zustand) | Toast notification queue | In-memory |
| TanStack Query | Server state, API data caching | In-memory (30s stale) |

### API Client (`admin/src/lib/api.ts`)

- Custom `ApiClient` class
- Auto-attaches `Authorization: Bearer {JWT}` header
- On 401 response: auto-refreshes token via `/api/auth/refresh`
- Token refresh coalescing (prevents duplicate refresh when multiple requests fail)
- FormData support for file uploads
- Base URL: `/api` (proxied to `http://localhost:3401` in dev)

### Admin WebSocket (`admin/src/lib/ws.ts`)

- `AdminWebSocket` class
- URL: `ws://host/ws/admin?token={JWT}`
- Auto-reconnect with exponential backoff
- Subscribes to device IDs for targeted updates
- Events: device status, alerts, hardware events, schedule execution

---

## 6. Display Client (Kiosk App)

**Location:** `/display`
**Tech Stack:** React 19, Vite 7, TypeScript, Tailwind CSS v4, MQTT.js
**Port:** 3403 (dev) / served from server at `/display` (production)

### Component Structure

```
display/src/
├── main.tsx                        React entry point
├── App.tsx                         URL parsing, provisioning check, AppShell mount
├── components/
│   ├── core/
│   │   ├── AppShell.tsx            Main shell: config loading, error boundary, WS commands
│   │   ├── ErrorScreen.tsx         Error display with retry countdown
│   │   ├── LoadingScreen.tsx       Loading spinner
│   │   ├── ImageSlide.tsx          Image rendering component
│   │   ├── VideoPlayer.tsx         Video playback component
│   │   ├── TransitionLayer.tsx     Fade/slide transitions between content
│   │   └── IdleScreen.tsx          Idle state display
│   ├── interactive/
│   │   ├── InteractiveMap.tsx      Hotspot-based navigation map
│   │   ├── MediaGallery.tsx        Gallery grid for media explorer
│   │   ├── MediaViewer.tsx         Full-screen media viewer
│   │   └── TouchScroller.tsx       Scrollable content container
│   ├── ProvisioningScreen.tsx      Device setup with pairing code
│   └── TemplateRouter.tsx          Routes config to correct template component
├── hooks/
│   ├── useMqtt.ts                  Base MQTT connectivity hook
│   ├── useMonophone.ts             Phone handset detection
│   ├── useButtonPanel.ts           Physical button press detection
│   ├── useProximity.ts             Proximity sensor detection
│   ├── useWebSocket.ts             WebSocket connection + event handling
│   ├── useExhibitSync.ts           Multi-screen synchronization
│   ├── useIdleTimer.ts             Inactivity detection (300s default)
│   ├── useHeartbeat.ts             Periodic heartbeat to server (30s)
│   ├── usePlaylist.ts              Content sequencing + transitions
│   ├── useFullscreen.ts            Browser fullscreen management
│   ├── useLogger.ts                Event logging to server
│   ├── usePerformanceMonitor.ts    Performance metrics collection
│   ├── useWatchdog.ts              Auto page reload on persistent errors
│   └── useContentUpdates.ts        Content change detection
└── lib/
    ├── api.ts                      REST API with retry + exponential backoff
    ├── ws.ts                       WebSocketManager with reconnection
    ├── mqtt.ts                     MqttManager singleton with ref counting
    ├── config.ts                   Device config + credential management
    ├── types.ts                    TypeScript interfaces + template types
    ├── templates.ts                Template type -> component mapping
    ├── cache.ts                    Content caching logic
    ├── mediaCache.ts               Media file caching
    ├── offlineCache.ts             Offline support with localStorage
    ├── browser-compat.ts           Browser detection (Tizen, webOS, etc.)
    ├── polyfills.ts                Legacy browser polyfills
    ├── logger.ts                   Logging utilities
    └── preload.ts                  Asset preloading
```

### 6.1 Templates

| Template ID | Name | Description | Hardware Required |
|-------------|------|-------------|-------------------|
| `TPL-01` | Slideshow | Playlist-based image/video slideshow | None |
| `TPL-02` | Media Explorer | Interactive gallery with thumbnails | Touch screen |
| `TPL-03` | Monophone Audio | Audio plays when phone handset picked up | Phone handset + ESP32 |
| `TPL-04` | Button Audio | Audio selected by physical buttons | Button panel + ESP32 |
| `TPL-05` | Video Sync | Video + audio synced with monophone | Phone handset + ESP32 |
| `TPL-06` | Navigation Map | Interactive map with hotspot zones | Touch screen |
| `TPL-07` | Touch Scroll | Vertically scrollable content | Touch screen |
| `TPL-08` | Video Loop | Continuous video playback | None |
| `TPL-09` | Proximity Trigger | Content triggered by visitor proximity | Proximity sensor + ESP32 |
| `TPL-10` | Multi-Screen | Synchronized multi-display experience | Multiple displays |

### 6.2 Hardware Integration

The display client communicates with physical hardware via **MQTT** (not through the server).

**MQTT Topic Pattern:** `lightman/devices/{controllerId}/events`

**Event Types:**

| Event | Trigger | Used By Templates |
|-------|---------|-------------------|
| `monophone:pickup` | Visitor lifts phone handset | TPL-03, TPL-05 |
| `monophone:hangup` | Visitor replaces handset | TPL-03, TPL-05 |
| `button:press` | Physical button pressed | TPL-04 |
| `proximity:enter` | Visitor enters detection zone | TPL-09 |
| `proximity:leave` | Visitor leaves detection zone | TPL-09 |

**Display API Client Features (Legacy Compatible):**
- No `AbortController` (for Chromium 56 / Tizen compatibility)
- ES2015 target
- Node polyfills for Buffer, events, util, stream, process
- Exponential backoff retry (1s, 2s, 4s)
- Retry on 5xx/408/429, no retry on 4xx

**Credential Storage:**
- `localStorage.lightman_device_id` - Device UUID
- `localStorage.lightman_api_key` - Device API key

---

## 7. Agent Daemon

**Location:** `/agent`
**Tech Stack:** Node.js, TypeScript, `systeminformation`, WebSocket, Zod
**Purpose:** System-level daemon running on display machines

### Features

- Reports device health (CPU, memory, disk, temperature, uptime)
- Receives and executes commands from the server
- Takes screenshots and uploads them
- Monitors system performance
- Manages display browser process (watchdog)

### Installation Targets

| Platform | Installer | Service Type |
|----------|-----------|-------------|
| Linux | `agent/scripts/install-linux.sh` | systemd service |
| Raspberry Pi | `agent/scripts/install-rpi.sh` | systemd + GPU/watchdog config |
| Windows | `agent/scripts/install-windows.ps1` | Windows service via `node-windows` |

### Agent Identity

Stored in a config file on disk:
```json
{
  "deviceId": "device-uuid",
  "apiKey": "64-char-hex-string"
}
```

### Communication

- **WebSocket:** `ws://server:3401/ws/agent?apiKey=xxx`
- **REST:** `POST /api/devices/{id}/screenshots` with `x-api-key` header

---

## 8. Documentation Site

**Location:** `/docs`
**Tech Stack:** VitePress 1.6.3, Vue 3
**Served at:** `/docs` path in production

### Sections

| Section | Content |
|---------|---------|
| `/docs/guide/` | Getting started, prerequisites, quick start |
| `/docs/server/` | Installation, database, configuration, nginx, MQTT, backup/restore |
| `/docs/admin/` | Dashboard, devices, content, exhibitions, schedules, users/roles |
| `/docs/agent/` | Installation, configuration, commands, health, OTA updates |
| `/docs/display/` | Templates, Chromium constraints, offline support, MQTT |
| `/docs/api/` | Complete API reference with endpoints |
| `/docs/devices/` | Samsung Tizen, LG webOS, Windows, RPi, Projector setup guides |
| `/docs/security/` | Security posture and deployment hardening checklist |
| `/docs/troubleshooting/` | Server, connectivity, display diagnostics |

---

## 9. API Keys & Secrets

### 9.1 Device API Key

**What:** 64-character hex string generated with `crypto.randomBytes(32)`
**Created in:** `server/src/routes/devices.ts` when a device is registered
**Stored in:** `devices.config.apiKey` (JSONB column in PostgreSQL)
**Purpose:** Authenticates physical devices (display screens + agent daemons) to the server

| Client | Transport | Header/Param |
|--------|-----------|-------------|
| Display client (REST) | HTTP | `Authorization: Bearer {apiKey}` |
| Display client (WS) | WebSocket | `?apiKey=xxx` query param |
| Agent daemon (WS) | WebSocket | `?apiKey=xxx` query param |
| Agent daemon (screenshots) | HTTP | `x-api-key: {apiKey}` header |

**Server validation:** `SELECT * FROM devices WHERE config->>'apiKey' = ?`

### 9.2 JWT Secret (`JWT_SECRET`)

**What:** Environment variable, minimum 32 chars in production
**Purpose:** Signs and verifies JWT tokens for human admin users
**Used in:** Login, token refresh, password change, auth middleware, admin WebSocket

### 9.3 S3 Credentials (`S3_ACCESS_KEY_ID` + `S3_SECRET_ACCESS_KEY`)

**What:** Standard AWS/S3-compatible credentials (optional)
**Purpose:** Cloud object storage for media files
**When needed:** Only if `S3_ENDPOINT` is set in environment

### 9.4 MQTT Broker (`MQTT_URL`)

**What:** Broker URL (e.g., `mqtt://localhost:1883`)
**Purpose:** Hardware sensor communication bus
**Auth:** None by default (closed LAN assumption)

---

## 10. Complete Flow Diagrams

### 10.1 Server Startup Flow

```
┌────────────────────────────────────────────────────────────────┐
│                     SERVER STARTUP                              │
│                                                                 │
│  1. createApp()          Express + 22 routes + middleware       │
│  2. app.listen(3401)     HTTP server binds to port              │
│  3. initStorage()        Local FS or S3 backend ready           │
│  4. initDisplayWs()      /ws channel ready                      │
│  5. initAdminWs()        /ws/admin channel ready                │
│  6. initAgentWs()        /ws/agent channel ready                │
│  7. DB check             PostgreSQL connection verified          │
│     ├── offlineDetector  Background polling (60s)               │
│     ├── alertMonitor     Background polling (5m)                │
│     ├── scheduler        Cron jobs loaded from DB               │
│     ├── mqttClient       Mosquitto broker connected             │
│     ├── projectorMonitor PJLink polling started                 │
│     ├── ssspMonitor      Samsung SSSP polling started           │
│     ├── healthAggregator Health metrics aggregation             │
│     └── tokenCleanup     Expired token cleanup                  │
│                                                                 │
│  Server ready. All traffic on single port 3401.                │
└────────────────────────────────────────────────────────────────┘
```

### 10.2 Admin Login & Dashboard Flow

```
ADMIN BROWSER                         SERVER (3401)                    DATABASE
─────────────                         ──────────────                   ─────────

1. Visit http://host:3401/
   └── Serves admin/dist/index.html (SPA)

2. POST /api/auth/login
   { email, password }  ──────────>   bcrypt.compare(password)  <────  users table
                                      │
                        <────────────  { token: JWT signed with JWT_SECRET }

3. Token stored in sessionStorage
   Background refresh timer starts (every 14 minutes)

4. GET /api/sites      ──────────>   auth middleware verifies JWT  ──> sites table
                       <────────────  { sites: [...] }

5. WebSocket connects:
   ws://host:3401/ws/admin?token=JWT
   └── Server verifies JWT ────────>  adminClients.set(connId, client)
   └── Admin subscribes to device IDs they want to watch

6. GET /api/devices    ──────────>   auth + role check  ──────────>  devices table
                       <────────────  { devices: [...] }

7. Real-time pushes from server:
   <──── WS: { type: 'device:status', payload: { deviceId, status: 'online' } }
   <──── WS: { type: 'device:alert',  payload: { severity, message } }
   <──── WS: { type: 'hardware:event', payload: { type: 'button:press' } }

8. TanStack Query auto-refreshes API data (30s stale time)
```

### 10.3 Device Registration & Provisioning Flow

```
ADMIN DASHBOARD                    SERVER                           DATABASE
────────────────                  ──────────                       ─────────

Step 1: Admin registers a device

  POST /api/devices
  { display_name, type, site_id }
  ──────────────────────────────>
                                   apiKey = crypto.randomBytes(32).toString('hex')
                                   INSERT INTO devices (config: { apiKey })
                                  <──────────────────────────────────────
  <──────────────────────────────  { device: { id, apiKey, slug } }

  Admin now has a URL:
  http://host:3401/display/{slug}?deviceId=xxx&apiKey=yyy


DISPLAY SCREEN (Kiosk)            SERVER                           DATABASE
──────────────────────           ──────────                       ─────────

Step 2a: Direct provisioning via URL

  Browser opens: /display/{slug}?deviceId=xxx&apiKey=yyy
  └── App.tsx reads query params
  └── initFromProvisioning() stores:
      localStorage.lightman_device_id = deviceId
      localStorage.lightman_api_key = apiKey
  └── Display is now provisioned, proceeds to AppShell

Step 2b: Pairing code provisioning

  Browser opens: /display/{slug}
  └── No credentials found
  └── ProvisioningScreen shows pairing code input
  └── Admin enters 6-digit code on device
  └── POST /api/devices/{slug}/pair { code: "123456" }
  <── { deviceId, apiKey }
  └── Stores in localStorage, proceeds to AppShell
```

### 10.4 Display Client Runtime Flow

```
DISPLAY CLIENT                     SERVER                    DATABASE
──────────────                    ──────────                ─────────

┌── ON MOUNT ──────────────────────────────────────────────────────┐
│                                                                   │
│ 1. AppShell fetches config:                                      │
│    GET /api/devices/{id}/config                                  │
│    Authorization: Bearer {apiKey}                                 │
│    ────────────────────────────>  authUserOrDevice middleware     │
│                                   WHERE config->>'apiKey' = ?    │
│    <────────────────────────────  { assignedApp: {               │
│                                      templateType: 'TPL-08',     │
│                                      instanceId: 'abc123',       │
│                                      config: { videoUrl, ... }   │
│                                   }}                              │
│                                                                   │
│ 2. TemplateRouter picks the right component:                     │
│    TPL-01 -> Slideshow component                                 │
│    TPL-03 -> MonophoneAudio component                            │
│    TPL-08 -> VideoLoop component    (etc.)                       │
│                                                                   │
│ 3. WebSocket connects:                                           │
│    ws://host:3401/ws?apiKey=xxx                                  │
│    ────────────────────────────>  displayWs.ts validates apiKey   │
│    <────────────────────────────  { type: 'connected' }          │
│    Sends: { type: 'register', payload: { instanceId, template }}│
│    Server marks device 'online' in DB                            │
│    Server pushes 'device:status' to admin WS                     │
│                                                                   │
│ 4. Heartbeat starts (every 30s):                                 │
│    ──── WS: { type: 'heartbeat' } ────> updates last_seen       │
│                                                                   │
│ 5. Fullscreen mode activated                                     │
│ 6. Watchdog timer started (auto-reload on errors)                │
│ 7. Idle timer started (300s default)                             │
└───────────────────────────────────────────────────────────────────┘

┌── REAL-TIME UPDATES ─────────────────────────────────────────────┐
│                                                                   │
│ Server pushes to display via WebSocket:                          │
│                                                                   │
│  <── { type: 'config:updated',   payload: { config } }          │
│      └── AppShell updates appConfig state, re-renders template   │
│                                                                   │
│  <── { type: 'content:updated',  payload: { contentId } }       │
│      └── Template re-fetches content from API                    │
│                                                                   │
│  <── { type: 'playlist:updated', payload: { playlistId } }      │
│      └── usePlaylist hook re-fetches playlist items              │
│                                                                   │
│  <── { type: 'command:reload' }                                  │
│      └── window.location.reload()                                │
│                                                                   │
│  <── { type: 'command:restart' }                                 │
│      └── Clear state, re-fetch config from scratch               │
│                                                                   │
│  <── { type: 'command:idle' }                                    │
│      └── Show IdleScreen component                               │
│                                                                   │
│  <── { type: 'command:activate' }                                │
│      └── Exit idle, show active content                          │
└───────────────────────────────────────────────────────────────────┘

┌── ERROR RECOVERY ────────────────────────────────────────────────┐
│                                                                   │
│  Config fetch fails -> retry 3 times with 5s delay               │
│  API calls fail -> exponential backoff (1s, 2s, 4s)             │
│  Component crash -> ErrorBoundary catches, retry 3x at 10s      │
│  3+ rapid errors in 60s -> full page reload                      │
│  Watchdog detects freeze -> page reload                          │
└───────────────────────────────────────────────────────────────────┘
```

### 10.5 Hardware Sensor to Display (MQTT Path)

This is the path for physical interactions (phone handsets, buttons, proximity sensors):

```
PHYSICAL SENSOR        MQTT BROKER         SERVER              DISPLAY CLIENT
(ESP32/Arduino)        (Mosquitto)        (3401)              (museum screen)
───────────────       ─────────────      ──────────           ──────────────

Visitor picks up
phone handset
      │
      ├── PUBLISH ────>
      │  topic: lightman/devices/{controllerId}/events
      │  payload: { "type": "monophone:pickup", "controllerId": "esp32-01" }
      │               │
      │               │ Server subscribes to lightman/devices/+/events
      │               ├── mqttClient.ts receives event
      │               │   │
      │               │   ├── Updates controller last_seen in DB
      │               │   └── pushToAdmins() -> admin WS gets hardware:event
      │               │
      │               │ Display ALSO subscribes directly to MQTT:
      │               │
      │               ├─────────────────────────────────────> display/mqtt.ts
      │                                                       │
      │                                                       └── useMonophone() hook
      │                                                          fires callback
      │                                                          │
      │                                                          └── TPL-03 template
      │                                                             starts playing
      │                                                             audio content

Visitor hangs up
phone handset
      │
      ├── PUBLISH ────> { "type": "monophone:hangup" }
      │               │
      │               ├──────────────────────────────────────> display stops audio
      │               │                                        returns to idle state
      │               └── Server logs event, notifies admins
```

**Why does the display subscribe directly to MQTT?**
Latency. Hardware events need sub-second response times. Going through the server would add unnecessary delay. The display connects directly to the MQTT broker on the same LAN.

### 10.6 Agent Daemon to Server Flow

```
AGENT (on display PC)              SERVER                    ADMIN DASHBOARD
─────────────────────             ──────────                ────────────────

1. Agent reads identity from config file:
   { deviceId: "xxx", apiKey: "yyy" }

2. Connects WebSocket:
   ws://host:3401/ws/agent?apiKey=yyy
   ──────────────────────────────────>  agentWs.ts validates apiKey
   <──────────────────────────────────  { type: 'connected' }

3. Registers capabilities:
   ──── { type: 'capabilities', payload: {
          screenshot: true, restart: true, brightness: true
        }}

4. Sends health reports periodically:
   ──── { type: 'health', payload: {
          cpu: 45%, memory: 72%, disk: 60%,
          temperature: 55C, uptime: 86400s
        }}
   ──────────────────────────────────>  stores in DB
                                        pushToDeviceSubscribers()
                                        ──────────────────────────> admin sees
                                                                    device health

5. Admin sends command (via REST API):
   POST /api/devices/{id}/commands ──>  agentWs.sendCommand(deviceId, cmd)
   { action: 'screenshot' }             │
                                        ├── WS to agent:
                                        │   { type: 'command',
                                        │     commandId: 'uuid',
                                        │     payload: { action: 'screenshot' } }
                                        │
   Agent takes screenshot <─────────────┘
   Agent uploads result:
   POST /api/devices/{id}/screenshots
   (x-api-key header)  ─────────────>  stores screenshot file
                                       ──────────────────────────> admin sees
                                                                   device screenshot

6. Agent returns command result:
   ──── { type: 'command:result',
          commandId: 'uuid',
          payload: { success: true, path: '...' } }
   ──────────────────────────────────>  resolves pending command promise
                                        returns result to admin API call
```

### 10.7 Content Update Flow

```
ADMIN                      SERVER                    DISPLAY(s)
──────                    ──────────                ───────────

1. Upload new video:
   POST /api/content
   (multipart/form-data)
   ────────────────────────>  storageBackend.store()
                              -> FS:  ./storage/{siteId}/video/{id}/v1/file.mp4
                              -> S3:  s3://bucket/{siteId}/video/{id}/v1/file.mp4
                              INSERT INTO content + content_versions
                              SHA-256 hash computed and stored

2. Assign to playlist:
   PUT /api/playlists/{id}/items
   ────────────────────────>  UPDATE playlist_items (position, transition)

3. Server broadcasts to affected displays:
   broadcastToApp(appId)  ─────────────────────────> WS: { type: 'playlist:updated',
                                                           payload: { playlistId } }
                                                     │
                                                     └── Display re-fetches playlist:
                                                         GET /api/playlists/{id}
                                                         └── Renders updated content

4. OR: Change app config directly:
   PUT /api/apps/{id}
   ────────────────────────>  UPDATE apps SET config = {...}
   broadcastToApp(appId)  ─────────────────────────> WS: { type: 'config:updated',
                                                           payload: { config } }
                                                     │
                                                     └── AppShell updates state
                                                         TemplateRouter re-renders
```

### 10.8 Scheduled Automation Flow

```
CRON (scheduler.ts)          SERVER                   DISPLAY(s)        ADMIN
───────────────────         ──────────               ───────────       ──────

DB schedule: {
  cron: "0 9 * * *",         (9:00 AM daily)
  action: "power_on",
  target_type: "group",
  target_ids: ["group-1"]
}

9:00 AM fires:
│
├── Resolve target_ids to device IDs:
│   SELECT device_id FROM device_group_members WHERE device_group_id = 'group-1'
│   Result: ["dev-1", "dev-2", "dev-3"]
│
├── action = "power_on":
│   broadcastToDevices(["dev-1","dev-2","dev-3"],
│     { type: 'command:power', payload: { action: 'on' } })
│   ───────────────────────────────────────────> displays wake up
│
├── action = "content_change":
│   broadcastToDevices(ids,
│     { type: 'config:updated', payload: { config: newConfig } })
│   ───────────────────────────────────────────> displays switch content
│
├── action = "power_off":
│   broadcastToDevices(ids,
│     { type: 'command:power', payload: { action: 'off' } })
│   ───────────────────────────────────────────> displays go to sleep
│
├── createAuditLog({ action: 'schedule:executed', ... })
│
└── pushToAdmins({ type: 'schedule:executed',
│     payload: { scheduleId, name, deviceCount } })
│   ────────────────────────────────────────────────────> admin sees notification
```

---

## 11. Connection & Auth Summary

### All Connection Types

```
┌────────────────────┬──────────────────┬───────────────────────┬────────────────────┐
│ Connection         │ Protocol         │ Auth Method           │ Who Initiates      │
├────────────────────┼──────────────────┼───────────────────────┼────────────────────┤
│ Admin -> REST API  │ HTTP/HTTPS       │ Authorization:        │ Admin browser      │
│                    │                  │ Bearer {JWT}          │                    │
├────────────────────┼──────────────────┼───────────────────────┼────────────────────┤
│ Admin -> WS        │ WebSocket        │ ?token={JWT}          │ Admin browser      │
│ /ws/admin          │                  │ query param           │                    │
├────────────────────┼──────────────────┼───────────────────────┼────────────────────┤
│ Display -> REST    │ HTTP/HTTPS       │ Authorization:        │ Kiosk screen       │
│                    │                  │ Bearer {apiKey}       │                    │
├────────────────────┼──────────────────┼───────────────────────┼────────────────────┤
│ Display -> WS      │ WebSocket        │ ?apiKey={apiKey}      │ Kiosk screen       │
│ /ws                │                  │ query param           │                    │
├────────────────────┼──────────────────┼───────────────────────┼────────────────────┤
│ Display -> MQTT    │ MQTT (tcp)       │ No auth               │ Kiosk browser      │
│                    │                  │ (closed LAN)          │                    │
├────────────────────┼──────────────────┼───────────────────────┼────────────────────┤
│ Agent -> WS        │ WebSocket        │ ?apiKey={apiKey}      │ Agent daemon       │
│ /ws/agent          │                  │ query param           │                    │
├────────────────────┼──────────────────┼───────────────────────┼────────────────────┤
│ Agent -> REST      │ HTTP/HTTPS       │ x-api-key: {apiKey}   │ Agent daemon       │
│ (screenshots)      │                  │ header                │                    │
├────────────────────┼──────────────────┼───────────────────────┼────────────────────┤
│ Sensors -> MQTT    │ MQTT (tcp)       │ No auth               │ ESP32/Arduino      │
│                    │                  │ (closed LAN)          │                    │
├────────────────────┼──────────────────┼───────────────────────┼────────────────────┤
│ Server -> MQTT     │ MQTT (tcp)       │ No auth               │ Server process     │
│ (subscribe)        │                  │ (closed LAN)          │                    │
├────────────────────┼──────────────────┼───────────────────────┼────────────────────┤
│ Server -> DB       │ PostgreSQL       │ CONNECTION_STRING      │ Server process     │
│                    │ (tcp:5432)       │ (user/pass in URL)    │                    │
├────────────────────┼──────────────────┼───────────────────────┼────────────────────┤
│ Server -> S3       │ HTTPS            │ S3_ACCESS_KEY_ID +    │ Server process     │
│ (optional)         │                  │ S3_SECRET_ACCESS_KEY  │                    │
└────────────────────┴──────────────────┴───────────────────────┴────────────────────┘
```

### Port Map

| Port | Service | Environment |
|------|---------|-------------|
| 3401 | Express server (API + WS + static files) | All |
| 3402 | Vite dev server (admin dashboard) | Development only |
| 3403 | Vite dev server (display client) | Development only |
| 5432 | PostgreSQL database | All |
| 1883 | Mosquitto MQTT broker | All (optional) |

---

## 12. Deployment & Infrastructure

### Docker (Production)

**File:** `Dockerfile` (multi-stage build)

```
Stage 1 (deps)     Install dependencies for all workspaces
Stage 2 (builder)  Compile TypeScript, build Vite apps, build VitePress docs
Stage 3 (runner)   Alpine + tini init, non-root lightman user (UID 1001)
```

**Startup command:**
```bash
NODE_OPTIONS='--import tsx' npx knex migrate:latest && \
NODE_OPTIONS='--import tsx' npx knex seed:run && \
node dist/index.js
```

### Railway.app

**File:** `railway.toml`

- Health check: `GET /api/health` (30s timeout)
- Restart policy: ON_FAILURE, max 5 retries
- Auto-provisioned PostgreSQL

### On-Premise (Closed LAN)

**Nginx reverse proxy:** `server/deploy/nginx.conf`
- Max upload: 2GB
- WebSocket support (86400s timeout)
- 1-hour cache for media files
- HTTP -> HTTPS redirect template

**systemd services:**
- Server: `server/deploy/lightman.service`
- Agent: `agent/scripts/lightman-agent.service`
- Both run as non-root `lightman` user with security hardening

**Database backup:** `server/scripts/backup.sh`
- pg_dump with gzip compression
- 30-day retention
- Schedulable via cron

### Agent Installation

| Platform | Script | Service Type |
|----------|--------|-------------|
| Linux | `agent/scripts/install-linux.sh` | systemd |
| Raspberry Pi | `agent/scripts/install-rpi.sh` | systemd + GPU/watchdog |
| Windows | `agent/scripts/install-windows.ps1` | Windows service |

---

## 13. Environment Variables

### Required

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | (required) | PostgreSQL connection string |
| `JWT_SECRET` | (required) | JWT signing secret (32+ chars in production) |

### Optional

| Variable | Default | Description |
|----------|---------|-------------|
| `NODE_ENV` | `development` | `development`, `production`, or `test` |
| `PORT` | `3401` | Server port |
| `CORS_ORIGIN` | `http://localhost:3402` | Comma-separated allowed origins |
| `JWT_EXPIRY` | `24h` | JWT token expiry duration |
| `STORAGE_PATH` | `./storage` | Local filesystem storage path |
| `MQTT_URL` | (empty) | MQTT broker URL (e.g., `mqtt://localhost:1883`) |
| `S3_ENDPOINT` | (empty) | S3-compatible storage endpoint |
| `S3_REGION` | (empty) | S3 region |
| `S3_BUCKET` | (empty) | S3 bucket name |
| `S3_ACCESS_KEY_ID` | (empty) | S3 access key |
| `S3_SECRET_ACCESS_KEY` | (empty) | S3 secret key |

**Note:** When `S3_ENDPOINT` is set, all S3 variables become required.

---

## 14. Key File Reference

### Server

| File | Purpose |
|------|---------|
| `server/src/index.ts` | Server entry point, startup sequence |
| `server/src/app.ts` | Express app factory, routes, middleware |
| `server/src/lib/db.ts` | Database connection + pool |
| `server/src/lib/env.ts` | Environment variable validation (Zod) |
| `server/src/lib/errors.ts` | Custom error classes |
| `server/src/middleware/auth.ts` | JWT + API key authentication |
| `server/src/middleware/errorHandler.ts` | Global error handler |
| `server/src/middleware/validate.ts` | Zod request validation |
| `server/src/middleware/timeout.ts` | Request timeout middleware |
| `server/src/middleware/upload.ts` | Multer file upload |
| `server/src/routes/` | 22 route modules |
| `server/src/services/displayWs.ts` | Display WebSocket server |
| `server/src/services/adminWs.ts` | Admin WebSocket server |
| `server/src/services/agentWs.ts` | Agent WebSocket server |
| `server/src/services/mqttClient.ts` | MQTT broker client |
| `server/src/services/scheduler.ts` | Cron schedule executor |
| `server/src/services/offlineDetector.ts` | Device offline detection |
| `server/src/services/storageBackend.ts` | Storage abstraction (FS/S3) |
| `server/src/services/auditLog.ts` | Async audit logging |
| `server/migrations/` | 14 Knex migration files |
| `server/seeds/` | 2 seed files (default data) |

### Admin

| File | Purpose |
|------|---------|
| `admin/src/App.tsx` | Router setup, protected routes |
| `admin/src/lib/api.ts` | API client with token refresh |
| `admin/src/lib/ws.ts` | Admin WebSocket manager |
| `admin/src/lib/types.ts` | Shared TypeScript interfaces |
| `admin/src/stores/auth.ts` | Auth state (Zustand) |
| `admin/src/stores/site.ts` | Site selection state |
| `admin/src/layouts/MainLayout.tsx` | Main app layout + navigation |
| `admin/src/pages/` | 22+ page components |

### Display

| File | Purpose |
|------|---------|
| `display/src/App.tsx` | URL parsing, provisioning, AppShell mount |
| `display/src/components/core/AppShell.tsx` | Config loading, error boundary, WS commands |
| `display/src/components/TemplateRouter.tsx` | Template type -> component mapping |
| `display/src/lib/api.ts` | API client with retry + backoff |
| `display/src/lib/ws.ts` | WebSocket manager with reconnection |
| `display/src/lib/mqtt.ts` | MQTT manager singleton |
| `display/src/lib/config.ts` | Device config + credential storage |
| `display/src/lib/types.ts` | Template types + interfaces |
| `display/src/hooks/useMqtt.ts` | MQTT connectivity hook |
| `display/src/hooks/useMonophone.ts` | Phone handset hook |
| `display/src/hooks/useButtonPanel.ts` | Button panel hook |
| `display/src/hooks/useProximity.ts` | Proximity sensor hook |

### Agent

| File | Purpose |
|------|---------|
| `agent/src/lib/identity.ts` | Device identity (deviceId + apiKey) |
| `agent/src/lib/types.ts` | Agent type definitions |
| `agent/src/services/websocket.ts` | WebSocket connection to server |
| `agent/src/services/provisioning.ts` | Agent provisioning flow |
| `agent/src/services/watchdog.ts` | Display process watchdog |
| `agent/src/commands/screenshot.ts` | Screenshot capture + upload |
| `agent/scripts/install-linux.sh` | Linux installer |
| `agent/scripts/install-rpi.sh` | Raspberry Pi installer |
| `agent/scripts/install-windows.ps1` | Windows installer |

### Infrastructure

| File | Purpose |
|------|---------|
| `Dockerfile` | Multi-stage production build |
| `railway.toml` | Railway.app deployment config |
| `.env.example` | Environment variable template |
| `dev.sh` | Development server launcher |
| `setup.sh` | First-time setup script |
| `server/deploy/nginx.conf` | Nginx reverse proxy config |
| `server/deploy/lightman.service` | Server systemd service |
| `server/scripts/backup.sh` | Database backup script |
| `server/scripts/restore.sh` | Database restore script |
| `server/scripts/deploy.sh` | Production deploy script |

---

## Appendix: Design Decisions

| Decision | Rationale |
|----------|-----------|
| **Single port (3401)** | Simplifies firewall rules, proxy config, and closed LAN deployment |
| **Device API Keys (not JWT)** | Devices don't need token rotation. API keys are simpler for embedded/kiosk hardware |
| **MQTT direct to display** | Sub-second latency for hardware events. Bypasses server for speed |
| **localStorage for device creds** | Persists across browser restarts without server-side sessions |
| **No AbortController in display** | Chromium 56 (Samsung Tizen) compatibility requirement |
| **Template-based architecture** | 10 reusable templates cover all 140+ AV point types |
| **Knex.js (not Prisma)** | Better PostgreSQL JSONB support, raw query flexibility |
| **Zustand (not Redux)** | Minimal boilerplate for simple auth/site state |
| **TanStack Query** | Automatic caching, refetching, and server state management |
| **VitePress docs** | Lightweight, Markdown-based, co-located with code |
| **Closed LAN support** | Museum networks have no internet; system must be self-contained |
| **Multi-tenancy via sites** | Single deployment serves multiple museum venues |
| **S3 abstraction** | Switch between local FS (dev/closed LAN) and cloud (hosted) with one env var |

---

*Generated for LIGHTMAN App01 - Museum & Experience Center CMS*
