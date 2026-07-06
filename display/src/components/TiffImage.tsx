import { useEffect, useState } from 'react';

// Browsers can't render TIFF in an <img>, so decode it client-side with UTIF
// and paint it to a canvas → PNG data URL. The decoder is loaded on demand.
// (utif is already bundled for the media browser / doc thumbnails.)

export function isTiffUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return /\.tiff?($|\?|#)/i.test(url);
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
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDataUrl(null);
    setFailed(false);

    (async () => {
      try {
        const UTIF = (await import('utif')).default;
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`fetch ${resp.status}`);
        const buf = await resp.arrayBuffer();
        if (cancelled) return;

        const ifds = UTIF.decode(buf);
        if (!ifds.length) throw new Error('no pages');
        UTIF.decodeImage(buf, ifds[0], ifds);
        const rgba = UTIF.toRGBA8(ifds[0]);
        const w = ifds[0].width;
        const h = ifds[0].height;
        if (!w || !h) throw new Error('empty image');

        const src = document.createElement('canvas');
        src.width = w;
        src.height = h;
        const sctx = src.getContext('2d');
        if (!sctx) throw new Error('no 2d context');
        const imageData = sctx.createImageData(w, h);
        imageData.data.set(rgba);
        sctx.putImageData(imageData, 0, 0);

        // Downscale large scans so the data URL stays light.
        const scale = Math.min(1, maxSize / Math.max(w, h));
        let out = src;
        if (scale < 1) {
          const dw = Math.max(1, Math.round(w * scale));
          const dh = Math.max(1, Math.round(h * scale));
          out = document.createElement('canvas');
          out.width = dw;
          out.height = dh;
          out.getContext('2d')?.drawImage(src, 0, 0, dw, dh);
        }

        if (cancelled) return;
        setDataUrl(out.toDataURL('image/png'));
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => { cancelled = true; };
  }, [url, maxSize]);

  if (failed) return <>{fallback ?? null}</>;
  if (!dataUrl) return <>{loading ?? null}</>;
  return <img src={dataUrl} alt={alt} className={className} style={style} draggable={false} />;
}
