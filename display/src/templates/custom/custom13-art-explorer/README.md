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

- **ATTRACT** — full-screen auto-play loop over the standalone media, clean with
  no overlay chrome. Reuses `MediaStage` in `attract` mode, so the hard-won
  behaviours (tall-image auto-scroll, the four-way robust video auto-advance,
  PDF/TIFF auto-scroll) are inherited rather than reimplemented.
- **GRID** — the browse home: a responsive grid of cards (4:3 frame, title +
  category eyebrow) above optional category filter chips. Video and document
  cards carry a small icon-only marker; photo cards carry none.
- **PHOTO** — immersive photo with pinch/double-tap zoom (1×–4×), pan while
  zoomed, and swipe left/right to the prev/next photo when not zoomed.
- **VIDEO** — clean fullscreen playback, shown `contain` so nothing is cropped.
  No transport bar by design; the only affordance is Back. The clip plays once
  and returns to the grid when it ends, rather than leaving a frozen last frame.
- **READING** — the existing splitscreen `DocumentViewer`, opened straight into
  the reader. Works for both multi-page grouped documents (`metadata.documentIndex`)
  and a standalone PDF/TIFF (which `groupIntoDocuments` turns into a 1-page group;
  `loadPdfPages` then expands the PDF into all its pages).

## Files

| File | Role |
|------|------|
| `ArtExplorerTemplate.tsx` | Mode state machine, playlist/idle/heartbeat wiring, content splitting |
| `GalleryGrid.tsx` | Browse home — header, category chips, responsive card grid |
| `GalleryCard.tsx` | One card — per-type thumbnail decoding, type badge, title |
| `PhotoViewer.tsx` | Zoomable/pannable photo with swipe navigation |
| `VideoViewer.tsx` | Clean fullscreen playback (Back only, returns to grid on end) |
| `AttractLoop.tsx` | Idle auto-play surface (wraps `MediaStage`) |
| `ViewerChrome.tsx` | Shared Back button + prev/next arrows |
| `tokens.ts` | Editorial palette, motion, fonts, fluid 4K `uiScale()` |
| `types.ts` | `ArtExplorerConfig` |

## Reused (not rebuilt)

`VideoPlayer` (core) · `DocumentViewer` + `groupIntoDocuments` · `ScrollableDocument`/`prefetchDocument` ·
`MediaStage` · `PdfImage`/`loadPdfPages` · `TiffImage` · `getMediaType` ·
`usePlaylist` · `useIdleTimer` · `useHeartbeat` · `useContentUpdates` · `IdleScreen`

## Design

Editorial / gallery-white — paper `#FAFAFA`, gallery-black `#111114` ink,
hairline `#E4E4E7` rules, generous whitespace, 2px card radius, subtle lift.
See `tokens.ts`.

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
