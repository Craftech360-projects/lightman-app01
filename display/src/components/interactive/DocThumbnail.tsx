import React, { useEffect, useState } from 'react';

// ==========================================
// DocThumbnail
//   Renders the FIRST page of a PDF/TIFF as a real thumbnail image instead of a
//   generic badge card. Decoding is lazy, concurrency-capped (kiosk GPUs are
//   weak), and cached as a small JPEG data URL so it's decoded once per document.
//   While decoding (or on failure) it shows the provided `fallback` (badge card).
// ==========================================

const THUMB_TARGET_W = 420; // ~2x the 208px thumbnail slot for crispness
const THUMB_CACHE = new Map<string, string>();          // url -> jpeg data URL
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

async function decodeTiffThumb(url: string): Promise<string | null> {
  const UTIF = (await import('utif')).default;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('fetch ' + resp.status);
  const buf = await resp.arrayBuffer();
  const ifds = UTIF.decode(buf);
  if (!ifds.length) return null;
  const ifd = ifds[0];
  UTIF.decodeImage(buf, ifd, ifds);
  const rgba = UTIF.toRGBA8(ifd);
  const w = ifd.width;
  const h = ifd.height;
  if (!w || !h) return null;

  const full = document.createElement('canvas');
  full.width = w;
  full.height = h;
  const fctx = full.getContext('2d');
  if (!fctx) return null;
  const imageData = fctx.createImageData(w, h);
  imageData.data.set(rgba);
  fctx.putImageData(imageData, 0, 0);

  const scale = Math.min(1, THUMB_TARGET_W / w);
  const tw = Math.max(1, Math.round(w * scale));
  const th = Math.max(1, Math.round(h * scale));
  const small = document.createElement('canvas');
  small.width = tw;
  small.height = th;
  const sctx = small.getContext('2d');
  if (!sctx) return null;
  sctx.drawImage(full, 0, 0, tw, th);
  return small.toDataURL('image/jpeg', 0.82);
}

function getThumb(url: string, kind: 'pdf' | 'tiff'): Promise<string | null> {
  const cached = THUMB_CACHE.get(url);
  if (cached) return Promise.resolve(cached);
  const pending = THUMB_PENDING.get(url);
  if (pending) return pending;
  const p = schedule(() => (kind === 'pdf' ? decodePdfThumb(url) : decodeTiffThumb(url)))
    .then((data) => {
      if (data) THUMB_CACHE.set(url, data);
      THUMB_PENDING.delete(url);
      return data;
    })
    .catch((err) => {
      console.error('[DocThumbnail] decode failed', kind, url, err);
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
  const [src, setSrc] = useState<string | null>(() => THUMB_CACHE.get(url) || null);

  useEffect(() => {
    let cancelled = false;
    const cached = THUMB_CACHE.get(url);
    if (cached) {
      setSrc(cached);
      return;
    }
    setSrc(null);
    getThumb(url, kind).then((data) => {
      if (!cancelled) setSrc(data);
    });
    return () => {
      cancelled = true;
    };
  }, [url, kind]);

  if (!src) return fallback as React.ReactElement;

  const imageStyle: React.CSSProperties = {
    width: '100%',
    height: '100%',
    backgroundImage: 'url(' + src + ')',
    backgroundSize: 'cover',
    backgroundPosition: 'center top',
    backgroundRepeat: 'no-repeat',
    backgroundColor: '#18181b',
  };
  const badgeStyle: React.CSSProperties = {
    position: 'absolute',
    top: '6px',
    left: '6px',
    padding: '2px 7px',
    borderRadius: '5px',
    fontSize: '10px',
    fontWeight: 700,
    letterSpacing: '0.5px',
    color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.6)',
    fontFamily: "'Inter', system-ui, sans-serif",
    pointerEvents: 'none',
  };

  return React.createElement(
    'div',
    { style: { width: '100%', height: '100%', position: 'relative' } },
    React.createElement('div', { style: imageStyle }),
    React.createElement('div', { style: badgeStyle }, kind.toUpperCase())
  );
}
