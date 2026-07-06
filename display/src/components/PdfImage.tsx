import { useEffect, useState } from 'react';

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

const PAGE_CACHE = new Map<string, string>(); // `${url}#${page}#${w}` -> jpeg data URL
const PAGE_COUNT = new Map<string, number>(); // url -> numPages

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
}

export function PdfImage({ url, page = 0, targetWidth = 900, alt, style, loading, fallback, onPages }: PdfImageProps) {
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
        const [workerMod, pdfjs] = await Promise.all([
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
          import('pdfjs-dist'),
        ]);
        pdfjs.GlobalWorkerOptions.workerSrc = (workerMod as { default: string }).default;
        const pdf = await pdfjs.getDocument({ url }).promise;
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

        const out = canvas.toDataURL('image/jpeg', 0.85);
        PAGE_CACHE.set(key, out);
        setDataUrl(out);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => { cancelled = true; };
  }, [key, url, page, targetWidth, onPages]);

  if (failed) return <>{fallback ?? null}</>;
  if (!dataUrl) return <>{loading ?? null}</>;
  return <img src={dataUrl} alt={alt} style={style} draggable={false} />;
}
