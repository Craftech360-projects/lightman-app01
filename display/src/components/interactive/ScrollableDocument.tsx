import React, { useEffect, useRef, useState } from 'react';

// ==========================================
// ScrollableDocument
//   Renders a PDF (via pdf.js) or TIFF (via UTIF) as a tall, vertically
//   scrollable stack of canvases. It auto-scrolls top→bottom and loops, and
//   pauses while the visitor scrolls manually by touch (resuming after idle).
//   The heavy decoders are loaded on demand so displays that never show a
//   document don't pay for them.
// ==========================================

interface ScrollableDocumentProps {
  url: string;
  kind: 'pdf' | 'tiff';
  backgroundColor?: string;
  /** px / second; <= 0 disables auto-scroll (manual touch scroll still works). */
  scrollSpeed?: number;
}

const BOTTOM_PAUSE_MS = 2500;     // hold at the end before looping to the top
const RESUME_AFTER_TOUCH_MS = 5000; // resume auto-scroll this long after a touch

// ─── Decoded-page cache ────────────────────────────────────────────────────
// Revisiting a PDF/TIFF used to re-fetch + re-decode the whole document and
// flash "Loading…" every time (the preview remounts this component per item).
// We keep the decoded pages as detached source canvases, keyed by kind:url, and
// clone fresh copies into the view on a cache hit — instant, no loading overlay.
// LRU-capped so memory stays bounded on integrated-GPU kiosks.
const DOC_CACHE = new Map<string, HTMLCanvasElement[]>();
const DOC_CACHE_LIMIT = 8;

function docCacheGet(key: string): HTMLCanvasElement[] | undefined {
  const v = DOC_CACHE.get(key);
  if (v) {
    DOC_CACHE.delete(key);
    DOC_CACHE.set(key, v); // refresh recency (most-recent at the end)
  }
  return v;
}

function docCacheSet(key: string, canvases: HTMLCanvasElement[]): void {
  DOC_CACHE.set(key, canvases);
  while (DOC_CACHE.size > DOC_CACHE_LIMIT) {
    const oldest = DOC_CACHE.keys().next().value as string;
    DOC_CACHE.delete(oldest);
  }
}

function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.style.width = '100%';
  c.style.height = 'auto';
  c.style.display = 'block';
  const ctx = c.getContext('2d');
  if (ctx) ctx.drawImage(src, 0, 0);
  return c;
}

export function ScrollableDocument(props: ScrollableDocumentProps) {
  const url = props.url;
  const kind = props.kind;
  const bg = props.backgroundColor || '#000';
  const scrollSpeed = props.scrollSpeed === undefined ? 40 : props.scrollSpeed;

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Seed from the cache so a revisit paints 'ready' on the very first frame —
  // otherwise the overlay flashes for one frame before the effect clears it.
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(() =>
    DOC_CACHE.has(kind + ':' + url) ? 'ready' : 'loading'
  );

  // ─── Load + render the document into the (manually managed) content div ──
  useEffect(() => {
    let cancelled = false;
    if (!contentRef.current) return;
    const content: HTMLDivElement = contentRef.current;
    const cacheKey = kind + ':' + url;

    // Cache hit → render instantly from decoded pages, skip fetch/decode + overlay.
    const cached = docCacheGet(cacheKey);
    if (cached && cached.length) {
      content.innerHTML = '';
      for (const src of cached) content.appendChild(cloneCanvas(src));
      setStatus('ready');
      return () => { cancelled = true; };
    }

    content.innerHTML = '';
    setStatus('loading');
    // Pages decoded this pass — cached on success so the next visit is instant.
    const produced: HTMLCanvasElement[] = [];

    function makeCanvas(): HTMLCanvasElement {
      const canvas = document.createElement('canvas');
      canvas.style.width = '100%';
      canvas.style.height = 'auto';
      canvas.style.display = 'block';
      return canvas;
    }

    async function renderPdf(): Promise<void> {
      const [workerMod, pdfjs] = await Promise.all([
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        import('pdfjs-dist'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = (workerMod as { default: string }).default;
      const pdf = await pdfjs.getDocument({ url }).promise;
      if (cancelled) return;

      const containerWidth = scrollRef.current?.clientWidth || 1000;
      // Render a touch above CSS width for crispness, but cap to keep canvas
      // memory sane on integrated-GPU kiosks.
      const targetWidth = Math.min(containerWidth * 1.5, 2200);

      for (let i = 1; i <= pdf.numPages; i++) {
        if (cancelled) return;
        const page = await pdf.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: targetWidth / base.width });
        const canvas = makeCanvas();
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        }
        if (cancelled) return;
        content.appendChild(canvas);
        produced.push(canvas);
      }
    }

    async function renderTiff(): Promise<void> {
      const UTIF = (await import('utif')).default;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`fetch ${resp.status}`);
      const buf = await resp.arrayBuffer();
      if (cancelled) return;

      const ifds = UTIF.decode(buf);
      for (const ifd of ifds) {
        if (cancelled) return;
        UTIF.decodeImage(buf, ifd, ifds);
        const rgba = UTIF.toRGBA8(ifd);
        const w = ifd.width;
        const h = ifd.height;
        if (!w || !h) continue;
        const canvas = makeCanvas();
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const imageData = ctx.createImageData(w, h);
          imageData.data.set(rgba);
          ctx.putImageData(imageData, 0, 0);
        }
        content.appendChild(canvas);
        produced.push(canvas);
      }
    }

    (kind === 'pdf' ? renderPdf() : renderTiff())
      .then(() => {
        if (cancelled) return;
        setStatus('ready');
        if (produced.length) docCacheSet(cacheKey, produced);
      })
      .catch((err) => {
        console.error('[ScrollableDocument] failed to render', kind, url, err);
        if (!cancelled) setStatus('error');
      });

    return () => { cancelled = true; };
  }, [url, kind]);

  // ─── Auto-scroll loop ────────────────────────────────────────────────────
  useEffect(() => {
    if (status !== 'ready' || !(scrollSpeed > 0)) return;
    const el = scrollRef.current;
    if (!el) return;

    let raf = 0;
    let last: number | null = null;
    let bottomHoldUntil = 0;

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (last === null) { last = t; return; }
      const dt = (t - last) / 1000;
      last = t;
      if (pausedRef.current) return;

      const max = el.scrollHeight - el.clientHeight;
      if (max <= 1) return; // content fits — nothing to scroll
      if (t < bottomHoldUntil) return;

      let next = el.scrollTop + scrollSpeed * dt;
      if (next >= max) {
        if (bottomHoldUntil === 0) {
          // just reached the bottom — pin and hold briefly
          next = max;
          bottomHoldUntil = t + BOTTOM_PAUSE_MS;
        } else {
          // hold elapsed — loop back to the top
          next = 0;
          bottomHoldUntil = 0;
        }
      }
      el.scrollTop = next;
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [status, scrollSpeed]);

  // ─── Pause auto-scroll while the visitor interacts ───────────────────────
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const pause = () => {
      pausedRef.current = true;
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = setTimeout(() => { pausedRef.current = false; }, RESUME_AFTER_TOUCH_MS);
    };
    const events: Array<keyof HTMLElementEventMap> = ['pointerdown', 'touchstart', 'wheel'];
    events.forEach((e) => el.addEventListener(e, pause, { passive: true }));
    return () => {
      events.forEach((e) => el.removeEventListener(e, pause));
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    };
  }, []);

  // ─── Render shell ────────────────────────────────────────────────────────
  const wrapStyle: React.CSSProperties = {
    position: 'relative',
    width: '100%',
    height: '100%',
    backgroundColor: bg,
    overflow: 'hidden',
  };
  const scrollStyle: React.CSSProperties = {
    width: '100%',
    height: '100%',
    overflowY: 'auto',
    overflowX: 'hidden',
    WebkitOverflowScrolling: 'touch',
    touchAction: 'pan-y',
  };
  const contentStyle: React.CSSProperties = {
    margin: '0 auto',
    width: '100%',
    maxWidth: '1100px',
  };
  const overlayStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#cfcfcf',
    fontSize: '18px',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    pointerEvents: 'none',
  };

  return React.createElement(
    'div',
    { style: wrapStyle },
    React.createElement(
      'div',
      { ref: scrollRef, style: scrollStyle },
      React.createElement('div', { ref: contentRef, style: contentStyle })
    ),
    status === 'loading' && React.createElement('div', { style: overlayStyle }, 'Loading document…'),
    status === 'error' && React.createElement('div', { style: overlayStyle }, 'Unable to display this document.')
  );
}
