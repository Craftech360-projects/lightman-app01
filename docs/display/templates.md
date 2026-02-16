---
title: Display Templates
description: Reference for all 12 LIGHTMAN display templates — configuration options, supported media, and hardware requirements.
---

# Display Templates

The Display App ships with **10 template components** registered under **12 template slugs** (two templates have idle-screen variants). Each template is a React component that receives its typed configuration from the server and renders content full-screen.

## Template Registry

The `lib/templates.ts` file maps slug strings to template metadata:

| Slug | Component | Idle Support | MQTT Required | Phase |
|---|---|---|---|---|
| `video-loop` | VideoLoopTemplate | No | No | 1 |
| `video-loop-idle` | VideoLoopTemplate | Yes | No | 1 |
| `slideshow` | SlideshowTemplate | No | No | 2 |
| `slideshow-idle` | SlideshowTemplate | Yes | No | 2 |
| `media-explorer` | MediaExplorerTemplate | Yes | No | 3 |
| `touch-scroll` | TouchScrollTemplate | Yes | No | 3 |
| `nav-map` | NavMapTemplate | Yes | No | 3 |
| `multi-screen` | MultiScreenTemplate | No | No | 3 |
| `monophone-audio` | MonophoneAudioTemplate | Yes | Yes | 4 |
| `button-audio` | ButtonAudioTemplate | Yes | Yes | 4 |
| `video-sync` | VideoSyncTemplate | Yes | Yes | 4 |
| `proximity` | ProximityTemplate | Yes | Yes | 4 |

The `TemplateRouter` component maps the `templateType` string from the server config to the correct React component using simple if-else branching (no dynamic imports, for Chromium 56 safety).

## Template Details

### Video Loop

**Slug:** `video-loop` / `video-loop-idle`
**File:** `templates/VideoLoopTemplate.tsx`

Continuously loops a single video file. The simplest template, used for brand commercials, ambient displays, and digital signage.

**Configuration (`VideoLoopConfig`):**

| Property | Type | Default | Description |
|---|---|---|---|
| `videoUrl` | `string` | required | URL of the video file |
| `muted` | `boolean` | `true` | Mute audio output |
| `volume` | `number` | `0` | Volume level 0-100 |
| `fit` | `'cover' \| 'contain'` | `'cover'` | CSS object-fit mode |
| `backgroundColor` | `string` | `'#000'` | Background behind video |
| `idle` | `IdleConfig` | optional | Idle screen (image or video) |
| `schedule` | `ScheduleConfig` | optional | Active hours (e.g. 09:00-18:00) |

**Behavior:**
- Video auto-plays on mount with `loop=true`
- Reports `playing` or `idle` status via heartbeat
- Responds to `command:idle` / `command:activate` from AppShell
- Schedule-aware: shows idle screen outside active hours

---

### Slideshow

**Slug:** `slideshow` / `slideshow-idle`
**File:** `templates/SlideshowTemplate.tsx`

Cycles through a playlist of images and videos with configurable transitions. Supports shuffle, looping, and live playlist updates via WebSocket.

**Configuration (`SlideshowConfig`):**

| Property | Type | Default | Description |
|---|---|---|---|
| `playlistId` | `string` | required | Server playlist ID |
| `defaultDuration` | `number` | `8` | Seconds per image slide |
| `transition` | `TransitionType` | `'fade'` | `fade`, `slide-left`, `slide-right`, `dissolve`, `none` |
| `transitionDuration` | `number` | `800` | Transition duration in ms |
| `fit` | `'cover' \| 'contain'` | `'cover'` | CSS object-fit |
| `backgroundColor` | `string` | `'#000'` | Background color |
| `shuffle` | `boolean` | `false` | Randomize item order |
| `loop` | `boolean` | `true` | Loop playlist |

**Behavior:**
- Fetches playlist items from server API
- Uses `TransitionLayer` for animated transitions between slides
- Video items play to completion (ignoring `defaultDuration`)
- Listens for `playlist:updated` WebSocket events to hot-reload items

---

### Monophone Audio

**Slug:** `monophone-audio`
**File:** `templates/MonophoneAudioTemplate.tsx`

Plays audio when a museum monophone handset is picked up. Shows a background image or video with a "Now Playing" overlay and animated waveform bars.

**Configuration (`MonophoneAudioConfig`):**

| Property | Type | Default | Description |
|---|---|---|---|
| `audioUrl` | `string` | required | Audio file URL |
| `idleImageUrl` | `string` | optional | Background image when idle |
| `idleVideoUrl` | `string` | optional | Background video when idle (takes priority over image) |
| `controllerId` | `string` | required | ESP32 controller ID for MQTT events |
| `fadeOutDuration` | `number` | `1000` | Audio fade-out duration in ms on hangup |

**Behavior:**
- Subscribes to MQTT events from the monophone controller via `useMonophone` hook
- On `monophone:pickup`: starts audio playback, shows waveform animation
- On `monophone:hangup`: fades out audio using `requestAnimationFrame` for smooth 60fps fade
- Debounces pickup/hangup events (200ms) to prevent contact bounce

::: tip Hardware Connection
The monophone handset connects to an ESP32 via a GPIO pin. The ESP32 detects the reed switch state change and publishes MQTT events to `lightman/devices/{controllerId}/events`.
:::

---

### Button Select Audio

**Slug:** `button-audio`
**File:** `templates/ButtonAudioTemplate.tsx`

Maps physical button presses to audio tracks. Shows a selection grid with button cards, then displays media (image/video) with a "Now Playing" overlay when a track is active.

**Configuration (`ButtonAudioConfig`):**

| Property | Type | Default | Description |
|---|---|---|---|
| `controllerId` | `string` | required | ESP32 controller ID |
| `buttons` | `ButtonItem[]` | required | Array of button mappings (max 8) |

Each `ButtonItem`:

| Property | Type | Description |
|---|---|---|
| `buttonId` | `number` | Physical button ID from ESP32 |
| `label` | `string` | Display label |
| `audioUrl` | `string` | Audio file URL |
| `imageUrl` | `string?` | Optional background image |
| `videoUrl` | `string?` | Optional background video |

**Behavior:**
- Shows a grid of button cards (auto-switches to 2 columns at 4+ buttons)
- Listens for `button:press` MQTT events via `useButtonPanel` hook
- Crossfades between selection grid and active content view
- Falls back to `AudioVisualization` component if no image/video provided
- Returns to idle when audio ends

---

### Video + Monophone Sync

**Slug:** `video-sync`
**File:** `templates/VideoSyncTemplate.tsx`

Synchronized video playback triggered by monophone pickup. Video plays unmuted so audio routes through the headphone jack to the monophone speaker.

**Configuration (`VideoSyncConfig`):**

| Property | Type | Default | Description |
|---|---|---|---|
| `videoUrl` | `string` | required | Video file URL |
| `controllerId` | `string` | required | ESP32 controller ID |
| `fit` | `'cover' \| 'contain'` | `'cover'` | CSS object-fit |
| `backgroundColor` | `string` | required | Background color |

**Behavior:**
- On `monophone:pickup`: resets video to beginning, starts playback
- On `monophone:hangup`: pauses video
- Video stays on last frame when it ends (re-pickup restarts from beginning)
- Video element is **not muted** (audio goes through the monophone)

---

### Navigation Map

**Slug:** `nav-map`
**File:** `templates/NavMapTemplate.tsx`

Interactive floor or site map with touchable hotspot regions. Used for museum wayfinding.

**Configuration (`NavMapConfig`):**

| Property | Type | Default | Description |
|---|---|---|---|
| `mapImageUrl` | `string` | required | Map background image URL |
| `hotspots` | `MapHotspot[]` | required | Touchable regions |
| `inactivityTimeout` | `number` | required | Ms before idle screen |

Each `MapHotspot`:

| Property | Type | Description |
|---|---|---|
| `id` | `string` | Unique hotspot identifier |
| `label` | `string` | Display label |
| `description` | `string?` | Optional description text |
| `x`, `y` | `number` | Position (percentage 0-100) |
| `width`, `height` | `number` | Size (percentage) |

**Behavior:**
- Renders `InteractiveMap` component with positioned hotspot overlays
- Resets inactivity timer on any touch/click interaction
- Shows idle screen after `inactivityTimeout` ms of no interaction

---

### Touch Scroll

**Slug:** `touch-scroll`
**File:** `templates/TouchScrollTemplate.tsx`

Vertically scrollable content with optional auto-scroll. Used for long-form exhibit information.

**Configuration (`TouchScrollConfig`):**

| Property | Type | Default | Description |
|---|---|---|---|
| `contentUrl` | `string` | required | URL returning JSON scroll sections |
| `autoScroll` | `boolean` | required | Enable automatic scrolling |
| `autoScrollSpeed` | `number` | required | Pixels per second |
| `inactivityTimeout` | `number` | required | Ms before idle screen |

The content URL must return a JSON array of `ScrollSection` objects:

```json
[
  { "id": "s1", "type": "heading", "content": "Exhibit Title" },
  { "id": "s2", "type": "text", "content": "Description paragraph..." },
  { "id": "s3", "type": "image", "content": "/media/photo.jpg", "caption": "Photo caption" },
  { "id": "s4", "type": "video", "content": "/media/clip.mp4" }
]
```

---

### Media Explorer

**Slug:** `media-explorer`
**File:** `templates/MediaExplorerTemplate.tsx`

Touch-friendly gallery for browsing images, videos, and PDFs. Supports category filtering and a lightbox viewer.

**Configuration (`MediaExplorerConfig`):**

| Property | Type | Default | Description |
|---|---|---|---|
| `playlistId` | `string` | required | Server playlist ID |
| `categories` | `string[]` | optional | Category filter labels |
| `inactivityTimeout` | `number` | required | Ms before idle screen |

**Behavior:**
- Fetches playlist items from the server API
- Renders a `MediaGallery` grid with optional category tabs
- Tapping an item opens it in `MediaViewer` (lightbox)
- Filters items by `metadata.category` when a category is selected
- Hot-reloads on `playlist:updated` WebSocket events

---

### Proximity Trigger

**Slug:** `proximity`
**File:** `templates/ProximityTemplate.tsx`

Activates content when a visitor is detected by a proximity sensor. Supports video, image, or slideshow content types.

**Configuration (`ProximityConfig`):**

| Property | Type | Default | Description |
|---|---|---|---|
| `controllerId` | `string` | required | ESP32 controller ID |
| `activationDistance` | `number` | required | Distance threshold in cm |
| `deactivationDelay` | `number` | required | Ms to wait before deactivating |
| `contentType` | `'video' \| 'slideshow' \| 'image'` | required | Content mode |
| `videoUrl` | `string` | optional | For `video` mode |
| `imageUrl` | `string` | optional | For `image` mode |
| `playlistId` | `string` | optional | For `slideshow` mode |
| `fit` | `'cover' \| 'contain'` | `'cover'` | CSS object-fit |

**Behavior:**
- Subscribes to proximity sensor via `useProximity` hook
- `proximity:enter` with distance <= threshold activates content (600ms fade-in)
- `proximity:leave` starts a deactivation delay timer
- Content layer fades in/out based on presence state

---

### Multi-Screen Exhibit

**Slug:** `multi-screen`
**File:** `templates/MultiScreenTemplate.tsx`

Coordinates content playback across multiple displays for a single exhibit. One screen acts as leader, others follow.

**Configuration (`MultiScreenConfig`):**

| Property | Type | Default | Description |
|---|---|---|---|
| `exhibitId` | `string` | required | Shared exhibit identifier |
| `screenIndex` | `number` | required | This screen's index (0-based) |
| `totalScreens` | `number` | required | Total screens in exhibit |
| `contentType` | `'video' \| 'slideshow' \| 'image'` | required | Content mode |
| `videoUrl` | `string` | optional | For `video` mode |
| `imageUrl` | `string` | optional | For `image` mode |
| `playlistId` | `string` | optional | For `slideshow` mode |

**Behavior:**
- Uses `useExhibitSync` hook for leader election and state synchronization
- Leader broadcasts `state-update` every 5 seconds and `transition` events on slide changes
- Followers apply sync commands: play/pause/seek for video, goTo for slideshow
- Video sync corrects drift when difference exceeds 0.5 seconds
- Debug overlay available via `?debug=1` query parameter

## Shared Types

### IdleConfig

Used by templates that support idle screens:

```typescript
interface IdleConfig {
  type: 'image' | 'video';
  url: string;
  transitionDuration: number; // ms, default 1000
}
```

### ScheduleConfig

Used by templates with time-based activation:

```typescript
interface ScheduleConfig {
  activeFrom: string;  // "09:00"
  activeTo: string;    // "18:00"
  timezone: string;    // "Asia/Kolkata"
}
```

### TransitionType

```typescript
type TransitionType = 'fade' | 'slide-left' | 'slide-right' | 'dissolve' | 'none';
```
