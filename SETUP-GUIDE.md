# LIGHTMAN - Complete Setup Guide

## Architecture Overview

```
┌─────────────────────────────────┐
│  MAIN SERVER (Laptop 1)        │
│  IP: 192.168.x.x:3401         │
│                                │
│  - Express API Server          │
│  - PostgreSQL Database         │
│  - Admin Panel (web UI)        │
│  - Display pages (served)      │
│  - WebSocket hub               │
│  - WOL packet sender           │
└──────────┬─────────────────────┘
           │ Network (Ethernet/Wi-Fi)
     ┌─────┼─────────┬───────────┐
     │     │         │           │
  Kiosk 1  Kiosk 2   ...     Kiosk N
  (agent)  (agent)            (agent)
```

Each kiosk machine runs ONLY the agent. The agent:
- Connects to the central server via WebSocket
- Launches Chrome in kiosk/fullscreen mode
- Chrome loads the display page from the central server
- Receives shutdown/restart commands from admin
- Reports health metrics (CPU, RAM, disk, network)
- Follows a power schedule (auto-shutdown at configured time)

---

## Part 1: Server Setup (Do Once on Main Laptop)

### Prerequisites
- Node.js v18+ installed
- PostgreSQL installed and running
- Git

### Steps

```bash
# 1. Clone the repo
git clone <repo-url> lightman-app01
cd lightman-app01

# 2. Install all dependencies
cd server && npm install
cd ../admin && npm install
cd ../display && npm install
cd ../agent && npm install
cd ..

# 3. Configure server
# Edit server/.env - set your PostgreSQL password:
#   DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/lightman
#   CORS_ORIGIN=*
#   PORT=3401

# 4. Create database
# In pgAdmin or psql:
#   CREATE DATABASE lightman;

# 5. Run migrations
cd server && npm run migrate

# 6. Build the display (production build served by server)
cd ../display && npm run build

# 7. Build admin panel (optional - for production)
cd ../admin && npm run build

# 8. Start the server
cd ../server && npm run dev
```

### Find Your Server IP
```bash
ipconfig    # Windows
ifconfig    # Linux/Mac
```
Note the IPv4 address (e.g., `192.168.0.122`). All kiosks will connect to this IP.

### Firewall
Allow port 3401 through Windows Firewall:
```powershell
netsh advfirewall firewall add rule name="Lightman Server" dir=in action=allow protocol=TCP localport=3401
```

---

## Part 2: Create a Device in Admin Panel

Before setting up a kiosk, create the device in the admin panel:

1. Open `http://localhost:3401` (or your server IP) in a browser
2. Log in to the admin panel
3. Go to **Devices** → **Add Device**
4. Fill in:
   - **Display Name**: e.g., "Lobby Welcome Screen"
   - **Slug**: e.g., `lobby-welcome-screen` (unique identifier, no spaces)
   - **Type**: `kiosk` or `display`
   - **MAC Address**: The kiosk machine's Ethernet MAC (for WOL)
   - **Site**: Select your site
5. Save the device
6. Note the **device ID** and **API key** (shown in device config)

### Getting Device Credentials
If you need the credentials later:
```bash
# Run on the server machine
cd server
node -e "
const knex = require('knex')({client:'pg',connection:'postgresql://postgres:YOUR_PASSWORD@localhost:5432/lightman'});
knex('devices').where('slug','YOUR-DEVICE-SLUG').select('id','config').first().then(d=>{
  const cfg = typeof d.config === 'string' ? JSON.parse(d.config) : d.config;
  console.log('deviceId:', d.id);
  console.log('apiKey:', cfg.apiKey);
  knex.destroy();
})
"
```

---

## Part 3: Kiosk Machine Setup

### What You Need
- The `lightman-app01` folder copied to the kiosk machine (USB drive or network share)
- Server IP address
- Device slug (created in Part 2)
- Admin PowerShell access on the kiosk machine

### Step 1: Run the Setup Script

Open **PowerShell as Administrator** on the kiosk machine:

```powershell
cd C:\path\to\lightman-app01\agent
.\setup-device-local.ps1 -ServerUrl "http://SERVER_IP:3401" -DeviceSlug "your-device-slug"
```

Example:
```powershell
.\setup-device-local.ps1 -ServerUrl "http://192.168.0.122:3401" -DeviceSlug "lobby-welcome-screen"
```

**What the script does:**
1. Configures Wake-on-LAN on the network adapter
2. Checks/installs Node.js if missing
3. Installs agent dependencies (`npm install`)
4. Generates `agent.config.json` with:
   - `localServices: false` (no local server needed)
   - Kiosk URL pointing to central server
   - Power schedule (default: shutdown at 7 PM IST)

### Step 2: Start the Agent

```powershell
cd C:\path\to\lightman-app01\agent
npx tsx src/index.ts
```

The agent will:
- Connect to the server via WebSocket
- Launch Chrome in fullscreen pointing to `http://SERVER_IP:3401/display/SLUG`

### Step 3: Provision the Display

The first time Chrome loads, it needs credentials. Two options:

**Option A: Auto-provision via URL (recommended)**
Open this URL in the kiosk Chrome (replace values):
```
http://SERVER_IP:3401/display/SLUG?deviceId=DEVICE_ID&apiKey=API_KEY
```
Credentials are saved in Chrome localStorage. After this, the normal URL works.

**Option B: Pairing Code**
1. The display shows a 6-digit pairing code
2. Go to admin panel → Devices → find the device → enter the code
3. Display auto-provisions after admin confirms

### Step 4: Assign an App

1. In admin panel, go to **Devices**
2. Find your device
3. **Assign an app** (slideshow, video loop, etc.)
4. The display updates automatically via WebSocket

---

## Part 4: Power Management

### Shutdown (Evening)
- **Automatic**: Agent has a cron schedule (default: `0 19 * * *` = 7 PM)
- **Manual from admin**: Send shutdown command from admin panel → Device → Power Off
- The agent executes `shutdown /s /t 60` (Windows) with a 60-second warning

### Startup (Morning)
- **Wake-on-LAN**: Admin sends WOL magic packet from admin panel → Device → Wake
  - Requires: WOL enabled in BIOS, Ethernet connection, device fully shut down
  - Does NOT work on all laptops (especially consumer/gaming models)
- **BIOS Auto-On**: Some machines support scheduled power-on in BIOS
  - Check BIOS → Power → Auto On / Wake on Schedule
- **Manual**: Power button

### WOL Requirements
1. **BIOS**: Enable Wake-on-LAN in BIOS (Power Management section)
2. **Windows**: Fast Startup disabled (setup script does this)
3. **NIC**: Wake on Magic Packet enabled (setup script does this)
4. **Connection**: Ethernet cable must stay plugged in when off
5. **Router**: Must be on the same subnet/broadcast domain

### Changing Power Schedule
Update `agent.config.json` on the kiosk:
```json
{
  "powerSchedule": {
    "shutdownCron": "0 19 * * *",
    "startupCron": "0 8 * * *",
    "timezone": "Asia/Kolkata",
    "shutdownWarningSeconds": 60
  }
}
```
Or push a schedule update from admin via WebSocket.

---

## Part 5: Production (NSSM Windows Service)

For production, install the agent as a Windows Service so it auto-starts on boot:

1. Download NSSM from https://nssm.cc/release/nssm-2.24.zip
2. Extract `win64/nssm.exe` to `C:\path\to\lightman-app01\nssm\nssm.exe`
3. Run as Administrator:

```powershell
$nssm = "C:\path\to\lightman-app01\nssm\nssm.exe"
$agentDir = "C:\path\to\lightman-app01\agent"
$nodePath = (Get-Command node).Source

& $nssm install LightmanAgent $nodePath
& $nssm set LightmanAgent AppParameters "node_modules\.bin\tsx src\index.ts"
& $nssm set LightmanAgent AppDirectory $agentDir
& $nssm set LightmanAgent DisplayName "LIGHTMAN Agent"
& $nssm set LightmanAgent Start SERVICE_AUTO_START
& $nssm set LightmanAgent AppStdout "$agentDir\service-stdout.log"
& $nssm set LightmanAgent AppStderr "$agentDir\service-stderr.log"
& $nssm set LightmanAgent AppRestartDelay 5000
& $nssm set LightmanAgent AppExit Default Restart
& $nssm start LightmanAgent
```

### Service Management
```powershell
# Check status
Get-Service LightmanAgent

# Stop/Start/Restart
nssm stop LightmanAgent
nssm start LightmanAgent
nssm restart LightmanAgent

# Remove service
nssm stop LightmanAgent
nssm remove LightmanAgent confirm
```

---

## Troubleshooting

### Display shows blank screen
- **HSTS issue**: Helmet middleware was forcing HTTPS. Fixed by disabling HSTS in `server/src/app.ts`
- **Clear Chrome cache**: Delete the `chrome-kiosk` folder and restart agent
  ```powershell
  taskkill /F /IM chrome.exe
  Remove-Item -Recurse -Force "C:\path\to\lightman-app01\chrome-kiosk"
  ```
- **Check Chrome DevTools** (F12 on kiosk Chrome): Look for `ERR_SSL_PROTOCOL_ERROR` or JS errors

### Display shows "Connecting to server..." or pairing code
- Device not provisioned. Use the URL with `?deviceId=...&apiKey=...` query params
- Or confirm the pairing code in admin panel

### Agent can't connect to server
- Check server is running on main laptop
- Check firewall allows port 3401
- Verify IP address is correct in `agent.config.json`
- Both machines must be on the same network

### WOL not working
- Most consumer laptops don't support WOL (check BIOS → Power for "Wake on LAN")
- Must use Ethernet (not Wi-Fi)
- Fast Startup must be disabled
- Machine must be fully shut down (not sleep/hibernate)
- BIOS must have WOL enabled

### Config file JSON error (BOM)
PowerShell's `Set-Content -Encoding UTF8` adds a BOM. Fix:
```powershell
$f = "agent.config.json"
[System.IO.File]::WriteAllText($f, [System.IO.File]::ReadAllText($f).TrimStart([char]0xFEFF), (New-Object System.Text.UTF8Encoding $false))
```

### npm install warnings kill the script
The setup script uses `$ErrorActionPreference = "Continue"` around npm commands.
If running manually, ignore `npm warn` messages — they're not errors.

---

## File Structure

```
lightman-app01/
├── server/          # Central API server (Express + PostgreSQL)
│   ├── src/
│   │   ├── app.ts           # Express app setup
│   │   ├── routes/devices.ts # Device API + WOL endpoint
│   │   └── services/wol.ts   # Wake-on-LAN magic packet sender
│   └── .env                  # Server config
├── admin/           # Admin panel (React web UI)
├── display/         # Display client (React, served by server at /display/*)
│   └── dist/        # Built display files (run `npm run build`)
├── agent/           # Kiosk agent (runs on each kiosk machine)
│   ├── src/
│   │   ├── index.ts              # Main entry point
│   │   ├── lib/config.ts         # Config loader (agent.config.json)
│   │   ├── services/kiosk.ts     # Chrome kiosk manager
│   │   ├── services/powerScheduler.ts  # Cron-based shutdown
│   │   └── services/websocket.ts # WebSocket client
│   ├── agent.config.json         # Generated by setup script
│   ├── setup-device-local.ps1    # Kiosk setup script (no git needed)
│   └── setup-device.ps1          # Kiosk setup script (with git clone)
└── SETUP-GUIDE.md   # This file
```

---

## Quick Reference

| Action | Command/Location |
|--------|-----------------|
| Start server | `cd server && npm run dev` |
| Build display | `cd display && npm run build` |
| Start agent (manual) | `cd agent && npx tsx src/index.ts` |
| Setup kiosk | `.\setup-device-local.ps1 -ServerUrl "http://IP:3401" -DeviceSlug "slug"` |
| Get device credentials | Query `devices` table for `id` and `config.apiKey` |
| Send WOL | Admin panel → Device → Power → Wake |
| Kill Chrome | `taskkill /F /IM chrome.exe` |
| Clear Chrome data | `Remove-Item -Recurse -Force "chrome-kiosk"` |
| Check agent logs | `agent/agent.log` |
