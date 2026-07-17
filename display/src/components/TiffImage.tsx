import { forwardRef, useEffect, useState } from 'react';

// Browsers can't render TIFF in an <img>. We used to decode it client-side with
// UTIF, but that meant every kiosk re-decoded the same multi-hundred-MB scan
// from scratch (a 9920x7008 TIFF is ~278MB once rasterized) — slow, and a memory
// spike waiting to happen on integrated-GPU hardware.
//
// Instead the server decodes each TIFF once (see server/src/services/previewCache.ts)
// and caches a small JPEG preview forever (the file at a given URL never changes).
// This component just points a plain <img> at that cached preview.

export function isTiffUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return /\.tiff?($|\?|#)/i.test(url);
}

function previewUrl(url: string, maxSize: number, page?: number): string {
  const base = url.split(/[?#]/)[0];
  const p = page ? `&page=${page}` : '';
  return `${base}/preview?w=${Math.round(maxSize)}${p}`;
}

// Warm the browser (and server-side) cache for a TIFF ahead of time (e.g. the
// other images in a gallery) so switching to it paints instantly. Fire-and-forget.
export function prefetchTiff(url: string | undefined | null, maxSize = 1600): void {
  if (!isTiffUrl(url)) return;
  const img = new Image();
  img.src = previewUrl(url as string, maxSize);
}

interface TiffImageProps {
  url: string;
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
  /** Longest-edge pixel cap for the preview (server downscales large scans). */
  maxSize?: number;
  /** 0-based page index, for multi-page TIFFs (default 0). */
  page?: number;
  /** Shown while loading. */
  loading?: React.ReactNode;
  /** Shown if the preview can't be loaded. */
  fallback?: React.ReactNode;
  /** Called when the preview image has loaded (mirrors <img onLoad>). */
  onLoad?: () => void;
}

export const TiffImage = forwardRef<HTMLImageElement, TiffImageProps>(function TiffImage(
  { url, alt, className, style, maxSize = 1600, page, loading, fallback, onLoad },
  ref
) {
  const src = previewUrl(url, maxSize, page);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    setStatus('loading');
    let cancelled = false;
    const img = new Image();
    img.onload = () => { if (!cancelled) setStatus('ready'); };
    img.onerror = () => { if (!cancelled) setStatus('error'); };
    img.src = src;
    return () => { cancelled = true; };
  }, [src]);

  if (status === 'error') return <>{fallback ?? null}</>;
  if (status !== 'ready') return <>{loading ?? null}</>;
  return <img ref={ref} src={src} alt={alt} className={className} style={style} onLoad={onLoad} draggable={false} />;
});
