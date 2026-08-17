import { useEffect, useRef, useState } from 'react';

export type IdleSlideshowTransition =
  | 'fade'          // outgoing and incoming cross-fade, overlapping
  | 'dissolve'      // outgoing fades out to black, then incoming fades in
  | 'cut'           // instant swap
  | 'slide-left'
  | 'slide-right';

export interface IdleSlideshowImage {
  id: string;
  url: string;
}

export const IDLE_SLIDESHOW_DEFAULTS = {
  durationSec: 8,
  transition: 'fade' as IdleSlideshowTransition,
  transitionMs: 800,
};

interface IdleSlideshowProps {
  images: IdleSlideshowImage[];
  /** Seconds each image is held (shared by all images) */
  durationSec?: number;
  transition?: IdleSlideshowTransition;
  transitionMs?: number;
  /**
   * False while the trigger video is playing. Stops the timer and resets to the
   * first image, so no stale tick can swap a hidden layer behind the video.
   */
  active: boolean;
}

/**
 * Idle attract slideshow, shared by the signal-triggered apps (custom07-osc,
 * custom09-multi-trigger).
 *
 * Two stacked layers cross-swap so only one image is ever animating. Transitions
 * use opacity/transform only — never `filter` — because drop-shadow/filter effects
 * drop the Intel UHD 770 kiosks from ~56fps to ~21fps.
 */
export function IdleSlideshow({
  images,
  durationSec,
  transition,
  transitionMs,
  active,
}: IdleSlideshowProps) {
  const dur = Math.max(1, durationSec ?? IDLE_SLIDESHOW_DEFAULTS.durationSec);
  const trans = transition ?? IDLE_SLIDESHOW_DEFAULTS.transition;
  const transMs = Math.max(0, transitionMs ?? IDLE_SLIDESHOW_DEFAULTS.transitionMs);

  const [index, setIndex] = useState(0);
  const [prevIndex, setPrevIndex] = useState<number | null>(null);
  // Drives the enter animation: false on the frame the slide mounts, true after.
  const [entered, setEntered] = useState(true);

  const rafRef = useRef<number | null>(null);
  const clearTimerRef = useRef<number | null>(null);

  // ---- Preload every image once so a slide change never hits the network ----
  useEffect(() => {
    const loaders = images.map((img) => {
      const el = new Image();
      el.src = img.url;
      return el;
    });
    return () => {
      loaders.forEach((el) => { el.src = ''; });
    };
  }, [images]);

  // ---- Advance timer ----
  useEffect(() => {
    if (!active || images.length < 2) return;

    const id = window.setInterval(() => {
      setIndex((cur) => {
        const next = (cur + 1) % images.length;
        setPrevIndex(cur);
        setEntered(false);
        return next;
      });
    }, dur * 1000);

    return () => window.clearInterval(id);
  }, [active, images.length, dur]);

  // ---- Reset to first image whenever the slideshow is parked ----
  useEffect(() => {
    if (active) return;
    setIndex(0);
    setPrevIndex(null);
    setEntered(true);
  }, [active]);

  // ---- Kick the enter animation one frame after the slide swaps ----
  useEffect(() => {
    if (entered) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        setEntered(true);
      });
    });
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [entered]);

  // ---- Drop the outgoing layer once its transition has finished ----
  useEffect(() => {
    if (prevIndex === null) return;
    // `dissolve` runs out-then-in, so it occupies two transition windows.
    const total = trans === 'dissolve' ? transMs * 2 : transMs;
    clearTimerRef.current = window.setTimeout(() => {
      clearTimerRef.current = null;
      setPrevIndex(null);
    }, total + 50);
    return () => {
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
        clearTimerRef.current = null;
      }
    };
  }, [prevIndex, trans, transMs]);

  if (images.length === 0) return null;

  const current = images[Math.min(index, images.length - 1)];
  const outgoing = prevIndex !== null ? images[Math.min(prevIndex, images.length - 1)] : null;

  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        background: '#000',
        overflow: 'hidden',
      }}
    >
      {outgoing && (
        <img
          src={outgoing.url}
          alt=""
          style={layerStyle(exitState(trans, entered, transMs))}
        />
      )}
      <img
        key={current.id || current.url}
        src={current.url}
        alt=""
        style={layerStyle(enterState(trans, entered, transMs))}
      />
    </div>
  );
}

// ==========================================
// Transition state → style
// ==========================================

interface LayerState {
  opacity: number;
  translateX: string;
  transition: string;
  zIndex: number;
}

function layerStyle(s: LayerState): React.CSSProperties {
  return {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    opacity: s.opacity,
    transform: `translate3d(${s.translateX}, 0, 0)`,
    transition: s.transition,
    zIndex: s.zIndex,
    willChange: 'opacity, transform',
  };
}

/** Style for the incoming (current) image. `entered` is false for one frame. */
function enterState(trans: IdleSlideshowTransition, entered: boolean, ms: number): LayerState {
  const base = { zIndex: 2, translateX: '0%' };

  if (trans === 'cut') {
    return { ...base, opacity: 1, transition: 'none' };
  }

  if (trans === 'slide-left' || trans === 'slide-right') {
    // Incoming slides in from the side the motion travels toward.
    const from = trans === 'slide-left' ? '100%' : '-100%';
    return {
      ...base,
      opacity: 1,
      translateX: entered ? '0%' : from,
      transition: entered ? `transform ${ms}ms ease-in-out` : 'none',
    };
  }

  if (trans === 'dissolve') {
    // Waits out the outgoing fade, then fades in.
    return {
      ...base,
      opacity: entered ? 1 : 0,
      transition: entered ? `opacity ${ms}ms ease-in ${ms}ms` : 'none',
    };
  }

  // fade — overlapping cross-fade
  return {
    ...base,
    opacity: entered ? 1 : 0,
    transition: entered ? `opacity ${ms}ms ease-in-out` : 'none',
  };
}

/** Style for the outgoing (previous) image. */
function exitState(trans: IdleSlideshowTransition, entered: boolean, ms: number): LayerState {
  const base = { zIndex: 1, translateX: '0%' };

  if (trans === 'cut') {
    return { ...base, opacity: 0, transition: 'none' };
  }

  if (trans === 'slide-left' || trans === 'slide-right') {
    // Outgoing slides out opposite the incoming image.
    const to = trans === 'slide-left' ? '-100%' : '100%';
    return {
      ...base,
      opacity: 1,
      translateX: entered ? to : '0%',
      transition: entered ? `transform ${ms}ms ease-in-out` : 'none',
    };
  }

  if (trans === 'dissolve') {
    // Fades fully to black before the incoming image starts.
    return {
      ...base,
      opacity: entered ? 0 : 1,
      transition: entered ? `opacity ${ms}ms ease-out` : 'none',
    };
  }

  // fade — cross-fades under the incoming image
  return {
    ...base,
    opacity: entered ? 0 : 1,
    transition: entered ? `opacity ${ms}ms ease-in-out` : 'none',
  };
}
