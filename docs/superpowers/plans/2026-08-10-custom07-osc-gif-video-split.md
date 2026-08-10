# Custom07 OSC — Split Video Loop / GIF Idle Modes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the `custom07-osc` idle screen's single "GIF / Video Loop" mode into two independent idle modes — **Video Loop** (existing MP4-loop behavior, unchanged) and **GIF** (new: admin uploads 2+ source images, server renders an animated GIF) — giving the admin panel 4 total idle content options: Single Image, Slideshow, Video Loop, GIF.

**Architecture:** A new server route (`POST /api/content/generate-gif`) decodes uploaded images with `sharp`, encodes them into an animated GIF with `gif-encoder-2`, and persists the result through the existing `content`/`content_versions` upload pipeline. The admin config panel gains a GIF builder UI (image list + "Generate GIF" button) reusing existing list-builder and multi-upload components. The display template's rendering logic barely changes: `gif` mode already renders a `<video>`; `video-loop` reuses that exact JSX, and `gif` switches to an `<img>`.

**Tech Stack:** Express.js + TypeScript + Zod (server), `sharp` (already a dependency) + `gif-encoder-2` (new dependency) for GIF encoding, React 19 + TypeScript admin config panel, Vite/React display template.

## Global Constraints

- Typography: any new admin UI text uses the project's existing Tailwind classes (`LABEL_CLS`, `INPUT_CLS` from `SharedConfigFields.tsx`) — no new fonts introduced (admin UI is not subject to the Cabinet Grotesk/General Sans display-app rule, per existing `Custom07OscConfig.tsx` precedent).
- No client-side GIF encoding — encoding happens server-side only.
- No database migration — `idleGif`/`idleVideoLoopUrl` are new optional JSON config fields stored the same way `idleSlideshow` already is (JSON column on the app record).
- No change to `image` or `slideshow` idle modes, or to the trigger-video playback path.
- No per-frame delay customization — one shared `delayMs` across all frames (mirrors `idleSlideshow.durationSec`'s shared-duration pattern).
- Existing configs with `idleMode: 'gif'` and a populated `idleGifUrl` pointing at an MP4 must keep rendering exactly as before (back-compat, no forced migration).
- Min 2, max 30 source images per GIF generation request.
- `delay_ms` default 800, clamped 100–10000 server-side.

---

## File Structure

**Server:**
- Modify: `server/src/routes/content.ts` — add `POST /api/content/generate-gif` route.
- Create: `server/src/services/gifGenerator.ts` — image-fetch → sharp-decode → gif-encoder-2 encode pipeline (pure function, testable in isolation).
- Create: `server/src/types/gif-encoder-2.d.ts` — ambient types for the untyped `gif-encoder-2` package (mirrors existing `server/src/types/utif.d.ts` pattern).
- Modify: `server/package.json` — add `gif-encoder-2` dependency.
- Create: `server/src/__tests__/services/gifGenerator.test.ts` — unit tests for the encode pipeline.
- Modify: `server/src/__tests__/routes/content.test.ts` — route-level auth/validation tests for the new endpoint.

**Display:**
- Modify: `display/src/templates/custom/custom07-osc/types.ts` — split `idleMode` union, add `idleVideoLoopUrl`, `idleGif` builder-state field.
- Modify: `display/src/templates/custom/custom07-osc/OscTriggerTemplate.tsx` — render `video-loop` as `<video>` (existing JSX), `gif` as `<img>`.

**Admin:**
- Modify: `admin/src/components/template-configs/Custom07OscConfig.tsx` — split the segmented control into 4 options, add GIF builder section (image list + Generate GIF button).

No file in this set exceeds ~250 lines after changes, so no further splitting is needed.

---

## Task 1: Server — `gif-encoder-2` ambient types + dependency

**Files:**
- Create: `server/src/types/gif-encoder-2.d.ts`
- Modify: `server/package.json`

**Interfaces:**
- Produces: `GIFEncoder` default-export class usable as `new GIFEncoder(width, height, algorithm?, useOptimizer?)` with `.setDelay(ms)`, `.setRepeat(n)`, `.start()`, `.addFrame(rgbaBuffer)`, `.finish()`, `.out.getData(): Buffer`.

- [ ] **Step 1: Install the dependency**

Run: `cd server && npm install gif-encoder-2@^1.0.5`

Expected: `server/package.json` gains `"gif-encoder-2": "^1.0.5"` under `dependencies`, and `node_modules/gif-encoder-2` exists.

- [ ] **Step 2: Write the ambient type declaration**

Create `server/src/types/gif-encoder-2.d.ts`:

```ts
// Minimal type declaration for the `gif-encoder-2` package (no bundled types).
// Mirrors server/src/types/utif.d.ts — used by services/gifGenerator.ts to
// encode animated GIFs from decoded RGBA frames.
declare module 'gif-encoder-2' {
  export default class GIFEncoder {
    constructor(width: number, height: number, algorithm?: 'neuquant' | 'octree', useOptimizer?: boolean);
    setDelay(ms: number): void;
    setRepeat(repeat: number): void;
    setQuality(quality: number): void;
    start(): void;
    addFrame(rgbaBuffer: Buffer | Uint8Array): void;
    finish(): void;
    readonly out: { getData(): Buffer };
  }
}
```

- [ ] **Step 3: Verify the project still typechecks**

Run: `cd server && npx tsc --noEmit`
Expected: no new errors (the module has no consumers yet, so this just confirms the declaration file itself parses).

- [ ] **Step 4: Commit**

```bash
git add server/package.json server/package-lock.json server/src/types/gif-encoder-2.d.ts
git commit -m "chore(server): add gif-encoder-2 dependency and ambient types"
```

---

## Task 2: Server — GIF generation service (`gifGenerator.ts`)

**Files:**
- Create: `server/src/services/gifGenerator.ts`
- Test: `server/src/__tests__/services/gifGenerator.test.ts`

**Interfaces:**
- Consumes: `getFileStream(relativePath: string): Promise<Readable>` from `server/src/services/storage.ts` (Task depends on this existing export).
- Produces: `export async function encodeGifFromImages(params: { filePaths: string[]; delayMs: number; loop: boolean }): Promise<Buffer>` — reads each `filePaths[i]` via `getFileStream`, decodes/resizes with `sharp`, encodes to an animated GIF buffer. Throws `Error` if `filePaths.length < 2`.
- Produces: `export const GIF_CANVAS = { width: 1920, height: 1080 } as const` — shared canvas size constant, exported so the route/tests can reference it without duplicating the literal.

- [ ] **Step 1: Write the failing test**

Create `server/src/__tests__/services/gifGenerator.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import sharp from 'sharp';
import { Readable } from 'stream';
import { encodeGifFromImages, GIF_CANVAS } from '../../services/gifGenerator.js';
import { getFileStream } from '../../services/storage.js';

vi.mock('../../services/storage.js', () => ({
  getFileStream: vi.fn(),
}));

async function fixturePngBuffer(color: { r: number; g: number; b: number }): Promise<Buffer> {
  return sharp({
    create: {
      width: 40,
      height: 30,
      channels: 3,
      background: color,
    },
  }).png().toBuffer();
}

function bufferToStream(buf: Buffer): Readable {
  return Readable.from(buf);
}

describe('services/gifGenerator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('throws when fewer than 2 image paths are given', async () => {
    await expect(
      encodeGifFromImages({ filePaths: ['only-one.png'], delayMs: 800, loop: true })
    ).rejects.toThrow(/at least 2/i);
  });

  it('encodes a multi-frame animated GIF from source images', async () => {
    const red = await fixturePngBuffer({ r: 255, g: 0, b: 0 });
    const blue = await fixturePngBuffer({ r: 0, g: 0, b: 255 });
    const green = await fixturePngBuffer({ r: 0, g: 255, b: 0 });

    vi.mocked(getFileStream)
      .mockResolvedValueOnce(bufferToStream(red))
      .mockResolvedValueOnce(bufferToStream(blue))
      .mockResolvedValueOnce(bufferToStream(green));

    const gifBuffer = await encodeGifFromImages({
      filePaths: ['a.png', 'b.png', 'c.png'],
      delayMs: 500,
      loop: true,
    });

    expect(Buffer.isBuffer(gifBuffer)).toBe(true);
    expect(gifBuffer.length).toBeGreaterThan(0);

    const meta = await sharp(gifBuffer, { animated: true }).metadata();
    expect(meta.pages).toBe(3);
    expect(meta.width).toBe(GIF_CANVAS.width);
    expect(meta.height).toBe(GIF_CANVAS.height);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd server && npx vitest run src/__tests__/services/gifGenerator.test.ts`
Expected: FAIL — `Cannot find module '../../services/gifGenerator.js'`

- [ ] **Step 3: Write the implementation**

Create `server/src/services/gifGenerator.ts`:

```ts
import type { Readable } from 'stream';
import sharp from 'sharp';
import GIFEncoder from 'gif-encoder-2';
import { getFileStream } from './storage.js';

// Shared canvas every source image is fit into before encoding — animated
// GIFs require every frame to share one width/height, unlike the slideshow
// (which renders each image at its native size via CSS object-fit).
export const GIF_CANVAS = { width: 1920, height: 1080 } as const;

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function decodeFrame(filePath: string): Promise<Buffer> {
  const original = await streamToBuffer(await getFileStream(filePath));
  return sharp(original)
    .resize(GIF_CANVAS.width, GIF_CANVAS.height, { fit: 'cover' })
    .ensureAlpha()
    .raw()
    .toBuffer();
}

/**
 * Build an animated GIF from a sequence of already-uploaded source images.
 * Frames share `GIF_CANVAS` dimensions (center-cropped to fit) and a single
 * shared per-frame delay, matching the idle-slideshow's shared-duration model.
 */
export async function encodeGifFromImages(params: {
  filePaths: string[];
  delayMs: number;
  loop: boolean;
}): Promise<Buffer> {
  const { filePaths, delayMs, loop } = params;
  if (filePaths.length < 2) {
    throw new Error('encodeGifFromImages requires at least 2 image paths');
  }

  const frames = await Promise.all(filePaths.map(decodeFrame));

  const encoder = new GIFEncoder(GIF_CANVAS.width, GIF_CANVAS.height, 'neuquant', false);
  encoder.setDelay(delayMs);
  encoder.setRepeat(loop ? 0 : -1);
  encoder.start();
  for (const frame of frames) {
    encoder.addFrame(frame);
  }
  encoder.finish();

  return encoder.out.getData();
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd server && npx vitest run src/__tests__/services/gifGenerator.test.ts`
Expected: PASS (2 tests)

- [ ] **Step 5: Commit**

```bash
git add server/src/services/gifGenerator.ts server/src/__tests__/services/gifGenerator.test.ts
git commit -m "feat(server): add server-side animated GIF encoding from source images"
```

---

## Task 3: Server — `POST /api/content/generate-gif` route

**Files:**
- Modify: `server/src/routes/content.ts`
- Modify: `server/src/__tests__/routes/content.test.ts`

**Interfaces:**
- Consumes: `encodeGifFromImages` and `GIF_CANVAS` from Task 2's `server/src/services/gifGenerator.ts`.
- Consumes: `storeFile` from `server/src/services/storage.ts` (already imported in `content.ts`).
- Consumes: `checkSiteAccess(req, siteId)` (already defined in `content.ts`).
- Produces: `POST /api/content/generate-gif` — JSON body `{ site_id: string, image_ids: string[], delay_ms?: number, loop?: boolean, name?: string }`, returns `201` with the same content shape `POST /api/content` returns (`{ ...content row, file_path, file_size, hash, metadata, url }`).

- [ ] **Step 1: Write the failing tests**

Add to `server/src/__tests__/routes/content.test.ts`, inside the top-level `describe('routes/content', ...)` block, after the closing of the `describe('DELETE /api/content/:id', ...)` block (before the final closing `});` of the outer describe):

```ts
  describe('POST /api/content/generate-gif', () => {
    const sourceImage = (id: string, name: string) => ({
      id,
      site_id: TEST_SITE_ID,
      name,
      type: 'image',
      description: null,
      current_version: 1,
      is_active: true,
      created_by: SUPER_ADMIN.id,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      file_path: `${TEST_SITE_ID}/image/${id}/v1/${name}.png`,
      file_size: 100,
      hash: `hash-${id}`,
      metadata: { originalName: `${name}.png`, mimeType: 'image/png' },
    });

    it('returns 401 without auth', async () => {
      const res = await request(app).post('/api/content/generate-gif');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('returns 403 for operator role', async () => {
      const token = generateTestToken(OPERATOR);
      mockKnex._setTableData('users', [{ ...OPERATOR, token_valid_after: null }]);

      const res = await request(app)
        .post('/api/content/generate-gif')
        .set('Authorization', `Bearer ${token}`)
        .send({ site_id: TEST_SITE_ID, image_ids: ['img-1', 'img-2'] });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('returns 400 with fewer than 2 image_ids', async () => {
      const token = generateTestToken(CONTENT_MANAGER);
      mockKnex._setTableData('users', [{ ...CONTENT_MANAGER, token_valid_after: null }]);

      const res = await request(app)
        .post('/api/content/generate-gif')
        .set('Authorization', `Bearer ${token}`)
        .send({ site_id: TEST_SITE_ID, image_ids: ['img-1'] });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('returns 400 when an image_id does not resolve to type=image', async () => {
      const token = generateTestToken(CONTENT_MANAGER);
      mockKnex._setTableData('users', [{ ...CONTENT_MANAGER, token_valid_after: null }]);
      mockKnex._setTableData('content', [
        sourceImage('img-1', 'one'),
        { ...testContent, id: 'vid-1' }, // type: 'video'
      ]);

      const res = await request(app)
        .post('/api/content/generate-gif')
        .set('Authorization', `Bearer ${token}`)
        .send({ site_id: TEST_SITE_ID, image_ids: ['img-1', 'vid-1'] });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('returns 404 when an image_id does not exist', async () => {
      const token = generateTestToken(CONTENT_MANAGER);
      mockKnex._setTableData('users', [{ ...CONTENT_MANAGER, token_valid_after: null }]);
      mockKnex._setTableData('content', [sourceImage('img-1', 'one')]);

      const res = await request(app)
        .post('/api/content/generate-gif')
        .set('Authorization', `Bearer ${token}`)
        .send({ site_id: TEST_SITE_ID, image_ids: ['img-1', 'missing-id'] });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });

    it('returns 403 when an image belongs to a different site', async () => {
      const otherSiteAdmin = {
        ...SITE_ADMIN,
        site_id: '00000000-0000-0000-0000-000000000099',
        site_ids: ['00000000-0000-0000-0000-000000000099'],
      };
      const token = generateTestToken(otherSiteAdmin);
      mockKnex._setTableData('users', [{ ...otherSiteAdmin, token_valid_after: null }]);
      mockKnex._setTableData('content', [sourceImage('img-1', 'one'), sourceImage('img-2', 'two')]);

      const res = await request(app)
        .post('/api/content/generate-gif')
        .set('Authorization', `Bearer ${token}`)
        .send({ site_id: TEST_SITE_ID, image_ids: ['img-1', 'img-2'] });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('returns 201 with generated GIF content on success', async () => {
      const token = generateTestToken(CONTENT_MANAGER);
      mockKnex._setTableData('users', [{ ...CONTENT_MANAGER, token_valid_after: null }]);
      mockKnex._setTableData('content', [sourceImage('img-1', 'one'), sourceImage('img-2', 'two')]);
      mockKnex._setTableData('content_versions', [{
        id: 'v-gif',
        content_id: TEST_CONTENT_ID,
        version_number: 1,
        file_path: `${TEST_SITE_ID}/image/${TEST_CONTENT_ID}/v1/generated.gif`,
        file_size: 2048,
        hash: 'gif-hash',
        metadata: { originalName: 'generated.gif', mimeType: 'image/gif' },
      }]);
      vi.mocked(storeFile).mockResolvedValueOnce({
        filePath: `${TEST_SITE_ID}/image/${TEST_CONTENT_ID}/v1/generated.gif`,
        fileSize: 2048,
        hash: 'gif-hash',
      });

      const res = await request(app)
        .post('/api/content/generate-gif')
        .set('Authorization', `Bearer ${token}`)
        .send({ site_id: TEST_SITE_ID, image_ids: ['img-1', 'img-2'], delay_ms: 500 });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.url).toContain('generated.gif');
    }, 15000);
  });
```

This test needs `encodeGifFromImages` to actually run against real (tiny, in-memory) image fixtures since `getFileStream` is not mocked here — the route test exercises the real pipeline end-to-end using `sourceImage`'s `file_path` pointing at files that don't exist on disk. **Adjust before running**: mock `getFileStream` from `../../services/storage.js` (already partially mocked via `storeFile`) to return small PNG fixture streams, matching the `gifGenerator.test.ts` fixture-building pattern. Add to the top of the file:

```ts
import sharp from 'sharp';
import { Readable } from 'stream';
import { storeFile, getFileStream } from '../../services/storage.js';
```

And inside the `'returns 201 with generated GIF content on success'` test, before calling the route, add:

```ts
      const fixture = await sharp({ create: { width: 10, height: 10, channels: 3, background: { r: 200, g: 0, b: 0 } } }).png().toBuffer();
      vi.mocked(getFileStream)
        .mockResolvedValueOnce(Readable.from(fixture))
        .mockResolvedValueOnce(Readable.from(fixture));
```

(`storeFile` is already mocked at the module level via `vi.mock` at the top of the existing test file — confirm this by checking the file's existing `vi.mock('../../services/storage.js', ...)` block before adding the above; if the module isn't auto-mocked, add `vi.mock('../../services/storage.js')` alongside the other `vi.mock` calls at the top of the file.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd server && npx vitest run src/__tests__/routes/content.test.ts`
Expected: FAIL — 404/unexpected status codes since the route doesn't exist yet (Express returns its default 404 handler).

- [ ] **Step 3: Implement the route**

In `server/src/routes/content.ts`, add these imports near the top (alongside the existing ones):

```ts
import { encodeGifFromImages, GIF_CANVAS } from '../services/gifGenerator.js';
```

Add this schema near `updateContentSchema`:

```ts
const generateGifSchema = z.object({
  site_id: z.string().uuid(),
  image_ids: z.array(z.string()).min(2).max(30),
  delay_ms: z.number().int().min(100).max(10000).optional(),
  loop: z.boolean().optional(),
  name: z.string().min(1).optional(),
});
```

Add the route. Place it **before** the `router.get('/:id', ...)` route (Express matches routes in order, and `/generate-gif` would otherwise be swallowed by the `/:id` param route):

```ts
/**
 * POST /api/content/generate-gif
 * Generate an animated GIF from 2+ existing image content items, then
 * persist it through the normal content/content_versions pipeline.
 */
router.post(
  '/generate-gif',
  authUser,
  requireRole(['super_admin', 'site_admin', 'content_manager']),
  validateBody(generateGifSchema),
  async (req, res, next) => {
    try {
      const { site_id, image_ids, delay_ms, loop, name } = req.body as z.infer<typeof generateGifSchema>;

      checkSiteAccess(req, site_id);

      const db = getDb();

      const rows = await db('content').whereIn('id', image_ids);
      const byId = new Map(rows.map((r: any) => [r.id, r]));

      for (const id of image_ids) {
        const row = byId.get(id);
        if (!row) {
          throw new NotFoundError('Content', id);
        }
        if (row.type !== 'image') {
          throw new ValidationError(`Content '${id}' is not an image (type: ${row.type})`);
        }
        checkSiteAccess(req, row.site_id);
        if (row.site_id !== site_id) {
          throw new ForbiddenError(`Content '${id}' does not belong to site '${site_id}'`);
        }
      }

      // Preserve the caller's requested order (whereIn does not guarantee it).
      const orderedFilePaths = image_ids.map((id) => byId.get(id)!.file_path as string);

      const gifBuffer = await encodeGifFromImages({
        filePaths: orderedFilePaths,
        delayMs: delay_ms ?? 800,
        loop: loop ?? true,
      });

      const contentName = (name && name.trim()) || `generated-gif-${Date.now()}`;

      const [content] = await db('content')
        .insert({
          site_id,
          name: contentName,
          type: 'image',
          description: null,
          current_version: 1,
          is_active: true,
          created_by: req.user!.id,
        })
        .returning('*');

      const { filePath, fileSize, hash } = await storeFile({
        siteId: site_id,
        contentType: 'image',
        contentId: content.id,
        version: 1,
        filename: `${contentName}.gif`,
        buffer: gifBuffer,
      });

      const [version] = await db('content_versions')
        .insert({
          content_id: content.id,
          version_number: 1,
          file_path: filePath,
          file_size: fileSize,
          hash,
          metadata: {
            originalName: `${contentName}.gif`,
            mimeType: 'image/gif',
            generatedFrom: image_ids,
            canvas: GIF_CANVAS,
          },
          created_by: req.user!.id,
        })
        .returning('*');

      const url = buildContentUrl(site_id, 'image', content.id, 1, filePath);

      sendCreated(res, {
        ...content,
        file_path: version.file_path,
        file_size: version.file_size,
        hash: version.hash,
        metadata: version.metadata,
        url,
      });
    } catch (err) {
      next(err);
    }
  }
);
```

Also add `validateBody` to the existing `import { validateQuery } from '../middleware/validate.js';` line, changing it to:

```ts
import { validateBody, validateQuery } from '../middleware/validate.js';
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd server && npx vitest run src/__tests__/routes/content.test.ts`
Expected: PASS (all tests including the new `POST /api/content/generate-gif` describe block)

- [ ] **Step 5: Run the full server test suite**

Run: `cd server && npm test`
Expected: PASS, no regressions in other route tests.

- [ ] **Step 6: Commit**

```bash
git add server/src/routes/content.ts server/src/__tests__/routes/content.test.ts
git commit -m "feat(server): add POST /api/content/generate-gif endpoint"
```

---

## Task 4: Display — split `idleMode` types and rendering

**Files:**
- Modify: `display/src/templates/custom/custom07-osc/types.ts`
- Modify: `display/src/templates/custom/custom07-osc/OscTriggerTemplate.tsx`

**Interfaces:**
- Produces: `OscTriggerConfig.idleMode: 'image' | 'slideshow' | 'video-loop' | 'gif'` (was `'image' | 'slideshow' | 'gif'`).
- Produces: `OscTriggerConfig.idleVideoLoopUrl?: string`.
- Produces: `OscTriggerConfig.idleGif?: { sourceImages: IdleSlideshowImage[]; delayMs?: number; generatedUrl?: string; generatedAt?: string }` (admin-only builder state; display template does not read it).
- `idleGifUrl` keeps its existing name/meaning: the display renders whatever URL is there when `idleMode === 'gif'`.

- [ ] **Step 1: Update `types.ts`**

In `display/src/templates/custom/custom07-osc/types.ts`, replace lines 46–61 (the `idleMode` field through the `idle?` field) with:

```ts
  idleImageUrl?: string;         // image shown when idle (idleMode === 'image')
  idleVideoLoopUrl?: string;     // looping muted video shown when idle (idleMode === 'video-loop')
  idleGifUrl?: string;           // final rendered GIF shown when idle (idleMode === 'gif')

  // Which idle content to render. Absent/'image' = legacy single-image behaviour.
  // 'gif' pre-dates the video-loop/gif split and may still point at an MP4 on
  // existing configs — the display keeps rendering it as a <video> in that case
  // (see idleGifIsVideo in OscTriggerTemplate.tsx).
  idleMode?: 'image' | 'slideshow' | 'video-loop' | 'gif';

  // Idle slideshow (idleMode === 'slideshow') — images cycle while idle,
  // stop on trigger, and restart from the first image when the video ends.
  idleSlideshow?: {
    images: IdleSlideshowImage[];        // ordered
    durationSec?: number;                // seconds per image, shared by all (default 8)
    transition?: IdleSlideshowTransition; // default 'fade'
    transitionMs?: number;               // default 800
  };

  // GIF builder state (idleMode === 'gif', admin-only; not read by this
  // template — the admin panel copies the result into idleGifUrl on generate).
  idleGif?: {
    sourceImages: IdleSlideshowImage[];
    delayMs?: number;
    generatedUrl?: string;
    generatedAt?: string;
  };

  // Idle screen
  idle?: {
    enabled: boolean;
    imageUrl?: string;
    videoUrl?: string;
    timeout?: number;
  };
```

Leave `idleImageUrl` where it already is (line 48) — only the block starting at the old `idleGifUrl?:` comment through `idle?:` changes.

- [ ] **Step 2: Update `OscTriggerTemplate.tsx` rendering**

In `display/src/templates/custom/custom07-osc/OscTriggerTemplate.tsx`, change line 173 from:

```ts
  const idleGif = cfg.idleMode === 'gif' ? cfg.idleGifUrl : undefined;
```

to:

```ts
  // 'video-loop' is the new dedicated mode; 'gif' with idleGifUrl ending in a
  // video extension covers pre-split configs that never got migrated (see
  // types.ts comment on idleMode).
  const idleVideoLoop = cfg.idleMode === 'video-loop' ? cfg.idleVideoLoopUrl : undefined;
  const idleGifIsVideo = cfg.idleMode === 'gif' && /\.(mp4|webm|mov|m4v)$/i.test(cfg.idleGifUrl || '');
  const idleGifVideo = idleGifIsVideo ? cfg.idleGifUrl : undefined;
  const idleGifImage = cfg.idleMode === 'gif' && !idleGifIsVideo ? cfg.idleGifUrl : undefined;
  const idleLoopingVideo = idleVideoLoop || idleGifVideo;
```

Change line 225 (the outer idle-layer visibility condition) from:

```ts
      {(useSlideshow || idleImage || idleGif || idleFallback) && (!isPlaying || swapAnimates) && (
```

to:

```ts
      {(useSlideshow || idleImage || idleLoopingVideo || idleGifImage || idleFallback) && (!isPlaying || swapAnimates) && (
```

Change the "Idle GIF / MP4 loop" block (old lines 245–262) from:

```tsx
          {/* Idle GIF / MP4 loop — plays muted on repeat while idle */}
          {idleGif && (
            <video
              src={idleGif}
              autoPlay
              loop
              muted
              playsInline
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                position: 'absolute',
                top: 0,
                left: 0,
              }}
            />
          )}
```

to:

```tsx
          {/* Idle video loop — plays muted on repeat while idle */}
          {idleLoopingVideo && (
            <video
              src={idleLoopingVideo}
              autoPlay
              loop
              muted
              playsInline
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                position: 'absolute',
                top: 0,
                left: 0,
              }}
            />
          )}

          {/* Idle GIF — animates natively in <img>, no autoplay/loop wiring needed */}
          {idleGifImage && (
            <img
              src={idleGifImage}
              alt=""
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                position: 'absolute',
                top: 0,
                left: 0,
              }}
            />
          )}
```

Change the fallback condition (old line 281) from:

```tsx
          {!idleImage && !useSlideshow && !idleGif && idleFallback && (
```

to:

```tsx
          {!idleImage && !useSlideshow && !idleLoopingVideo && !idleGifImage && idleFallback && (
```

- [ ] **Step 3: Typecheck**

Run: `cd display && npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 4: Manual verification on the dev server**

Run: `cd display && npm run dev`

Open `http://localhost:3403/display/a-av03?deviceId=11111111-2222-3333-4444-555555555555&apiKey=dev-api-key-a-av03` (or whichever local slug is configured for `custom07-osc`) and, using the browser devtools console or a temporary config edit, confirm:
- `idleMode: 'video-loop'` with `idleVideoLoopUrl` set to an MP4 renders and loops exactly as the old `gif` mode did.
- `idleMode: 'gif'` with `idleGifUrl` set to a `.gif` file renders as an `<img>` and animates.
- An existing config with `idleMode: 'gif'` and `idleGifUrl` ending in `.mp4` (simulating an unmigrated config) still renders as a looping `<video>`.

- [ ] **Step 5: Commit**

```bash
git add display/src/templates/custom/custom07-osc/types.ts display/src/templates/custom/custom07-osc/OscTriggerTemplate.tsx
git commit -m "feat(display): split custom07-osc idle gif/video-loop into separate modes"
```

---

## Task 5: Admin — split idle mode UI, add GIF builder

**Files:**
- Modify: `admin/src/components/template-configs/Custom07OscConfig.tsx`

**Interfaces:**
- Consumes: `contentPicker`, `ContentMultiUpload`, `SearchableContentPicker`, `LABEL_CLS`, `INPUT_CLS` (all already imported/available per existing file).
- Consumes: `api.post<T>(path: string, body?: unknown): Promise<T>` from `admin/src/lib/api.ts`, calling `POST /api/content/generate-gif` (Task 3).
- Produces: writes `config.idleMode` as one of `'image' | 'slideshow' | 'video-loop' | 'gif'`, `config.idleVideoLoopUrl`, `config.idleGif.{sourceImages,delayMs,generatedUrl,generatedAt}`, `config.idleGifUrl` (same fields Task 4's display template reads).

- [ ] **Step 1: Update imports and constants**

In `admin/src/components/template-configs/Custom07OscConfig.tsx`, change the import block (lines 1–6) from:

```tsx
import {
  useConfigData, contentPicker, IdleScreenToggle, InputSourceConfig, SegmentedControl,
  LABEL_CLS, INPUT_CLS,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';
import { SearchableContentPicker } from '../SearchableContentPicker';
```

to:

```tsx
import { useState } from 'react';
import {
  useConfigData, contentPicker, IdleScreenToggle, InputSourceConfig, SegmentedControl,
  LABEL_CLS, INPUT_CLS, ContentMultiUpload,
  ConfigSection, ConfigPageLayout, type ConfigPanelProps, type SectionDef,
} from './SharedConfigFields';
import { SearchableContentPicker } from '../SearchableContentPicker';
import { api } from '../../lib/api';
```

Change `IDLE_MODE_OPTIONS` (lines 26–30) from:

```tsx
const IDLE_MODE_OPTIONS = [
  { value: 'image', label: 'Single Image' },
  { value: 'slideshow', label: 'Slideshow' },
  { value: 'gif', label: 'GIF / Video Loop' },
];
```

to:

```tsx
const IDLE_MODE_OPTIONS = [
  { value: 'image', label: 'Single Image' },
  { value: 'slideshow', label: 'Slideshow' },
  { value: 'video-loop', label: 'Video Loop' },
  { value: 'gif', label: 'GIF' },
];

const DEFAULT_GIF_DELAY_MS = 800;
```

Add a local interface near the top-level `interface IdleSlideshow` block (after line 18):

```tsx
interface IdleGifBuilder {
  sourceImages?: SlideshowImage[];
  delayMs?: number;
  generatedUrl?: string;
  generatedAt?: string;
}
```

- [ ] **Step 2: Wire up GIF builder state inside the component**

Inside `Custom07OscConfig`, after the existing `slideshow`/`slides` derivations (after line 68, before `const filledSlides = ...`), add:

```tsx
  const idleVideoLoopUrl = (config.idleVideoLoopUrl as string) || '';

  const idleGif: IdleGifBuilder = (config.idleGif as IdleGifBuilder) || {};
  const gifSourceImages: SlideshowImage[] = Array.isArray(idleGif.sourceImages) ? idleGif.sourceImages : [];
  const gifDelayMs = idleGif.delayMs ?? DEFAULT_GIF_DELAY_MS;
  const filledGifImages = gifSourceImages.filter((s) => s.url).length;

  const setIdleGif = (patch: Partial<IdleGifBuilder>) =>
    set('idleGif', { ...idleGif, ...patch });

  const addGifImage = () => setIdleGif({ sourceImages: [...gifSourceImages, { id: genId(), url: '' }] });
  const updateGifImage = (index: number, url: string) =>
    setIdleGif({ sourceImages: gifSourceImages.map((s, i) => (i === index ? { ...s, url } : s)) });
  const removeGifImage = (index: number) =>
    setIdleGif({ sourceImages: gifSourceImages.filter((_, i) => i !== index) });
  const moveGifImage = (from: number, to: number) => {
    if (to < 0 || to >= gifSourceImages.length) return;
    const next = [...gifSourceImages];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setIdleGif({ sourceImages: next });
  };
  const addUploadedGifImages = (contentIds: string[]) => {
    const newImages = contentIds
      .map((id) => images.find((img) => img.id === id))
      .filter((img): img is NonNullable<typeof img> => !!img)
      .map((img) => ({ id: genId(), url: img.url }));
    if (newImages.length) setIdleGif({ sourceImages: [...gifSourceImages, ...newImages] });
  };

  const [gifGenerating, setGifGenerating] = useState(false);
  const [gifError, setGifError] = useState('');

  // Compares the current builder state against the snapshot the last
  // generation was produced from, to prompt "regenerate" after edits.
  const gifStaleSinceGeneration = !!idleGif.generatedUrl && (
    idleGif.generatedAt === undefined ||
    JSON.stringify(gifSourceImages.map((s) => s.url)) !== JSON.stringify((idleGif as { generatedFromUrls?: string[] }).generatedFromUrls || [])
  );

  const generateGif = async () => {
    const urls = gifSourceImages.filter((s) => s.url).map((s) => s.url);
    if (urls.length < 2 || !siteId) return;
    const imageIds = urls
      .map((url) => images.find((img) => img.url === url)?.id)
      .filter((id): id is string => !!id);
    if (imageIds.length < 2) {
      setGifError('Selected images must be uploaded content, not external URLs.');
      return;
    }
    setGifGenerating(true);
    setGifError('');
    try {
      const result = await api.post<{ url: string }>('/content/generate-gif', {
        site_id: siteId,
        image_ids: imageIds,
        delay_ms: gifDelayMs,
      });
      setIdleGif({
        generatedUrl: result.url,
        generatedAt: new Date().toISOString(),
        ...(({ generatedFromUrls: urls } as unknown) as Partial<IdleGifBuilder>),
      });
      set('idleGifUrl', result.url);
    } catch (err) {
      setGifError(err instanceof Error ? err.message : 'Failed to generate GIF');
    } finally {
      setGifGenerating(false);
    }
  };
```

- [ ] **Step 3: Replace the `idleMode === 'gif'` JSX block with `video-loop` and `gif` sections**

Replace the existing block (lines 99–106):

```tsx
            {idleMode === 'gif' && (
              <div className="space-y-3">
                {contentPicker('idleGifUrl', 'Idle GIF / MP4', videos, 'Select GIF or MP4...', config, onChange, siteId, 'video/*,image/gif')}
                <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
                  Upload a GIF or short MP4 to loop on the idle screen. The file plays muted in a continuous loop until a trigger starts the main video.
                </p>
              </div>
            )}
```

with:

```tsx
            {idleMode === 'video-loop' && (
              <div className="space-y-3">
                {contentPicker('idleVideoLoopUrl', 'Idle Video Loop', videos, 'Select video...', config, onChange, siteId, 'video/*')}
                <p className="text-xs text-surface-500 bg-surface-50 border border-surface-100 rounded-lg px-3 py-2 leading-relaxed">
                  Upload a short MP4 to loop on the idle screen. It plays muted in a continuous loop until a trigger starts the main video.
                </p>
              </div>
            )}

            {idleMode === 'gif' && (
              <div className="space-y-3">
                {gifSourceImages.length === 0 && (
                  <div className="px-4 py-8 text-center text-sm text-surface-400 border border-dashed border-surface-200 rounded-xl">
                    No images yet. Add at least 2 images to build a GIF.
                  </div>
                )}

                {gifSourceImages.map((s, idx) => (
                  <div key={s.id || idx} className="flex items-start gap-3 p-3 rounded-xl border border-surface-200 bg-surface-50/60">
                    <div className="flex flex-col gap-1 pt-1 shrink-0">
                      <button type="button" onClick={() => moveGifImage(idx, idx - 1)} disabled={idx === 0}
                        className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move up">▲</button>
                      <span className="text-xs text-surface-400 text-center">{idx + 1}</span>
                      <button type="button" onClick={() => moveGifImage(idx, idx + 1)} disabled={idx === gifSourceImages.length - 1}
                        className="text-surface-400 hover:text-surface-600 disabled:opacity-30 text-xs leading-none" title="Move down">▼</button>
                    </div>

                    <div className="flex-1 min-w-0">
                      <SearchableContentPicker
                        label=""
                        value={s.url || ''}
                        onChange={(url) => updateGifImage(idx, url)}
                        items={images}
                        placeholder="Select image..."
                      />
                    </div>

                    <button type="button" onClick={() => removeGifImage(idx)}
                      className="p-1.5 mt-1 text-surface-400 hover:text-red-500 transition-colors shrink-0" title="Remove image">
                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </button>
                  </div>
                ))}

                <div className="flex items-center gap-3">
                  <button type="button" onClick={addGifImage}
                    className="h-9 px-4 rounded-xl border border-surface-300 text-sm font-medium text-surface-600 hover:bg-surface-50 inline-flex items-center gap-1.5">
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14" /></svg>
                    Add Image
                  </button>
                  <ContentMultiUpload siteId={siteId} accept="image/*" onUploaded={addUploadedGifImages} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div>
                    <label className={LABEL_CLS}>Ms per Frame</label>
                    <input
                      type="number"
                      value={gifDelayMs}
                      onChange={(e) => setIdleGif({ delayMs: Math.max(100, Math.min(10000, Number(e.target.value) || DEFAULT_GIF_DELAY_MS)) })}
                      min={100}
                      max={10000}
                      className={INPUT_CLS}
                      title="How long each frame is held before advancing, in milliseconds"
                    />
                  </div>
                </div>

                {filledGifImages < 2 && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed">
                    Add at least 2 images to enable GIF generation.
                  </p>
                )}

                <button
                  type="button"
                  disabled={filledGifImages < 2 || gifGenerating}
                  onClick={generateGif}
                  className="h-10 px-4 rounded-xl bg-primary-600 text-white text-sm font-semibold hover:bg-primary-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {gifGenerating ? 'Generating…' : 'Generate GIF'}
                </button>

                {gifError && (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 leading-relaxed">{gifError}</p>
                )}

                {idleGif.generatedUrl && (
                  <div className="space-y-2">
                    {gifStaleSinceGeneration && (
                      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed">
                        Images or timing changed since the last generation — click &quot;Generate GIF&quot; again to update the preview below.
                      </p>
                    )}
                    <label className={LABEL_CLS}>Preview</label>
                    <img src={idleGif.generatedUrl} alt="Generated GIF preview" className="max-w-full max-h-64 rounded-xl border border-surface-200" />
                  </div>
                )}
              </div>
            )}
```

- [ ] **Step 4: Typecheck**

Run: `cd admin && npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 5: Manual verification**

Run: `cd admin && npm run dev` (or use the Docker-served admin UI at port 3401 if that's the active dev flow) and open a `custom07-osc` app's config panel:

- Confirm the "Idle Content" segmented control shows 4 options: Single Image, Slideshow, Video Loop, GIF.
- Select **Video Loop** — confirm it shows a single video picker (no more mixed GIF/MP4 accept).
- Select **GIF** — add 3 images via "Add Image" pickers and via "Upload media", reorder one, click **Generate GIF**, confirm the preview `<img>` appears and animates.
- Edit the image list after generating — confirm the "changed since last generation" hint appears.
- Save the app config and confirm `idleGifUrl` is populated in the saved config (check via network tab or the apps list).

- [ ] **Step 6: Commit**

```bash
git add admin/src/components/template-configs/Custom07OscConfig.tsx
git commit -m "feat(admin): split custom07-osc GIF/Video Loop idle mode, add GIF builder UI"
```

---

## Task 6: End-to-end verification and deploy notes

**Files:** None (verification only).

- [ ] **Step 1: Run full test suites**

Run: `cd server && npm test`
Run: `cd admin && npx tsc --noEmit`
Run: `cd display && npx tsc --noEmit`

Expected: all green, no type errors.

- [ ] **Step 2: Full local walkthrough**

With `display` dev server running (`cd display && npm run dev`) and the server/admin reachable per `CLAUDE.md`'s dev setup:

1. In the admin panel, open (or create) a `custom07-osc` app.
2. Set Idle Content to **GIF**, add 3+ images, generate, save.
3. Open the display URL for that app's device slug and confirm the idle screen shows the animated GIF.
4. Trigger the app (Space key fallback, or an OSC/COM signal) and confirm the video plays and the idle GIF resumes after playback ends.
5. Switch Idle Content to **Video Loop**, pick an MP4, save, reload the display, and confirm the same loop behavior the old combined mode had.

- [ ] **Step 3: Note deploy steps (do not execute without explicit user approval)**

This is a server + admin + display change (new dependency `gif-encoder-2`, new route, new UI). Per `CLAUDE.md`'s Server Rebuild section, shipping this to the Wipro site requires:

```bash
cd ~/lightman-app01
git pull origin main
docker build -t lightman-app .
docker stop lightman-app && docker rm lightman-app
# then re-run the `docker run` command from CLAUDE.md
```

Do not run this against the production Docker host as part of this plan — surface it to the user as a separate, explicit deploy step once the feature is reviewed and merged.

---

## Self-Review Notes

- **Spec coverage:** All sections of `docs/superpowers/specs/2026-08-07-custom07-osc-gif-video-split-design.md` are covered — data model (Task 4), display rendering (Task 4), server GIF endpoint (Tasks 1–3), admin UI (Task 5), migration/compat (Task 4 Step 2's `idleGifIsVideo` back-compat branch), testing (Tasks 2, 3, 4 Step 4, 5 Step 5, and Task 6).
- **Back-compat:** explicitly handled via `idleGifIsVideo` detection in Task 4 rather than a forced migration, matching the spec's "no forced migration" requirement.
- **Route ordering:** Task 3 explicitly calls out placing `/generate-gif` before `/:id` to avoid Express treating "generate-gif" as an `:id` param.
- **Type consistency:** `idleGif.sourceImages` (admin+types) and `idleVideoLoopUrl`/`idleGifUrl` names match exactly between `types.ts` (Task 4), `OscTriggerTemplate.tsx` (Task 4), and `Custom07OscConfig.tsx` (Task 5). `encodeGifFromImages`/`GIF_CANVAS` names match between `gifGenerator.ts` (Task 2) and `content.ts` (Task 3).
