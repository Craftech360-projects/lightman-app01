# Custom07 OSC — Split Video Loop / GIF idle modes, server-generated GIF

## Problem

The `custom07-osc` idle screen currently has a single `gif` idle mode that
accepts either a GIF or an MP4 through one picker (`idleGifUrl`, `accept:
video/*,image/gif`). Two changes are needed:

1. Split this into two independent idle modes: **Video Loop** (existing
   MP4-loop behavior) and **GIF** (new).
2. For the GIF mode, admins should upload one or more source images and have
   the server generate an animated GIF from them, rather than uploading a
   pre-made GIF file.

## Non-goals

- No change to `image` or `slideshow` idle modes.
- No change to the trigger-video playback path.
- No per-frame delay customization (shared delay across all frames, matching
  the existing idle-slideshow's shared `durationSec` pattern).
- No client-side GIF encoding.

## Data model

`display/src/templates/custom/custom07-osc/types.ts`:

```ts
export type IdleMode = 'image' | 'slideshow' | 'video-loop' | 'gif';

export interface OscTriggerConfig {
  // ...existing fields unchanged...

  idleMode?: IdleMode;

  // Video Loop mode (idleMode === 'video-loop') — replaces the old mixed
  // gif/video picker. Renders a looping muted <video>.
  idleVideoLoopUrl?: string;

  // GIF mode (idleMode === 'gif') — final rendered GIF, same field the
  // display already reads today. Populated by copying idleGif.generatedUrl
  // whenever a new GIF is generated in the admin UI.
  idleGifUrl?: string;

  // GIF builder state (admin-only; not read by the display template).
  idleGif?: {
    sourceImages: IdleSlideshowImage[]; // ordered, reuses {id, url}
    delayMs?: number;                    // per-frame delay, default 800
    generatedUrl?: string;               // last generated GIF's content URL
    generatedAt?: string;                // ISO timestamp
  };
}
```

`idleGifUrl` keeps its existing name and meaning (the URL the display
renders) so the display template's rendering logic doesn't need to know
anything about how the GIF was produced.

## Display template changes

`display/src/templates/custom/custom07-osc/OscTriggerTemplate.tsx`:

- `idleMode === 'video-loop'` → same rendering the current `gif` mode uses
  today: a looping muted `<video src={idleVideoLoopUrl}>`.
- `idleMode === 'gif'` → render an `<img src={idleGifUrl}>` instead of a
  `<video>` (animated GIFs animate natively in `<img>`; no autoplay/loop
  wiring needed).
- All other idle precedence logic (slideshow → image → gif/video-loop →
  fallback) stays as-is, just keyed off the new mode value.

## Server: GIF generation endpoint

New route in `server/src/routes/content.ts`:

```
POST /api/content/generate-gif
Auth: role in (super_admin, site_admin, content_manager)
Body (JSON): {
  site_id: string (uuid, required)
  image_ids: string[] (min 2, max 30)
  delay_ms?: number (default 800, clamped 100-10000)
  loop?: boolean (default true)
  name?: string
}
```

Flow:

1. Validate input; fetch each `content` row by id, verify `type === 'image'`
   and `site_id` matches. 404/400 on mismatch.
2. For each image, read its file via the existing storage backend
   (`getStorage().getFileStream`/equivalent buffer read), decode with
   `sharp`, resize/fit to a shared canvas (`fit: 'cover'`, capped at
   1920x1080) and convert to raw RGBA (`ensureAlpha().raw().toBuffer()`).
3. Feed frames into `gif-encoder-2` (`new GIFEncoder(w, h, 'neuquant',
   false)`), `setDelay(delay_ms)`, `setRepeat(loop ? 0 : -1)`, `addFrame()`
   per frame, `finish()` → output buffer.
   - Verified via POC: sharp alone cannot encode multi-frame/animated GIF
     output in the pinned `sharp@0.35.3`/libvips 8.18.3 (confirmed no public
     API path produces `pages > 1` on output); `gif-encoder-2` does, and
     `sharp` decoding the result reports the correct page count and
     per-frame delays.
4. Persist exactly like the existing single-file upload path: insert a
   `content` row (`type: 'image'`, synthesized `.gif` name) → `storeFile()`
   → insert `content_versions` row.
5. Respond `201` with the same content shape `POST /api/content` returns.

New dependency: `gif-encoder-2` (added to `server/package.json`). `sharp` is
already a dependency and needs no version change.

## Admin UI

`admin/src/components/template-configs/Custom07OscConfig.tsx`:

- `IDLE_MODE_OPTIONS` → `Single Image | Slideshow | Video Loop | GIF`.
- **Video Loop** section: the existing GIF/MP4 `contentPicker`, scoped to
  `idleVideoLoopUrl`, `accept: 'video/*'` only (no more mixed-type picker).
- **GIF** section:
  - Reuses the existing add/remove/reorder list-builder UI (same pattern
    already used for `idleSlideshow.images`), bound to
    `idleGif.sourceImages`.
  - `ContentMultiUpload` (existing component, precedent:
    `App06BrowserConfig`, `Custom13ArtExplorerConfig`) for bulk-adding fresh
    image uploads directly into the list.
  - "Ms per frame" number input bound to `idleGif.delayMs` (default 800).
  - **"Generate GIF"** button: POSTs `{ site_id, image_ids: sourceImages.map(i
    => i.id), delay_ms }` to `/api/content/generate-gif`; on success, sets
    `idleGif.generatedUrl`/`generatedAt` and copies the result into
    `idleGifUrl`.
  - Preview `<img>` showing the current `idleGifUrl`.
  - A "changes since last generation" hint shown when `sourceImages` or
    `delayMs` differ from what produced `generatedUrl` (compare against a
    snapshot taken at generation time), prompting the admin to regenerate.
  - Minimum 2 source images required to enable the Generate button, mirroring
    the slideshow's existing "at least 2" guidance pattern.

## Migration / compatibility

- Existing configs with `idleMode: 'gif'` and a populated `idleGifUrl`
  pointing at an MP4 continue to render exactly as before — no forced
  migration. Admins who open the config panel and see their MP4 under the
  new "GIF" mode's image-list UI (which won't recognize it) will naturally
  move it to "Video Loop" mode, which is a one-click `idleMode` change; the
  underlying URL fields are separate so no data is lost either way.
- No database migration needed — `idleGif`/`idleVideoLoopUrl` are new
  optional JSON config fields, same storage mechanism as existing
  `idleSlideshow`.

## Testing

- Server: unit test for the encode flow (small fixture images in, verify
  output is a valid multi-page GIF via `sharp(...,{animated:true}).metadata()`
  reporting `pages === image_ids.length`); route test for auth/validation
  (missing images, wrong site_id, <2 images).
- Admin: manual verification — build a GIF from 3+ uploaded images, confirm
  preview animates, confirm regenerate-after-reorder updates the preview.
- Display: manual verification on `localhost:3403` — set `idleMode:
  'video-loop'` and confirm existing loop behavior unchanged; set `idleMode:
  'gif'` with a generated URL and confirm it renders/animates as `<img>`.
