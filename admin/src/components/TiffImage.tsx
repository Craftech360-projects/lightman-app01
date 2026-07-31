import { useEffect, useState } from 'react';

// Browsers can't render TIFF in an <img>. We used to decode it client-side with
// UTIF, but that meant every browser tab re-decoded the same multi-hundred-MB
// scan from scratch (a 9920x7008 TIFF is ~278MB once rasterized) — slow, and a
// memory spike waiting to happen on a grid of thumbnails.
//
// Instead the server decodes each TIFF once (see server/src/services/previewCache.ts)
// and caches a small JPEG preview forever (the file at a given URL never changes).
// This component just points a plain <img> at that cached preview.

export function isTiffUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return /\.tiff?($|\?|#)/i.test(url);
}

function previewUrl(url: string, maxSize: number): string {
  const base = url.split(/[?#]/)[0];
  return `${base}/preview?w=${Math.round(maxSize)}`;
}

interface TiffImageProps {
  url: string;
  alt?: string;
  className?: string;
  /** Longest-edge pixel cap for the preview (server downscales large scans). */
  maxSize?: number;
}

export function TiffImage({ url, alt, className, maxSize = 1400 }: TiffImageProps) {
  const src = previewUrl(url, maxSize);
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

  if (status === 'error') {
    return (
      <div className={`flex items-center justify-center text-xs text-surface-400 ${className || ''}`}>
        TIFF preview unavailable
      </div>
    );
  }
  if (status !== 'ready') {
    return (
      <div className={`flex items-center justify-center text-xs text-surface-400 ${className || ''}`}>
        Loading…
      </div>
    );
  }
  return <img src={src} alt={alt} className={className} />;
}
