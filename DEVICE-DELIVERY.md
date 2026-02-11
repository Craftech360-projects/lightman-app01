# How LIGHTMAN Delivers Apps to Every Device
## Technical Deep-Dive: Closed LAN, No Internet

---

## The Big Picture

Everything runs on a **closed local network (LAN)** with no internet access. The LIGHTMAN server is the brain - it hosts the apps, stores the media, and controls every device.

```
                    CLOSED LAN (No Internet)
                    ========================

    +--LIGHTMAN SERVER (Ubuntu 22.04 LTS)--+
    |                                       |
    |  Next.js App ──── serves web apps     |
    |  Express API ──── REST + WebSocket    |
    |  Mosquitto ────── MQTT broker         |
    |  PostgreSQL ───── database            |
    |  NAS/MinIO ────── media storage       |
    |  Scheduler ────── power & content     |
    |                                       |
    +---+-------+-------+-------+----------+
        |       |       |       |
   ┌────┘   ┌───┘   ┌───┘   ┌──┘
   │        │       │       │
   ▼        ▼       ▼       ▼
Samsung   LG      Windows  Projector
Tizen    webOS    PC+Chrome (via PC)
(URL     (IPK     (Kiosk    (PJLink
Launcher) app)    mode)     control)
```

**Key Rule:** Since there's no internet, the server must serve EVERYTHING locally:
- All app HTML/CSS/JS (bundled, no CDN)
- All media files (video, images) from NAS
- All fonts (self-hosted, no Google Fonts)
- All npm dependencies (bundled at build time)

---

## Device-by-Device: How It Actually Works

---

### 1. Samsung Tizen Displays (~25 units)

**Models:** QB13R, QB24C, QM32C, QM43BT, QM55BT (from spec)

#### How the App Gets Loaded

Samsung commercial displays have a built-in feature called **URL Launcher**:

1. **One-time setup** (done physically on each display or via Samsung MDC):
   - Menu → Settings → System → Play Via → **URL Launcher**
   - URL Launcher Settings → Enter: `http://192.168.x.x/apps/video-loop/instance-123`
   - The display remembers this URL across reboots

2. **On every boot:**
   - Display powers on → auto-launches built-in Chromium browser
   - Browser loads the URL from the local LIGHTMAN server
   - App renders full-screen, no browser chrome visible

3. **Alternative: Package-based (.wgt)**
   - Build a Tizen Web App package (.wgt file)
   - Host the .wgt on the LIGHTMAN server
   - URL Launcher downloads and installs it locally
   - App runs from local storage (faster, works even if server is briefly down)
   - **Requires Samsung developer certificates** for signing

#### What the Tizen Browser Can Do

| Feature | Support |
|---------|---------|
| HTML5 | 94% of spec |
| ES6 JavaScript | 97% supported |
| CSS3 | Full support |
| Video H.264 | Hardware accelerated, up to 4K |
| Video H.265/HEVC | Hardware accelerated, up to 4K |
| Video VP8/VP9 | Supported (WebM) |
| WebSocket | Supported |
| localStorage | 5MB max |
| Images | Full HD only (no 4K images, only 4K video) |
| Touch | Supported on -T models (QB13R-T, QM55B-T) |

#### Limitations to Code Around

- **Chromium version is frozen** per device model (cannot update)
- **No 4K images** - app runs at 1920x1080, only videos play at 4K
- **5MB localStorage limit** - for offline config caching
- **No CORS origin header** - must configure server to allow cross-origin
- **Single tab only** - one app at a time
- **Limited GPU** - avoid heavy CSS animations, use hardware-accelerated transforms

#### Power Control

| Action | Method | Protocol |
|--------|--------|----------|
| **Power ON** | Wake-on-LAN magic packet OR Samsung MDC command | UDP port 9 / TCP port 1515 |
| **Power OFF** | Samsung MDC command `0x11` | TCP port 1515 |
| **Input Switch** | Samsung MDC command | TCP port 1515 |
| **Volume** | Samsung MDC command | TCP port 1515 |
| **Reboot** | Samsung MDC command | TCP port 1515 |

**Samsung MDC (Multiple Display Control):**
```
Server connects to display at TCP port 1515
Sends binary command: [Header][Command][Display ID][Data Length][Data][Checksum]
Display responds with acknowledgment
```

**Node.js library:** `samsung-lfd` (npm) - handles MDC protocol

**Important:** Enable "Network Standby" on each display for WoL to work after power-off.

#### Example: Video Loop App on Tizen

```
1. Server schedule triggers at 9:00 AM
2. Server sends WoL packet to Samsung display MAC address
3. Display powers on, boots Tizen OS (~30 seconds)
4. URL Launcher auto-opens: http://192.168.1.10/apps/video-loop/F-AV05
5. Next.js serves the page (pre-built static HTML + JS bundle)
6. App JavaScript:
   a. Connects to WebSocket: ws://192.168.1.10/ws
   b. Sends heartbeat with device ID
   c. Fetches config from API: GET /api/devices/F-AV05/config
   d. Gets video URL: http://192.168.1.10/media/brand-commercials.mp4
   e. Creates <video> element, sets src, plays in loop
7. Video plays full-screen, loops seamlessly
8. At 6:00 PM, server sends MDC power-off command
9. Display powers off
```

---

### 2. LG webOS Displays

**Models:** From spec - LG 86BH5F, LG 105TR5WP

#### How the App Gets Loaded

LG uses a different approach - **IPK packages** installed via SI Server:

1. **Build an IPK package** (LG's app format, similar to .deb):
   - Package your web app as an IPK file
   - Host the IPK on the LIGHTMAN server

2. **One-time setup on each display:**
   - Settings → EZ Setting → SI Server Setting
   - Set Application Launch Mode: **Local**
   - Set server URL: `http://192.168.x.x/signage/lightman.ipk`
   - Display downloads and installs the IPK

3. **On every boot:**
   - Display auto-launches the installed IPK app
   - App loads content from the LIGHTMAN server via HTTP
   - Runs in kiosk mode (no exit button)

#### Key Difference from Samsung

- **Samsung** = URL-based (browser loads a URL every time)
- **LG** = Package-based (app installed locally, fetches content from server)

This means the LG app has better offline resilience - the app shell works even if the server is briefly down. Only content fetching fails.

#### Chromium Versions (Important!)

| webOS Version | Chromium | Year |
|--------------|----------|------|
| webOS 2.x | Chromium 34 | Old - limited |
| webOS 3.0+ | Chromium 38+ | Better |
| webOS 4.x (2018) | Chromium 53 | Decent |
| webOS 5.x (2020) | Chromium 68 | Good |
| webOS 6.x (2021+) | Chromium 79+ | Modern |

**LG NEVER updates the Chromium version** for a given webOS release. Code must work on the oldest deployed Chromium version.

#### Power Control

| Action | Method | Protocol |
|--------|--------|----------|
| **Power ON** | RS-232 command or Web Triggers API | Serial / HTTP |
| **Power OFF** | RS-232 command or Web Triggers `ScreenOff` | Serial / HTTP |
| **Screen On/Off** | Web Triggers API via POST | HTTP |

**RS-232 Control** (most reliable for commercial installs):
- 9600 baud, 8 data bits, no parity, 1 stop bit
- Daisy-chain multiple displays (broadcast ID `00` controls all)
- Can run over RS-232-to-IP adapter for network control

---

### 3. Windows PCs (~20 units)

**Hardware:** Dell Pro Max Micro FCM2250, Dell Pro Micro QCM1250 (from spec)

#### How the App Gets Loaded

This is the simplest and most capable platform:

1. **Install Chrome/Edge** on each PC
2. **Create a startup script** that launches Chrome in kiosk mode:

```batch
:: startup.bat (placed in Windows Startup folder)
@echo off
:: Wait for network
timeout /t 10
:: Launch Chrome in kiosk mode
"C:\Program Files\Google\Chrome\Application\chrome.exe" ^
  --kiosk ^
  --noerrdialogs ^
  --disable-infobars ^
  --disable-session-crashed-bubble ^
  --disable-translate ^
  --autoplay-policy=no-user-gesture-required ^
  http://192.168.1.10/apps/video-loop/D-AV03
```

3. **On every boot:**
   - Windows starts → auto-login (no password prompt)
   - Startup script runs → Chrome opens full-screen
   - Loads app URL from LIGHTMAN server

4. **Additional setup:**
   - Disable Windows Update notifications
   - Disable screen saver
   - Set power plan to "Never sleep"
   - Enable auto-login
   - Enable Wake-on-LAN in BIOS + Windows

#### Why Windows PCs are Used

Windows PCs are used for the **complex interactive apps** that need:
- More processing power (TPL-05 Video + Monophone Sync, TPL-07 Touch Scroll)
- Multiple outputs (screen + monophone audio)
- Hardware connections (button panels, proximity sensors via USB/serial)
- Better debugging (can remote desktop in)

#### Power Control

| Action | Method | Protocol |
|--------|--------|----------|
| **Power ON** | Wake-on-LAN magic packet | UDP port 9 (broadcast) |
| **Power OFF** | Remote shutdown command | PowerShell remoting / SSH |
| **Reboot** | Remote reboot command | PowerShell remoting / SSH |
| **Status** | Ping / heartbeat | ICMP / HTTP |

**Power ON (Wake-on-LAN):**
```
Server sends UDP magic packet to broadcast address 255.255.255.255 port 9
Packet contains: FF:FF:FF:FF:FF:FF + 16x [device MAC address]
PC's NIC (still powered in standby) detects its MAC → signals motherboard → powers on
```

**Prerequisites:**
- BIOS: Enable "Wake on LAN" / "Power On by PCI-E"
- BIOS: Disable "ErP Ready" (this cuts all standby power, breaks WoL)
- Windows: Network Adapter → Power Management → "Allow this device to wake the computer"
- Windows: Disable "Fast Startup" (prevents true shutdown state)

**Power OFF (Remote Shutdown):**
```
Server runs: powershell -Command "Stop-Computer -ComputerName 192.168.1.100 -Force"
OR via SSH: ssh admin@192.168.1.100 "shutdown /s /t 0"
```

**Prerequisites:**
- Enable PowerShell remoting OR install OpenSSH on each PC
- Configure firewall to allow remote management
- Create an admin service account

---

### 4. Projectors (~5 units)

**Models:** Epson EB-PU2220B, Epson 800B/810E (from spec)

#### How the App Gets Loaded

Projectors **don't run apps directly**. They're just display outputs driven by Windows PCs:

```
Windows PC ──HDMI cable──▶ Projector
   │
   └── Chrome in kiosk mode loads the app
       Projector just displays what the PC outputs
```

So the app delivery is identical to Windows PCs. The projector is just a "dumb screen."

#### But Projectors Need Separate Control

Projectors have lamp warm-up/cool-down cycles and need careful power management.

**PJLink Protocol** (industry standard, TCP port 4352):

| Command | Code | Description |
|---------|------|-------------|
| Power ON | `%1POWR 1` | Starts lamp warm-up (~30 seconds) |
| Power OFF | `%1POWR 0` | Starts cooling cycle (~90 seconds) |
| Query Power | `%1POWR ?` | Returns: 0=off, 1=on, 2=cooling, 3=warming |
| Select HDMI 1 | `%1INPT 31` | Switch to HDMI input |
| Mute A/V | `%1AVMT 31` | Shutter close (hide image) |
| Unmute A/V | `%1AVMT 30` | Shutter open |
| Lamp Hours | `%1LAMP ?` | Get lamp usage hours |
| Error Status | `%1ERST ?` | Get fan/lamp/temp/filter errors |

**Power ON sequence for projector-based AV points:**
```
1. Server sends WoL to wake the Windows PC (30s boot)
2. Wait 60 seconds for PC to fully boot
3. Server sends PJLink %1POWR 1 to projector (30s warm-up)
4. Wait 30 seconds for lamp warm-up
5. Server sends PJLink %1INPT 31 to select HDMI
6. PC has already loaded the app URL in Chrome kiosk mode
7. Projector displays the app output
```

**Power OFF sequence:**
```
1. Server sends PJLink %1POWR 0 to projector (starts cooling)
2. Wait 90 seconds for projector cooling cycle
3. Server sends shutdown command to Windows PC
4. Both devices are now off
```

**Important:** Never cut power to a projector during cooling! The lamp needs airflow.

---

### 5. ESP32/MCU Controllers (~31 units)

**Types:** Monophone Controllers (~18), Button Panels (~8), Proximity Sensors (~5)

#### These Don't Run Apps

ESP32s are **input devices** that send events to the LIGHTMAN server via MQTT. They trigger actions on display devices.

```
[Visitor picks up monophone]
         │
         ▼
[ESP32 detects pickup via GPIO]
         │
         ▼
[ESP32 publishes MQTT message]
  Topic: lightman/controllers/monophone-001/events
  Payload: { "type": "pickup", "timestamp": 1707600000 }
         │
         ▼
[LIGHTMAN Server (Mosquitto broker) receives message]
         │
         ▼
[Server forwards to the display app via WebSocket]
  Event: { "type": "hardware:monophone:pickup", "controllerId": "monophone-001" }
         │
         ▼
[Display app (on Samsung/Windows) reacts]
  → Starts playing the audio/video content
```

#### How ESP32s Connect

1. ESP32 connects to the WiFi/LAN network
2. Connects to MQTT broker at `mqtt://192.168.1.10:1883`
3. Subscribes to command topic: `lightman/controllers/<id>/commands`
4. Publishes to event topic: `lightman/controllers/<id>/events`
5. Sends heartbeat every 30 seconds

#### Power

ESP32s are always-on, powered by USB or PoE. No power scheduling needed. They draw ~0.5W.

---

### 6. DALI Lighting (~6 fixtures)

#### Not Display Devices

DALI (Digital Addressable Lighting Interface) controls lights, not screens. But they're part of the museum experience.

**How it works:**
```
LIGHTMAN Server ──TCP/IP──▶ DALI Gateway ──DALI bus──▶ Light Fixtures
```

**Control:** Server sends commands to the DALI gateway via TCP/IP:
- Set scene (pre-configured lighting setups)
- Dim to level (0-100%)
- Color temperature change
- Group on/off

**Scheduling:** Lights follow the same schedule as displays:
- 9 AM: Lights on, set to "daytime" scene
- Exhibition change: Switch to specific lighting scene
- 6 PM: Lights off

---

## How Each App Type Gets Delivered

Let me walk through each app template and exactly how it works on a device:

---

### App 1: Video Loop (TPL-08) — The Simplest Case

**Example:** Zone F-AV05, "Brand Commercials" on a Samsung Tizen QM43BT

**What the admin does in the CMS:**
1. Upload `brand-commercials.mp4` (stored on NAS)
2. Create an app assignment: Template = Video Loop, Content = brand-commercials, Device = F-AV05
3. Click "Deploy"

**What happens technically:**

```
Step 1: Server stores assignment in PostgreSQL
  INSERT INTO exhibition_assignments (device_id, content_id, template, config)
  VALUES ('F-AV05-uuid', 'brand-commercials-uuid', 'video-loop', '{"muted": true, "fit": "cover"}')

Step 2: Server sends WebSocket event to device (if online)
  → { event: "command:navigate", url: "/apps/video-loop/F-AV05" }

Step 3: Samsung display navigates to the URL
  → Browser loads: http://192.168.1.10/apps/video-loop/F-AV05

Step 4: Next.js serves the page
  → Returns pre-built HTML with embedded JS bundle
  → No external dependencies (all bundled)

Step 5: App JavaScript executes:
  a. const config = await fetch('/api/devices/F-AV05/config')
     → Returns: { template: 'video-loop', content: { url: '/media/brand-commercials.mp4' }, config: { muted: true, fit: 'cover' } }

  b. const video = document.createElement('video')
     video.src = 'http://192.168.1.10/media/brand-commercials.mp4'
     video.loop = true
     video.muted = true
     video.style.objectFit = 'cover'
     video.play()

  c. Connect WebSocket for real-time updates
     → ws://192.168.1.10/ws?deviceId=F-AV05

  d. Start heartbeat (every 30s)
     → POST /api/devices/F-AV05/heartbeat { status: 'playing', contentId: '...' }

Step 6: Video plays full-screen, loops seamlessly, forever
  → If admin changes content, WebSocket pushes new URL → crossfade to new video
```

**File served from server:**
```
http://192.168.1.10/apps/video-loop/F-AV05
  → ~50KB HTML + JS bundle (one-time load)

http://192.168.1.10/media/brand-commercials.mp4
  → Streamed directly from NAS/MinIO (could be 500MB+)
  → HTTP range requests for seeking
  → Cached in browser after first load
```

---

### App 2: Slideshow (TPL-01) — Multiple Content Items

**Example:** Zone A-AV01, "Welcome Slideshow" on a Samsung Tizen display

**What happens:**

```
1. Admin creates a Playlist:
   - Item 1: welcome-photo-1.jpg (8 seconds)
   - Item 2: welcome-photo-2.jpg (8 seconds)
   - Item 3: welcome-video.mp4 (play full)
   - Item 4: welcome-photo-3.jpg (8 seconds)
   - Transition: fade, 800ms
   - Loop: true

2. Admin assigns playlist to device A-AV01 with template "Slideshow"

3. App loads on device:
   a. Fetches playlist: GET /api/playlists/welcome-slideshow
      → Returns ordered list of items with URLs and durations

   b. Preloads first 3 items:
      → Fetches welcome-photo-1.jpg into memory (Image object)
      → Fetches welcome-photo-2.jpg into memory
      → Creates <video> element for welcome-video.mp4 (preloads metadata)

   c. Displays item 1 full-screen

   d. After 8 seconds → fade transition (800ms) → shows item 2

   e. After 8 seconds → fade transition → starts video

   f. Video plays to completion → fade transition → shows item 4

   g. After item 4 → loops back to item 1

   h. Always preloading 2 items ahead for smooth transitions

4. If admin updates playlist via CMS:
   → WebSocket sends: { event: "playlist:updated", playlistId: "..." }
   → App re-fetches playlist from API
   → Finishes current item, then uses new playlist
   → No visible interruption
```

---

### App 3: Video Loop + Idle (TPL-08i) — Schedule-Aware

**Example:** Zone D-AV03, Video that only plays during museum hours

```
Config:
{
  "videoUrl": "/media/ambition-story.mp4",
  "idle": {
    "type": "image",
    "url": "/media/idle/museum-logo.jpg",
    "transitionDuration": 1000
  },
  "schedule": {
    "activeFrom": "09:00",
    "activeTo": "18:00",
    "timezone": "Asia/Kolkata"
  }
}

Behavior:
- 9:00 AM: Fade from idle screen to video → starts playing
- Video loops all day
- 6:00 PM: Fade from video to idle screen → shows museum logo
- If server sends command:idle → immediately fade to idle
- If server sends command:activate → immediately fade to video
- If content fails to load → show idle screen until content is available
```

---

### App 4: Monophone Audio (TPL-03) — Hardware Triggered

**Example:** Zone F-AV01, "AHP Sunflower" exhibit with pickup monophone

```
Devices involved:
1. ESP32 Monophone Controller (detects pickup/hangup via GPIO)
2. Windows PC (runs the app, connected to monophone audio output)

Flow:
1. App loads on Windows PC: http://192.168.1.10/apps/monophone-audio/F-AV01
2. App connects to WebSocket AND subscribes to MQTT topic
3. App shows "idle" state (exhibit description image, silent)

4. Visitor picks up monophone:
   → ESP32 GPIO detects handset lifted
   → ESP32 publishes MQTT: lightman/controllers/monophone-F01/events
     { "type": "pickup", "timestamp": "..." }

   → Server receives MQTT event
   → Server forwards to app via WebSocket: { "type": "hardware:monophone:pickup" }

   → App reacts:
     a. Fades in the audio content
     b. Starts playing audio file through the audio output
     c. Audio routes through cable to the monophone speaker
     d. Optionally shows visual content on screen

5. Visitor hangs up monophone:
   → ESP32 publishes: { "type": "hangup" }
   → App stops audio, returns to idle state

6. If monophone is picked up but no one hangs up for 5 minutes:
   → Auto-stop and reset (prevent stuck state)
```

---

### App 5: Button Select (TPL-04) — Multiple Content Choices

**Example:** Zone F-AV07, "Santoor TVCs" with 5 physical buttons

```
Setup:
- 5 arcade buttons connected to ESP32 via GPIO
- Each button maps to a different TV commercial video
- Windows PC + display shows the content

Config:
{
  "buttons": [
    { "buttonId": 1, "label": "1990s TVC", "contentUrl": "/media/santoor-90s.mp4" },
    { "buttonId": 2, "label": "2000s TVC", "contentUrl": "/media/santoor-00s.mp4" },
    { "buttonId": 3, "label": "2010s TVC", "contentUrl": "/media/santoor-10s.mp4" },
    { "buttonId": 4, "label": "2020s TVC", "contentUrl": "/media/santoor-20s.mp4" },
    { "buttonId": 5, "label": "Latest TVC", "contentUrl": "/media/santoor-latest.mp4" }
  ],
  "idleContent": "/media/santoor-idle.jpg",
  "inactivityTimeout": 60000
}

Flow:
1. App shows idle screen with "Press a button to watch" prompt
2. Visitor presses Button 3:
   → ESP32 publishes MQTT: { "type": "button:press", "buttonId": 3 }
   → App receives event, loads santoor-10s.mp4
   → Video plays full-screen
3. Video ends → return to idle screen
4. Or visitor presses another button → switch to that video
5. No button pressed for 60 seconds → return to idle
```

---

## Power Scheduling: The Complete Picture

### Schedule Configuration in CMS

```
Morning Power-On Schedule:
  Name: "Daily Opening"
  Type: power
  Action: power_on
  Cron: 0 8 45 * * 1-6    (8:45 AM, Mon-Sat)
  Target: All devices in site

Evening Power-Off Schedule:
  Name: "Daily Closing"
  Type: power
  Action: power_off
  Cron: 0 18 15 * * 1-6   (6:15 PM, Mon-Sat)
  Target: All devices in site
```

### Power-On Sequence (Every Morning at 8:45 AM)

The order matters! Devices must boot in sequence:

```
T+0 min    SERVER SCHEDULER TRIGGERS
           │
T+0 min    STEP 1: Wake Windows PCs (Wake-on-LAN)
           ├── Send WoL packet to PC-01 (192.168.1.100, MAC: 00:11:22:...)
           ├── Wait 5 seconds (prevent power surge)
           ├── Send WoL packet to PC-02
           ├── Wait 5 seconds
           ├── ... (all 20 PCs, staggered 5s apart)
           └── Total: ~100 seconds for all PCs
           │
T+2 min    STEP 2: Verify PCs are online
           ├── Ping each PC
           ├── Retry WoL for any that didn't respond
           └── Log failures, alert if > 3 PCs down
           │
T+3 min    STEP 3: Power on Projectors (PJLink)
           ├── Send %1POWR 1 to Projector-01 (port 4352)
           ├── Send %1POWR 1 to Projector-02
           ├── ... (all 5 projectors)
           └── Wait 30 seconds for lamp warm-up
           │
T+4 min    STEP 4: Power on Samsung/LG Displays
           ├── Samsung: Send MDC power-on via TCP port 1515
           │   (staggered 2s apart to prevent power surge)
           ├── LG: Send RS-232 power-on command
           └── Total: ~50 seconds for all 25+ displays
           │
T+5 min    STEP 5: Select correct inputs
           ├── Projectors: PJLink %1INPT 31 (HDMI 1)
           ├── Samsung: MDC input select command
           └── LG: RS-232 input select command
           │
T+6 min    STEP 6: Set lighting
           ├── DALI: Send "daytime scene" command to gateway
           └── Lights fade up to exhibit levels
           │
T+7 min    STEP 7: Verify all apps are running
           ├── Check heartbeats from all devices
           ├── Verify WebSocket connections
           └── Log status report
           │
T+8 min    ALL SYSTEMS READY (by 8:53 AM, museum opens at 9:00 AM)
```

### Power-Off Sequence (Every Evening at 6:15 PM)

```
T+0 min    SERVER SCHEDULER TRIGGERS
           │
T+0 min    STEP 1: Fade to idle on all displays
           ├── WebSocket broadcast: { "command": "idle" }
           └── All apps show idle screen / museum closing message
           │
T+1 min    STEP 2: Power off projectors FIRST (need cooling time)
           ├── Send PJLink %1POWR 0 to all projectors
           └── Projectors begin 60-90 second cooling cycle
           │
T+2 min    STEP 3: Power off Samsung/LG displays
           ├── Samsung: MDC power-off via TCP port 1515
           ├── LG: RS-232 power-off command
           └── Staggered to prevent electrical spikes
           │
T+3 min    STEP 4: Shut down Windows PCs
           ├── PowerShell: Stop-Computer -ComputerName 192.168.1.100 -Force
           ├── OR SSH: shutdown /s /t 0
           └── Graceful shutdown preserves any cached data
           │
T+4 min    STEP 5: Turn off DALI lighting
           ├── Send "off" scene to DALI gateway
           └── Lights fade down
           │
T+5 min    STEP 6: Verify all devices are off
           ├── Ping all IPs (should all fail)
           └── Log any devices that didn't shut down
           │
           ALL DEVICES OFF (by 6:20 PM)
           Server itself stays on 24/7 (for scheduling, monitoring)
```

### Edge Cases Handled

| Scenario | Handling |
|----------|----------|
| PC doesn't wake after WoL | Retry 3x with 30-second intervals, then alert admin |
| Display doesn't respond to MDC | Try reboot command, then alert |
| Projector still "warming up" at app start | App shows loading screen, retries |
| Power surge from simultaneous wake | Stagger device power-on with 2-5s delays |
| Network cable unplugged on a device | Other devices unaffected; device auto-reconnects when plugged back |
| Server crashes during power sequence | Devices continue running cached content; systemd auto-restarts server |
| Display shows wrong app after reboot | Server verifies and re-sends correct URL via WebSocket |

### Emergency / Manual Overrides

From the CMS admin panel:
- **Power on single device** - click device on floor map → "Power On"
- **Power off single device** - click device → "Power Off"
- **Power on entire zone** - select zone → "Power On All"
- **Emergency shutdown** - big red button → shuts down everything
- **Skip schedule** - for special events (e.g., "Night at Museum")

---

## Network Requirements for Closed LAN

### IP Address Plan (Example)

```
Subnet: 192.168.1.0/24

Server:
  192.168.1.10  - LIGHTMAN server

Samsung Displays:
  192.168.1.20-44 - Samsung Tizen displays (25 units)

LG Displays:
  192.168.1.50-55 - LG webOS displays

Windows PCs:
  192.168.1.100-119 - Windows PCs (20 units)

Projectors:
  192.168.1.130-134 - Epson projectors (5 units)

ESP32 Controllers:
  192.168.1.150-180 - Monophone, button, proximity (31 units)

DALI Gateways:
  192.168.1.200-205 - DALI gateways (6 units)

Reserved:
  192.168.1.1    - Network switch/gateway
  192.168.1.2    - DHCP server (if used)
  192.168.1.250  - Admin laptop (for CMS access)
```

### Required Ports

| Port | Protocol | Service | Direction |
|------|----------|---------|-----------|
| 80 | HTTP | App pages + API | Server → Devices |
| 443 | HTTPS | Secure app pages + API | Server → Devices |
| 1515 | TCP | Samsung MDC control | Server → Samsung |
| 1883 | MQTT | IoT messaging | ESP32 ↔ Server |
| 4352 | TCP | PJLink projector control | Server → Projectors |
| 5432 | TCP | PostgreSQL | Internal |
| 8080 | HTTP | WebSocket upgrade | Server ↔ Devices |
| 9 | UDP | Wake-on-LAN | Server → PCs/Displays |

### Self-Hosting Requirements

Since there's no internet, the server must bundle everything:

- **Next.js build output** - Static HTML + JS + CSS (no CDN)
- **Fonts** - Self-hosted (download Google Fonts at build time)
- **Media** - All videos/images on NAS, served via HTTP
- **MQTT** - Mosquitto broker runs on the server
- **NTP** - Local NTP server for time sync (or GPS-based clock)
  - **Critical** for scheduling! Without accurate time, power schedules drift
  - Configure all devices to sync time from the LIGHTMAN server

---

## Summary: Device Comparison

| Feature | Samsung Tizen | LG webOS | Windows PC | Projector |
|---------|--------------|----------|------------|-----------|
| **App Loading** | URL Launcher (browser) | IPK package (installed) | Chrome kiosk mode | Via connected PC |
| **Boot Time** | ~30 seconds | ~30 seconds | ~60 seconds | ~90 seconds (lamp) |
| **Power ON** | WoL / MDC | WoL / RS-232 | WoL | PJLink |
| **Power OFF** | MDC (TCP 1515) | RS-232 | PowerShell/SSH | PJLink (needs cooling!) |
| **Capabilities** | Video, images, basic touch | Video, images, basic touch | Everything | Display only |
| **Offline** | Replays cached content | Runs installed app | Runs cached app | Shows PC output |
| **Best For** | Simple loops, slideshows | Simple loops, slideshows | Interactive apps, hardware | Large format projection |
| **Limitation** | Frozen Chromium, 5MB storage | Frozen Chromium | Needs Windows license | Lamp lifespan (~5000h) |
