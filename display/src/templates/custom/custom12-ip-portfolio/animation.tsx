import { useEffect, useRef, useState } from 'react';

// Animation for the IP portfolio dashboard.
//
// TWO SEPARATE TIMELINES, deliberately:
//
//  1. The CHROME (panels, cards, titles, the patent table) uses `useEntrance` —
//     a one-shot draw-in that runs once and then freezes forever. Chrome that
//     re-blinks every few seconds is what makes a wall dashboard unreadable.
//
//  2. The DATA MARKS (bars, donut, growth line, hero numbers) use `useDataLoop`
//     — a repeating CYCLE_MS cycle that re-draws the values themselves. Each
//     mark animates its own real value: bars grow from zero one after another,
//     donut slices sweep round the ring in sequence, the line draws left to
//     right, the numbers count up.
//
// Geometry animation is intentional here. The bars animate their real `width`
// and the donut its real `strokeDashoffset` rather than faking it with a
// transform, because the brief is that the ACTUAL VALUES animate. That does
// re-rasterize the `feDropShadow` filters underneath them every frame (the
// effect documented to cost these Intel UHD 770 kiosks ~56fps → ~21fps), so it
// is confined to the DRAW_MS window of each cycle: the loop goes fully idle for
// the remaining ~8s and schedules no frames at all. If the kiosks still stutter,
// drop the two bar/donut `feDropShadow` filters — not the animation.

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

// --- data-mark loop ---------------------------------------------------------

/** Default cycle for the chart marks: draw, then hold until the next pass. */
export const CYCLE_MS = 10000;
/**
 * How much of each cycle is spent drawing. The rest is a hold with the board
 * fully painted — and, critically, with NO frames scheduled, so the expensive
 * filtered geometry is rasterized once and then left alone.
 *
 * Long enough to fit two SEQUENTIAL phases, not one overlapping pass: the donut
 * colours itself in first, and only once that has finished do the callout
 * indicators start arriving one by one.
 */
export const DRAW_MS = 2500;

/**
 * Slow cycle for the hero IP Assets figure. It re-counts far less often than
 * the charts so the number reads as a deliberate, occasional accent rather than
 * something that keeps twitching in the corner of the eye.
 */
export const SLOW_CYCLE_MS = 55000;
/** Long, gentle roll-up for that figure — slow and subtle, per the brief. */
export const SLOW_DRAW_MS = 4200;

/**
 * Milliseconds into the current draw phase, or `Infinity` while holding.
 *
 * `Infinity` is the same "render the final state" sentinel `progressAt` already
 * understands, so a held cycle renders exactly the finished board. During the
 * hold we stop calling requestAnimationFrame entirely and wake back up with a
 * single timer, rather than spinning rAF to re-render an identical frame.
 *
 * `cycleMs`/`drawMs` are parameters, not constants, because the sections on this
 * board deliberately run at different rhythms — the charts redraw every 10s
 * while the hero figure rolls once every 55s.
 *
 * Returns `Infinity` permanently when reduced motion is requested.
 */
export function useDataLoop(start: boolean, cycleMs = CYCLE_MS, drawMs = DRAW_MS): number {
  const reduced = prefersReducedMotion();
  const [elapsed, setElapsed] = useState<number>(() => (reduced ? Infinity : 0));

  useEffect(() => {
    if (!start || reduced) {
      // Not started yet: hold at 0 so the marks stay un-drawn rather than
      // flashing their final state before the first cycle begins.
      setElapsed(reduced ? Infinity : 0);
      return;
    }

    let raf: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    // One draw phase: tick every frame until DRAW_MS, then pin to Infinity and
    // sleep until the cycle's remaining time has passed.
    const runCycle = () => {
      if (cancelled) return;
      let t0: number | null = null;

      const tick = (now: number) => {
        if (cancelled) return;
        if (t0 === null) t0 = now;
        const e = now - t0;
        if (e >= drawMs) {
          raf = null;
          setElapsed(Infinity); // hold the finished board
          timer = setTimeout(runCycle, Math.max(cycleMs - drawMs, 0));
          return;
        }
        setElapsed(e);
        raf = requestAnimationFrame(tick);
      };

      setElapsed(0);
      raf = requestAnimationFrame(tick);
    };

    runCycle();

    return () => {
      cancelled = true;
      if (raf !== null) cancelAnimationFrame(raf);
      if (timer !== null) clearTimeout(timer);
    };
  }, [start, reduced, cycleMs, drawMs]);

  return elapsed;
}

// --- easing -----------------------------------------------------------------

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Gentler than cubic: decelerates over a longer tail, so a long count-up spends
 * most of its window easing toward the final value instead of snapping to it
 * early and then sitting still. Used for the slow hero figure.
 */
export function easeOutQuint(t: number): number {
  return 1 - Math.pow(1 - t, 5);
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
 *
 * Fed the looping `useDataLoop` clock, this re-counts on every cycle — which is
 * why the old `useRecount` accent is gone: the hero numbers now roll all the way
 * up from zero with the rest of the marks instead of nudging the last few
 * percent on a separate 12s timer of their own.
 */
export function useCountUp(value: number, elapsed: number, delay: number, duration: number): number {
  const p = progressAt(elapsed, delay, duration);
  return Math.round(value * p);
}

/**
 * The hero figure's slow roll-up: the digits climb on a long quintic ease while
 * the whole number fades up from near-transparent, so it materialises rather
 * than ticking over. Returns both the shown value and its opacity.
 *
 * The fade finishes well before the count does — the number is fully legible
 * for most of the roll, and only the digits are still settling.
 */
export function useSoftCountUp(
  value: number,
  elapsed: number,
  delay: number,
  duration: number,
): { value: number; opacity: number } {
  if (Number.isNaN(elapsed)) return { value: 0, opacity: 1 };
  if (elapsed === Infinity) return { value, opacity: 1 };
  const raw = elapsed <= delay ? 0 : Math.min(1, (elapsed - delay) / duration);
  return {
    value: Math.round(value * easeOutQuint(raw)),
    // Fade over the first third of the window, from a soft 0.25 rather than 0
    // so the figure never fully disappears between cycles.
    opacity: 0.25 + 0.75 * Math.min(1, raw / 0.33),
  };
}

// --- Business Lines trend arrow ---------------------------------------------

/** How long the arrow takes to draw itself, plus the beat before it repeats. */
export const ARROW_DRAW_MS = 1100;
export const ARROW_PAUSE_MS = 1500;
const ARROW_CYCLE_MS = ARROW_DRAW_MS + ARROW_PAUSE_MS;

/**
 * 0→1 draw progress of the trend arrow, looping continuously on its own short
 * cycle rather than once per chart pass.
 *
 * This is a small, unfiltered SVG badge — no `feDropShadow` anywhere near it —
 * so animating its stroke every frame costs essentially nothing, which is why
 * it can keep cycling while the heavyweight charts sit idle between passes.
 *
 * Returns 1 (drawn, static) when inactive or under reduced motion.
 */
export function useArrowLoop(active: boolean): number {
  const reduced = prefersReducedMotion();
  const [p, setP] = useState(1);
  const rafRef = useRef<number | null>(null);
  const t0Ref = useRef<number | null>(null);

  useEffect(() => {
    if (!active || reduced) {
      setP(1);
      return;
    }

    const tick = (now: number) => {
      if (t0Ref.current === null) t0Ref.current = now;
      const phase = (now - t0Ref.current) % ARROW_CYCLE_MS;
      // Draw across the first stretch, then hold fully drawn through the pause
      // so the arrow rests complete rather than blinking straight back to empty.
      setP(phase <= ARROW_DRAW_MS ? phase / ARROW_DRAW_MS : 1);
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

  return p;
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

// `useRecount` used to nudge the hero figures' last few percent on their own 12s
// timer. It is gone: with the data marks on a repeating cycle the numbers count
// all the way up from zero alongside the bars and donut, driven by `useCountUp`
// off the same clock, so a second independent number timer would fight it.
