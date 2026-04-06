import { useRef, useState, useCallback, useEffect, type ReactNode } from 'react';

const CANVAS_W = 1080;
const CANVAS_H = 1920;

interface FullscreenContainerProps {
  children: ReactNode;
}

export default function FullscreenContainer({ children }: FullscreenContainerProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [needsRotation, setNeedsRotation] = useState(false);

  const recalc = useCallback(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const canvasIsPortrait = CANVAS_H > CANVAS_W;
    const viewportIsLandscape = vw > vh;

    // If canvas is portrait but viewport is landscape (display not rotated in OS),
    // we rotate the canvas 90° via CSS and scale to fit the swapped viewport
    if (canvasIsPortrait && viewportIsLandscape) {
      setNeedsRotation(true);
      // After 90° rotation, canvas W maps to viewport H and canvas H maps to viewport W
      setScale(Math.min(vh / CANVAS_W, vw / CANVAS_H));
    } else {
      setNeedsRotation(false);
      setScale(Math.min(vw / CANVAS_W, vh / CANVAS_H));
    }
  }, []);

  useEffect(() => {
    recalc();
    window.addEventListener('resize', recalc);
    return () => window.removeEventListener('resize', recalc);
  }, [recalc]);

  const transform = needsRotation
    ? `rotate(90deg) scale(${scale})`
    : `scale(${scale})`;

  return (
    <div
      ref={wrapperRef}
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        background: '#d2cdc5',
      }}
    >
      <div
        style={{
          width: CANVAS_W,
          height: CANVAS_H,
          position: 'relative',
          overflow: 'hidden',
          transform,
          transformOrigin: 'center center',
          flexShrink: 0,
        }}
      >
        {children}
      </div>
    </div>
  );
}
