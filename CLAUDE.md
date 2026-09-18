# LIGHTMAN - Museum Display Management System

## Project Overview
LIGHTMAN is a museum display management platform consisting of a server, admin UI, display frontend, and device agents. It manages kiosk displays across museum sites, handling content delivery, device monitoring, remote control, and automated updates.

## Architecture

### Components
- **Server** (`server/`) — Express.js + TypeScript API, runs in Docker at port 3401
- **Admin UI** (`admin/`) — React 19 + TypeScript + Tailwind CSS + Vite, served from Docker
- **Display** (`display/`) — Vite SPA served at `/display/:slug`, shown on kiosk devices. Dev server at port 3403
- **Agent** (`agent/`) — Node.js daemon installed on Windows/Linux museum display machines

### Infrastructure
- **Server**: Docker container `lightman-app` on , LAN: `192.168.10.100`)
- **Database**: PostgreSQL 16 in Docker container `lightman-db`
- **Devices**: Windows 11 Pro kiosk machines on `192.168.10.10x` range
- **Site ID**: `e74b5c5f-dd1c-4d0a-9520-9f4cac3881b2` (needed for API calls)

### Ports
| Service | Port |
|---------|------|
| Server API / Admin UI | 3401 |
| Display dev server (Vite) | 3403 |
| Chrome remote debugging (on kiosks) | 9222 |
| PostgreSQL | 5432 |

### Docker Build & Run
Multi-stage build: deps → builder (compiles server TS, builds admin + display Vite) → runner (Node 20 Alpine, non-root `lightman` user). Runs migrations and seeds on startup.

```bash
# Build
docker build -t lightman-app .

# Run
docker run -d --name lightman-app --net=host \
  -v /home/wipro/lightman-app01/server/storage:/app/server/storage \
  -v /home/wipro/lightman-app01/agent:/app/agent \
  -e DATABASE_URL='postgresql://postgres:postgres123@127.0.0.1:5432/lightman' \
  -e NODE_ENV=production \
  -e JWT_SECRET='CHANGE_ME_TO_A_STRONG_RANDOM_STRING_AT_LEAST_32_CHARS' \
  -e CORS_ORIGIN='*' \
  --restart unless-stopped \
  lightman-app
```

### Environment Variables
| Variable | Default | Description |
|----------|---------|-------------|
| DATABASE_URL | — | PostgreSQL connection string |
| JWT_SECRET | — | Min 32 chars |
| JWT_EXPIRY | 24h | Token lifetime |
| CORS_ORIGIN | * | Allowed origins |
| STORAGE_PATH | ./storage | Local file storage |
| S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY | — | Optional cloud storage |
| MQTT_URL | — | Optional Mosquitto integration |

## Display Template System

### How Templates Work
1. Device connects to server with its slug, deviceId, and apiKey
2. Server looks up `devices.app_id` → `apps.template_type` to determine which template to load
3. Display app's `TemplateRouter.tsx` renders the matching React component from the template registry
4. Touch templates have 30-second inactivity timeout before resetting to home

### Available Templates
app01-monophone-audio, app02-monophone-video, app03-touch-carousel, app04-media-loop, app05-interactive-map, app06-media-browser, app08-quote-scroll, touch-scroll, proximity, multi-screen, custom01-wipro-timeline, custom06-reception-program, custom07-osc, custom08-museum-kiosk, custom09-multi-trigger, custom10-wipro-global-map

### Typography — MANDATORY for ALL apps & templates
Every app and display template **MUST** use these two fonts, no exceptions:
- **Headings / titles / labels → Cabinet Grotesk** (`CabinetGrotesk`, variable weight `100–900`; SVG labels may use the `CabinetGrotesk-Bold` / `CabinetGrotesk Bold` family names)
- **Paragraphs / body / descriptive copy → General Sans** (`General Sans`, registered globally in `display/src/index.css`)

Font files live in `display/src/assets/fonts/` (`CabinetGrotesk-Variable.ttf`, `GeneralSans-Regular.otf`). Do not substitute `system-ui` or any other family for visible heading or body text. When adding or editing any UI — in any template, the admin UI, or the display app — apply Cabinet Grotesk to headings and General Sans to paragraph text.

### Display Dev Server
```bash
cd display && npm run dev
# Opens at http://localhost:3403
# Proxies /api, /storage, /ws to localhost:3401
```

Test a specific display locally:
```
http://localhost:3403/display/a-av03?deviceId=11111111-2222-3333-4444-555555555555&apiKey=dev-api-key-a-av03
```

### Short URL
`GET /d/:slug` redirects to `/display/:slug?deviceId=xxx&apiKey=xxx` (auto-injects credentials from DB)

## Agent System

### Overview
The agent (`agent/`) is a Node.js daemon that runs on each display machine. It manages kiosk browsers, reports health, handles remote commands, and auto-updates. Current version: **v1.0.83**.

### Key Features
- **Kiosk Management**: Launches Chrome in fullscreen, crash recovery (max 10 crashes/5min), shell replacement mode
- **Multi-Screen**: Detects and manages multiple displays with screen mapping
- **Health Monitoring**: Reports CPU, memory, disk, temperature, network, OS info, screen info every 60s
- **Remote Commands**: Reboot, shutdown, restart browser, screenshots, serial port control
- **Auto-Update**: Polls server every 5 min, downloads and installs new versions automatically
- **Hardware Integration**: Serial bridge, OSC bridge, HLK-LD2410B presence sensor
- **Power Scheduling**: Cron-based shutdown/startup (default: 7PM off, 8AM on IST, 60s warning)
- **Chrome Args**: fullscreen, translate disabled, extensions disabled, autoplay allowed, remote debugging on 127.0.0.1:9222

### Presence Sensor (HLK-LD2410B)
- Auto-detects USB serial ports (COM3+ on Windows, /dev/ttyACM* or /dev/ttyUSB* on Linux)
- Baud rate: 115200
- Protocol: "Present" / "Clear" / "Ready." line-delimited messages
- 30-second retry if port not found, 10-second probe timeout per candidate
- Events forwarded to server via WebSocket and broadcast locally to Chrome

### Agent Configuration
File: `agent/agent.config.json` (device-specific, preserved across updates)
- Server URL, device slug, health interval (60s), poll interval (10s)
- Chrome path, default display URL (`http://localhost:3403/display/{slug}`)
- Power schedule (IST), crash recovery limits

### Agent Version Management
- Agent version is in `agent/package.json` (currently v1.0.83)
- All devices on v1.0.28+ have auto-update with proper auth headers

### Agent Install/Update (One-Liner)
On any Windows device, run in PowerShell as Administrator:
```powershell
powershell -ep bypass -c "irm 'http://192.168.10.100:3401/setup.ps1' | iex"
```
- **Fresh install**: Installs Node.js, Chrome, NSSM service, prompts for device slug
- **Update**: Downloads latest agent, backs up, extracts, restarts service

### Agent Deploy Pipeline
1. Edit agent code locally
2. Bump version in `agent/package.json`
3. `git push origin main`
4. Server pulls latest: `cd ~/lightman-app01 && git pull origin main`
5. Build agent: `cd agent && npm install && npm run build && npm prune --omit=dev`
6. Create tarball and upload for both platforms:
```bash
tar -czf /tmp/agent.tar.gz dist/ node_modules/ package.json agent.config.json
# Upload for both linux and windows via /api/agent/upload
```
7. Connected agents auto-update within 5 minutes
8. Steps 4-6 run automatically via `scripts/auto-deploy-agent.sh` on a cron on the server (needs TypeScript globally: `sudo npm install -g typescript`)
9. `scripts/auto-deploy-all.sh` handles server+admin+display+agent changes and rebuilds Docker if needed — this runs on its own cron on the server, triggered by `git push origin main`. No manual server access is required for routine deploys.

### Server Rebuild (for admin UI, display, or server API changes)
Handled automatically by `scripts/auto-deploy-all.sh` on its cron once changes land on `main`. Manual steps, for reference only:
```bash
cd ~/lightman-app01
git pull origin main
docker build -t lightman-app .
docker stop lightman-app && docker rm lightman-app
# Then run the docker run command above
```

### Restarting Chrome on a Kiosk
Kill Chrome via SSH — the agent auto-relaunches it with fresh content:
```bash
sshpass -p '12345Six' ssh wipro@100.124.40.69 \
  'sshpass -p "Wipro123" ssh -o StrictHostKeyChecking=no kiosk@192.168.10.103 "taskkill /F /IM chrome.exe"'
```

## API Endpoints

### Agent Updates
- `GET /api/agent/status?site_id=xxx` — All devices with current vs latest version, update_status
- `POST /api/agent/push-update` — Push instant update: `{"device_id":"uuid"}` or `{"all":true}`
- `GET /api/agent/check-update?current_version=x&platform=windows` — Device polls for updates (device auth)
- `POST /api/agent/upload` — Upload agent tarball (admin auth)
- `GET /api/agent/versions` — List uploaded versions
- `GET /api/agent/download/:id` — Download tarball (JWT or device auth)

### Agent Commands
- `POST /api/devices/:id/agent-command` — Send command to device agent
- `GET /api/devices/:id/agent` — Get agent info (version, health, capabilities)
- `GET /api/devices/:id/health?limit=100` — Health history

### Analytics & Visitor Engagement
Admin UI: **Analytics** page (`/analytics`). Role-gated to super_admin / site_admin / content_manager.

- `GET /api/analytics/overview?site_id=&grain=day|week|month[&device_id=]` — fleet block (status, avg CPU/mem/temp, alerts) **and** the visitor block (KPIs, hour-of-day, zone heatmap, top devices) in one call
- `GET /api/analytics/drill?site_id=&grain=&level=site|zone|device[&id=]` — the same metric block at any level, plus children and a daily trend
- `GET /api/analytics/operational?site_id=&hours=` — fleet uptime, status mix, projector lamp hours, devices running hot
- `GET /api/analytics/health-timeseries?site_id=&hours=` — hourly CPU/mem/temp averages
- `GET /api/analytics/zones?site_id=` — per-zone share of devices online
- `GET /api/engagement/summary|dwell-by-exhibit|heatmap|busiest-hours?site_id=&hours=[&tz=]` — fast zone-level views off the hourly rollup
- `GET /api/engagement/export.csv?site_id=&hours=[&device_id=]` — raw interaction events (50k row cap)

**How the data gets there**
- **Presence** — the agent's HLK-LD2410B sensor emits `sensor:present` / `sensor:clear`; `agentWs` persists them to `presence_events`.
- **Interactions** — `display/src/hooks/useInteractionTelemetry.ts` sends `display:interaction` over the display WS into `interaction_events`. `TemplateRouter` adds a universal coalesced `tap` capture for every template *except* the self-instrumented ones (app03, app05, app06), which emit richer semantic events instead. Taps/swipes coalesce to ~1 message/sec, so this never touches the animation hot path.
- **Rollup** — `engagementAggregator` upserts `engagement_rollup` every 5 min, bucketed on the **site's local hour** (UTC bucketing skews hour-of-day charts in half-hour zones like IST). Raw events kept 90 days, rollups 13 months.
- A device with a presence sensor uses real occupancy; one without has visits inferred from its touch stream (60s sessionization gap). The two never double-count.

### HiLight — Remote Desktop
Live screen + full mouse/keyboard control of any kiosk from the admin panel. Admin UI: a
full-page route at `/devices/:id/hilight`, reached from the **HiLight** button on the device
header or the per-row icon in the device list.

**Exactly one session runs server-wide.** That is the whole point of the design — concurrent
streams would degrade the server for everyone. `server/src/services/hilightSession.ts` holds an
**in-memory singleton as the lock**; the `hilight_sessions` row is only the record. A DB-primary
lock would be dangerous here: what's guarded is a pair of live sockets that exist only in process
memory, so a container restart would leave an un-endable row deadlocking the whole fleet. The
partial unique index on `is_active_lock` is a bug-catcher — a `23505` means the memory lock has
a hole.

Auto-release: on admin disconnect (5s grace, then reaped) and after **15 min with no input**.
Frames deliberately do NOT count as activity, or a passive viewer would hold the lock forever.
No hard cap. Below `super_admin`, force-release needs the holder idle ≥ 60s.

**Three planes.** Control rides the existing `/ws/agent` + `/ws/admin`; media gets its own
socket pair (`/ws/hilight` and `/ws/hilight/agent`) because neither existing socket can carry
binary — the agent's is JSON-text behind a lossy 100-message queue, and the admin client
`JSON.parse`s every message. The server reads only a 16-byte header per frame and forwards the
same Buffer: it never decodes a JPEG.

**Backpressure — drop, never queue.** At 2 MiB of `bufferedAmount` the relay drops the frame and
steps the agent down the ladder (15→10→6→3 fps, q60→45→35); at 12 MiB it ends the session with
`slow_admin`. Keyframes and file chunks are exempt from dropping. Queueing frames server-side is
how a 100 MiB socket buffer and an OOM happen.

**Two capture modes**, behind one `CaptureSource` interface (`agent/src/services/hilight/types.ts`)
so the service can switch mid-session.

`cdp` uses Chrome DevTools screencast on 9222+screenIndex — always available, needs no helper,
sees the page. Rate control is a **delayed screencast ack**, not `everyNthFrame` — the latter
counts compositor frames, which idle at 0 on a static exhibit and then burst.

`desktop` streams the real Windows screen through `agent/scripts/hilight-helper.ps1`, run by the
**`HiLight Remote Helper`** scheduled task (`-LogonType Interactive -RunLevel Highest`,
`ExecutionTimeLimit` **zero** — the 3-day default would silently kill a kiosk's helper). The agent
re-registers it on every start, so existing kiosks get desktop mode from the ordinary OTA with no
reboot; `setup-windows.ps1` (phase 6l) and `setup-device-power-only.ps1` (folded into phase 10 —
**do not renumber**, `app.ts` asserts the `[6/9]`/`[7/9]` strings) register it for a fresh machine,
and `uninstall.ps1` removes the task, a `HiLight*` wildcard sweep, and the helper process by
command line. A box with no interactive session reports `no-interactive-session` and falls back
to `cdp` with that reason shown, rather than a black canvas.

Why a separate process at all: the agent is LocalSystem in **Session 0**, where `BitBlt` returns
a blank desktop and `SendInput` reaches nothing. And no native npm module can ever ship — the
Linux server builds `node_modules/` and the same tarball goes to Windows — so PowerShell 5.1 with
`Add-Type` P/Invoke is the only route, the same reason `serialBridge.ts` reads COM ports that way.

Helper details worth knowing:
- **`SetThreadDpiAwarenessContext(-4)` is what actually matters**, not the process-level call:
  powershell.exe's manifest usually already declares DPI awareness, so the process call fails with
  ACCESS_DENIED. Without per-monitor-v2 a 4K panel at 150% reports 2560×1440 and every click lands
  ~33% off — the highest-probability silent failure in the feature.
- Capture is `StretchBlt` into a **pre-allocated top-down DIB** wrapped by a `Bitmap` in place.
  `Graphics.CopyFromScreen` would allocate 33 MB per frame at 4K, which is what trips the
  watchdog's memory ceiling. `GdiFlush()` before reading the bits, or frames tear.
- **Measured** at 1920×1080→1280×720 on an Intel iGPU: 38 ms blit COLORONCOLOR / 55 ms HALFTONE,
  and only **5.6 ms** to JPEG-encode. The cost is the GPU→CPU readback and is nearly independent
  of destination size — so resolution is cheap and the stretch mode is chosen from the scale
  factor (HALFTONE below 0.9, where text legibility is worth the 45%).
- Unchanged frames are skipped via FNV-1a over every 4th pixel, so a static exhibit costs the hash
  and nothing else. Keyframe every 5 s regardless.
- `SRCCOPY` **without** `CAPTUREBLT`: CAPTUREBLT forces layered windows to repaint, which visitors
  standing at the exhibit would see as a flicker.
- Absolute mouse uses `MOUSEEVENTF_VIRTUALDESK` normalised by `(VW-1)`, not `VW` — with `VW` the
  rightmost column is unreachable, exactly where scroll bars and close buttons live.
- Stuck-modifier failsafe: unconditional key-up for every modifier on stop, disconnect and idle.
- `OpenInputDesktop` detects the **secure desktop** (UAC / lock screen) and says so instead of
  streaming black.
- `powershell.exe -STA -File … -SelfTest` prints DPI mode, monitor list and capture timings as
  JSON — also reachable as the `hilight:helper-status` agent command.

Transport is a named pipe (`\\.\pipe\hilight-remote`, `[u32 len][u8 type][payload]`) with an
ACL limited to SYSTEM + Administrators **and** a 32-byte token the agent rotates per session —
libuv gives Node-created pipes a NULL DACL, so the ACL is not trusted alone.

Coordinates travel as **fractions of the source frame (0..1)** — the only scheme that survives a
resolution change, devicePixelRatio, letterboxing and a mid-session monitor switch without either
end knowing the other's geometry. The helper owns monitor geometry and maps the fractions itself.

**File transfer** is an agent capability, not a capture one, so it works in both modes and without
the helper. Everything is confined to the **root of the system drive** (`%SystemDrive%\`, i.e.
`C:\`) **in both directions** — read from `SystemDrive` rather than hard-coded, so a box imaged
onto another letter doesn't write to a drive nobody is looking at. Deliberately *not* a user
profile: the agent is LocalSystem, so its own `homedir()` is `systemprofile`, and a machine whose
profile failed to load signs the user into `C:\Users\TEMP.MACHINE`, which Windows discards at
logoff — **LM-TESTING is in exactly that state**, running on `TEMP.LM-LENOVO1` from an earlier
clone of the image, so anything pushed into that profile was lost at logoff. The drive root is
always present, always writable by SYSTEM, survives a logoff, and is the first thing an operator
sees on the remote desktop. `hilight:status` reports the resolved root and whether it is writable.
Only files sitting directly in the root are listed, never a subdirectory; `pagefile.sys`,
`bootmgr` and the rest of the boot/paging set are hidden from the listing and refused by name, so
the panel's delete button cannot reach them. The admin names a file in the root, never a path —
which is what keeps a write out of `…\Lightman\Agent\dist` (RCE against the agent on its next
restart). To pull something else, copy it to `C:\` using the remote desktop you are already
driving. Push goes over HTTP (`POST /api/devices/:id/hilight/files`, ≤100 MB) and the agent collects it with its own
device token; only a pointer crosses the relay, because 100 MB interleaved with video would
either stall the stream or overflow the socket buffer. Pull streams back as `FILE_CHUNK` frames
(1 MiB), and the stream drops to 5 fps for the duration — chunks are exempt from dropping, so the
picture yields to the file rather than the other way round. A transfer requires the caller to hold
the session on that device.

Endpoints: `POST|DELETE /api/devices/:id/hilight/session` · `GET /api/hilight/session` ·
`POST /api/hilight/force-release` · `GET /api/devices/:id/hilight/capabilities` ·
`GET /api/devices/:id/hilight/sessions` · `POST /api/hilight/diagnose` ·
`POST /api/devices/:id/hilight/files` · `GET /api/hilight/transfer/:id` (device auth, single-use).
A 409 carries `data.session` naming the holder, so the UI can say who has it rather than "conflict".

Relay auth is a **single-purpose 32-byte token minted per session**, not the admin JWT — a JWT in
a query string lands in access logs and stays valid 24h. Compared with `timingSafeEqual`.

During a session the agent broadcasts `hilight:session-start`/`-end` on the local event server
(127.0.0.1:3402). The display uses that (`useHilightSessionActive`) to **suppress the 30-second
touch-template inactivity reset** — otherwise the template remounts under the admin's hands
mid-diagnosis — and to **stop counting admin taps as visitor interactions**.

There is **no special-keys bar**. It offered Esc, the Windows shell combos (Alt+Tab, Win, Win+D,
Win+R, Alt+F4, Task Mgr) and F1–F12 as buttons, and it was removed: on a kiosk the shell combos
are either meaningless or actively unwanted, and **Ctrl+Alt+Del could never work at all** —
Windows reserves the secure attention sequence, and these boxes set `DisableCAD=1` with auto-logon
anyway. The `combo` input kind still exists in the agent and the protocol; nothing in the admin UI
sends it now. Ordinary keystrokes still go through the canvas as before.

Other known limits, stated plainly in the UI: visitors see the cursor move; ~8–15 fps is
administration-grade, not a way to judge playback smoothness. GDI may
return black where Chrome uses a hardware video overlay; if that shows up on a video-heavy
exhibit the guidance is *desktop mode for machine control, CDP mode for what the visitor sees*,
which is exactly why both modes exist. `-SelfTest` reports `suspectBlank` to detect it.

### Schedule Stagger
`schedules.stagger_seconds` inserts a gap between devices on `power_on` / `power_off` instead of firing the whole building on one tick. Null/0 keeps the all-at-once behaviour. Devices run in display-name order so the sequence is the same every morning. Capped at 3600s.

Because a staggered run deliberately outlives the 30s API timeout, `POST /api/schedules/:id/execute` starts it detached and returns `{staggered: true}`; progress arrives as `scheduler:progress` on the admin WebSocket.

### Utility Endpoints
- `GET /setup.ps1` — Windows agent setup/update script (server URL auto-injected)
- `GET /ssh.ps1` — OpenSSH installation for Windows kiosk
- `GET /fix.ps1` — Sets agent shellMode=true, configures auto-login
- `GET /openssh.zip` — Offline OpenSSH installer
- `GET /d/:slug` — Short URL redirect to display page with credentials
- `GET /api/agent/bandwidth-test` — 1MB download for network diagnostics

### Server Middleware
- Rate limiting: 200 req/min per IP on `/api/`
- Body limit: 1MB (JSON/URL-encoded)
- Request timeout: 30s for API, 10min for uploads
- Security: Helmet (CSP/HSTS disabled for flexibility)

## Device Inventory (Wipro Museum Site)

| Slug | IP | Type | Notes |
|------|-----|------|-------|
| a-av01 | 192.168.10.101 | custom08-museum-kiosk | 55" display, 3840x2160, Win11 Pro |
| a-av02 | 192.168.10.102 | custom06-reception-program | Separate dev happening |
| a-av03 | 192.168.10.103 | custom01-wipro-timeline | |
| b-av01 | — | — | No MAC/IP |
| b-av02 | 192.168.10.104 | custom07-osc | |
| c-av01 | 192.168.10.105 | app04-media-loop | |
| c-av02 | 192.168.10.106 | app03-touch-carousel | GeneralSans font |
| c-av03 | 192.168.10.107 | app03-touch-carousel | GeneralSans font |
| d-av01 | 192.168.10.108 | custom06-reception-program | |
| d-av02 | 192.168.10.110 | touch-scroll | GeneralSans font |

### Kiosk Hardware (typical)
- **CPU**: Intel i5-14500T (14 cores / 20 threads, 1.7 GHz)
- **RAM**: 32 GB
- **GPU**: Intel UHD 770 (integrated, 2GB VRAM)
- **OS**: Windows 11 Pro

## Access

- **Admin Login**: `admin@hilight.local` / `admin123`

### Kiosks (via server jump)
- **User**: `kiosk` / **Password**: `Wipro123`
- **SSH**: `sshpass -p "Wipro123" ssh -o StrictHostKeyChecking=no kiosk@192.168.10.10x`
- Must SSH via server first (kiosks are on LAN only)

## Performance Notes
- **CSS `drop-shadow` filter** on animated elements kills FPS on integrated Intel GPUs (21fps → 56fps when disabled). Currently disabled on dandelion components.
- **Canvas pre-rendering** (DandelionCanvasRenderer) pre-renders breathing frames as offscreen canvases to avoid per-frame SVG path calculations. 70 frames at 67ms interval for slow dreamy breathing.
- Chrome remote debugging (port 9222) can be used to measure FPS via DevTools protocol. A `fps.ps1` script is deployed to kiosks for this.

## FPS Measurement (on kiosks)
Upload and run via SSH:
```bash
sshpass -p "Wipro123" scp fps.ps1 kiosk@192.168.10.103:C:/Users/kiosk/fps.ps1
sshpass -p "Wipro123" ssh kiosk@192.168.10.103 "powershell -ExecutionPolicy Bypass -File C:\\Users\\kiosk\\fps.ps1"
```

## External Repos
- `cft-yamuna/wipro-agent-final` — Original standalone agent repo (now merged into `agent/` here)

## Tech Stack
- **Server**: Express.js, TypeScript, Knex.js, PostgreSQL, WebSocket
- **Admin**: React 19, TypeScript, Tailwind CSS, Vite, Zustand, TanStack Query
- **Display**: React, Vite, Framer Motion, GSAP
- **Agent**: Node.js, TypeScript, systeminformation, ws, zod
- **Infra**: Docker, NSSM (Windows service manager), systemd (Linux)

# currentDate
Today's date is 2026-04-11.
