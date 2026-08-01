import { forwardRef, useEffect, useState } from 'react';

// ==========================================
// PdfImage — renders ONE page of a PDF as an <img>, decoded on demand with
// pdfjs (already bundled for the media browser). Analogous to TiffImage.
// Reports the page count via `onPages` so callers can page through a document.
// Rendered pages are cached per (url, page, width) so flipping back and forth
// is instant and kiosk GPUs only decode each page once.
// ==========================================

export function isPdfUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return /\.pdf($|\?|#)/i.test(url);
}

const PAGE_CACHE = new Map<string, string>(); // `${url}#${page}#${w}` -> jpeg blob URL
const PAGE_COUNT = new Map<string, number>(); // url -> numPages

// ── Shared pdf.js loader ─────────────────────────────────────────────────────
// One import + one worker registration for the whole session.
let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;

function getPdfjs(): Promise<typeof import('pdfjs-dist')> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [workerMod, pdfjs] = await Promise.all([
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        import('pdfjs-dist'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = (workerMod as { default: string }).default;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

// Range-fetch instead of downloading the whole file before page 1 can be drawn.
// `/storage` advertises Accept-Ranges and answers 206 (see server/src/routes/
// storage.ts), so pdf.js pulls only the bytes each page needs — the difference
// between waiting on 60MB and waiting on a few hundred KB for a museum scan.
// 256KB chunks keep the request count sane; if a backend ever refuses ranges
// pdf.js silently falls back to a full fetch.
const RANGE_CHUNK = 262144;

function openPdf(pdfjs: typeof import('pdfjs-dist'), url: string) {
  return pdfjs.getDocument({ url, disableAutoFetch: true, rangeChunkSize: RANGE_CHUNK }).promise;
}

// toBlob instead of toDataURL: base64-encoding a 1600px page costs ~100ms of
// blocked main thread and ~33% more memory, per page.
function canvasToUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => { resolve(blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/jpeg', 0.82)); },
      'image/jpeg',
      0.82
    );
  });
}

// Let the page just decoded actually paint — and touch stay responsive — before
// the next one hogs the main thread. rAF runs *before* paint, so hop one task
// past it.
function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => { setTimeout(resolve, 0); });
  });
}

// ── Whole-document decode, streamed page by page ─────────────────────────────
// A multi-page PDF must be decoded from a single getDocument() — mounting one
// <PdfImage> per page would re-download and re-parse the whole file per page
// (catastrophic for the 50-100MB scans museums use).
//
// Pages are published as each one finishes rather than in one batch at the end,
// so a reader shows page 1 in about the time it used to take to show nothing.
// Results are cached by (url, width), so the reader and any re-open are instant.

export interface PdfPagesState {
  /** Blob URLs for the pages decoded SO FAR, in page order. */
  pages: string[];
  /** Total page count, known once the PDF header is parsed; 0 before that. */
  total: number;
  /** height / width of page 1 — lets a caller reserve the right space for pages
   *  that haven't been decoded yet. 0 until page 1 is measured. */
  aspect: number;
  /** No more pages are coming (whether or not every page succeeded). */
  done: boolean;
  failed: boolean;
}

interface PdfJob extends PdfPagesState {
  subs: Set<(state: PdfPagesState) => void>;
  promise: Promise<string[]>;
}

const JOBS = new Map<string, PdfJob>();

function snapshot(job: PdfJob): PdfPagesState {
  // Copy `pages` — subscribers are React state setters and need a new identity.
  return { pages: job.pages.slice(), total: job.total, aspect: job.aspect, done: job.done, failed: job.failed };
}

function notify(job: PdfJob): void {
  if (job.subs.size === 0) return;
  const state = snapshot(job);
  job.subs.forEach((cb) => { cb(state); });
}

function startPdfJob(url: string, targetWidth: number): PdfJob {
  const key = `${url}#${targetWidth}`;
  const existing = JOBS.get(key);
  if (existing) return existing;

  const job: PdfJob = {
    pages: [],
    total: 0,
    aspect: 0,
    done: false,
    failed: false,
    subs: new Set(),
    promise: null as unknown as Promise<string[]>,
  };
  JOBS.set(key, job);

  job.promise = (async () => {
    const pdfjs = await getPdfjs();
    const pdf = await openPdf(pdfjs, url);
    PAGE_COUNT.set(url, pdf.numPages);
    job.total = pdf.numPages;
    notify(job);

    for (let i = 1; i <= pdf.numPages; i++) {
      const pg = await pdf.getPage(i);
      const base = pg.getViewport({ scale: 1 });
      if (!job.aspect) job.aspect = base.height / base.width;
      const viewport = pg.getViewport({ scale: targetWidth / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      await pg.render({ canvasContext: ctx, viewport, canvas }).promise;
      job.pages.push(await canvasToUrl(canvas));
      // Drop the backing store now instead of at the next GC — 50 full-size
      // canvases is hundreds of MB on an integrated-GPU kiosk.
      canvas.width = 0;
      canvas.height = 0;
      pg.cleanup();
      notify(job);
      if (i < pdf.numPages) await afterPaint();
    }

    job.done = true;
    notify(job);
    return job.pages.slice();
  })();

  job.promise.catch(() => {
    job.failed = true;
    job.done = true;
    notify(job);
    // Let a failed decode be retried on the next open instead of caching the
    // error. Pages that did decode stay valid in whatever state was published.
    JOBS.delete(key);
  });

  return job;
}

/** Decode every page; resolves once the last one is done. Prefer
 *  `subscribePdfPages` when the caller can show pages as they arrive. */
export function loadPdfPages(url: string, targetWidth = 1600): Promise<string[]> {
  return startPdfJob(url, targetWidth).promise;
}

/** Watch a document decode. `cb` fires immediately with whatever is already
 *  cached, then once per page, then a final time when done/failed. Returns an
 *  unsubscribe; the decode itself is shared and keeps running for other
 *  subscribers (and for the cache). */
export function subscribePdfPages(
  url: string,
  targetWidth: number,
  cb: (state: PdfPagesState) => void
): () => void {
  const job = startPdfJob(url, targetWidth);
  job.subs.add(cb);
  cb(snapshot(job));
  return () => { job.subs.delete(cb); };
}

interface PdfImageProps {
  url: string;
  /** 0-based page index (default 0) */
  page?: number;
  /** longest-edge render width in px (default 900) */
  targetWidth?: number;
  alt?: string;
  style?: React.CSSProperties;
  /** shown while decoding */
  loading?: React.ReactNode;
  /** shown if the PDF can't be rendered */
  fallback?: React.ReactNode;
  /** called once the page count is known */
  onPages?: (n: number) => void;
  /** called when the rendered page image has painted (mirrors <img onLoad>) */
  onLoad?: () => void;
}

export const PdfImage = forwardRef<HTMLImageElement, PdfImageProps>(function PdfImage(
  { url, page = 0, targetWidth = 900, alt, style, loading, fallback, onPages, onLoad },
  ref
) {
  const key = `${url}#${page}#${targetWidth}`;
  const [dataUrl, setDataUrl] = useState<string | null>(() => PAGE_CACHE.get(key) || null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const cached = PAGE_CACHE.get(key);
    if (cached) {
      setDataUrl(cached);
      setFailed(false);
      const n = PAGE_COUNT.get(url);
      if (n && onPages) onPages(n);
      return;
    }

    setDataUrl(null);
    setFailed(false);

    (async () => {
      try {
        const pdfjs = await getPdfjs();
        const pdf = await openPdf(pdfjs, url);
        if (cancelled) return;
        PAGE_COUNT.set(url, pdf.numPages);
        if (onPages) onPages(pdf.numPages);

        const pageNum = Math.min(Math.max(1, page + 1), pdf.numPages);
        const pg = await pdf.getPage(pageNum);
        const base = pg.getViewport({ scale: 1 });
        const viewport = pg.getViewport({ scale: targetWidth / base.width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        await pg.render({ canvasContext: ctx, viewport, canvas }).promise;
        if (cancelled) return;

        const out = await canvasToUrl(canvas);
        canvas.width = 0;
        canvas.height = 0;
        pg.cleanup();
        PAGE_CACHE.set(key, out);
        if (!cancelled) setDataUrl(out);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => { cancelled = true; };
  }, [key, url, page, targetWidth, onPages]);

  if (failed) return <>{fallback ?? null}</>;
  if (!dataUrl) return <>{loading ?? null}</>;
  return <img ref={ref} src={dataUrl} alt={alt} style={style} onLoad={onLoad} draggable={false} />;
});
