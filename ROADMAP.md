# LIGHTMAN App01 - Roadmap & Issue Tracker

> Last updated: 2026-03-05
> Project: 100+ permanent AV activations for a large office
> Repo: https://github.com/sagrkv/lightman-app01

---

## Current State Summary

The project has a fully built stack:
- **Server**: Express.js, 22 API routes, JWT auth, WebSocket (3 channels), MQTT, PostgreSQL
- **Admin**: React 19, 23 pages, device/content/playlist/schedule management
- **Display**: 10 templates (video-loop, slideshow, media-explorer, nav-map, touch-scroll, monophone-audio, button-audio, video-sync, proximity, multi-screen)
- **Agent**: Node.js daemon with power/screenshot/network/kiosk commands, health monitoring, watchdog
- **Infra**: Docker multi-stage build, Railway deployment, nginx config

---

## Phase 1: Fix Critical Bugs (P0)

### 1.1 Seed creates devices without apiKey - causes 401 after pairing

- **Status**: Open
- **File**: `server/seeds/002_demo_apps.ts` (line 309)
- **Problem**: Devices are created with `config: JSON.stringify({})` -- no apiKey generated. After pairing, the provisioning endpoint returns `apiKey: null`. All subsequent API calls fail with 401 "Invalid API key".
- **Fix**: Generate `crypto.randomBytes(32).toString('hex')` per device in the seed, same as `POST /api/devices` does in `server/src/routes/devices.ts:197`.

### 1.2 Display client shares localStorage across all device slugs

- **Status**: Open
- **File**: `display/src/lib/config.ts` (lines 13-14, 58-88)
- **Problem**: All display URLs (`/display/lobby-welcome-screen`, `/display/heritage-gallery-panel`, etc.) share the same localStorage keys (`lightman_device_id`, `lightman_api_key`). Opening a second device URL in the same browser skips provisioning and reuses the first device's credentials -- shows wrong content.
- **Fix**: Make localStorage keys per-slug, e.g. `lightman_device_id_{slug}` and `lightman_api_key_{slug}`.
- **Note**: In production each machine runs one slug, so this mainly affects development/testing.

### 1.3 Scheduler timezone hardcoded to Asia/Kolkata

- **Status**: Open
- **File**: `server/src/services/scheduler.ts`
- **Problem**: Hardcoded timezone. Should read from `sites.timezone` column.

---

## Phase 2: Production Hardening (P1 - Before Installation)

### 2.1 Network Architecture

For 100+ devices on a closed LAN:

```
[Internet/VPN]
       |
   [Firewall]
       |
   [Main Switch] --- [NTP Server (local)]
       |
   +-------------------------------+
   |   VLAN 10: Management         |
   |   - Lightman Server           |
   |   - MQTT Broker (Mosquitto)   |
   |   - Admin workstations        |
   +-------------------------------+
   |   VLAN 20: Displays           |
   |   - 100+ display devices      |
   |   - ESP32 controllers         |
   |   - Agent daemons             |
   +-------------------------------+
   |   VLAN 30: AV Equipment       |
   |   - Projectors (PJLink)       |
   |   - Samsung SSSP displays     |
   |   - DALI gateways             |
   +-------------------------------+
```

### 2.2 Staggered Wake-on-LAN + Daily Power Cycle

- **Status**: Open
- **Files**: `server/src/services/scheduler.ts`, `server/src/routes/devices.ts`
- **Requirements**:
  - Don't WOL all 100 devices at once -- stagger in groups of 10-20 with 30s gaps
  - Power-on flow: WOL -> wait 60s -> verify agent connected -> retry WOL -> alert if still offline
  - Power-off flow: Agent shutdown command -> verify offline -> alert if still online
  - BIOS requirement: WOL enabled, AC power recovery = "Power On"

**Daily cycle example:**
```
09:00 AM  Schedule: power_on (group: "All Displays")
          -> WOL packet to each device (staggered)
          -> Devices boot -> Agent starts -> connects to server
          -> Agent launches kiosk browser -> display loads assigned app

06:00 PM  Schedule: power_off (group: "All Displays")
          -> Agent receives system:shutdown command
          -> Agent gracefully closes kiosk browser
          -> Agent sends shutdown command to OS
          -> Device powers off
```

### 2.3 Agent Setup Script for Mass Deployment

- **Status**: Open
- **Requirements**:
  - Script takes device slug + server URL as input
  - Installs Node.js 20 if missing
  - Copies agent folder
  - Creates `agent.config.json` with the device slug
  - Registers as systemd service (Linux) or Windows Service
  - Enables auto-login + kiosk mode
  - Tests connectivity to server
- **Platforms**: Windows PC, Raspberry Pi (Linux)

### 2.4 Auto-Recovery Chain (4-Layer Self-Healing)

- **Status**: Partially built, needs end-to-end connection
- **Layers**:

```
Layer 1: Display App (browser)
  - Watchdog hook detects crash -> reload page
  - WebSocket reconnect with exponential backoff
  - Config retry on 401 -> clear credentials -> re-provision

Layer 2: Agent Daemon
  - Watchdog detects kiosk crash -> restart browser (5min cooldown)
  - High memory (>500MB heap, >80% system) -> restart agent
  - WS disconnected >10min -> restart agent

Layer 3: OS Level
  - systemd: Restart=always for agent service
  - Scheduled reboot: Weekly at 3 AM (maintenance window)
  - BIOS: Power-on after power loss (AC recovery)

Layer 4: Network Level
  - WOL for remote power-on
  - Server offline detector -> alert admin
```

### 2.5 Content Delivery Optimization

- **Pre-cache on boot**: Agent downloads assigned content to local storage before display starts
- **Staggered boot**: Groups of 10-20 devices with 30s gaps
- **Local media cache**: Display app offline support for 24h+ without server
- **nginx caching**: Aggressive cache for `/storage/` paths (already configured)

---

## Phase 3: Operational Features (P2 - After Basic Install Works)

### 3.1 Batch Operations in Admin UI

- **Status**: Open
- **Files**: `admin/src/pages/DeviceListPage.tsx`, `admin/src/pages/DashboardPage.tsx`
- **Requirements**:
  - Checkbox multi-select -> bulk power on/off/restart
  - Bulk assign app to device group
  - Device grid view with color-coded status (green/yellow/red)
  - Health heatmap across all devices

### 3.2 Alert Notifications (Email/SMS/WhatsApp)

- **Status**: Open
- **Problem**: Currently alerts only show in admin dashboard. Operator may not be watching.
- **Requirements**:
  - Critical alerts -> email/SMS/WhatsApp notification
  - Configurable notification channels per alert severity
  - Daily summary email of device health

### 3.3 Monitoring Dashboard Improvements

- **Device grid view**: Color-coded status for all 100+ devices at a glance
- **Health heatmap**: CPU/memory/disk across all devices
- **Uptime tracking**: Per-device uptime percentage over 30 days
- **Trend graphs**: Device health over time (currently snapshots only)

### 3.4 Backup Strategy

- **Database**: pg_dump daily to S3/NAS
- **Media files**: Rsync to backup NAS
- **Agent configs**: Stored in DB (recoverable)
- **Device identity**: `.lightman-identity.json` per device (recreatable via re-pairing)

---

## Phase 4: Hardware Integrations (P3 - Nice to Have)

### 4.1 DALI Lighting Integration

- **Status**: Framework exists in `server/src/services/dali.ts`, not integrated
- **Requirements**:
  - Hook into schedule system (lights on/off with power schedule)
  - Scene management (pre-defined lighting scenes per exhibition)
  - MQTT bridge: ESP32 -> MQTT -> server -> DALI gateway

### 4.2 Agent Display Commands (HDMI CEC / DDC)

- **Status**: `agent/src/commands/display.ts` is a placeholder
- **Requirements**:
  - `display:brightness` via DDC/CI (`ddcutil` on Linux)
  - `display:power-off` via HDMI CEC (`cec-client`) or DPMS (`xrandr`)
  - `display:input-switch` via CEC

### 4.3 LG webOS Display Support

- **Status**: Not implemented
- **Requirements**:
  - IPK app deployment service
  - Luna API integration for power/volume/input
  - Monitor pattern similar to SSSP

### 4.4 NTP Time Sync

- **Status**: Agent command `network:ntp-sync` exists
- **Requirements**:
  - Local NTP server on management VLAN
  - Schedule daily NTP sync via agent command
  - Critical for `MultiScreenTemplate` frame accuracy

---

## Priority Matrix

| Priority | Task | Effort | Impact |
|----------|------|--------|--------|
| P0 | Fix seed apiKey generation | 30min | Unblocks all testing |
| P0 | Fix per-slug localStorage | 1hr | Unblocks multi-device testing |
| P0 | Fix scheduler timezone | 30min | Correct schedule execution |
| P1 | Agent setup script for mass deployment | 1 day | Required for 100 machines |
| P1 | Staggered WOL + power cycle schedule | 2 days | Daily automation |
| P1 | Auto-recovery chain (all 4 layers) | 2 days | Reliability |
| P1 | Content pre-caching | 2 days | Performance at scale |
| P2 | Batch operations in admin UI | 2 days | Operator efficiency |
| P2 | Alert notifications (email/SMS) | 1 day | Incident response |
| P2 | Monitoring dashboard improvements | 2 days | Visibility |
| P2 | Backup strategy implementation | 1 day | Data safety |
| P3 | DALI lighting integration | 3 days | Feature |
| P3 | Display commands in agent (CEC/DDC) | 2 days | Display control |
| P3 | LG webOS support | 3 days | Hardware support |
| P3 | NTP sync setup | 1 day | Multi-screen accuracy |

---

## GitHub Issues Quick Reference

Create these issues at: https://github.com/sagrkv/lightman-app01/issues

**Recommended Labels** (create in Settings -> Labels):
- `P0` (red #e11d48) -- Blocks everything
- `P1` (orange #f97316) -- Before installation
- `P2` (yellow #eab308) -- After basic install works
- `P3` (blue #3b82f6) -- Nice to have
- `bug` -- Something broken
- `enhancement` -- New feature

**Issue titles for quick creation:**

1. `fix: Seed creates devices without apiKey -- causes 401 after pairing` [bug, P0]
2. `fix: Display client shares localStorage across all device slugs` [bug, P0]
3. `fix: Scheduler timezone hardcoded to Asia/Kolkata` [bug, P0]
4. `feat: Agent setup script for mass deployment (100+ machines)` [enhancement, P1]
5. `feat: Staggered Wake-on-LAN + daily power cycle schedule` [enhancement, P1]
6. `feat: Auto-recovery chain -- 4-layer self-healing` [enhancement, P1]
7. `feat: Content pre-caching on agent before display boot` [enhancement, P1]
8. `feat: Batch operations in admin UI for 100+ devices` [enhancement, P2]
9. `feat: Alert notifications -- email/SMS/WhatsApp for critical alerts` [enhancement, P2]
10. `feat: Monitoring dashboard -- grid view, heatmap, uptime tracking` [enhancement, P2]
11. `feat: DALI lighting integration with schedule system` [enhancement, P3]
12. `feat: Agent display commands -- HDMI CEC / DDC brightness control` [enhancement, P3]
13. `feat: LG webOS display support` [enhancement, P3]
14. `feat: NTP time sync setup for multi-screen accuracy` [enhancement, P3]

---

## Architecture Docs Reference

- [ARCHITECTURE.md](ARCHITECTURE.md) -- Full system architecture (1356 lines)
- [PRD.md](PRD.md) -- Product requirements document (673 lines)
- [DEVICE-DELIVERY.md](DEVICE-DELIVERY.md) -- Technical deployment guide

---

## Key File Paths

| Area | File | Purpose |
|------|------|---------|
| Server entry | `server/src/index.ts` | Main server startup |
| API routes | `server/src/routes/devices.ts` | Device CRUD, provisioning, power, WOL |
| Scheduler | `server/src/services/scheduler.ts` | Cron job execution |
| Display WS | `server/src/services/displayWs.ts` | Real-time to display screens |
| Agent WS | `server/src/services/agentWs.ts` | Real-time to agent daemons |
| MQTT | `server/src/services/mqttClient.ts` | Hardware event bridge |
| PJLink | `server/src/services/pjlink.ts` | Projector control |
| SSSP | `server/src/services/sssp.ts` | Samsung display control |
| DALI | `server/src/services/dali.ts` | Lighting control (framework) |
| Seeds | `server/seeds/002_demo_apps.ts` | Demo data creation |
| Display app | `display/src/App.tsx` | Display client entry |
| Templates | `display/src/templates/` | 10 template implementations |
| Provisioning | `display/src/components/ProvisioningScreen.tsx` | Device pairing UI |
| Config | `display/src/lib/config.ts` | Credential storage |
| Agent entry | `agent/src/index.ts` | Agent daemon startup |
| Agent power | `agent/src/commands/power.ts` | Shutdown/reboot/suspend |
| Agent health | `agent/src/services/health.ts` | CPU/memory/disk monitoring |
| Agent watchdog | `agent/src/services/watchdog.ts` | Self-healing logic |
| Dockerfile | `Dockerfile` | Multi-stage production build |
| nginx | `server/deploy/nginx.conf` | Reverse proxy config |
