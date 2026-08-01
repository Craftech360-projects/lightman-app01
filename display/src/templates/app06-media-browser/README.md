# APP 06 — Touch Media Browser

~10 installations across multiple zones.

## What it does
A browsable interface for exploring mixed media content — PDFs, photos, videos, text, infographics. Category-based navigation, possibly search/filter. Works with or without audio. Designed to handle varying depth of content.

## Chrome & framing
- **Home** — the shared `components/interactive/HomeButton` (house glyph, dark
  scrim circle, top-left). Same control in BROWSE and in the document reader, and
  the same one c-av02 shows. From BROWSE it returns to the attract loop.
- **Stage framing** — stills, clips and documents are all inset by the same 28px
  (the reader's page padding), shown complete, and rounded 10px. Video is no
  longer full-bleed here, so it no longer needs a gradient scrim under its title —
  the title sits in the caption block below, like every other type.
- **Strip thumbnails** — 10px corners (`cornerRadius`); app03/c-av02 keeps its
  original 6px. In `fitAll` mode the radius sits on the media element, not the
  frame: a `contain` thumbnail letterboxes, so rounding the frame would only clip
  white padding against the white rail. The element hugs the picture instead, so
  the corners you see are the image's own. (app03's `cover` thumbnails fill their
  frame, so there the frame's radius is the visible one.)

## Files
- `MediaBrowserTemplate.tsx` — Main template component (renamed from MediaExplorerTemplate)
- `installations.ts` — Registry of all AV installations using this template
- `types.ts` — Re-exported config types
- `index.ts` — Barrel exports

## Config options
- `categories`: content categories/sections
- `mediaTypes`: which types are present (pdf, photo, video, text)
- `audioEnabled`: whether audio playback is available
- `searchEnabled`: whether search/filter is active
- `layout`: grid, list, or custom
