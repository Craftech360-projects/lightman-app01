# Wipro Museum — Template Restructure & App Build Plan

**108 AV installations | 7 app templates + 5 custom + 3 borderline**
**Branch:** `issues-resolved`

---

## Overview

The Wipro Museum has 108 AV installations organized into:
- **6 reusable templates** (APP 01-06) — covers 95% of installations
- **1 AR template** (APP 07) — separate PWA, 9 installations
- **5 custom apps** — unique builds
- **3 borderline custom** — heavy customization of existing templates

Reference: `Wipro-Museum-App-Catalog.md` in project root.

---

## Phase 1: Template Restructure (COMPLETED)

Restructured `display/src/templates/` from flat 10-file layout to catalog-aligned folder structure.

### What was done:

| Step | Description | Status |
|------|-------------|--------|
| 1.1 | Directory skeleton: app01-06, app07, shared, custom/custom01-05, borderline/bl01-03 | DONE |
| 1.2 | Template files moved & renamed to new folders | DONE |
| 1.3 | Internal component names updated (VideoSync→MonophoneVideo, etc.) | DONE |
| 1.4 | Per-folder `types.ts` re-exporting config types from `@/lib/types` | DONE |
| 1.5 | Per-folder `index.ts` barrel exports | DONE |
| 1.6 | `registry.ts` — central template registry with `TEMPLATE_REGISTRY` map | DONE |
| 1.7 | Root `templates/index.ts` — updated barrel exports | DONE |
| 1.8 | `TemplateRouter.tsx` — rewritten from 100-line if-chain to registry lookup | DONE |
| 1.9 | Placeholder READMEs for app07, custom, borderline folders | DONE |

### File moves:

| Old | New | Renamed? |
|-----|-----|----------|
| `MonophoneAudioTemplate.tsx` | `app01-monophone-audio/MonophoneAudioTemplate.tsx` | No |
| `ButtonAudioTemplate.tsx` | `app01-monophone-audio/ButtonAudioTemplate.tsx` | No |
| `VideoSyncTemplate.tsx` | `app02-monophone-video/MonophoneVideoTemplate.tsx` | Yes |
| `SlideshowTemplate.tsx` | `app03-touch-carousel/TouchCarouselTemplate.tsx` | Yes |
| `VideoLoopTemplate.tsx` | `app04-media-loop/MediaLoopTemplate.tsx` | Yes |
| `NavMapTemplate.tsx` | `app05-interactive-map/InteractiveMapTemplate.tsx` | Yes |
| `MediaExplorerTemplate.tsx` | `app06-media-browser/MediaBrowserTemplate.tsx` | Yes |
| `ProximityTemplate.tsx` | `shared/ProximityTemplate.tsx` | No |
| `MultiScreenTemplate.tsx` | `shared/MultiScreenTemplate.tsx` | No |
| `TouchScrollTemplate.tsx` | `shared/TouchScrollTemplate.tsx` | No |

### Registry system:

```
display/src/templates/registry.ts
├── TEMPLATE_REGISTRY — maps template type strings to React components
├── TEMPLATE_ALIASES — maps legacy names to catalog names (backward compat)
└── resolveTemplateType() — resolves any template string (old or new) to registry key
```

### Backward compatibility:

Both old and new template type names work everywhere:
- `'video-loop'` and `'app04-media-loop'` both resolve to `MediaLoopTemplate`
- `'slideshow'` and `'app03-touch-carousel'` both resolve to `TouchCarouselTemplate`
- etc.

---

## Phase 2: Server-Side Updates (COMPLETED)

| Step | Description | Status |
|------|-------------|--------|
| 2.1 | `server/src/routes/apps.ts` — TEMPLATE_TYPES updated with catalog names + legacy names + normalization function | DONE |
| 2.2 | `server/seeds/002_demo_apps.ts` — template_type values updated to catalog names | DONE |

### Server normalization:

When creating apps via API with legacy template type names, the server auto-normalizes:
```
POST /apps { template_type: 'video-loop' }  →  stored as 'app04-media-loop'
POST /apps { template_type: 'slideshow' }   →  stored as 'app03-touch-carousel'
```

---

## Phase 3: Admin UI Updates (COMPLETED)

| Step | Description | Status |
|------|-------------|--------|
| 3.1 | `admin/src/pages/AppEditorPage.tsx` — TEMPLATE_OPTIONS grouped (Standard/Shared/System), TEMPLATE_DEFAULTS with catalog keys | DONE |
| 3.2 | `admin/src/pages/AppListPage.tsx` — TEMPLATE_LABELS with catalog names primary, legacy suffixed | DONE |
| 3.3 | `admin/src/components/TemplateConfigPanel.tsx` — dual case labels for old+new template names | DONE |

---

## Phase 4: Display Types Update (COMPLETED)

| Step | Description | Status |
|------|-------------|--------|
| 4.1 | `display/src/lib/types.ts` — templateType literals widened, catalog type aliases added | DONE |

Type aliases added:
- `MediaLoopConfig` = `VideoLoopConfig`
- `TouchCarouselConfig` = `SlideshowConfig`
- `MonophoneVideoConfig` = `VideoSyncConfig`
- `InteractiveMapConfig` = `NavMapConfig`
- `MediaBrowserConfig` = `MediaExplorerConfig`

---

## Current folder structure:

```
display/src/templates/
├── app01-monophone-audio/
│   ├── MonophoneAudioTemplate.tsx    (~26 installations, single-story)
│   ├── ButtonAudioTemplate.tsx       (multi-button story selection)
│   ├── index.ts
│   ├── types.ts
│   ├── installations.ts             ← TODO: create (AV code registry)
│   └── README.md                    ← TODO: create
├── app02-monophone-video/
│   ├── MonophoneVideoTemplate.tsx    (~24 installations)
│   ├── index.ts
│   ├── types.ts
│   ├── installations.ts             ← TODO: create
│   └── README.md                    ← TODO: create
├── app03-touch-carousel/
│   ├── TouchCarouselTemplate.tsx     (~18 installations)
│   ├── index.ts
│   ├── types.ts
│   ├── installations.ts             ← TODO: create
│   └── README.md                    ← TODO: create
├── app04-media-loop/
│   ├── MediaLoopTemplate.tsx         (~14 installations)
│   ├── index.ts
│   ├── types.ts
│   ├── installations.ts             ← TODO: create
│   └── README.md                    ← TODO: create
├── app05-interactive-map/
│   ├── InteractiveMapTemplate.tsx    (3 installations)
│   ├── index.ts
│   ├── types.ts
│   ├── installations.ts             ← TODO: create
│   └── README.md                    ← TODO: create
├── app06-media-browser/
│   ├── MediaBrowserTemplate.tsx      (~10 installations)
│   ├── index.ts
│   ├── types.ts
│   ├── installations.ts             ← TODO: create
│   └── README.md                    ← TODO: create
├── app07-ar-overlay/
│   └── README.md                     (separate PWA, ~9 installations)
├── shared/
│   ├── ProximityTemplate.tsx
│   ├── MultiScreenTemplate.tsx
│   ├── TouchScrollTemplate.tsx
│   ├── index.ts
│   └── README.md
├── custom/
│   ├── custom01-wipro-timeline/README.md
│   ├── custom02-toi-name-search/README.md
│   ├── custom03-eco-dandelion/README.md
│   ├── custom04-butterfly-pool/README.md
│   └── custom05-sound-light/README.md
├── borderline/
│   ├── bl01-computer-timeline/README.md
│   ├── bl02-totem-stories/README.md
│   └── bl03-multi-projector/README.md
├── registry.ts
└── index.ts
```

---

## FUTURE SPRINTS (NOT YET STARTED)

### Sprint 2: Template Enhancements

**Per-folder files to add:**
- `installations.ts` — AV code registry mapping each installation to its zone, screen, mode, and config defaults (from `Wipro-Museum-App-Catalog.md`)
- `README.md` — Documentation for each app folder

**Template merging & features:**
- [ ] APP 01: Merge `MonophoneAudioTemplate` + `ButtonAudioTemplate` into single component with `mode: 'single' | 'multi'` prop
- [ ] APP 01: Add config options: `delay`, `loop`, `welcomeMessage`
- [ ] APP 02: Add config options: `idleFrame`, `transition`, `selectionMode`, `backgroundLoop`
- [ ] APP 03: Add `CarouselStrip.tsx` sub-component (iOS Photos-style thumbnail strip)
- [ ] APP 03: Add config: `carouselTimeout`, `inactivityTimeout`
- [ ] APP 04: Add multi-mode support: `video-loop`, `slideshow`, `audio`
- [ ] APP 04: Add config: `fadeType`, `pauseDuration`, `slideInterval`, `audioOutput`
- [ ] APP 05: Add `MapSection.tsx`, `POIPopup.tsx` sub-components
- [ ] APP 05: Add config: `sections`, `pois`, `youAreHere`, `timeEstimates`
- [ ] APP 06: Add `CategoryNav.tsx`, `PDFViewer.tsx`, `SearchBar.tsx` sub-components
- [ ] APP 06: Add config: `categories`, `mediaTypes`, `searchEnabled`, `layout`

### Sprint 3: Custom Apps

Build the 5 custom app templates:
- [ ] CUSTOM 01 — Wipro Timeline (A-AV03): 86" 4K animated timeline with dual navigation (business unit + decade)
- [ ] CUSTOM 02 — TOI Name Search (H-AV16): AI-powered search + spatial mapping to physical wall
- [ ] CUSTOM 03 — Eco-Energy Dandelion (H-AV19b): Generative reactive art with proximity sensors
- [ ] CUSTOM 04 — Butterfly Pool (J-AV04): Interactive digital butterfly ecosystem
- [ ] CUSTOM 05 — Sound + Light (B-AV01): Multitrack soundscape + DMX lighting sync

### Sprint 4: Borderline Custom + AR

- [ ] BL01 — Computer Timeline (H-AV05): Dual-user split-screen + physical light sync
- [ ] BL02 — Totem Client Stories (H-AV18): 6-screen ultra-wide editorial interface
- [ ] BL03 — Multi-Projector (I-AV02, K-AV05): Projection mapping + multi-projector sync
- [ ] APP 07 — AR Overlay PWA: WebXR-based AR viewer for 9 installations

### Sprint 5: Content Management & Admin Features

- [ ] Auto-naming uploads by AV code
- [ ] Per-template upload forms in admin
- [ ] Content organization by zone/AV-code
- [ ] Bulk upload support
- [ ] Zone-based admin navigation
- [ ] Content versioning UI improvements

### Sprint 6: Zone-by-Zone Rollout

Deploy installations zone by zone across the 12 museum zones:
1. Reception (A zone)
2. Wipro Experiences (B zone)
3. Prologue (C zone)
4. Ambition (D zone)
5. Factory Experience (E zone)
6. Consumer Care (F zone) — largest zone
7. WIN (G zone)
8. IT Pre 2000 (H-pre zone)
9. IT Post 2000 (H-post zone)
10. Spirit of Wipro (I zone)
11. Azim Premji Foundation (J zone)
12. Community & Environment (K zone)

---

## Key Files Reference

### Display (rendering)
- `display/src/templates/registry.ts` — Template component registry
- `display/src/components/TemplateRouter.tsx` — Routes config to correct template
- `display/src/lib/types.ts` — All TypeScript config interfaces
- `display/src/hooks/` — Shared hooks (useMqtt, usePlaylist, etc.)
- `display/src/components/core/` — Shared UI components (ErrorScreen, LoadingScreen, etc.)
- `display/src/components/interactive/` — Interactive components

### Server (API + storage)
- `server/src/routes/apps.ts` — App CRUD with template type validation + normalization
- `server/seeds/002_demo_apps.ts` — Demo data with catalog template types
- `server/src/routes/content.ts` — Content/media management
- `server/src/routes/devices.ts` — Device management

### Admin (content management UI)
- `admin/src/pages/AppEditorPage.tsx` — Create/edit apps with template config
- `admin/src/pages/AppListPage.tsx` — App listing with template labels
- `admin/src/components/TemplateConfigPanel.tsx` — Template-specific config forms

### Agent (device management)
- `agent/` — Device agent communicating with server

---

## Pre-existing Issues

- `server/src/routes/devices.ts(902,31)`: Pre-existing TypeScript error (TS2345) unrelated to template restructure
- Node modules must be installed before building: `cd display && npm install && npm run build`

---

## Build Verification Commands

```bash
# Display
cd display && npm install && npm run build

# Admin
cd admin && npm install && npm run build

# Server
cd server && npm install && npm run build
```

Note: Server has one pre-existing type error in `devices.ts` that predates this work.
