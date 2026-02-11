# LIGHTMAN App01 - Display App Framework
## Product Requirements Document (PRD)

**Version:** 1.1
**Date:** February 11, 2026
**Project:** LIGHTMAN - Museum & Experience Center CMS
**Component:** App01 (Display-Side Web Applications)

---

## 1. Overview

### 1.1 What is App01?

App01 is the **display-side application framework** for LIGHTMAN. It provides a collection of modular, URL-based web applications ("apps") that run on remote display screens (Samsung Tizen, LG webOS, Windows PCs, Raspberry Pi, projector-connected devices).

Each "app" is a **standalone web page** served at a unique URL. The LIGHTMAN CMS server tells a display device which URL to load, and the device renders that app full-screen. When an admin switches the app assignment, the device navigates to the new URL.

### 1.2 Why App01?

The LIGHTMAN spec defines **9 reusable app templates** (TPL-01 through TPL-09) that power 140+ AV points across the museum. Currently these don't exist as code. App01 is the implementation of this template system.

### 1.3 Key Principle

**One URL = One App Instance.** Each display device loads a URL like:
```
https://<server>/apps/<template-type>/<instance-id>
```
The URL determines:
- Which app template to render (video-loop, slideshow, etc.)
- Which content/configuration to load (fetched from the LIGHTMAN API)

---

## 2. App Templates (Initial Set)

Based on the LIGHTMAN spec's template catalog and your requirements:

### Phase 1 - Core Apps

| ID | Template Name | Description | Spec Reference |
|----|--------------|-------------|----------------|
| TPL-08 | **Video Loop** | Continuously loops a single video file. Seamless, gapless playback. | 5+ AV points |
| TPL-08i | **Video Loop + Idle** | Video loop with an idle/screensaver screen shown when no content is assigned or between scheduled content. | Extension of TPL-08 |
| TPL-01 | **Slideshow** | Presentation of photos and videos in sequence. Configurable duration per slide, transition effects. | 10+ AV points |
| TPL-01i | **Slideshow + Idle** | Slideshow with idle screen fallback. | Extension of TPL-01 |

### Phase 2 - Interactive Apps

| ID | Template Name | Description | Spec Reference |
|----|--------------|-------------|----------------|
| TPL-02 | **Media Explorer** | Browse PDFs, photos, and videos in a touch-friendly gallery interface. | 5+ AV points |
| TPL-07 | **Touch Scroll** | Vertically scrollable interactive content (timeline, story, etc.). | 4 AV points |
| TPL-06 | **Navigation Map** | Interactive floor/site map with wayfinding. | 2 AV points |

### Phase 3 - Hardware-Integrated Apps

| ID | Template Name | Description | Spec Reference |
|----|--------------|-------------|----------------|
| TPL-03 | **Monophone Pickup Audio** | Plays audio when a monophone handset is picked up (MQTT trigger from ESP32 controller). | 10+ AV points |
| TPL-04 | **Button Select Audio** | Plays different audio tracks based on physical arcade button presses (MQTT from ESP32). | 5+ AV points |
| TPL-05 | **Video + Monophone Sync** | Synchronized video playback triggered by monophone pickup. Video plays on screen, audio through handset. | 8+ AV points |
| TPL-09 | **Proximity Trigger** | Content activates when proximity sensor detects a visitor (MQTT from ESP32). | 3 AV points |

### Phase 5 - Video Wall

| ID | Template Name | Description | Spec Reference |
|----|--------------|-------------|----------------|
| TPL-10 | **Video Wall** | Synchronized content across multiple displays (e.g., 2x2, 3x1 grid). Each display shows its portion of the content. Needs frame-accurate sync. | TBD |

---

## 3. Architecture

### 3.1 High-Level Flow

```
+------------------+     +------------------+     +------------------+
|   LIGHTMAN CMS   |     |   App01 Server   |     |  Display Device  |
|   (Admin Panel)  |     |   (Next.js)      |     |  (Browser)       |
+--------+---------+     +--------+---------+     +--------+---------+
         |                        |                        |
         | 1. Admin assigns       |                        |
         |    TPL-08 to Device X  |                        |
         +----------------------->|                        |
         |                        |                        |
         | 2. Server tells device |                        |
         |    via WebSocket:      |                        |
         |    "load /apps/video-  |                        |
         |     loop/instance-123" |                        |
         +----------------------->+----------------------->|
         |                        |                        |
         |                        | 3. Device fetches app  |
         |                        |    page + config       |
         |                        |<------------------------+
         |                        |                        |
         |                        | 4. App fetches content |
         |                        |    (video URLs, images) |
         |                        |    from LIGHTMAN API   |
         |                        +----------------------->|
         |                        |                        |
         |                        | 5. App renders content |
         |                        |    full-screen         |
         |                        |                        |
         | 6. Real-time updates   |                        |
         |    (content change,    |                        |
         |    config update)      |                        |
         +----------------------->+--- WebSocket push ---->|
```

### 3.2 Tech Stack

| Layer | Technology | Rationale |
|-------|-----------|-----------|
| Framework | **Next.js 14+ (App Router)** | SSR for fast initial load, React for interactive apps |
| Styling | **TailwindCSS** | Consistent with LIGHTMAN admin panel |
| Real-time | **WebSocket client** | Receive content updates, config changes, commands from LIGHTMAN server |
| MQTT (optional) | **MQTT.js** | For apps that need direct hardware events (monophone, buttons, proximity) |
| Video | **Native HTML5 `<video>`** | Hardware-accelerated, works on Tizen/webOS/Windows |
| State | **React Context / Zustand** | Lightweight state for app config, playlist position, etc. |
| API Client | **Fetch / SWR** | Talk to LIGHTMAN REST API for content, config |

### 3.3 URL Structure

```
/apps/video-loop/:instanceId        → TPL-08  Video Loop
/apps/video-loop-idle/:instanceId   → TPL-08i Video Loop + Idle
/apps/slideshow/:instanceId         → TPL-01  Slideshow / Carousel
/apps/slideshow-idle/:instanceId    → TPL-01i Slideshow + Idle
/apps/media-explorer/:instanceId    → TPL-02  Media Explorer
/apps/touch-scroll/:instanceId      → TPL-07  Touch Scroll
/apps/nav-map/:instanceId           → TPL-06  Navigation Map
/apps/monophone-audio/:instanceId   → TPL-03  Monophone Pickup
/apps/button-audio/:instanceId      → TPL-04  Button Select
/apps/video-sync/:instanceId        → TPL-05  Video + Monophone Sync
/apps/proximity/:instanceId         → TPL-09  Proximity Trigger
```

The `instanceId` maps to an `exhibition_assignment` record in the LIGHTMAN database, which links to specific content (videos, images, playlists) and device configuration.

### 3.4 Project Structure

```
App01/
├── src/
│   ├── app/                          # Next.js App Router
│   │   ├── apps/                     # All display apps
│   │   │   ├── video-loop/
│   │   │   │   └── [instanceId]/
│   │   │   │       └── page.tsx      # Video Loop app
│   │   │   ├── video-loop-idle/
│   │   │   │   └── [instanceId]/
│   │   │   │       └── page.tsx
│   │   │   ├── slideshow/
│   │   │   │   └── [instanceId]/
│   │   │   │       └── page.tsx
│   │   │   ├── slideshow-idle/
│   │   │   │   └── [instanceId]/
│   │   │   │       └── page.tsx
│   │   │   └── ... (other templates)
│   │   ├── api/                      # API routes (if needed for proxy)
│   │   ├── layout.tsx                # Root layout (minimal, full-screen)
│   │   └── page.tsx                  # Index / device registration page
│   │
│   ├── components/
│   │   ├── core/                     # Shared across all apps
│   │   │   ├── AppShell.tsx          # Full-screen wrapper, error boundary
│   │   │   ├── IdleScreen.tsx        # Reusable idle/screensaver component
│   │   │   ├── VideoPlayer.tsx       # Gapless video player
│   │   │   ├── ImageSlide.tsx        # Image with Ken Burns / transitions
│   │   │   ├── TransitionLayer.tsx   # Fade, slide, dissolve transitions
│   │   │   ├── LoadingScreen.tsx     # Content loading indicator
│   │   │   └── ErrorScreen.tsx       # Graceful error display
│   │   │
│   │   ├── interactive/             # For touch/interactive apps
│   │   │   ├── TouchScroller.tsx
│   │   │   ├── MediaGallery.tsx
│   │   │   └── InteractiveMap.tsx
│   │   │
│   │   └── hardware/               # Hardware-integrated components
│   │       ├── MqttListener.tsx      # MQTT event listener wrapper
│   │       ├── MonophoneHandler.tsx   # Pickup/hangup state
│   │       ├── ButtonHandler.tsx      # Physical button press handler
│   │       └── ProximityHandler.tsx   # Proximity sensor handler
│   │
│   ├── hooks/
│   │   ├── useAppConfig.ts          # Fetch & cache app instance config
│   │   ├── useContent.ts            # Fetch content (videos, images)
│   │   ├── usePlaylist.ts           # Playlist sequencing logic
│   │   ├── useWebSocket.ts          # WebSocket connection to LIGHTMAN
│   │   ├── useMqtt.ts              # MQTT connection for hardware events
│   │   ├── useIdleTimer.ts          # Idle detection & screensaver trigger
│   │   ├── useFullscreen.ts         # Fullscreen API management
│   │   └── useHeartbeat.ts          # Report status back to server
│   │
│   ├── lib/
│   │   ├── api.ts                   # LIGHTMAN API client
│   │   ├── ws.ts                    # WebSocket client
│   │   ├── mqtt.ts                  # MQTT client setup
│   │   ├── config.ts               # Environment config
│   │   └── types.ts                # Shared TypeScript types
│   │
│   └── styles/
│       └── globals.css              # TailwindCSS + full-screen resets
│
├── public/
│   ├── idle/                        # Default idle screen assets
│   └── fallback/                    # Offline fallback assets
│
├── next.config.ts
├── tailwind.config.ts
├── tsconfig.json
├── package.json
└── README.md
```

---

## 4. Detailed App Specifications

### 4.1 TPL-08: Video Loop

**Purpose:** Seamlessly loop a single video continuously.

**Behavior:**
- Fetch video URL from LIGHTMAN API based on `instanceId`
- Play video in a full-screen `<video>` element
- When video ends, immediately restart (gapless loop using `loop` attribute + seeking to 0 on `ended` event as fallback)
- No UI controls visible - purely passive display
- If video fails to load, show error screen and retry every 30 seconds

**Config (from API):**
```typescript
interface VideoLoopConfig {
  videoUrl: string;          // URL to video file on NAS/MinIO
  muted: boolean;            // Default: true (most displays are muted)
  volume: number;            // 0-100, if not muted
  fit: 'cover' | 'contain';  // How video fits the screen
  backgroundColor: string;   // Letterbox color if 'contain'
}
```

**Real-time Updates:**
- WebSocket `content:updated` → fetch new video URL, crossfade transition
- WebSocket `command:reload` → full page reload
- WebSocket `command:restart` → restart video from beginning

---

### 4.2 TPL-08i: Video Loop + Idle Screen

**Purpose:** Video loop with idle/screensaver fallback.

**Behavior:**
- Inherits all Video Loop behavior
- **Idle triggers:**
  - No content assigned → show idle screen immediately
  - Schedule says "off hours" → show idle screen
  - Server sends `command:idle` → show idle screen
- **Idle screen content:**
  - Static image (e.g., museum logo, "exhibit closed" graphic)
  - OR a separate low-key video loop (configurable)
  - Smooth fade transition between idle ↔ active

**Config extends VideoLoopConfig:**
```typescript
interface VideoLoopIdleConfig extends VideoLoopConfig {
  idle: {
    type: 'image' | 'video';
    url: string;              // Idle content URL
    transitionDuration: number; // ms, fade duration (default: 1000)
  };
  schedule?: {
    activeFrom: string;       // "09:00"
    activeTo: string;         // "18:00"
    timezone: string;         // "Asia/Kolkata"
  };
}
```

---

### 4.3 TPL-01: Slideshow / Carousel

**Purpose:** Cycle through photos and videos with configurable timing and transitions.

**Behavior:**
- Fetch playlist from LIGHTMAN API (ordered list of content items)
- Each item is either an image or a video
- **Images:** Display for configurable duration (default: 8 seconds)
- **Videos:** Play to completion, then advance
- Transitions between items: fade, slide-left, slide-right, dissolve, none
- Loop playlist continuously
- Preload next 2 items for smooth transitions

**Config:**
```typescript
interface SlideshowConfig {
  playlistId: string;
  defaultDuration: number;    // seconds, for images (default: 8)
  transition: 'fade' | 'slide-left' | 'slide-right' | 'dissolve' | 'none';
  transitionDuration: number; // ms (default: 800)
  fit: 'cover' | 'contain';
  backgroundColor: string;
  shuffle: boolean;           // Randomize order (default: false)
  loop: boolean;              // Restart when done (default: true)
}

interface PlaylistItem {
  id: string;
  type: 'image' | 'video';
  url: string;
  duration?: number;          // Override default for this item (images only)
  metadata?: Record<string, unknown>;
}
```

**Real-time Updates:**
- WebSocket `playlist:updated` → re-fetch playlist, smooth transition to new sequence
- WebSocket `content:updated` → refresh specific item URL

---

### 4.4 TPL-01i: Slideshow + Idle Screen

Same as TPL-01 but with idle screen behavior identical to TPL-08i.

---

## 5. Shared Systems

### 5.1 Idle Screen System

The idle screen is a **reusable component** used by any app template that supports it.

**Idle Activation Rules (priority order):**
1. **No content assigned** → idle immediately
2. **Server command** → `command:idle` via WebSocket
3. **Schedule-based** → outside configured active hours
4. **Inactivity timeout** → for interactive apps, after N minutes of no touch/input
5. **Content error** → if primary content fails to load after retries

**Idle Deactivation:**
1. Server command → `command:activate` via WebSocket
2. Schedule → active hours begin
3. User interaction → touch/proximity detected (interactive apps)
4. Content available → content loads successfully after being unavailable

**Visual:**
- Smooth fade transition (configurable duration)
- Idle content: static image, video loop, or animated graphic
- Configurable per-instance from the CMS

### 5.2 WebSocket Connection

Every app instance maintains a persistent WebSocket connection to the LIGHTMAN server.

**Connection flow:**
1. App loads → connects to `wss://<server>/ws`
2. Sends `register` event with `{ deviceId, instanceId, templateType }`
3. Server acknowledges, subscribes device to relevant channels
4. App receives real-time events (content updates, commands, config changes)
5. Heartbeat ping every 30 seconds to maintain connection
6. Auto-reconnect with exponential backoff on disconnect

**Events received by apps:**

| Event | Payload | Action |
|-------|---------|--------|
| `content:updated` | `{ contentId, newUrl }` | Hot-swap content without reload |
| `playlist:updated` | `{ playlistId }` | Re-fetch playlist from API |
| `config:updated` | `{ config }` | Apply new configuration |
| `command:reload` | - | Full page reload |
| `command:restart` | - | Restart content from beginning |
| `command:idle` | - | Show idle screen |
| `command:activate` | - | Hide idle screen, show content |
| `command:navigate` | `{ url }` | Navigate to different app URL |

**Events sent by apps:**

| Event | Payload | Purpose |
|-------|---------|---------|
| `heartbeat` | `{ status, currentContent, uptime }` | Health check |
| `error` | `{ type, message }` | Report errors to server |
| `playback:status` | `{ playing, position, itemId }` | Current playback state |

### 5.3 Error Recovery (Client-Side)

Per the LIGHTMAN spec:

| Scenario | Behavior |
|----------|----------|
| Server unreachable | Continue with cached content and local schedule |
| Content load failed | Retry 3x with exponential backoff, then show error screen or idle |
| App crash | Watchdog auto-restarts within 10 seconds |
| Device reboot | Auto-reconnect, sync state, resume playback |
| Corrupted content | Fall back to previous cached version |
| WebSocket disconnect | Auto-reconnect with exponential backoff (1s, 2s, 4s, 8s... max 30s) |

### 5.4 MQTT Integration (Hardware Apps)

Apps that interact with physical controllers (TPL-03, 04, 05, 09) subscribe to MQTT topics.

**Topic pattern:** `lightman/devices/<controllerId>/events`

**Example events:**
```json
// Monophone picked up
{ "type": "monophone:pickup", "controllerId": "esp32-001", "timestamp": 1707600000 }

// Monophone hung up
{ "type": "monophone:hangup", "controllerId": "esp32-001", "timestamp": 1707600030 }

// Button pressed
{ "type": "button:press", "controllerId": "esp32-002", "buttonId": 3, "timestamp": 1707600000 }

// Proximity detected
{ "type": "proximity:enter", "controllerId": "esp32-003", "distance": 50, "timestamp": 1707600000 }
```

---

## 6. Device Compatibility

### Actual Chromium Versions (Researched)

| Model | Tizen | Chromium | UWE? | Notes |
|-------|-------|----------|------|-------|
| QB13R / QB13R-T | 4.0 | **M56** | No | Oldest. Test thoroughly. |
| QB24C / QB24C-T | 6.5 | **M85** | Yes | Good support |
| QM32C | 7.0 | **M94-96** | Yes | Good support |
| QM43BT / QM55BT | 6.5 | **M85** | Yes | Good support |
| QP105DX 5K | 8.0 | **M108** | Yes | Most modern Tizen |
| WA65F / WA86F | **Android 14** | **Current Chrome** | N/A | Not Tizen! Auto-updates. |
| VM55CR | TBD | TBD | TBD | Need to verify |

**Minimum target: Chromium 56** (for QB13R). Most fleet runs Chromium 85+.

**WA65F/WA86F are Android** - run standard Chrome, no frozen browser issue.

### Storage Limits

| Method | Limit | Use For |
|--------|-------|---------|
| localStorage | 5MB per origin | Device config, API keys, state |
| IndexedDB | Hundreds of MB+ | Cached playlists, metadata, offline data |
| Cache API | Large (disk-based) | Offline app shell, cached assets |

### Device Summary

| Device | OS/Platform | Browser Engine | Notes |
|--------|-----------|---------------|-------|
| Samsung Tizen Displays (~25) | Tizen OS | Chromium M56-M108 | Main target. URL Launcher delivery. |
| Samsung Android Displays | Android 14 | Chrome (current) | WA65F, WA86F. No Chromium issue. |
| LG Displays | webOS | Chromium-based | Similar to Tizen capabilities |
| Windows PC (~20) | Windows 11 | Chrome/Edge | Most capable. Used for interactive apps. |
| Raspberry Pi | Linux | Chromium | Lower performance. Keep apps lightweight. |
| Projector screens (~5) | Via Windows PC | Chrome | Driven by connected PC, not direct |

**Key constraints:**
- **No framework-heavy animations** - Tizen has limited GPU
- **Preload assets** - network may be slow during initial load
- **Handle offline** - devices may lose server connection temporarily
- **Auto-start** - apps should be self-booting (no user interaction needed to start)
- **No scrollbars, no cursor** - all apps render full-screen, no OS chrome

---

## 7. API Integration

Apps consume the LIGHTMAN REST API and WebSocket server.

### 7.1 REST Endpoints Used by Apps

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `GET /api/devices/:id/config` | GET | Fetch device + assigned app config |
| `GET /api/content/:id` | GET | Get content metadata + file URL |
| `GET /api/content/:id/versions` | GET | Get version history (for fallback) |
| `GET /api/playlists/:id` | GET | Get playlist with ordered items |
| `POST /api/devices/:id/heartbeat` | POST | Report device health |
| `POST /api/devices/:id/log` | POST | Send client-side logs |

### 7.2 Authentication

Per the LIGHTMAN spec:
- Devices authenticate with an **API key** generated at device registration
- API key sent as `Authorization: Bearer <device-api-key>` header
- No user login needed on display devices

---

## 8. Configuration & Environment

### 8.1 Environment Variables

```env
# LIGHTMAN Server
NEXT_PUBLIC_API_URL=https://lightman-server.local/api
NEXT_PUBLIC_WS_URL=wss://lightman-server.local/ws
NEXT_PUBLIC_MQTT_URL=wss://lightman-server.local:8883

# Device Identity (set per device)
NEXT_PUBLIC_DEVICE_ID=device-uuid-here
NEXT_PUBLIC_DEVICE_API_KEY=api-key-here

# App Defaults
NEXT_PUBLIC_IDLE_TIMEOUT=300000           # 5 minutes
NEXT_PUBLIC_HEARTBEAT_INTERVAL=30000      # 30 seconds
NEXT_PUBLIC_RECONNECT_MAX_DELAY=30000     # 30 seconds max backoff
```

### 8.2 Device Bootstrap

When a display device first loads the App01 root URL (`/`), it should:
1. Show a device registration / pairing screen
2. Allow entering the LIGHTMAN server address (or discover via mDNS)
3. Register the device (sends MAC, hostname, capabilities)
4. Receive a `deviceId` and `apiKey`
5. Store credentials in `localStorage`
6. Redirect to the assigned app URL (or idle if none assigned)

After initial setup, the device auto-loads its assigned app URL on boot.

---

## 9. Non-Functional Requirements

| Requirement | Target |
|-------------|--------|
| **First paint** | < 2 seconds on Tizen display |
| **Video start** | < 3 seconds from page load |
| **Transition smoothness** | 60fps on Windows, 30fps minimum on Tizen |
| **Memory usage** | < 200MB per app on Tizen |
| **Offline tolerance** | Continue playback for 24+ hours without server |
| **Auto-recovery** | Recover from crash within 10 seconds |
| **WebSocket reconnect** | Within 5 seconds of network restoration |
| **Content hot-swap** | < 1 second visible interruption |

---

## 10. Modularity: Adding New App Templates

The system is designed so adding a new app template requires:

1. **Create a new route:** `src/app/apps/<template-name>/[instanceId]/page.tsx`
2. **Define the config type:** Extend the base `AppConfig` interface
3. **Build the component:** Using shared components from `components/core/`
4. **Register the template:** Add to the template registry (maps template ID to route)

**Template registry pattern:**
```typescript
// src/lib/templates.ts
export const TEMPLATES = {
  'video-loop':       { path: '/apps/video-loop',       name: 'Video Loop' },
  'video-loop-idle':  { path: '/apps/video-loop-idle',  name: 'Video Loop + Idle' },
  'slideshow':        { path: '/apps/slideshow',         name: 'Slideshow' },
  'slideshow-idle':   { path: '/apps/slideshow-idle',    name: 'Slideshow + Idle' },
  'media-explorer':   { path: '/apps/media-explorer',    name: 'Media Explorer' },
  // ... add new ones here
} as const;
```

**Base app wrapper pattern:**
```typescript
// Every app template wraps in AppShell which provides:
// - Full-screen rendering
// - WebSocket connection
// - Heartbeat reporting
// - Error boundary
// - Idle screen support (if enabled)
// - Loading states

<AppShell instanceId={instanceId} enableIdle={true}>
  <VideoLoopApp config={config} />
</AppShell>
```

---

## 11. Development Phases

### Phase 1 (Week 1-2): Foundation + Video Loop
- [ ] Project setup (Next.js, TailwindCSS, TypeScript)
- [ ] AppShell component (full-screen, error boundary)
- [ ] WebSocket client with auto-reconnect
- [ ] LIGHTMAN API client
- [ ] Heartbeat system
- [ ] **TPL-08: Video Loop** - core gapless video player
- [ ] **IdleScreen** component
- [ ] **TPL-08i: Video Loop + Idle**
- [ ] Device bootstrap / registration page

### Phase 2 (Week 3-4): Slideshow + Content System
- [ ] Playlist fetching and sequencing
- [ ] Transition system (fade, slide, dissolve)
- [ ] Image preloading
- [ ] **TPL-01: Slideshow / Carousel**
- [ ] **TPL-01i: Slideshow + Idle**
- [ ] Content hot-swap via WebSocket

### Phase 3 (Week 5-6): Interactive Apps
- [ ] Touch event handling for Tizen/webOS
- [ ] **TPL-02: Media Explorer**
- [ ] **TPL-07: Touch Scroll**
- [ ] **TPL-06: Navigation Map**
- [ ] Inactivity timeout for idle trigger

### Phase 4 (Week 7-8): Hardware-Integrated Apps
- [ ] MQTT client integration
- [ ] **TPL-03: Monophone Pickup Audio**
- [ ] **TPL-04: Button Select Audio**
- [ ] **TPL-05: Video + Monophone Sync**
- [ ] **TPL-09: Proximity Trigger**

### Phase 5 (Ongoing): Testing & Hardening
- [ ] Test on actual Samsung Tizen displays
- [ ] Test on Windows PC clients
- [ ] Offline resilience testing
- [ ] Memory leak testing (24+ hour runs)
- [ ] Error recovery testing
- [ ] Performance optimization for low-end devices

---

## 12. Resolved Questions

| # | Question | Decision |
|---|----------|----------|
| 1 | **Media storage** | **Simple: files on server SSD.** No NAS/MinIO needed. Total media likely under 10GB. Server serves files directly via HTTP. Can add NAS later if needed. |
| 2 | **Tizen app delivery** | **URL Launcher.** Display loads a URL from the server. Simple, easy to update. |
| 3 | **Offline content caching** | **Use IndexedDB + Cache API**, not localStorage. IndexedDB has hundreds of MB+ capacity. localStorage (5MB) only for device config. |
| 4 | **Audio routing** | **Through the monophone handset.** Audio cable from PC headphone jack to handset speaker. |
| 5 | **Video wall** | **Yes, video walls exist.** Added TPL-10 for synchronized multi-display playback. |
| 6 | **Content CDN** | **Not needed.** Closed LAN, small media sizes, server SSD is fast enough for 140+ devices. |

## 13. Remaining Open Questions

1. **QB13R (Chromium 56) compatibility** - These are the oldest displays. Do we need to support them or are they being replaced? If keeping, we need to transpile down to ES5 and test heavily.
2. **VM55CR specs** - Need to check what Tizen/Chromium version this video wall model runs.
3. **Video wall layout** - Which AV points are video walls? How many displays per wall? What resolution/arrangement?
4. **NTP / Time sync** - How will devices get accurate time on a closed LAN with no internet? Need local NTP server on the LIGHTMAN server.
5. **Firmware updates** - How will Samsung/LG firmware be updated on a closed LAN? USB-based?

---

## 14. Relationship to LIGHTMAN CMS

```
LIGHTMAN System
├── CMS Server (Node.js + Express + PostgreSQL)    ← Exists as spec, to be built
│   ├── REST API
│   ├── WebSocket Server
│   ├── MQTT Broker (Mosquitto)
│   ├── Scheduler (power on/off, content)
│   └── /public/media/ (files on SSD, no NAS)
│
├── Admin Panel (React + TailwindCSS)              ← Exists as spec, to be built
│   ├── Device Management + Power Control
│   ├── Content Upload (to server SSD)
│   ├── App Assignment (assign template + content to device)
│   ├── Floor Map with device status
│   └── Scheduling (power, content, playlists)
│
└── **App01** (This project - Next.js)              ← WE ARE HERE
    ├── Display App Framework
    ├── 10+ App Templates (including video wall)
    ├── Device Bootstrap
    └── Real-time Client (WebSocket + MQTT)
```

App01 is a **consumer** of the LIGHTMAN server. It does not manage devices or content - it only **renders** content on display devices based on instructions from the CMS.
