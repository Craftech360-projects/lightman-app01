# custom13-art-explorer — Modern Art Explorer

An editorial, grid-first revamp of `app06-media-browser`. Built because the
original single-stage + thin-filmstrip carousel reads well for a **photo**
gallery but showcases **videos** and **documents** poorly — videos were
`objectFit: cover` (cropped, no transport controls) and documents were reduced
to a cramped 100px rail thumbnail.

`app06-media-browser` is left untouched and still works for any device assigned
to it.

## Modes

```
ATTRACT ──touch──▶ GRID
GRID ──tap photo──▶ PHOTO   ──back/idle──▶ GRID
GRID ──tap video──▶ VIDEO   ──back/idle──▶ GRID
GRID ──tap doc────▶ READING ──back/idle──▶ GRID
(30s no touch anywhere) ─────────────────▶ ATTRACT
```

- **ATTRACT** — full-screen auto-play loop over the standalone media, with the
  item's title + category eyebrow over a bottom scrim (same treatment as the
  PHOTO and VIDEO viewers, so photos, videos and documents all name themselves
  identically). Reuses `MediaStage` in `attract` mode, so the hard-won
  behaviours (tall-image auto-scroll, the four-way robust video auto-advance,
  PDF/TIFF auto-scroll) are inherited rather than reimplemented; its own caption
  block stays off via `hideCaption` because it renders *below* the media and
  only for stills. Item-to-item swaps run through `StageTransition`.
- **GRID** — the browse home: a responsive grid of cards (4:3 frame, title +
  category eyebrow) above optional category filter chips. **Every** card carries
  an icon-only type marker — one per media type: image, video, audio, PDF, scan
  (TIFF), multi-page document — so a tap is predictable before the thumbnail
  decodes. Audio is detected in `GalleryCard` rather than by `getMediaType`,
  which has no audio kind and would otherwise classify an MP3 as an image.
- **PHOTO** — immersive photo with pinch/double-tap zoom (1×–4×), pan while
  zoomed, and swipe left/right to the prev/next photo when not zoomed.
- **VIDEO** — clean fullscreen playback, shown `contain` so nothing is cropped.
  No transport bar by design; the only affordance is Back. The clip plays once
  and returns to the grid when it ends, rather than leaving a frozen last frame.
- **READING** — the existing splitscreen `DocumentViewer`, opened straight into
  the reader. Works for both multi-page grouped documents (`metadata.documentIndex`)
  and a standalone PDF/TIFF (which `groupIntoDocuments` turns into a 1-page group;
  `subscribePdfPages` then expands the PDF into all its pages). Pages **stream
  in one at a time** rather than appearing together at the end, and pdf.js
  range-fetches the file, so a 40-page museum scan is readable in about a second
  instead of after the whole document has downloaded and rasterised. Pages still
  in the queue hold an empty slot at page 1's aspect ratio, so the scrollbar,
  the page counter and the overview panel are correct from the start.

## Files

| File | Role |
|------|------|
| `ArtExplorerTemplate.tsx` | Mode state machine, playlist/idle/heartbeat wiring, content splitting |
| `GalleryGrid.tsx` | Browse home — header, category chips, responsive card grid |
| `GalleryCard.tsx` | One card — per-type thumbnail decoding, type badge (image/video/audio/PDF/scan/document), title |
| `PhotoViewer.tsx` | Zoomable/pannable photo with swipe navigation |
| `VideoViewer.tsx` | Clean fullscreen playback (Back only, returns to grid on end) |
| `AttractLoop.tsx` | Idle auto-play surface (wraps `MediaStage`) |
| `ViewerChrome.tsx` | The one Home button + prev/next arrows |
| `tokens.ts` | Editorial palette, motion, fonts, fluid 4K `uiScale()` |
| `types.ts` | `ArtExplorerConfig` |

## One way out

Every surface a visitor can get stuck on — PHOTO, VIDEO, READING — carries the
**same** `HomeButton`, and it isn't this template's own: `ViewerChrome`
re-exports the project-wide `components/interactive/HomeButton` (house glyph,
dark scrim circle, top-left), so the reader, the media browser and these viewers
all show one control. `scale` sizes it for 4K panels. Not a chevron, because
`NavArrow` already owns the left/right chevrons and a corner chevron read as
"previous" rather than "leave".

`DocumentViewer` renders that same button by default; this template still passes
`renderHome` so the reader's copy picks up `uiScale()`. `HOME_CLEARANCE` exports
the vertical space it occupies for any surface that needs to keep top content
clear of it.

## Reused (not rebuilt)

`VideoPlayer` (core) · `DocumentViewer` + `groupIntoDocuments` · `ScrollableDocument`/`prefetchDocument` ·
`MediaStage` · `StageTransition` · `PdfImage`/`loadPdfPages` · `TiffImage` · `getMediaType` ·
`usePlaylist` · `useIdleTimer` · `useHeartbeat` · `useContentUpdates` · `IdleScreen`

## Design

Editorial / gallery-white — paper `#FAFAFA`, gallery-black `#111114` ink,
hairline `#E4E4E7` rules, generous whitespace, 10px card radius (the card clips
its `cover` thumbnail, so that radius is what shows on the media corners), subtle
lift. See `tokens.ts`.

Fonts follow the project rule: **Cabinet Grotesk** for headings/titles/labels,
**General Sans** for body. Both applied via the `--app-font-family` CSS var,
because `display/src/index.css` sets `* { font-family: var(--app-font-family) !important }`
which would override an inline `fontFamily`.

`uiScale()` gives a single fluid multiplier (1× at 1920px wide, capped at 1.6×)
so px chrome scales up on the 3840×2160 kiosk panels instead of staying tiny.
`prefers-reduced-motion` is respected.

## Config

`ArtExplorerConfig` is a superset of `MediaExplorerConfig`, so an app repointed
from `app06-media-browser` keeps working with its existing admin fields.

| Field | Notes |
|-------|-------|
| `playlistId` | required |
| `categories` | filter chips; derived from `metadata.category` when omitted |
| `backgroundColor` | default paper `#FAFAFA` |
| `audioEnabled` | video starts unmuted in the viewer when true |
| `transition` | attract item-to-item swap: `fade` (default) · `slide-left` · `slide-right` · `none`. `fade` and the legacy `dissolve` both render the same out-then-in dissolve |
| `transitionDuration` | ms per half of that swap; a dissolve takes 2× this end to end. Default 600 |
| `documentScrollSpeed` | px/sec doc auto-scroll in attract; 0 disables |
| `documentHomeTimeoutSec` | idle secs before the doc reader returns |
| `gridColumns` | fixed column count; omit/0 for auto-fill |
| `inactivityTimeout` | secs (5–120) or ms; default 30s → back to ATTRACT |

## Registration

- `display/src/templates/registry.ts` → `'custom13-art-explorer'`
- `display/src/components/TemplateRouter.tsx` → added to `TOUCH_HOME_TEMPLATE_TYPES`
  (router-level 30s hard home reset)

## Repointing an existing app

Seeds only run on first DB init, so an already-seeded database needs a one-off update:

```bash
docker exec lightman-db psql -U postgres -d lightman \
  -c "UPDATE apps SET template_type='custom13-art-explorer' WHERE name='Modern Art Explorer';"
```
