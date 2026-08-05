import { useEffect, useRef, useState } from 'react';

// Entrance animation for the IP portfolio dashboard.
//
// The board draws itself in ONCE and then holds that state permanently. It does
// not replay — a dashboard that rebuilds itself every few seconds is unreadable
// on a wall display, and the repeated redraw is sustained GPU load for no gain.
//
// Ongoing motion is deliberately tiny and confined to two accents, both defined
// below: a dot travelling the growth line, and the hero numbers re-counting.
// Everything else is static after the entrance finishes.
//
// Hard rule enforced throughout: animate `transform` and `opacity` only.
// The charts carry SVG `feDropShadow` filters (donut ring, every bar, the growth
// line). Animating geometry underneath a filter forces the filter to
// re-rasterize every frame, which is exactly the effect documented to drop these
// Intel UHD 770 kiosks from ~56fps to ~21fps. Transform/opacity keeps each
// filtered group as a single composited layer, rasterized once and then moved.

export const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia(REDUCED_MOTION).matches;
}

// --- entrance timing --------------------------------------------------------
// Declared BEFORE useEntrance: the ticker reads TOTAL_MS on its very first
// frame, and a `const` referenced before its initializer runs throws / yields
// undefined, which turns `elapsed` into NaN. Every progress helper treats a
// non-finite elapsed as "finished", so the whole board would paint its final
// state and never animate — the exact failure this ordering prevents.

/** Draw-in runtime — how long the charts take to build themselves, once. */
export const TOTAL_MS = 1800;

/**
 * Milliseconds since the entrance started, frozen at `Infinity` once the
 * entrance completes.
 *
 * This runs ONCE. When elapsed passes TOTAL_MS the rAF loop cancels itself and
 * pins elapsed to `Infinity`, the "render the final state" sentinel every
 * progress helper already understands. After that the component stops
 * re-rendering entirely, so the settled board costs nothing per frame.
 *
 * Returns `Infinity` immediately when reduced motion is requested.
 */
export function useEntrance(start: boolean): number {
  const reduced = prefersReducedMotion();
  const [elapsed, setElapsed] = useState<number>(() => (reduced ? Infinity : 0));
  const rafRef = useRef<number | null>(null);
  // Start time lives in a ref, not a local, so an effect restart (HMR, a dep
  // change, StrictMode's double-invoke) resumes the same timeline instead of
  // restarting the entrance from zero.
  const t0Ref = useRef<number | null>(null);
  // Latch: once the entrance has finished, a later effect re-run must not
  // rewind `elapsed` and replay the whole draw-in.
  const doneRef = useRef(false);

  useEffect(() => {
    if (!start || reduced || doneRef.current) return;

    const tick = (now: number) => {
      if (t0Ref.current === null) t0Ref.current = now;
      const e = now - t0Ref.current;
      // A small tail past TOTAL_MS so the last staggered item lands before we
      // freeze; then stop scheduling frames for good.
      if (e >= TOTAL_MS + 200) {
        doneRef.current = true;
        rafRef.current = null;
        setElapsed(Infinity);
        return;
      }
      setElapsed(e);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [start, reduced]);

  return elapsed;
}

// --- easing -----------------------------------------------------------------

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Normalised 0→1 progress for a window [delay, delay+duration] of the cycle.
 *
 * `Infinity` is the deliberate "render the final state" sentinel (reduced
 * motion). NaN is NOT — it means the timing constants were unavailable when the
 * ticker ran, and treating it as "finished" is what silently freezes the whole
 * board. Coerce it to 0 so the failure shows up as an un-drawn chart rather
 * than a permanently static one.
 */
export function progressAt(elapsed: number, delay: number, duration: number): number {
  if (Number.isNaN(elapsed)) return 0;
  if (elapsed === Infinity) return 1;
  if (elapsed <= delay) return 0;
  if (elapsed >= delay + duration) return 1;
  return easeOutCubic((elapsed - delay) / duration);
}

// --- Reveal wrapper ---------------------------------------------------------

interface RevealProps {
  elapsed: number;
  delay?: number;
  duration?: number;
  /** Vertical offset in px the element rises from. */
  y?: number;
  /** Horizontal offset in px the element slides from. */
  x?: number;
  style?: React.CSSProperties;
  className?: string;
  children: React.ReactNode;
}

/**
 * Fades + slides its children into place. Renders a plain <div>, so it can wrap
 * cards and panels without disturbing the surrounding flex layout — callers pass
 * the layout style through `style`.
 */
export function Reveal({
  elapsed,
  delay = 0,
  duration = 500,
  y = 12,
  x = 0,
  style,
  className,
  children,
}: RevealProps) {
  const p = progressAt(elapsed, delay, duration);
  const done = p >= 1;

  return (
    <div
      className={className}
      style={{
        ...style,
        opacity: p,
        transform: done
          ? undefined
          : `translate3d(${x * (1 - p)}px, ${y * (1 - p)}px, 0)`,
        willChange: done ? undefined : 'transform, opacity',
      }}
    >
      {children}
    </div>
  );
}

// --- Count-up ---------------------------------------------------------------

/**
 * Counts from 0 to `value` across its window. `tabular-nums` on the consuming
 * element keeps the digits from reflowing as they change.
 */
export function useCountUp(value: number, elapsed: number, delay: number, duration: number): number {
  const p = progressAt(elapsed, delay, duration);
  return Math.round(value * p);
}

// --- Accent 1: travelling dot ----------------------------------------------

/** How long the dot takes to travel the line, plus the pause before it repeats. */
export const DOT_TRAVEL_MS = 5200;
export const DOT_PAUSE_MS = 2600;
const DOT_CYCLE_MS = DOT_TRAVEL_MS + DOT_PAUSE_MS;

/**
 * 0→1 position of the accent dot along the growth line, repeating with a pause
 * at the end of each pass. Returns -1 when the dot should not be drawn at all
 * (reduced motion, or before the entrance has finished).
 *
 * This is the ONLY thing on the board still ticking per-frame once the entrance
 * settles. It drives a single <circle> transform — the line, area fill and their
 * `feDropShadow` underneath are untouched, so the filter stays rasterized once
 * and the moving dot composites on top of it.
 */
export function useTravellingDot(active: boolean): number {
  const reduced = prefersReducedMotion();
  const [t, setT] = useState(-1);
  const rafRef = useRef<number | null>(null);
  const t0Ref = useRef<number | null>(null);

  useEffect(() => {
    if (!active || reduced) {
      setT(-1);
      return;
    }

    const tick = (now: number) => {
      if (t0Ref.current === null) t0Ref.current = now;
      const phase = (now - t0Ref.current) % DOT_CYCLE_MS;
      // During the pause the dot is parked off-line rather than frozen at the
      // end point, where it would sit on top of the endpoint marker.
      setT(phase <= DOT_TRAVEL_MS ? phase / DOT_TRAVEL_MS : -1);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [active, reduced]);

  return t;
}

// --- Accent 2: periodic number re-count -------------------------------------

/** Gap between re-counts, and how long each roll-up takes. */
export const RECOUNT_EVERY_MS = 12000;
export const RECOUNT_DUR_MS = 900;
/**
 * How far below the true value each re-count starts, as a fraction. Small on
 * purpose: the digits roll the last stretch rather than counting up from zero,
 * which is what keeps it reading as an accent and not a slot machine.
 */
const RECOUNT_FROM = 0.94;

/**
 * The hero figure, periodically rolling the last few percent up to its true
 * value and then holding. Returns `value` unchanged when inactive or when
 * reduced motion is requested.
 */
export function useRecount(value: number, active: boolean): number {
  const reduced = prefersReducedMotion();
  const [shown, setShown] = useState(value);
  const rafRef = useRef<number | null>(null);
  const t0Ref = useRef<number | null>(null);

  useEffect(() => {
    if (!active || reduced || value <= 0) {
      setShown(value);
      return;
    }

    const from = Math.round(value * RECOUNT_FROM);
    // Nothing to roll through on very small values — leave them alone rather
    // than flickering between two adjacent integers.
    if (from >= value) {
      setShown(value);
      return;
    }

    const tick = (now: number) => {
      if (t0Ref.current === null) t0Ref.current = now;
      const phase = (now - t0Ref.current) % RECOUNT_EVERY_MS;
      if (phase < RECOUNT_DUR_MS) {
        const p = easeOutCubic(phase / RECOUNT_DUR_MS);
        setShown(Math.round(from + (value - from) * p));
      } else {
        setShown(value);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [value, active, reduced]);

  return shown;
}
