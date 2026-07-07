import { useEffect, useState } from 'react';

// Browsers can't render TIFF in an <img>, so decode it client-side with UTIF
// and paint it to a canvas → PNG data URL. The decoder is loaded on demand.
// (utif is already bundled for the media browser / doc thumbnails.)
//
// Two things used to hurt badly, especially on integrated-GPU kiosks:
//   1. Decoding ran on EVERY mount — revisiting a hotspot / item re-decoded the
//      same scan each time (latency).
//   2. A huge scan (e.g. 9920x7008 ≈ 278 MB of RGBA) was painted to a FULL-SIZE
//      canvas before downscaling → memory spikes → "image unavailable" failures.
//
// Fixes: results are cached module-wide (keyed by url+size) so a TIFF decodes
// once per session; downscaling goes through createImageBitmap (no full-size
// intermediate canvas); and decodes are concurrency-gated.

export function isTiffUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return /\.tiff?($|\?|#)/i.test(url);
}

// ─── Decoded-image cache (module-wide, LRU-capped) ───────────────────────────
const TIFF_CACHE = new Map<string, string>();             // key → PNG data URL
const TIFF_INFLIGHT = new Map<string, Promise<string>>(); // key → decode in progress
const TIFF_CACHE_LIMIT = 48;                              // bound memory on kiosks

function cacheKey(url: string, maxSize: number): string {
  return `${maxSize}|${url}`;
}

function cacheGet(key: string): string | undefined {
  const v = TIFF_CACHE.get(key);
  if (v !== undefined) {
    TIFF_CACHE.delete(key);
    TIFF_CACHE.set(key, v); // refresh recency (most-recent at the end)
  }
  return v;
}

function cacheSet(key: string, dataUrl: string): void {
  TIFF_CACHE.set(key, dataUrl);
  while (TIFF_CACHE.size > TIFF_CACHE_LIMIT) {
    const oldest = TIFF_CACHE.keys().next().value as string;
    TIFF_CACHE.delete(oldest);
  }
}

// ─── Concurrency gate ────────────────────────────────────────────────────────
// Decoding several big scans in parallel spikes memory (each is hundreds of MB)
// and stalls the main thread. Cap how many decode at once — the rest queue.
const MAX_CONCURRENT = 2;
let active = 0;
const queue: Array<() => void> = [];

function schedule<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      active++;
      fn().then(resolve, reject).finally(() => {
        active--;
        const next = queue.shift();
        if (next) next();
      });
    };
    if (active < MAX_CONCURRENT) run();
    else queue.push(run);
  });
}

// Decode + downscale to a PNG data URL. Prefers createImageBitmap resizing so a
// giant scan never needs a full-size canvas; falls back to the canvas path.
async function rasterize(url: string, maxSize: number): Promise<string> {
  const UTIF = (await import('utif')).default;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`fetch ${resp.status}`);
  const buf = await resp.arrayBuffer();

  const ifds = UTIF.decode(buf);
  if (!ifds.length) throw new Error('no pages');
  UTIF.decodeImage(buf, ifds[0], ifds);
  const rgba = UTIF.toRGBA8(ifds[0]);
  const w = ifds[0].width;
  const h = ifds[0].height;
  if (!w || !h) throw new Error('empty image');

  const scale = Math.min(1, maxSize / Math.max(w, h));
  const dw = Math.max(1, Math.round(w * scale));
  const dh = Math.max(1, Math.round(h * scale));

  // Fast path: resize during bitmap creation — no full-size canvas allocated.
  if (typeof createImageBitmap === 'function') {
    try {
      const clamped = new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, w * h * 4);
      const full = new ImageData(clamped, w, h);
      const bmp = await createImageBitmap(
        full,
        scale < 1
          ? { resizeWidth: dw, resizeHeight: dh, resizeQuality: 'high' }
          : undefined
      );
      const out = document.createElement('canvas');
      out.width = bmp.width;
      out.height = bmp.height;
      out.getContext('2d')?.drawImage(bmp, 0, 0);
      bmp.close();
      return out.toDataURL('image/png');
    } catch {
      // fall through to the canvas path
    }
  }

  // Fallback: full-size canvas → downscale.
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const sctx = src.getContext('2d');
  if (!sctx) throw new Error('no 2d context');
  const imageData = sctx.createImageData(w, h);
  imageData.data.set(rgba);
  sctx.putImageData(imageData, 0, 0);

  let out = src;
  if (scale < 1) {
    out = document.createElement('canvas');
    out.width = dw;
    out.height = dh;
    out.getContext('2d')?.drawImage(src, 0, 0, dw, dh);
  }
  return out.toDataURL('image/png');
}

// Decode once per (url, maxSize); concurrent callers share the same promise, and
// the result is cached so later mounts skip decoding entirely.
function decodeTiff(url: string, maxSize: number): Promise<string> {
  const key = cacheKey(url, maxSize);
  const cached = cacheGet(key);
  if (cached !== undefined) return Promise.resolve(cached);

  const existing = TIFF_INFLIGHT.get(key);
  if (existing) return existing;

  const job = schedule(() => rasterize(url, maxSize)).then((dataUrl) => {
    cacheSet(key, dataUrl);
    return dataUrl;
  });

  TIFF_INFLIGHT.set(key, job);
  void job
    .catch(() => undefined)
    .finally(() => {
      if (TIFF_INFLIGHT.get(key) === job) TIFF_INFLIGHT.delete(key);
    });
  return job;
}

// Warm the decode cache for a TIFF ahead of time (e.g. the other images in a
// gallery) so switching to it paints instantly instead of showing "Loading…".
// Fire-and-forget; decoding is cached, deduped and concurrency-gated, so calling
// this for a url that's already cached / in-flight is a no-op. Pass the SAME
// maxSize the <TiffImage> will use so the cache keys line up (default matches).
export function prefetchTiff(url: string | undefined | null, maxSize = 1600): void {
  if (!isTiffUrl(url)) return;
  void decodeTiff(url as string, maxSize).catch(() => undefined);
}

interface TiffImageProps {
  url: string;
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
  /** Longest-edge pixel cap for the decoded image (downscales large scans). */
  maxSize?: number;
  /** Shown while decoding. */
  loading?: React.ReactNode;
  /** Shown if the TIFF can't be decoded. */
  fallback?: React.ReactNode;
}

export function TiffImage({ url, alt, className, style, maxSize = 1600, loading, fallback }: TiffImageProps) {
  // Seed from the cache so a revisit paints instantly with no loading flash.
  const [dataUrl, setDataUrl] = useState<string | null>(
    () => cacheGet(cacheKey(url, maxSize)) ?? null
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const hit = cacheGet(cacheKey(url, maxSize));
    if (hit !== undefined) {
      setDataUrl(hit);
      setFailed(false);
      return;
    }

    setDataUrl(null);
    setFailed(false);
    decodeTiff(url, maxSize).then(
      (d) => { if (!cancelled) setDataUrl(d); },
      () => { if (!cancelled) setFailed(true); },
    );

    return () => { cancelled = true; };
  }, [url, maxSize]);

  if (failed) return <>{fallback ?? null}</>;
  if (!dataUrl) return <>{loading ?? null}</>;
  return <img src={dataUrl} alt={alt} className={className} style={style} draggable={false} />;
}
