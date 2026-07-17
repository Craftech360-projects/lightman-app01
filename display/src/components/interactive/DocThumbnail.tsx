import React, { useEffect, useState } from 'react';

// ==========================================
// DocThumbnail
//   Renders the FIRST page of a PDF/TIFF as a real thumbnail image instead of a
//   generic badge card. While loading (or on failure) it shows the provided
//   `fallback` (badge card).
//
//   TIFF thumbnails are a cached JPEG from the server (see
//   server/src/services/previewCache.ts) — decoded once, ever, regardless of how
//   many kiosks/tabs ask for it. PDF thumbnails still decode client-side with
//   pdf.js (no server-side PDF rendering exists), cached as a data URL per
//   session so revisiting a document doesn't re-render its first page.
// ==========================================

const THUMB_TARGET_W = 420; // ~2x the 208px thumbnail slot for crispness
const THUMB_CACHE = new Map<string, string>();          // pdf url -> jpeg data URL
const THUMB_PENDING = new Map<string, Promise<string | null>>();

// ─── Concurrency gate — keep first-page decodes from swamping the main thread ──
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

function tiffThumbUrl(url: string): string {
  return `${url.split(/[?#]/)[0]}/preview?w=${THUMB_TARGET_W}`;
}

async function decodePdfThumb(url: string): Promise<string | null> {
  const [workerMod, pdfjs] = await Promise.all([
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    import('pdfjs-dist'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = (workerMod as { default: string }).default;
  const pdf = await pdfjs.getDocument({ url }).promise;
  const page = await pdf.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: THUMB_TARGET_W / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas.toDataURL('image/jpeg', 0.82);
}

function getPdfThumb(url: string): Promise<string | null> {
  const cached = THUMB_CACHE.get(url);
  if (cached) return Promise.resolve(cached);
  const pending = THUMB_PENDING.get(url);
  if (pending) return pending;
  const p = schedule(() => decodePdfThumb(url))
    .then((data) => {
      if (data) THUMB_CACHE.set(url, data);
      THUMB_PENDING.delete(url);
      return data;
    })
    .catch((err) => {
      console.error('[DocThumbnail] decode failed', url, err);
      THUMB_PENDING.delete(url);
      return null;
    });
  THUMB_PENDING.set(url, p);
  return p;
}

interface DocThumbnailProps {
  url: string;
  kind: 'pdf' | 'tiff';
  /** Shown while decoding or if the document can't be rendered. */
  fallback: React.ReactNode;
}

export function DocThumbnail(props: DocThumbnailProps) {
  const { url, kind, fallback } = props;
  const [src, setSrc] = useState<string | null>(() =>
    kind === 'tiff' ? tiffThumbUrl(url) : THUMB_CACHE.get(url) || null
  );

  useEffect(() => {
    if (kind === 'tiff') {
      setSrc(tiffThumbUrl(url));
      return;
    }
    let cancelled = false;
    const cached = THUMB_CACHE.get(url);
    if (cached) {
      setSrc(cached);
      return;
    }
    setSrc(null);
    getPdfThumb(url).then((data) => {
      if (!cancelled) setSrc(data);
    });
    return () => {
      cancelled = true;
    };
  }, [url, kind]);

  if (!src) return fallback as React.ReactElement;

  // Just the rendered first page — no PDF/TIFF text badge overlay.
  const imageStyle: React.CSSProperties = {
    width: '100%',
    height: '100%',
    backgroundImage: 'url(' + src + ')',
    backgroundSize: 'cover',
    backgroundPosition: 'center top',
    backgroundRepeat: 'no-repeat',
    backgroundColor: '#18181b',
  };

  return React.createElement('div', { style: imageStyle });
}
