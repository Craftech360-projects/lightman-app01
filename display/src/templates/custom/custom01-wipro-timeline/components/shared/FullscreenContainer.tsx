import { useRef, useState, useCallback, useEffect, type ReactNode } from 'react';

const CANVAS_W = 1080;
const CANVAS_H = 1920;

interface FullscreenContainerProps {
  children: ReactNode;
}

export default function FullscreenContainer({ children }: FullscreenContainerProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  const recalc = useCallback(() => {
    let vw = window.innerWidth;
    let vh = window.innerHeight;

    // When AppShell emulates portrait (CSS rotation), the browser still reports
    // landscape dimensions. Detect this and swap so scaling is correct.
    const isPortraitCanvas = CANVAS_H > CANVAS_W;
    const isLandscapeViewport = vw > vh;
    if (isPortraitCanvas && isLandscapeViewport) {
      [vw, vh] = [vh, vw];
    }

    const s = Math.min(vw / CANVAS_W, vh / CANVAS_H);
    setScale(s);
    setOffset({ x: (vw - CANVAS_W * s) / 2, y: (vh - CANVAS_H * s) / 2 });
  }, []);

  useEffect(() => {
    recalc();
    window.addEventListener('resize', recalc);

    // Prevent any page-level scroll (body/html) — kiosk safety net
    const preventPageScroll = () => {
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      if (wrapperRef.current) wrapperRef.current.scrollTop = 0;
    };
    window.addEventListener('scroll', preventPageScroll, true);
    document.addEventListener('scroll', preventPageScroll, true);

    return () => {
      window.removeEventListener('resize', recalc);
      window.removeEventListener('scroll', preventPageScroll, true);
      document.removeEventListener('scroll', preventPageScroll, true);
    };
  }, [recalc]);

  return (
    <div
      ref={wrapperRef}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: 'var(--app-width, 100vw)',
        height: 'var(--app-height, 100vh)',
        overflow: 'hidden',
        background: '#d2cdc5',
      }}
    >
      <div
        style={{
          width: CANVAS_W,
          height: CANVAS_H,
          position: 'absolute',
          top: 0,
          left: 0,
          overflow: 'hidden',
          transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
          transformOrigin: 'top left',
          willChange: 'transform',
          backfaceVisibility: 'hidden',
        }}
      >
        {children}
      </div>
    </div>
  );
}
