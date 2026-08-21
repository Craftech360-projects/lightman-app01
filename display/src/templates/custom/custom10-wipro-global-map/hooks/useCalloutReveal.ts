import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { portraitPins } from '../data/portraitPins';

/**
 * Staged reveal of a location's callout cards.
 *
 * `portrait.svg` is annotated by `scripts/annotate-callout-cards.py`: every
 * callout path carries `data-card="<id>-<n>"` and `data-part="line|frame|ink"`.
 * This hook supplies the per-element numbers that annotation cannot know —
 * where each card should scale from and how long its leader line is — and then
 * drives the reveal by toggling two classes. The choreography itself lives in
 * PortraitMap.css.
 *
 * Toggling classes rather than re-rendering is deliberate: the artwork is
 * injected once with `dangerouslySetInnerHTML` and never re-created, so React
 * does not own these nodes and a state change would only make it re-inject
 * 2 MB of markup to flip a couple of attributes.
 */

/**
 * Total retract time. Must cover the longest exit in PortraitMap.css — the
 * leader line, at 80ms delay + 160ms.
 */
const EXIT_MS = 240;

/**
 * How far a card travels as it arrives, in viewBox units (the artboard is
 * 387 wide). Small on purpose: enough to read as sliding out of the pin rather
 * than inflating in place, not so much that it looks flung.
 */
const TRAVEL = 3;

const PIN_BY_ID = new Map(portraitPins.map((p) => [p.id, p]));

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function useCalloutReveal(
  rootRef: RefObject<HTMLDivElement | null>,
  activeId: string | null,
) {
  /** All callout paths of a location, keyed by location id. */
  const byOwnerRef = useRef(new Map<string, SVGElement[]>());
  /** The 15 pin glyphs, keyed by location id, so the held one can be marked. */
  const pinsRef = useRef(new Map<string, SVGElement>());
  /** Which location is currently revealed, so its exit can be started. */
  const liveRef = useRef<string | null>(null);
  /** Pending exit timers, keyed by location id, so a re-press can cancel one. */
  const exitTimersRef = useRef(new Map<string, number>());

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<SVGElement>('[data-card]'));
    if (nodes.length === 0) return;

    const pins = new Map<string, SVGElement>();
    for (const el of root.querySelectorAll<SVGElement>('[data-pin]')) {
      const id = el.getAttribute('data-pin');
      if (id) pins.set(id, el);
    }
    pinsRef.current = pins;

    // getBBox() reports an empty rect for a `display: none` element and every
    // callout starts hidden, so lay them out for the length of this pass. They
    // are only `visibility: hidden`, and this is a layout effect, so the frame
    // is never painted in this state.
    root.setAttribute('data-measuring', '');
    try {
      const byCard = new Map<string, SVGElement[]>();
      const byOwner = new Map<string, SVGElement[]>();
      for (const el of nodes) {
        const card = el.getAttribute('data-card');
        const owner = el.getAttribute('data-callout');
        if (!card || !owner) continue;
        push(byCard, card, el);
        push(byOwner, owner, el);
      }
      byOwnerRef.current = byOwner;

      for (const [card, els] of byCard) {
        const split = card.lastIndexOf('-');
        const pin = PIN_BY_ID.get(card.slice(0, split));
        const index = Number(card.slice(split + 1));
        if (!pin || Number.isNaN(index)) continue;

        // A card grows from the point where its leader line lands on it — the
        // spot on the outline closest to the pin the visitor is holding. Every
        // path of the card is given that same origin, which is what makes them
        // scale as one rigid card without being wrapped in a group. Wrapping
        // was not an option: the callout paths are interleaved with map
        // geometry, and four of them sit inside masked or partly transparent
        // groups they would lose by being moved.
        const frame = els.find((el) => el.getAttribute('data-part') === 'frame');
        const box = (frame ?? els[0]) as SVGGraphicsElement;
        const b = box.getBBox();
        const ox = clamp(pin.x, b.x, b.x + b.width);
        const oy = clamp(pin.y, b.y, b.y + b.height);

        // The card starts a short way back down its own leader line and slides
        // out to rest. The anchor above already sits on the pin side of the
        // card, so the direction from the card's middle towards it is the
        // direction the card came from. Where the pin falls inside the card's
        // own box the two points can coincide; then there is no meaningful
        // direction and the card simply scales up in place.
        const cx = b.x + b.width / 2;
        const cy = b.y + b.height / 2;
        const vx = ox - cx;
        const vy = oy - cy;
        const vlen = Math.hypot(vx, vy);
        const dx = vlen > 0.01 ? (vx / vlen) * TRAVEL : 0;
        const dy = vlen > 0.01 ? (vy / vlen) * TRAVEL : 0;

        for (const el of els) {
          el.style.setProperty('--ox', `${ox}px`);
          el.style.setProperty('--oy', `${oy}px`);
          el.style.setProperty('--dx', `${dx}px`);
          el.style.setProperty('--dy', `${dy}px`);
          el.style.setProperty('--i', String(index));
          // Some country tints and badges are authored semi-transparent. The
          // fade has to end at the value the artwork asks for, not at 1, or
          // holding a pin would render them heavier than the design.
          const own = el.getAttribute('opacity');
          if (own) el.style.setProperty('--o', own);

          if (el.getAttribute('data-part') !== 'line') continue;
          const path = el as SVGPathElement;
          const len = path.getTotalLength();
          if (!len) continue;
          // Figma traces these elbows in whichever direction it pleases, so the
          // sign is chosen per line: a positive dash offset draws from the
          // path's start, a negative one from its end.
          //
          // The end to grow *towards* is the card, not the end to grow away
          // from is the pin — those sound equivalent and are not. Where a
          // location has several cards the lines form a tree, and a branch
          // never touches the pin at all: it runs from the shared spine out to
          // its own card, so its pin-most end is a junction in mid-air. Judging
          // by the pin draws USA's top card inward, back down its own branch.
          // Measuring against the card's anchor is right for a branch and a
          // trunk alike.
          const start = path.getPointAtLength(0);
          const end = path.getPointAtLength(len);
          const startIsFarSide =
            Math.hypot(start.x - ox, start.y - oy) >
            Math.hypot(end.x - ox, end.y - oy);
          el.style.setProperty('--dash', `${len}px`);
          el.style.setProperty('--dash-from', `${startIsFarSide ? len : -len}px`);
        }
      }
    } finally {
      root.removeAttribute('data-measuring');
    }
  }, [rootRef]);

  // ---- Measure once, at mount ----
  useLayoutEffect(() => {
    measure();
  }, [measure]);

  const cancelExit = useCallback((id: string) => {
    const timer = exitTimersRef.current.get(id);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    exitTimersRef.current.delete(id);
    for (const el of byOwnerRef.current.get(id) ?? []) {
      el.classList.remove('is-exiting');
    }
  }, []);

  const beginExit = useCallback((id: string) => {
    const els = byOwnerRef.current.get(id);
    if (!els) return;
    cancelExit(id);
    for (const el of els) {
      el.classList.remove('is-live');
      el.classList.add('is-exiting');
    }
    exitTimersRef.current.set(id, window.setTimeout(() => {
      exitTimersRef.current.delete(id);
      for (const el of els) el.classList.remove('is-exiting');
    }, EXIT_MS));
  }, [cancelExit]);

  // ---- Drive the reveal ----
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const previous = liveRef.current;
    liveRef.current = activeId;
    if (previous && previous !== activeId) {
      beginExit(previous);
      pinsRef.current.get(previous)?.classList.remove('is-held');
    }
    if (!activeId) return;

    // Re-measure if the artwork was rebuilt underneath us — the cached nodes
    // would then be detached, and marking them would silently reveal nothing.
    // `StaticArtwork` is memoised precisely so this cannot happen, but a
    // reveal that quietly does nothing is a bad way to find out otherwise.
    let els = byOwnerRef.current.get(activeId);
    if (!els || !els[0].isConnected) {
      measure();
      els = byOwnerRef.current.get(activeId);
    }

    // Mark the held pin so it swells under the finger. The class only changes
    // two custom properties; the pop animation itself is never interrupted, so
    // the glyph eases up from wherever it is rather than jumping.
    pinsRef.current.get(activeId)?.classList.add('is-held');
    if (!els) return;
    cancelExit(activeId);

    // Strip both classes, let the browser see the hidden state, then re-apply.
    // Without that flush a pin pressed again while it is still fading out would
    // keep its half-finished animation instead of replaying from the start.
    for (const el of els) el.classList.remove('is-live', 'is-exiting');
    void root.getBoundingClientRect();
    for (const el of els) el.classList.add('is-live');
  }, [activeId, rootRef, beginExit, cancelExit, measure]);

  // ---- Cleanup ----
  useEffect(() => {
    const timers = exitTimersRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);
}
