import React, { useEffect, useRef, useState } from 'react';

// ==========================================
// ScrollableDocument
//   Renders a PDF (via pdf.js, client-decoded) or TIFF (via the server's cached
//   preview JPEGs) as a tall, vertically scrollable stack of pages with a slim
//   right-edge scroll rail and a page indicator.
//
//   ATTRACT mode (scrollSpeed > 0): auto-scrolls top→bottom; when it reaches
//   the end it calls onComplete() so the playlist can advance (a document that
//   fits on screen holds briefly then completes). The rail thumb doubles as the
//   read-progress indicator.
//
//   BROWSE mode (scrollSpeed = 0): no auto-scroll. The visitor scrolls by
//   touch/wheel or by dragging the rail; nothing auto-advances.
//
//   The heavy decoders are loaded on demand so displays that never show a
//   document don't pay for them.
// ==========================================

interface ScrollableDocumentProps {
  url: string;
  kind: 'pdf' | 'tiff';
  backgroundColor?: string;
  /** px / second; <= 0 disables auto-scroll (manual touch / rail scroll still works). */
  scrollSpeed?: number;
  /** 'attract' auto-advances via onComplete; 'browse' never advances. Default 'browse'. */
  mode?: 'attract' | 'browse';
  /** Show the right-edge scroll rail + page indicator. Default true. */
  showRail?: boolean;
  /** Called in attract mode once the document has been fully shown. */
  onComplete?: () => void;
  /** CSS background for the rail thumb (solid colour or gradient). */
  railColor?: string;
  /** CSS background for the rail track. */
  trackColor?: string;
  /** Page-indicator pill background / text colour. */
  badgeBg?: string;
  badgeColor?: string;
}

const BOTTOM_PAUSE_MS = 2500;       // hold at the end before completing / looping
const RESUME_AFTER_TOUCH_MS = 5000; // resume auto-scroll this long after a touch
const FIT_HOLD_MS = 8000;           // attract: how long each document is shown before advancing
const RAIL_INSET = 18;              // px gap of the rail from the top/bottom edge
const DOT = 14;                     // scroll pointer is a small round dot

// Hidden native scrollbar. Pages render full-width (full resolution) and the
// document scrolls vertically; pinch zoom widens the page (native pan).
const DOC_CSS = `
.lm-doc-scroll{ scrollbar-width:none; -ms-overflow-style:none; }
.lm-doc-scroll::-webkit-scrollbar{ display:none; width:0; height:0; }
.lm-doc-page{ width:100%; }
.lm-doc-page > canvas, .lm-doc-page > img{ width:100% !important; height:auto !important; display:block; }
`;

// ─── Decoded-page cache ────────────────────────────────────────────────────
// Revisiting a PDF/TIFF used to re-fetch + re-decode the whole document and
// flash "Loading…" every time (the preview remounts this component per item).
// We keep the rendered pages as detached DOM nodes — canvases for PDF (pdf.js
// has no server-side renderer), <img> elements for TIFF (pointed at the
// server's cached JPEG preview, see server/src/services/previewCache.ts) — keyed
// by kind:url, and clone fresh copies into the view on a cache hit — instant, no
// loading overlay. LRU-capped so memory stays bounded on integrated-GPU kiosks.
const DOC_CACHE = new Map<string, HTMLElement[]>();
const DOC_CACHE_LIMIT = 24; // hold a whole museum playlist so browsing never re-decodes

function docCacheGet(key: string): HTMLElement[] | undefined {
  const v = DOC_CACHE.get(key);
  if (v) {
    DOC_CACHE.delete(key);
    DOC_CACHE.set(key, v); // refresh recency (most-recent at the end)
  }
  return v;
}

function docCacheSet(key: string, pages: HTMLElement[]): void {
  DOC_CACHE.set(key, pages);
  while (DOC_CACHE.size > DOC_CACHE_LIMIT) {
    const oldest = DOC_CACHE.keys().next().value as string;
    DOC_CACHE.delete(oldest);
  }
}

function cloneDocElement(src: HTMLElement): HTMLElement {
  if (src instanceof HTMLCanvasElement) {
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
  return src.cloneNode(true) as HTMLElement;
}

// ─── Headless prefetch ──────────────────────────────────────────────────────
// Decode a whole document into DOC_CACHE ahead of time so opening it later
// renders instantly (no "Loading…"). A playlist warms the cache in the
// background; decodes run one-at-a-time to spare integrated-GPU kiosks.
const PREFETCH_WIDTH = 1400; // px; the display CSS-scales cached pages to fit

function newDocCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.style.width = '100%';
  canvas.style.height = 'auto';
  canvas.style.display = 'block';
  return canvas;
}

// Range-fetch rather than downloading the whole file before page 1 can be drawn
// — `/storage` answers 206, so pdf.js pulls only the bytes each page needs.
const PDF_DOC_OPTS = { disableAutoFetch: true, rangeChunkSize: 262144 };

// Let a freshly appended page paint (and touch stay responsive) before the next
// decode takes the main thread. rAF runs before paint, so hop one task past it.
function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => { setTimeout(resolve, 0); });
  });
}

async function decodePdfAll(url: string): Promise<HTMLCanvasElement[]> {
  const [workerMod, pdfjs] = await Promise.all([
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    import('pdfjs-dist'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = (workerMod as { default: string }).default;
  const pdf = await pdfjs.getDocument({ url, ...PDF_DOC_OPTS }).promise;
  const out: HTMLCanvasElement[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: PREFETCH_WIDTH / base.width });
    const canvas = newDocCanvas();
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d');
    if (ctx) await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    out.push(canvas);
  }
  return out;
}

// ─── TIFF pages: server-rendered previews, not client-side UTIF decode ─────
// The server decodes each TIFF once and caches a JPEG per (page, width) — see
// server/src/services/previewCache.ts. We just need the page count (a cheap
// header read, also cached) to know how many <img> tags to create.
interface TiffPreviewInfo { pages: number; width: number; height: number; }
const PREVIEW_INFO_CACHE = new Map<string, Promise<TiffPreviewInfo>>();

function tiffPreviewInfoUrl(url: string): string {
  return `${url.split(/[?#]/)[0]}/preview-info`;
}

function tiffPreviewImageUrl(url: string, width: number, page: number): string {
  const p = page > 0 ? `&page=${page}` : '';
  return `${url.split(/[?#]/)[0]}/preview?w=${Math.round(width)}${p}`;
}

function fetchTiffPreviewInfo(url: string): Promise<TiffPreviewInfo> {
  const cached = PREVIEW_INFO_CACHE.get(url);
  if (cached) return cached;
  const job = fetch(tiffPreviewInfoUrl(url))
    .then((r) => {
      if (!r.ok) throw new Error('preview-info ' + r.status);
      return r.json() as Promise<TiffPreviewInfo>;
    })
    .catch((err) => {
      PREVIEW_INFO_CACHE.delete(url);
      throw err;
    });
  PREVIEW_INFO_CACHE.set(url, job);
  return job;
}

function loadDocImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve) => {
    const img = document.createElement('img');
    img.style.width = '100%';
    img.style.height = 'auto';
    img.style.display = 'block';
    // Resolve even on error — one broken page shouldn't sink the whole document.
    img.onload = () => resolve(img);
    img.onerror = () => resolve(img);
    img.src = src;
  });
}

async function decodeTiffAll(url: string): Promise<HTMLElement[]> {
  const info = await fetchTiffPreviewInfo(url);
  const pages = Math.max(1, info.pages);
  return Promise.all(
    Array.from({ length: pages }, (_, i) => loadDocImage(tiffPreviewImageUrl(url, PREFETCH_WIDTH, i)))
  );
}

// One decode at a time across all prefetch calls.
let prefetchChain: Promise<unknown> = Promise.resolve();

export function prefetchDocument(url: string, kind: 'pdf' | 'tiff'): Promise<void> {
  const cacheKey = kind + ':' + url;
  if (DOC_CACHE.has(cacheKey)) return Promise.resolve();
  const run = async () => {
    if (DOC_CACHE.has(cacheKey)) return;
    try {
      const canvases = kind === 'pdf' ? await decodePdfAll(url) : await decodeTiffAll(url);
      if (canvases.length) docCacheSet(cacheKey, canvases);
    } catch (err) {
      console.warn('[ScrollableDocument] prefetch failed', kind, url, err);
    }
  };
  prefetchChain = prefetchChain.then(run, run);
  return prefetchChain as Promise<void>;
}

export function ScrollableDocument(props: ScrollableDocumentProps) {
  const url = props.url;
  const kind = props.kind;
  const bg = props.backgroundColor || '#000';
  const scrollSpeed = props.scrollSpeed === undefined ? 40 : props.scrollSpeed;
  const mode = props.mode || 'browse';
  const showRail = props.showRail !== false;
  const railColor = props.railColor || 'rgba(150,150,155,0.95)';
  const trackColor = props.trackColor || 'rgba(128,128,128,0.22)';
  const badgeBg = props.badgeBg || 'rgba(10,10,11,0.72)';
  const badgeColor = props.badgeColor || '#fafafa';

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const railTrackRef = useRef<HTMLDivElement>(null);
  const railThumbRef = useRef<HTMLDivElement>(null);
  const pageLabelRef = useRef<HTMLSpanElement>(null);
  const pausedRef = useRef(false);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep mode / callback fresh inside long-lived rAF + listeners without
  // resubscribing them on every render.
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const onCompleteRef = useRef(props.onComplete);
  onCompleteRef.current = props.onComplete;
  const completedRef = useRef(false);

  const [pageCount, setPageCount] = useState(() => {
    const c = DOC_CACHE.get(kind + ':' + url);
    return c ? c.length : 0;
  });
  const zoomRef = useRef(1);
  const [zoomed, setZoomed] = useState(false);

  // Seed from the cache so a revisit paints 'ready' on the very first frame —
  // otherwise the overlay flashes for one frame before the effect clears it.
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(() =>
    DOC_CACHE.has(kind + ':' + url) ? 'ready' : 'loading'
  );
  // Pages are appended one at a time, so page 1 is on screen long before the
  // last one decodes — drop the "Loading document…" overlay as soon as there is
  // something to read. `status` deliberately still flips only when the whole
  // document is in: the attract auto-scroll and its onComplete need the final
  // scrollHeight, not one that keeps growing under them.
  const [firstReady, setFirstReady] = useState(() => DOC_CACHE.has(kind + ':' + url));

  // ─── Pause helper (touch / rail drag) ────────────────────────────────────
  const pauseAutoScroll = () => {
    pausedRef.current = true;
    if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    resumeTimerRef.current = setTimeout(() => {
      pausedRef.current = false;
    }, RESUME_AFTER_TOUCH_MS);
  };

  // ─── Rail + page indicator: write straight to the DOM (no re-render) ──────
  const updateRail = () => {
    const el = scrollRef.current;
    const track = railTrackRef.current;
    const thumb = railThumbRef.current;
    if (!el) return;

    const max = el.scrollHeight - el.clientHeight;

    if (track && thumb) {
      const trackH = track.clientHeight;
      if (max <= 1 || el.scrollHeight <= 0) {
        // Whole document is visible — hide the rail (track + thumb) entirely.
        track.style.opacity = '0';
        thumb.style.opacity = '0';
      } else {
        track.style.opacity = '1';
        thumb.style.opacity = '1';
        const ratioScrolled = el.scrollTop / max;
        const thumbTop = ratioScrolled * (trackH - DOT);
        thumb.style.transform = 'translateY(' + thumbTop + 'px)';
      }
    }

    // Current page from the canvas offsets (handles variable page heights).
    const label = pageLabelRef.current;
    const content = contentRef.current;
    if (label && content && content.children.length > 0) {
      const mid = el.scrollTop + el.clientHeight / 2;
      let current = 1;
      for (let i = 0; i < content.children.length; i++) {
        const child = content.children[i] as HTMLElement;
        if (child.offsetTop <= mid) current = i + 1;
        else break;
      }
      label.textContent = 'Page ' + current + ' / ' + content.children.length;
    }
  };

  // ─── Load + render the document into the (manually managed) content div ──
  useEffect(() => {
    let cancelled = false;
    if (!contentRef.current) return;
    const content: HTMLDivElement = contentRef.current;
    const cacheKey = kind + ':' + url;
    completedRef.current = false;

    // Start each document at the top HERE, on the document swap — not when the
    // last page finishes decoding. Pages are readable from page 1 now, so a
    // reset at the end would yank a reader who had already scrolled.
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      scrollRef.current.scrollLeft = 0;
    }

    // Cache hit → render instantly from decoded pages, skip fetch/decode + overlay.
    const cached = docCacheGet(cacheKey);
    if (cached && cached.length) {
      content.innerHTML = '';
      for (const src of cached) content.appendChild(cloneDocElement(src));
      setPageCount(cached.length);
      setFirstReady(true);
      setStatus('ready');
      return () => { cancelled = true; };
    }

    content.innerHTML = '';
    setPageCount(0);
    setFirstReady(false);
    setStatus('loading');
    // Pages rendered this pass — cached on success so the next visit is instant.
    const produced: HTMLElement[] = [];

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
      const pdf = await pdfjs.getDocument({ url, ...PDF_DOC_OPTS }).promise;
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
        page.cleanup();
        if (produced.length === 1) setFirstReady(true);
        if (i < pdf.numPages) await afterPaint();
      }
    }

    async function renderTiff(): Promise<void> {
      const info = await fetchTiffPreviewInfo(url);
      if (cancelled) return;

      const pages = Math.max(1, info.pages);
      const containerWidth = scrollRef.current?.clientWidth || 1000;
      // Render a touch above CSS width for crispness, but cap to keep the
      // cached preview (and its download) sane on integrated-GPU kiosks.
      const targetWidth = Math.min(Math.round(containerWidth * 1.5), 2400);

      for (let i = 0; i < pages; i++) {
        if (cancelled) return;
        const img = await loadDocImage(tiffPreviewImageUrl(url, targetWidth, i));
        if (cancelled) return;
        content.appendChild(img);
        produced.push(img);
        if (produced.length === 1) setFirstReady(true);
      }
    }

    (kind === 'pdf' ? renderPdf() : renderTiff())
      .then(() => {
        if (cancelled) return;
        setPageCount(produced.length);
        setStatus('ready');
        if (produced.length) docCacheSet(cacheKey, produced);
      })
      .catch((err) => {
        console.error('[ScrollableDocument] failed to render', kind, url, err);
        if (!cancelled) setStatus('error');
      });

    return () => { cancelled = true; };
  }, [url, kind]);

  // ─── Re-size the rail as pages arrive and once the document is complete ──
  useEffect(() => {
    // Let layout settle, then size the rail / page label.
    const id = requestAnimationFrame(updateRail);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, firstReady, url, kind]);

  // ─── Attract: hold, then advance — but only for documents that FIT on screen ─
  // A scrollable document that is auto-scrolling (scrollSpeed > 0) advances when
  // the auto-scroll loop reaches the bottom, so it plays through to the end
  // instead of being cut off by this timer.
  useEffect(() => {
    if (status !== 'ready' || mode !== 'attract' || !props.onComplete) return;
    const t = setTimeout(() => {
      if (completedRef.current) return;
      const el = scrollRef.current;
      const scrollable = el ? el.scrollHeight - el.clientHeight > 1 : false;
      if (scrollable && scrollSpeed > 0) return;
      completedRef.current = true;
      onCompleteRef.current?.();
    }, FIT_HOLD_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, mode, url, kind]);

  // ─── Auto-scroll loop (attract) ──────────────────────────────────────────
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
      if (max <= 1) return; // content fits — handled by the fit-hold effect
      if (t < bottomHoldUntil) return;

      let next = el.scrollTop + scrollSpeed * dt;
      if (next >= max) {
        if (bottomHoldUntil === 0) {
          // just reached the bottom — pin and hold briefly
          next = max;
          bottomHoldUntil = t + BOTTOM_PAUSE_MS;
        } else if (modeRef.current === 'attract' && onCompleteRef.current) {
          // attract: hold elapsed — advance to the next playlist item
          if (!completedRef.current) {
            completedRef.current = true;
            onCompleteRef.current();
          }
          return;
        } else {
          // browse-style loop back to the top
          next = 0;
          bottomHoldUntil = 0;
        }
      }
      el.scrollTop = next;
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [status, scrollSpeed]);

  // ─── Keep the rail in sync with scroll + resize ──────────────────────────
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => updateRail();
    el.addEventListener('scroll', onScroll, { passive: true });
    const onResize = () => updateRail();
    window.addEventListener('resize', onResize);
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Pause auto-scroll while the visitor interacts ───────────────────────
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const pause = () => pauseAutoScroll();
    const events: Array<keyof HTMLElementEventMap> = ['pointerdown', 'touchstart', 'wheel'];
    events.forEach((e) => el.addEventListener(e, pause, { passive: true }));
    return () => {
      events.forEach((e) => el.removeEventListener(e, pause));
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Pinch-to-zoom (1x–3x) + native pan; double-tap resets ───────────────
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    let startDist = 0;
    let startZoom = 1;
    let lastTap = 0;

    const dist = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

    const applyZoom = (z: number, mx: number, my: number) => {
      const content = contentRef.current;
      if (!content) return;
      const clamped = Math.min(3, Math.max(1, z));
      zoomRef.current = clamped;
      setZoomed(clamped > 1.01);
      // Keep the pinch midpoint anchored while the page widens.
      const fx = (el.scrollLeft + mx) / Math.max(1, el.scrollWidth);
      const fy = (el.scrollTop + my) / Math.max(1, el.scrollHeight);
      content.style.width = (clamped * 100) + '%';
      const sw = el.scrollWidth; // read forces reflow
      const sh = el.scrollHeight;
      el.scrollLeft = fx * sw - mx;
      el.scrollTop = fy * sh - my;
      updateRail();
    };

    const resetZoom = () => {
      const content = contentRef.current;
      if (!content) return;
      zoomRef.current = 1;
      setZoomed(false);
      content.style.width = '100%';
      updateRail();
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        startDist = dist(e.touches[0], e.touches[1]);
        startZoom = zoomRef.current;
      } else if (e.touches.length === 1) {
        if (e.timeStamp - lastTap < 300) { resetZoom(); lastTap = 0; }
        else lastTap = e.timeStamp;
      }
    };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && startDist > 0) {
        e.preventDefault();
        const d = dist(e.touches[0], e.touches[1]);
        const rect = el.getBoundingClientRect();
        const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
        const my = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
        applyZoom(startZoom * (d / startDist), mx, my);
      }
    };
    const onEnd = (e: TouchEvent) => { if (e.touches.length < 2) startDist = 0; };

    el.addEventListener('touchstart', onStart, { passive: false });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Draggable rail thumb ────────────────────────────────────────────────
  const railDrag = useRef({ active: false });

  const scrollToPointer = (clientY: number) => {
    const el = scrollRef.current;
    const track = railTrackRef.current;
    if (!el || !track) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    const max = el.scrollHeight - el.clientHeight;
    el.scrollTop = ratio * max;
    updateRail();
  };

  const onRailPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    railDrag.current.active = true;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pauseAutoScroll();
    scrollToPointer(e.clientY);
  };
  const onRailPointerMove = (e: React.PointerEvent) => {
    if (!railDrag.current.active) return;
    scrollToPointer(e.clientY);
  };
  const onRailPointerUp = () => {
    railDrag.current.active = false;
  };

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
    overflowX: zoomed ? 'auto' : 'hidden',
    WebkitOverflowScrolling: 'touch',
    touchAction: 'pan-x pan-y',
    scrollbarWidth: 'none',
    display: 'flex',
    flexDirection: 'column',
    alignItems: zoomed ? 'flex-start' : 'center',
    justifyContent: zoomed ? 'flex-start' : 'safe center',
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

  const railTrackStyle: React.CSSProperties = {
    position: 'absolute',
    top: RAIL_INSET,
    bottom: RAIL_INSET,
    right: '12px',
    width: '3px',
    borderRadius: '999px',
    background: trackColor,
    cursor: 'pointer',
    touchAction: 'none',
    opacity: 0,
    transition: 'opacity 200ms ease',
    zIndex: 3,
  };
  const railThumbStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: '-5.5px',
    width: DOT + 'px',
    height: DOT + 'px',
    borderRadius: '999px',
    background: railColor,
    border: '2px solid rgba(255,255,255,0.92)',
    transition: 'opacity 200ms ease',
    willChange: 'transform',
  };
  const pageLabelStyle: React.CSSProperties = {
    position: 'absolute',
    bottom: '16px',
    right: '20px',
    padding: '5px 11px',
    borderRadius: '999px',
    background: badgeBg,
    color: badgeColor,
    fontSize: '12px',
    fontWeight: 600,
    letterSpacing: '0.3px',
    fontVariantNumeric: 'tabular-nums',
    fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
    backdropFilter: 'blur(4px)',
    pointerEvents: 'none',
    zIndex: 3,
  };

  const railVisible = showRail && status === 'ready';

  return React.createElement(
    'div',
    { style: wrapStyle },
    React.createElement('style', null, DOC_CSS),
    React.createElement(
      'div',
      { ref: scrollRef, style: scrollStyle, className: 'lm-doc-scroll' },
      React.createElement('div', { ref: contentRef, className: 'lm-doc-page' })
    ),
    railVisible &&
      React.createElement(
        'div',
        {
          ref: railTrackRef,
          style: railTrackStyle,
          onPointerDown: onRailPointerDown,
          onPointerMove: onRailPointerMove,
          onPointerUp: onRailPointerUp,
          onPointerCancel: onRailPointerUp,
        },
        React.createElement('div', { ref: railThumbRef, style: railThumbStyle })
      ),
    railVisible && pageCount > 1 &&
      React.createElement('span', { ref: pageLabelRef, style: pageLabelStyle }, ''),
    status === 'loading' && !firstReady &&
      React.createElement('div', { style: overlayStyle }, 'Loading document…'),
    status === 'error' && React.createElement('div', { style: overlayStyle }, 'Unable to display this document.')
  );
}
