---
title: Changelog
description: Complete development history of the LIGHTMAN project from Phase 1 through Phase 20.
---

# Changelog

Development history of the LIGHTMAN project across 20 phases, covering 98 issues and 238 tests.

## Phase 20 -- Agent Advanced Features {#phase-20}

**11 new files, 10 modified files -- 4 issues closed (#109-#112)**

- **Log Forwarding:** LogForwarder service batches logs every 30s (max 100), sends via WebSocket `agent:logs` event. Logger listener hook for automatic capture.
- **Network Commands:** Agent supports `ping`, `bandwidth`, `dns`, and `interfaces` commands. HealthReport extended with network field.
- **Watchdog:** Self-healing watchdog detects kiosk crashes, high memory, high disk usage, and WebSocket disconnects. Maintenance commands for manual intervention.
- **OTA Updater:** Download with SHA-256 verification, atomic swap installation, and rollback support. Three new update commands.
- **Server:** Migration 012 adds `source` column to `device_logs`. Migration 013 creates `agent_versions` table.
- **Server:** `deviceLogs` route (GET logs + POST crash-report), `agentUpdates` route (upload + list + download).
- **Server:** `agent:logs` WebSocket handler, bandwidth-test endpoint, `agent:config` log_level support.
- **Server:** agentCommands allowlist expanded: +6 network/maintenance commands, +3 update commands.
- **Build:** 570 KB JS + 43 KB CSS
- **Tests:** 143 server + 95 agent = **238 total (all passing)**

---

## Phase 19 -- Bug Fixes & Enhancements {#phase-19}

**4 new files, 12 modified files -- 9 issues closed (#69-#80)**

- **Display:** URL query parameter provisioning (`?deviceId=xxx&apiKey=yyy`), safe for Chromium 56.
- **Server:** Alert endpoint filters by `device_id`, `from_date`, `to_date`.
- **Server:** DB-backed JWT revocation via `revoked_tokens` table with LRU cache and hourly cleanup.
- **Server:** Force password change on first login (`/change-password` route, `must_change_password` column).
- **Admin:** Auto JWT refresh with 401 retry and 14-minute background refresh cycle.
- **Admin:** Debounced playlist item persistence (800 ms delay).
- **Admin:** Device logs pagination, level filter, and auto-refresh every 5 seconds.
- **Admin:** ChangePasswordPage with ProtectedRoute redirect.
- **Migrations:** 010 `revoked_tokens`, 011 `must_change_password`.
- **Build:** 570 KB JS + 43 KB CSS
- **Tests:** 143 server + 65 agent = **208 total (all passing)**

---

## Phase 18 -- Server Test Suite {#phase-18}

**14 new test files, 2 modified files -- 4 issues closed (#118-#121)**

- **Framework:** Vitest 4.x + supertest, mocking at `getDb()` level, real JWT signing.
- **Infrastructure:** `vitest.config.ts`, `setup.ts` (env vars), `mockDb.ts` (chainable Knex mock), `testApp.ts` (mocked services), `auth.ts` (test fixtures).
- **Middleware tests:** `auth.test.ts` (18 tests), `errorHandler.test.ts` (7 tests).
- **Route tests:** auth (12), health (5), devices (18), heartbeat (10), agentCommands (10), content (13), users (17), sites (16), playlists (17).
- **Key pattern:** mockDb strips table aliases (`'content as c'` becomes `'content'`).
- **Key pattern:** Rate limiter is a module-level singleton -- budget 5 req/min per test file.
- **Tests:** **143 server tests + 65 agent tests = 208 total**

---

## Phase 17 -- CMS Integration {#phase-17}

**12 new files, 8 modified files -- 4 issues closed (#114-#117)**

- **Server:** `pendingCommands` Map, `sendCommandToAgentWithResponse` (30s timeout), `getAgentClient`, capabilities storage, `agent:config` response, health push to admin WebSocket.
- **Server:** `await_response` option on POST commands, GET `/:id/agent`, GET `/:id/health` endpoints.
- **Server:** healthAggregator with 5-minute snapshots and 7-day TTL. Migration 009 creates `device_health` table.
- **Admin:** `agentApi.ts`, `useAgentHealth` hook (React Query + WebSocket real-time updates).
- **Admin:** HealthGauges (SVG arc gauges), ScreenshotViewer (lightbox), AgentTab (quick actions).
- **Admin:** ConfirmDialog, AgentCommandDialog (grouped picker + args), CommandResultPanel (WebSocket notifications).
- **Admin:** DeviceListPage agent column + bulk agent actions, DeviceDetailPage with Overview/Agent tabs.
- **Build:** 563 KB JS + 43 KB CSS
- **Tests:** 65 agent tests passing

---

## Phase 16 -- Platform Support {#phase-16}

**11 new files, 3 modified files -- 4 issues closed (#101-#104)**

- **Linux:** `install-linux.sh`, `uninstall-linux.sh`, `lightman-agent.service` (systemd unit), `.logrotate` config.
- **Windows:** `install-windows.ps1`, `uninstall-windows.ps1`, `lib/winService.ts` (node-windows optional dependency).
- **Samsung SSSP:** `server/services/sssp.ts` (REST client), `ssspMonitor.ts` (60s polling), SSSP power branch in `devices.ts`.
- **Raspberry Pi:** `lib/rpi.ts` (detection, GPU temp, throttle flags, watchdog), `commands/rpi.ts`, `install-rpi.sh`.
- **Health:** Extended HealthReport with optional `gpuTemp`, `throttled`, `sdCardReadOnly` fields.
- **Tests:** 25 new tests (65 total)

---

## Phase 15 -- Agent System Management {#phase-15}

**7 new agent files, 2 new server routes, 3 modified files -- 4 issues closed (#97-#100)**

- **Commands:** `commands/power.ts`, `commands/display.ts`, `commands/kiosk.ts`, `commands/screenshot.ts`.
- **Services:** `services/kiosk.ts` (KioskManager with crash loop detection).
- **Server:** `routes/screenshots.ts`, `routes/agentCommands.ts` (command allowlist).
- **Agent:** Power routing in `devices.ts` when `agent_connected=true`.
- **Security:** `execFile`/`execFileSync` (no shell injection), UUID validation, URL protocol validation.
- **Tests:** 40 tests passing (10 existing + 30 new)

---

## Phase 14 -- Agent Core Framework {#phase-14}

**14 agent files, 2 server files, 1 migration -- 5 issues closed (#92-#96)**

- **Stack:** Node.js + TypeScript + ws + systeminformation + Zod.
- **Services:** WsClient (WebSocket connection manager), HealthMonitor (periodic system stats), CommandExecutor (command dispatch), Provisioning (device pairing).
- **Server:** `agentWs` on `/ws/agent`, columns `agent_connected` / `agent_version` / `last_health` added to devices.
- **Tests:** 10 tests passing

---

## Phase 13 -- Integrations {#phase-13}

**PJLink, DALI/DMX, security hardening, deployment scripts**

- **PJLink:** Projector control with 5-minute status polling.
- **DALI/DMX:** Lighting control via TCP gateway -- scene, dim, and color-temperature commands.
- **Security:** Brute-force lockout, JWT rotation, `token_valid_after` column for forced invalidation.
- **Deployment:** systemd unit files, nginx reverse proxy config, PM2 ecosystem file, backup/restore scripts.

---

## Phase 11-12 -- Admin UI {#phase-11-12}

**Stack: React 19 + Vite + TailwindCSS v4 + React Router + Zustand + React Query**

- **16 pages:** Login, Dashboard, Sites, Floors, Devices (list + detail), Device Groups, Content, Playlists (list + detail), Exhibitions, Schedules, Users, Alerts, Audit Logs, Settings, Change Password.
- **9 UI components:** Sidebar, Header, DataTable, Modal, Toast, ConfirmDialog, HealthGauges, ScreenshotViewer, AgentTab (4 agent-specific components added in Phase 17).
- **3 stores:** `authStore` (JWT + user state), `uiStore` (sidebar, theme), `wsStore` (admin WebSocket).
- **1 hook:** `useAgentHealth` (React Query + WebSocket).
- **Build output:** 563 KB JS, 43 KB CSS (served by Express in production).

---

## Phase 6-10 -- CMS Server {#phase-6-10}

**Stack: Express 4 + TypeScript 5 + Knex.js + PostgreSQL**

- **Port:** 3001
- **Database:** 16 tables across 5 initial migrations (see [Database Schema](./database-schema)).
- **17 route files:** auth, health, devices, heartbeat, content, content-versions, playlists, exhibitions, schedules, sites, floors, device-groups, users, alerts, audit-logs, screenshots, agent-commands.
- **10 services:** displayWs, adminWs, mqttClient, scheduler, offlineDetector, alertMonitor, auditLog, pjlink, dali, sssp.
- **Authentication:** JWT tokens for admin users, API keys for display devices.
- **Password hashing:** bcrypt with 12 salt rounds.
- **Roles:** `super_admin`, `site_admin`, `content_manager`, `operator`.

---

## Phase 1-5 -- Display App {#phase-1-5}

**Stack: Next.js 16 + TypeScript + TailwindCSS v4 + Vitest**

- **36 issues closed** across 5 phases.
- **37 tests** passing.
- **4 app routes:** Home, Device Display, App Renderer, API proxy.
- **12 templates:**
  - `slideshow` -- Image slideshow with configurable timing and transitions
  - `video-loop` -- Looping video playback
  - `iframe` -- Embedded web content
  - `image-static` -- Single static image
  - `welcome-board` -- Visitor welcome display
  - `directory-board` -- Wayfinding / directory listing
  - `menu-board` -- Menu / schedule display
  - `countdown` -- Event countdown timer
  - `weather` -- Weather information display
  - `quote` -- Rotating quotes display
  - `meeting-room` -- Meeting room availability
  - `mqtt-trigger` -- MQTT-triggered content switching
- **Chromium 56 constraint:** All client code compiled to ES2015 (no optional chaining, no nullish coalescing).

---

## Project Totals

| Metric | Count |
|--------|-------|
| Phases completed | 20 |
| Issues closed | 98 |
| Tests passing | 238 |
| Server tests | 143 |
| Agent tests | 95 |
| Database tables | 19 |
| Migrations | 14 |
| API route files | 17 |
| Admin pages | 16 |
| Display templates | 12 |
| Server services | 10 |
