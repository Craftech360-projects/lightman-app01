# LIGHTMAN - Museum Display Management System

## Project Overview
LIGHTMAN is a museum display management platform consisting of a server, admin UI, display frontend, and device agents. It manages kiosk displays across museum sites, handling content delivery, device monitoring, remote control, and automated updates.

## Architecture

### Components
- **Server** (`server/`) — Express.js + TypeScript API, runs in Docker at port 3401 (mapped to 3405 externally)
- **Admin UI** (`admin/`) — React 19 + TypeScript + Tailwind CSS + Vite, served from Docker
- **Display** (`display/`) — Vite SPA served at `/display/:slug`, shown on kiosk devices
- **Agent** (`agent/`) — Node.js daemon installed on Windows/Linux museum display machines

### Infrastructure
- **Server**: Docker container `lightman-app` on `wipro-poweredge-r360` (Tailscale: `100.124.40.69`, LAN: `192.168.10.100`)
- **Database**: PostgreSQL 16 in Docker container `lightman-db`
- **Devices**: Windows 10 kiosk machines on `192.168.10.10x` range

### Docker Run Command
```bash
docker run -d --name lightman-app -p 3405:3401 \
  -v /home/wipro/lightman-app01/server/storage:/app/server/storage \
  -v /home/wipro/lightman-app01/agent:/app/agent \
  --link lightman-db \
  -e DATABASE_URL='postgresql://postgres:postgres123@lightman-db:5432/lightman' \
  -e NODE_ENV=production \
  -e JWT_SECRET='CHANGE_ME_TO_A_STRONG_RANDOM_STRING_AT_LEAST_32_CHARS' \
  -e CORS_ORIGIN='*' \
  lightman-app
```

## Agent System

### Overview
The agent (`agent/`) is a Node.js daemon that runs on each display machine. It manages kiosk browsers, reports health, handles remote commands, and auto-updates.

### Key Features
- **Kiosk Management**: Launches Chrome in fullscreen, crash recovery, shell replacement mode
- **Multi-Screen**: Detects and manages multiple displays with screen mapping
- **Health Monitoring**: Reports CPU, memory, disk, temperature, network, OS info, screen info every 60s
- **Remote Commands**: Reboot, shutdown, restart browser, screenshots, serial port control
- **Auto-Update**: Polls server every 5 min, downloads and installs new versions automatically
- **Hardware Integration**: Serial bridge, OSC bridge, HLK-LD2410B presence sensor
- **Power Scheduling**: Cron-based shutdown/startup (default: 7PM off, 8AM on IST)

### Agent Version Management
- Agent version is in `agent/package.json`
- Bump version, push to GitHub, pull on server, build and upload tarball
- Agents on v1.0.28+ have auto-update with proper auth headers
- Devices on older versions (v1.0.12) need manual update via setup script

### Agent Install/Update (One-Liner)
On any Windows device, run in PowerShell as Administrator:
```powershell
powershell -ep bypass -c "irm 'http://192.168.10.100:3405/setup.ps1' | iex"
```
- **Fresh install**: Installs Node.js, Chrome, NSSM service, prompts for device slug
- **Update**: Downloads latest agent, backs up, extracts, restarts service

### Agent Deploy Pipeline
1. Edit agent code locally
2. Bump version in `agent/package.json`
3. `git push origin main`
4. SSH to server: `cd ~/lightman-app01 && git pull origin main`
5. Build agent: `cd agent && npm install && npm run build && npm prune --omit=dev`
6. Create tarball and upload for both platforms:
```bash
tar -czf /tmp/agent.tar.gz dist/ node_modules/ package.json agent.config.json
# Upload for both linux and windows via /api/agent/upload
```
7. Connected agents auto-update within 5 minutes
8. The `scripts/auto-deploy-agent.sh` automates steps 4-6 (needs TypeScript globally: `sudo npm install -g typescript`)

### Server Rebuild (for admin UI or server API changes)
```bash
cd ~/lightman-app01
git pull origin main
docker build -t lightman-app .
docker stop lightman-app && docker rm lightman-app
# Then run the docker run command above
```

## API Endpoints (Agent-Related)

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

### Setup Script
- `GET /setup.ps1` — Serves Windows install/update script with auto-injected server URL

## Device Inventory (Wipro Museum Site)

| Slug | IP | Type | Notes |
|------|-----|------|-------|
| a-av01 | 192.168.10.101 | custom08-museum-kiosk | |
| a-av02 | 192.168.10.102 | custom06-reception-program | Separate dev happening |
| a-av03 | 192.168.10.103 | custom01-wipro-timeline | |
| b-av01 | — | — | No MAC/IP |
| b-av02 | 192.168.10.104 | custom07-osc | |
| c-av01 | 192.168.10.105 | app04-media-loop | |
| c-av02 | 192.168.10.106 | app03-touch-carousel | |
| c-av03 | 192.168.10.107 | app03-touch-carousel | |
| d-av01 | 192.168.10.108 | custom06-reception-program | |
| d-av02 | 192.168.10.110 | touch-scroll | |

## Server Access
- **SSH**: `sshpass -p '12345Six' ssh wipro@100.124.40.69` (via Tailscale)
- **Admin UI**: `http://192.168.10.100:3405` (LAN) or `http://100.124.40.69:3405` (Tailscale)
- **Admin Login**: `admin@lightman.local` / `admin123`

## External Repos
- `cft-yamuna/wipro-agent-final` — Original standalone agent repo (now merged into `agent/` here)

## Tech Stack
- **Server**: Express.js, TypeScript, Knex.js, PostgreSQL, WebSocket
- **Admin**: React 19, TypeScript, Tailwind CSS, Vite, Zustand, TanStack Query
- **Display**: React, Vite, Framer Motion
- **Agent**: Node.js, TypeScript, systeminformation, ws, zod
- **Infra**: Docker, NSSM (Windows service manager), systemd (Linux)
