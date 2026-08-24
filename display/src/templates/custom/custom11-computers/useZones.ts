import { useCallback, useEffect, useRef, useState } from 'react';

// ==========================================
// custom11-computers — two-person zone engine
//
// The banner normally scrolls as one strip. The moment a second finger lands on
// the opposite half of the screen, it splits into two independent zones: each
// has its own scroll offset, its own selection, and its own auto-scroll. Neither
// person can block the other, which was the whole point — a single shared
// offset meant one person's touch froze the banner for everyone.
//
// ---- simultaneous, not sequential ----
//
// Every finger is tracked by its own pointerId from the moment it lands. Two
// people pressing at the same instant are two live pointers on opposite halves,
// and that is precisely the split condition — there is no ordering requirement,
// no "first then second", and no shared last-touch variable. A split can also
// happen when one person is already dragging and another arrives, because the
// first pointer is still down and therefore still counted.
//
// ---- the split is a fixed 50/50 ----
//
// Each person owns exactly half the screen for as long as the split lasts. The
// divider never moves on its own; it only disappears at the merge.
//
// ---- why the merge is done with SPEED, not position ----
//
// Reconciling two offsets by moving one of them is the obvious approach and it
// looks broken: a viewer sees their content jump for a reason they can't
// perceive. But this banner is ALWAYS auto-scrolling, and during auto-scroll a
// viewer cannot distinguish position from speed. So convergence is done by
// running one zone a few percent faster than the other while both are idle.
// The gap closes on its own, nothing ever jumps, and the motion the viewer sees
// is the motion that was already there.
//
// That also means an arbitrarily large gap is fine — it just takes longer to
// close, and it closes while both people are idle anyway. There is no zoom-out,
// no cut, no snap.
// ==========================================

/** A zone's scroll state. Offsets are in px along the banner and are wrapped
 *  into one copy width by the renderer. */
export interface ZoneState {
  id: 'a' | 'b';
  /** px scrolled from the banner's origin */
  offset: number;
  /** true while at least one pointer is down in this zone */
  dragging: boolean;
  /** true while this zone's info bubble is open — the zone stops scrolling so
   *  the bubble's tail stays on the computer it points at */
  held: boolean;
  /** ms timestamp of this zone's last interaction */
  lastTouch: number;
}

export interface ZoneEngineOptions {
  /** px/sec of the normal auto-scroll */
  speed: number;
  /** 'left' scrolls content leftward (offset increases) */
  direction: 'left' | 'right';
  /** one copy width in px — offsets wrap modulo this */
  copyWidth: number;
  /** seconds of mutual idleness before the zones start converging */
  idleMergeSec: number;
  /** true to disable splitting entirely (banner not scrolling, or feature off) */
  disabled: boolean;
  /**
   * Freeze the MERGED banner — a single user has an info box open, so the
   * banner must hold still under it exactly as the CSS-animated version did.
   *
   * This is needed because in multi-user mode the merged banner is driven by
   * this engine rather than by the CSS keyframes, and pausing an animation
   * that is no longer running has no effect.
   */
  mergedHeld: boolean;
}

// The screen splits down the middle and stays there.
export const ZONE_SPLIT = 0.5;

// How fast the gap closes, as a fraction of the normal scroll speed. A viewer
// cannot judge absolute scroll rate, so a modest difference is invisible — but
// a flat 3% is only ~1.8px/s at the default speed, and a gap of several hundred
// px would take minutes.
//
// So the rate scales with the distance still to cover: wide gaps close briskly
// and it eases off as they converge, making the last stretch imperceptible with
// no abrupt stop at the moment they meet.
const CONVERGE_RATE_MIN = 0.05;
const CONVERGE_RATE_MAX = 1.4;
// Gap (px) at which the rate reaches CONVERGE_RATE_MAX.
const CONVERGE_FULL_GAP = 500;

// Once the two offsets are this close (px), the gap is imperceptible and the
// zones are merged outright.
const MERGE_EPSILON = 2;

// ---- who gives way when the two halves rejoin ----
//
// Converging by simply letting the trailing zone catch up lands the merged
// banner wherever that happens to be — which can carry someone's content right
// off their side of the screen. That is the thing to avoid: if you are looking
// at a machine when the merge happens, it should still be there afterwards.
//
// Two signals decide who holds, in order:
//
//  1. An OPEN INFO BOX is unambiguous — that person is reading. If exactly one
//     half has one, it holds outright and the other travels the whole way.
//
//  2. Otherwise, RECENCY, weighted continuously. Whoever touched more recently
//     holds proportionally harder: 1s ago against 20s ago is a near-total hold,
//     while 8s against 10s is nearly even and drifts toward the middle.
//
// The weighting replaces an earlier fixed "engaged within 4s" cutoff. A cutoff
// puts a cliff in the behaviour — two touches a moment either side of it
// produce completely different merges — and the 4s figure was arbitrary. A
// continuous weight has no magic number and no discontinuity.
//
// `RECENCY_HALF_LIFE_MS` sets how fast the advantage decays: at one half-life
// of difference the more recent half carries about two thirds of the hold.
const RECENCY_HALF_LIFE_MS = 5000;

export interface ZoneEngine {
  /** null when merged (single shared scroll), or the two zones when split */
  zones: [ZoneState, ZoneState] | null;
  /** the shared offset while merged */
  mergedOffset: number;
  /** true while the two zones are actively closing a gap */
  converging: boolean;
  /**
   * A pointer went down. `frac` is its x position as a fraction of the screen.
   * Returns the zone that pointer belongs to ('a' left, 'b' right), or null
   * while merged and no split resulted.
   *
   * Splitting is decided HERE, from the set of pointers currently down: if this
   * press and any other live pointer are on opposite halves, that is two people
   * touching at once and the screen splits immediately.
   *
   * `pointerType` enables the mouse fallback: a mouse yields only one pointer,
   * so it can never satisfy the simultaneous rule. For mouse input, clicking
   * one half and then the other splits — purely so the feature can be driven
   * from a desk. Touch always uses the simultaneous rule.
   */
  pointerDown: (pointerId: number, frac: number, pointerType?: string) => 'a' | 'b' | null;
  /** A pointer moved; dx is px since its last position. */
  pointerDrag: (pointerId: number, dx: number) => void;
  /** A pointer lifted or was cancelled. */
  pointerUp: (pointerId: number) => void;
  /** Which zone a pointer belongs to, or null while merged. */
  zoneOf: (pointerId: number) => 'a' | 'b' | null;
  /** Hold a zone still (its info bubble is open). A held zone also blocks
   *  convergence — the person is reading, not idle. */
  setHeld: (id: 'a' | 'b' | null, held: boolean) => void;
  /** Mark a zone as freshly engaged without it being a pointer press — e.g.
   *  paging through an open info box. Keeps the merge weighting honest for
   *  someone who is reading rather than scrolling. */
  touchZone: (id: 'a' | 'b') => void;
  /**
   * Put a zone at an exact offset, as the minimap scrubber does when its window
   * is dragged. Absolute where pointerDrag is relative, and carries no pointer:
   * what is being dragged is the overview strip, not the banner itself, so
   * there is no finger on the artwork to track.
   *
   * 'solo' addresses the merged banner. Counts as engagement and cancels
   * convergence for the same reason a drag does — someone is using that half.
   */
  scrubTo: (id: 'solo' | 'a' | 'b', offset: number) => void;
  /** Force an immediate merge (e.g. presence sensor says someone left). */
  mergeNow: () => void;
}

/**
 * Drives both zones from a single rAF loop.
 *
 * A rAF loop replaces the CSS animation the banner used before. CSS could
 * animate one track, but two tracks that must converge at a computed rate need
 * a per-frame decision, and mixing a JS-driven offset with a CSS-driven one
 * gives two clocks that drift apart.
 */
export function useZones(opts: ZoneEngineOptions): ZoneEngine {
  // Only `direction` is read here; everything else the loop needs is taken from
  // optsRef inside the frame, so a changing speed or copy width takes effect
  // without tearing down and restarting the animation.
  const { direction } = opts;

  // All mutable scroll state lives in a ref and is mutated by the rAF loop;
  // React state carries only what the renderer needs, published once a frame.
  // Keeping offsets in useState would queue a re-render per frame per zone.
  const stateRef = useRef<{
    zones: [ZoneState, ZoneState] | null;
    mergedOffset: number;
    converging: boolean;
  }>({ zones: null, mergedOffset: 0, converging: false });

  const [published, setPublished] = useState<{
    zones: [ZoneState, ZoneState] | null;
    mergedOffset: number;
    converging: boolean;
  }>({ zones: null, mergedOffset: 0, converging: false });

  const optsRef = useRef(opts);
  optsRef.current = opts;

  // Every finger currently down, by pointerId. This is what makes the split
  // genuinely simultaneous: the decision reads the whole set of live pointers
  // rather than comparing against a single remembered "last touch".
  const livePointersRef = useRef<Map<number, { frac: number; zone: 'a' | 'b' | null }>>(new Map());

  // Which half the last MOUSE press landed on. Only used for the desk-testing
  // fallback below — a mouse cannot produce two simultaneous pointers, so
  // clicking one half then the other stands in for two fingers.
  const lastMouseSideRef = useRef<'a' | 'b' | null>(null);

  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);

  // Signed direction of travel: 'left' means the artwork moves left, i.e. the
  // offset into the banner grows.
  const dirSign = direction === 'left' ? 1 : -1;

  const zoneForFrac = (frac: number): 'a' | 'b' => (frac < ZONE_SPLIT ? 'a' : 'b');

  // Create the two zones at the current shared offset, so nothing moves at the
  // moment of the split — the divider simply appears.
  const doSplit = (t: number) => {
    const s = stateRef.current;
    const live = livePointersRef.current;
    const base = s.mergedOffset;
    s.zones = [
      { id: 'a', offset: base, dragging: false, held: false, lastTouch: t },
      { id: 'b', offset: base, dragging: false, held: false, lastTouch: t },
    ];
    s.converging = false;
    // Every pointer already down now belongs to the half it is on, including
    // one that was holding before this press arrived.
    for (const [, p] of live) {
      p.zone = zoneForFrac(p.frac);
    }
    for (const z of s.zones) {
      z.dragging = [...live.values()].some((p) => p.zone === z.id);
    }
  };

  const pointerDown = useCallback(
    (pointerId: number, frac: number, pointerType?: string): 'a' | 'b' | null => {
      const s = stateRef.current;
      const live = livePointersRef.current;
      const t = now();
      const side = zoneForFrac(frac);

      if (s.zones) {
        // Already split — the pointer simply belongs to whichever half it is on.
        live.set(pointerId, { frac, zone: side });
        const z = s.zones.find((x) => x.id === side);
        if (z) {
          z.dragging = true;
          z.lastTouch = t;
        }
        s.converging = false;
        return side;
      }

      if (optsRef.current.disabled) {
        live.set(pointerId, { frac, zone: null });
        return null;
      }

      // Merged. Two fingers on opposite halves, both down at the same time, means
      // two people — split now. No ordering and no time window: the other pointer
      // being *currently down* is the entire condition.
      let other: 'a' | 'b' | null = null;
      for (const [id, p] of live) {
        if (id === pointerId) continue;
        const otherSide = zoneForFrac(p.frac);
        if (otherSide !== side) {
          other = otherSide;
          break;
        }
      }

      // A mouse can only ever produce ONE pointer, so the two-finger condition
      // is unreachable with one — yet the feature has to be testable at a desk.
      // For mouse input only, a press on the opposite half from the last one
      // splits instead. Touch is untouched by this: on a real panel the
      // simultaneous rule above is what fires.
      if (!other && pointerType === 'mouse') {
        const lastSide = lastMouseSideRef.current;
        if (lastSide !== null && lastSide !== side) other = lastSide;
        lastMouseSideRef.current = side;
      }

      live.set(pointerId, { frac, zone: other ? side : null });

      if (!other) return null;

      doSplit(t);
      return side;
    },
    [],
  );

  const pointerDrag = useCallback((pointerId: number, dx: number) => {
    const s = stateRef.current;
    const p = livePointersRef.current.get(pointerId);
    const t = now();
    if (!s.zones || !p || !p.zone) {
      // Merged: one shared offset. Dragging right (dx > 0) should pull earlier
      // content into view, i.e. decrease the offset.
      if (!s.zones) s.mergedOffset -= dx;
      return;
    }
    const z = s.zones.find((x) => x.id === p.zone);
    if (!z) return;
    z.offset -= dx;
    z.lastTouch = t;
    s.converging = false;
  }, []);

  const pointerUp = useCallback((pointerId: number) => {
    const s = stateRef.current;
    const live = livePointersRef.current;
    const p = live.get(pointerId);
    live.delete(pointerId);
    if (!s.zones || !p || !p.zone) return;
    const z = s.zones.find((x) => x.id === p.zone);
    if (!z) return;
    // The zone keeps "dragging" only while some other finger of its own is
    // still down — two fingers from one person must not cancel each other.
    z.dragging = [...live.values()].some((q) => q.zone === z.id);
    z.lastTouch = now();
    s.converging = false;
  }, []);

  const touchZone = useCallback((id: 'a' | 'b') => {
    const s = stateRef.current;
    if (!s.zones) return;
    const z = s.zones.find((x) => x.id === id);
    if (z) z.lastTouch = now();
  }, []);

  const scrubTo = useCallback((id: 'solo' | 'a' | 'b', offset: number) => {
    const s = stateRef.current;
    const o = optsRef.current;
    // Same space the renderer draws in — everything downstream works modulo one
    // copy width, so a scrub that lands a lap away would disagree with what is
    // on screen.
    const wrapped =
      o.copyWidth > 0 ? ((offset % o.copyWidth) + o.copyWidth) % o.copyWidth : offset;
    if (!s.zones) {
      s.mergedOffset = wrapped;
      return;
    }
    if (id === 'solo') return;
    const z = s.zones.find((x) => x.id === id);
    if (!z) return;
    z.offset = wrapped;
    z.lastTouch = now();
    s.converging = false;
  }, []);

  const zoneOf = useCallback((pointerId: number): 'a' | 'b' | null => {
    const p = livePointersRef.current.get(pointerId);
    return p ? p.zone : null;
  }, []);

  const mergeNow = useCallback(() => {
    const s = stateRef.current;
    if (!s.zones) return;
    // Adopt the most recently touched zone's position. Both zones are moving at
    // auto-scroll speed when this fires, so there is no visible discontinuity.
    const [a, b] = s.zones;
    s.mergedOffset = a.lastTouch >= b.lastTouch ? a.offset : b.offset;
    s.zones = null;
    s.converging = false;
    for (const [, p] of livePointersRef.current) p.zone = null;
    // Forget the mouse's last side, so the first click after a merge does not
    // immediately re-split against a stale reference.
    lastMouseSideRef.current = null;
  }, []);

  const setHeld = useCallback((id: 'a' | 'b' | null, held: boolean) => {
    const s = stateRef.current;
    if (!s.zones || id === null) return;
    const z = s.zones.find((x) => x.id === id);
    if (!z || z.held === held) return; // no-op unless it actually changed
    z.held = held;
    // Only a hold BEGINNING counts as activity. Refreshing lastTouch on release
    // too would restart the idle countdown every time the flag is cleared —
    // and since the caller clears it on mount and on every re-render where the
    // flag changes, the zones would never reach the idle threshold and could
    // never converge.
    if (held) {
      z.lastTouch = now();
      s.converging = false;
    }
  }, []);

  // Parsed once, not per frame.
  const zoneDebug =
    typeof window !== 'undefined' && window.location.search.indexOf('zoneDebug=1') !== -1;

  useEffect(() => {
    let raf = 0;
    let prev = now();

    const frame = () => {
      const t = now();
      // Debug hook: `?zoneDebug=1` exposes the live zone state so the split and
      // merge can be inspected directly rather than inferred from the rendered
      // DOM. Gated on the flag, so the normal path does no work here.
      if (zoneDebug) {
        const s0 = stateRef.current;
        (window as unknown as Record<string, unknown>).__zones = s0.zones
          ? s0.zones.map((z) => ({
              id: z.id,
              offset: Math.round(z.offset),
              held: z.held,
              dragging: z.dragging,
              idleMs: Math.round(t - z.lastTouch),
            }))
          : null;
        (window as unknown as Record<string, unknown>).__converging = s0.converging;
        (window as unknown as Record<string, unknown>).__pointers = livePointersRef.current.size;
      }

      const dt = Math.min(0.1, (t - prev) / 1000); // clamp so a stalled tab doesn't leap
      prev = t;

      const s = stateRef.current;
      const o = optsRef.current;
      const step = o.speed * dt * dirSign;

      if (o.disabled) {
        raf = requestAnimationFrame(frame);
        return;
      }

      if (!s.zones) {
        // A single user with an info box open freezes the banner, so the
        // bubble's tail stays on the computer it points at.
        if (!o.mergedHeld) {
          s.mergedOffset += step;
          // Same reasoning as the split case below: keep it inside one copy so
          // a long-running kiosk never accumulates a huge offset whose lap
          // count disagrees with what the renderer draws.
          if (o.copyWidth > 0) {
            s.mergedOffset = ((s.mergedOffset % o.copyWidth) + o.copyWidth) % o.copyWidth;
          }
        }
      } else {
        const [a, b] = s.zones;

        // ---- decide whether to converge ----
        // Both zones must be idle: no finger down, no open bubble, and no recent
        // touch. A single active person leaves the gap alone.
        const idleMs = o.idleMergeSec * 1000;
        const bothIdle =
          !a.dragging &&
          !b.dragging &&
          !a.held &&
          !b.held &&
          t - a.lastTouch > idleMs &&
          t - b.lastTouch > idleMs;
        s.converging = bothIdle;

        // Gap measured the short way around the loop, so convergence never
        // takes the long path when the two are near opposite ends of a copy.
        let gap = b.offset - a.offset;
        if (o.copyWidth > 0) {
          gap = ((gap % o.copyWidth) + o.copyWidth) % o.copyWidth;
          if (gap > o.copyWidth / 2) gap -= o.copyWidth;
        }

        if (bothIdle && Math.abs(gap) <= MERGE_EPSILON) {
          // Close enough that no one could see the difference — merge. Adopt
          // the more engaged zone's offset so the person who was still looking
          // at something keeps exactly what was in front of them.
          const anchor = a.held !== b.held ? (a.held ? a : b) : a.lastTouch >= b.lastTouch ? a : b;
          // Wrap it into one copy width first. `gap` above is measured the SHORT
          // way round the loop, so two halves showing identical content can sit
          // a whole lap apart in raw offset and still read as gap≈0. Adopting
          // the raw number then lands the merged banner a lap away from what
          // both people were looking at — which is the jump back to the start
          // of the timeline. The renderer works modulo copyWidth, so normalise
          // to the same space it draws in.
          s.mergedOffset =
            o.copyWidth > 0
              ? ((anchor.offset % o.copyWidth) + o.copyWidth) % o.copyWidth
              : anchor.offset;
          s.zones = null;
          s.converging = false;
          for (const [, p] of livePointersRef.current) p.zone = null;
          // Forget the mouse's last side, so the first click after a merge does
          // not immediately re-split against a stale reference.
          lastMouseSideRef.current = null;
        } else {
          // Auto-scroll both. While converging, whoever is NOT holding travels
          // to whoever is — so the engaged person's view never slides away.
          let aStep = step;
          let bStep = step;
          if (bothIdle) {
            // Close the gap as a distance per frame, not as a speed multiplier.
            // Nudging each zone's speed by a percentage sounds equivalent but is
            // not: the correction stays at full strength as the gap shrinks, so
            // it carries straight through the meeting point and the two overrun
            // each other instead of settling.
            //
            // Rate scales with the distance still to cover — brisk while far
            // apart, easing off as they close — and is clamped to what is
            // actually left, so the final frame lands exactly on zero.
            const remaining = Math.abs(gap);
            const t01 = Math.min(1, remaining / CONVERGE_FULL_GAP);
            const pxPerSec = o.speed * (CONVERGE_RATE_MIN + (CONVERGE_RATE_MAX - CONVERGE_RATE_MIN) * t01);
            const move = Math.min(pxPerSec * dt, remaining);
            const dir = Math.sign(gap);

            // How the correction is split between the two halves. `aShare` is
            // the fraction of the travel zone A absorbs; B absorbs the rest.
            // 0.5 is "meet in the middle"; 1 means A does all the moving and B
            // holds its content perfectly still.
            // Weight the correction by how recently each half was touched. An
            // exponential on the difference keeps this smooth — no threshold,
            // so there is no pair of touches straddling a cliff that flips the
            // behaviour.
            //
            // diff > 0 means A was touched more recently, so A should move
            // LESS. w is 1 when the two are equally recent (even split) and
            // falls toward 0 as they diverge (the staler half takes it all).
            //
            // Reading an info box needs no case here: `held` blocks convergence
            // outright while the box is open (see bothIdle), so this code only
            // runs once both boxes are shut. Any interaction inside a box —
            // paging through images, or closing it — arms the idle timer and
            // stamps lastTouch, so an active reader's half arrives here as the
            // fresher one and the weighting holds it.
            const diff = a.lastTouch - b.lastTouch;
            const w = Math.pow(2, -Math.abs(diff) / RECENCY_HALF_LIFE_MS);
            const aShare = diff > 0 ? w / 2 : 1 - w / 2;
            aStep = step + dir * move * aShare;
            bStep = step - dir * move * (1 - aShare);
          }
          // A dragging zone follows the finger; a held zone (bubble open) stays
          // put so the bubble's tail keeps pointing at its computer. The other
          // zone keeps scrolling — that independence is the entire point, and
          // freezing it would recreate the very problem this feature removes.
          //
          // The offsets live on a loop of one copy width, so a free zone
          // running past a held one simply laps it; `gap` is always measured
          // the short way round and stays bounded by half a copy.
          if (!a.dragging && !a.held) a.offset += aStep;
          if (!b.dragging && !b.held) b.offset += bStep;

          // Keep both offsets inside one copy width. They grow without bound
          // otherwise, and a zone that sits still (bubble open) while the other
          // scrolls on will fall whole laps behind. Everything downstream —
          // the renderer, the gap, the merge — works modulo copyWidth, so laps
          // carry no meaning and only make the raw numbers disagree with what
          // is on screen. Shift BOTH by the same amount so their relative
          // distance, the thing convergence actually acts on, is untouched.
          if (o.copyWidth > 0) {
            const lap = Math.floor(a.offset / o.copyWidth) * o.copyWidth;
            if (lap !== 0) {
              a.offset -= lap;
              b.offset -= lap;
            }
          }
        }
      }

      // Publish once per frame. Comparing before setting avoids a re-render
      // when nothing the renderer cares about actually changed.
      setPublished((prevPub) => {
        const sc = stateRef.current;
        const zonesSame =
          (prevPub.zones === null && sc.zones === null) ||
          (prevPub.zones !== null &&
            sc.zones !== null &&
            prevPub.zones[0].offset === sc.zones[0].offset &&
            prevPub.zones[1].offset === sc.zones[1].offset &&
            prevPub.zones[0].dragging === sc.zones[0].dragging &&
            prevPub.zones[1].dragging === sc.zones[1].dragging &&
            prevPub.zones[0].held === sc.zones[0].held &&
            prevPub.zones[1].held === sc.zones[1].held);
        if (zonesSame && prevPub.mergedOffset === sc.mergedOffset && prevPub.converging === sc.converging) {
          return prevPub;
        }
        return {
          zones: sc.zones ? [{ ...sc.zones[0] }, { ...sc.zones[1] }] : null,
          mergedOffset: sc.mergedOffset,
          converging: sc.converging,
        };
      });

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [dirSign, zoneDebug]);

  return {
    zones: published.zones,
    mergedOffset: published.mergedOffset,
    converging: published.converging,
    pointerDown,
    pointerDrag,
    pointerUp,
    zoneOf,
    setHeld,
    touchZone,
    scrubTo,
    mergeNow,
  };
}
