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
// effect documented to cost these Intel UHD 770 kiosks ~56fps → ~21fps).
//
// Per the brief, this board's data marks now loop CONTINUOUSLY — CYCLE_MS ===
// DRAW_MS, so there is no idle hold between passes and the filtered geometry
// re-rasterizes on every frame, indefinitely, rather than for ~2.5s in 10s.
// If the kiosks stutter under this, drop the two bar/donut `feDropShadow`
// filters first — not the animation — and re-measure with fps.ps1 (see
// CLAUDE.md) before reaching for anything else.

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

/**
 * Default cycle for the chart marks. Equal to `DRAW_MS`, so there is NO hold —
 * the moment one draw phase finishes, the next begins on the same tick and the
 * board is continuously mid-animation rather than sitting static for a beat
 * between passes.
 */
export const CYCLE_MS = 4800;
/**
 * How much of each cycle is spent drawing. Since `CYCLE_MS === DRAW_MS`, this
 * is the whole cycle: no frames are ever skipped for a hold. Long enough to fit
 * two SEQUENTIAL phases, not one overlapping pass: the donut colours itself in
 * first, and only once that has finished do the callout indicators start
 * arriving one by one, each with a slow, visible gap before the next.
 */
export const DRAW_MS = 4800;

/**
 * Milliseconds into the current draw phase, or `Infinity` while holding.
 *
 * `Infinity` is the same "render the final state" sentinel `progressAt` already
 * understands, so a held cycle renders exactly the finished board. During the
 * hold we stop calling requestAnimationFrame entirely and wake back up with a
 * single timer, rather than spinning rAF to re-render an identical frame.
 *
 * `cycleMs`/`drawMs` are parameters, not constants, because the sections on this
 * board deliberately run at different rhythms — the charts redraw continuously
 * while the hero figure rolls once every 55s (with a hold in between).
 *
 * When `cycleMs <= drawMs` (the chart marks' default) there is no hold at all:
 * the moment one draw finishes, the next begins on the same tick, so the board
 * is always mid-animation rather than sitting static between passes.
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
    const holdMs = Math.max(cycleMs - drawMs, 0);

    // One draw phase: tick every frame until DRAW_MS. If there's a hold left in
    // the cycle, pin to Infinity and sleep for it; otherwise loop straight back
    // into the next draw phase with no pause at all.
    const runCycle = () => {
      if (cancelled) return;
      let t0: number | null = null;

      const tick = (now: number) => {
        if (cancelled) return;
        if (t0 === null) t0 = now;
        const e = now - t0;
        if (e >= drawMs) {
          if (holdMs > 0) {
            raf = null;
            setElapsed(Infinity); // hold the finished board
            timer = setTimeout(runCycle, holdMs);
          } else {
            // No hold: restart the draw phase immediately, same rAF chain.
            t0 = now;
            setElapsed(0);
            raf = requestAnimationFrame(tick);
          }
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

/**
 * How long, right after a new pass resets to `elapsed = 0`, the previous
 * pass's finished visuals are still allowed to fade out. Kept short relative
 * to `CYCLE_MS` so it reads as a gentle crossfade, not a lingering overlap.
 */
export const CROSSFADE_MS = 450;

/**
 * Opacity for a mark that resets every cycle, WITHOUT ever visually flashing
 * to blank. On a continuous (no-hold) loop, `elapsed` snaps back to 0 the
 * instant a pass finishes — so an item's own arrival progress alone would drop
 * straight from 1 to 0 at that instant, reading as a flash. This blends the
 * item's own arrival opacity with a quick fade-out keyed off how far into the
 * NEW pass we are, so anything that was fully visible a moment ago eases out
 * instead of vanishing on the reset frame.
 *
 * `wasVisible` is whatever that item's opacity settled at by the end of the
 * previous pass (pass 1 → 0, since nothing has been visible yet).
 */
export function crossfadeOpacity(elapsed: number, entering: number, wasVisible: number): number {
  if (elapsed === Infinity || wasVisible <= 0) return entering;
  const leaving = elapsed <= CROSSFADE_MS ? wasVisible * (1 - elapsed / CROSSFADE_MS) : 0;
  return Math.max(entering, leaving);
}

/**
 * Tracks whether the looping clock has finished at least one full pass, so the
 * very first draw-in (nothing was visible before) doesn't get a phantom
 * crossfade from a "previous" state that never existed. Detects a reset by
 * `elapsed` dropping after having climbed close to a full pass.
 */
export function useHasCompletedPass(elapsed: number): boolean {
  const [done, setDone] = useState(false);
  const prevRef = useRef(0);
  const seenHighRef = useRef(false);

  useEffect(() => {
    if (done) return;
    if (elapsed === Infinity) {
      setDone(true);
      return;
    }
    if (!Number.isFinite(elapsed)) return;
    if (elapsed > 100) seenHighRef.current = true;
    if (elapsed < prevRef.current && seenHighRef.current) setDone(true);
    prevRef.current = elapsed;
  }, [elapsed, done]);

  return done;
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
 * A count-up duration scaled to how many digits `value` has, so a hero number
 * in the hundreds doesn't finish counting in the same instant as one in the
 * single digits — while still keeping every number clustered near the SAME
 * board-wide settle point (`[minDur, maxDur]` is a narrow band, not the full
 * cycle), so the whole board still reads as settling together. All counters
 * share the same start (`delay`); only the smaller ones finish a bit sooner.
 */
export function countDurationFor(value: number, minDur: number, maxDur: number): number {
  const digits = Math.max(1, Math.floor(Math.log10(Math.max(1, Math.abs(value)))) + 1);
  // 1 digit → minDur, 4+ digits → maxDur, linear in between.
  const t = Math.min(1, (digits - 1) / 3);
  return Math.round(minDur + (maxDur - minDur) * t);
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
