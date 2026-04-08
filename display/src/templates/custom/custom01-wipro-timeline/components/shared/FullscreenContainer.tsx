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
  const [needsRotation, setNeedsRotation] = useState(false);

  const recalc = useCallback(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dpr = window.devicePixelRatio;

    // Log viewport info for debugging
    console.log(`[FullscreenContainer] viewport=${vw}x${vh} dpr=${dpr} screen=${screen.width}x${screen.height}`);

    const canvasIsPortrait = CANVAS_H > CANVAS_W;
    const viewportIsLandscape = vw > vh;

    // If canvas is portrait but viewport is landscape (display not rotated in OS),
    // rotate the canvas 90° via CSS and scale to fit the swapped viewport
    if (canvasIsPortrait && viewportIsLandscape) {
      setNeedsRotation(true);
      const s = Math.min(vh / CANVAS_W, vw / CANVAS_H);
      console.log(`[FullscreenContainer] ROTATED mode, scale=${s.toFixed(4)}`);
      setScale(s);
      setOffset({ x: (vw - CANVAS_H * s) / 2, y: (vh - CANVAS_W * s) / 2 });
    } else {
      setNeedsRotation(false);
      const s = Math.min(vw / CANVAS_W, vh / CANVAS_H);
      console.log(`[FullscreenContainer] NORMAL mode, scale=${s.toFixed(4)}`);
      setScale(s);
      setOffset({ x: (vw - CANVAS_W * s) / 2, y: (vh - CANVAS_H * s) / 2 });
    }
  }, []);

  useEffect(() => {
    recalc();
    window.addEventListener('resize', recalc);

    // Prevent any page-level scroll (body/html) — kiosk safety net
    var preventPageScroll = function () {
      if (document.documentElement.scrollTop !== 0) {
        console.warn('[FullscreenContainer] html scrollTop was ' + document.documentElement.scrollTop + ', resetting to 0');
        document.documentElement.scrollTop = 0;
      }
      if (document.body.scrollTop !== 0) {
        console.warn('[FullscreenContainer] body scrollTop was ' + document.body.scrollTop + ', resetting to 0');
        document.body.scrollTop = 0;
      }
      var wrapper = wrapperRef.current;
      if (wrapper && wrapper.scrollTop !== 0) {
        console.warn('[FullscreenContainer] wrapper scrollTop was ' + wrapper.scrollTop + ', resetting to 0');
        wrapper.scrollTop = 0;
      }
    };
    window.addEventListener('scroll', preventPageScroll, true);
    document.addEventListener('scroll', preventPageScroll, true);

    return function () {
      window.removeEventListener('resize', recalc);
      window.removeEventListener('scroll', preventPageScroll, true);
      document.removeEventListener('scroll', preventPageScroll, true);
    };
  }, [recalc]);

  const transform = needsRotation
    ? `translate(${offset.x}px, ${offset.y}px) rotate(90deg) scale(${scale})`
    : `translate(${offset.x}px, ${offset.y}px) scale(${scale})`;

  return (
    <div
      ref={wrapperRef}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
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
          transform,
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
