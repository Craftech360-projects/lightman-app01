import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useLightingSignals } from '@/hooks/useLightingSignal';
import { config } from '@/lib/config';
import computersSvg from './svg/computers.svg';
// Same artwork with the dotted-texture layer removed (4805 paths). The legend
// overlay is a still image, so drawing it from the full artwork would freeze a
// patch of the dot grid inside the moving one; this variant lets the animated
// dot layer supply the texture instead.
import computersNoDotsSvg from './svg/computers-nodots.svg';
import { HOTSPOTS, SVG_VIEWBOX } from './data/hotspots';
import type { HotspotDef } from './data/hotspots';
import { COMPUTERS, DEFAULT_CATEGORY_COLORS, UNCATEGORIZED, categoryKey } from './data/computers';
import { InfoBubble } from './InfoBubble';
import { useZones, ZONE_SPLIT } from './useZones';
import type { ComputerHotspot, ComputersConfig } from './types';

// ==========================================
// custom11-computers — auto-scrolling SVG banner
//
// Fits a wide SVG (native 1712×321) to the display HEIGHT. Because the fitted
// width is wider than the screen, the banner auto-scrolls horizontally and
// loops seamlessly: two identical copies sit side by side and the track
// translates by exactly one copy width, so the end flows straight into the
// start with no gap. Speed is resolution-independent — the copy width is
// derived from the measured display height and the SVG's native aspect ratio,
// and the animation duration is copyWidth / speed.
//
// Each computer in the artwork has a "+" circle marker (positions baked into
// data/hotspots.ts). Tapping one pauses the scroll and opens an InfoBubble
// with admin-configured sections/images/captions for that computer. Tapping
// outside — or `bubbleTimeoutSec` of inactivity — closes it and resumes.
//
// Two pieces of chrome are baked into the artwork but must NOT scroll away: the
// vertical "Chronicle of Innovation" title on the left edge, and the category
// legend row near the bottom. Both are drawn as outlined paths inside the SVG
// (there is no text layer to lift out), so instead of editing the artwork we
// cover them on each scrolling copy and re-draw the same regions from the same
// SVG as static overlays. See PINNED_REGIONS.
//
// ---- two-person mode (cfg.multiUser) ----
//
// On a large screen two visitors can use the banner at once. When two fingers
// are down on opposite halves at the same moment, the screen splits into two
// fixed halves, each with its own scroll offset and its own info bubble, so
// neither person waits on the other. The zones rejoin on their own once both go
// idle — see useZones.ts, which does the merge by nudging one zone's SPEED
// rather than moving its position, so nothing ever visibly jumps.
//
// Off by default; the single-user banner is unchanged.
// ==========================================

interface ComputersTemplateProps {
  config: ComputersConfig;
  instanceId: string;
}

const DEFAULT_SPEED = 60; // px/sec
const DEFAULT_BG = '#606AA5'; // the SVG's own background color
const DEFAULT_BUBBLE_TIMEOUT_SEC = 30;
const SVG_ASPECT = SVG_VIEWBOX.width / SVG_VIEWBOX.height;

// Artwork regions that stay put while the banner scrolls, in SVG viewBox coords
// (0 0 1712 321). Bounds measured by rasterising the artwork and finding where
// the ink actually falls: the title's two type bands run x 18..44 (the first
// computer's own box starts at x 57.4, so 52 clears the text without clipping
// it); the legend's swatch row is y 285..295, spanning x 57..830.
//
// `redraw` is how the region is re-shown once the artwork's own copy is masked
// off. 'crop' re-draws that slice of the SVG, opaque, so the moving artwork is
// hidden behind it — used for the legend.
type PinnedRegion = {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  redraw: 'crop';
};

// Covers the swatch row and its labels (ink runs y 285.5..296.0), with margin.
const PINNED_REGIONS: PinnedRegion[] = [
  { key: 'legend', x: 0, y: 283, w: 845, h: 16, redraw: 'crop' },
];

// The swatch row within that region, as a fraction of the region's height. The
// crop is a still image and carries the artwork's own dot grid; a moving dot
// layer is painted back over it everywhere OUTSIDE this row, so no frozen dots
// remain beside the travelling ones. Trimming the region itself to dodge the
// grid was tried first and clipped the swatches — the dot rows at y 285.26 and
// 295.00 straddle the row rather than framing it.

// ---- the fixed title panel on the left edge ----
//
// The title sits on a band of the banner's own violet with the wordmark drawn
// on top from a transparent PNG. The scrolling track is inset to start where
// this band ends, so computers travel up to its edge rather than sliding all
// the way underneath it.
//
// Panel width and fade are pinned by two hard constraints, in SVG units:
//   panel - fade >= 44.5   the opaque part must cover the artwork's own title
//   panel + fade <= 58.62  the fade must finish before the first year ("1981")
// Those leave a single workable pair; at the previous 60/26 the panel reached
// well past 58.62 and swallowed that year label completely.
const TITLE_PANEL_W = 51.5; // SVG viewBox units
const TITLE_FADE_W = 7;

// ---- dotted background texture ----
//
// The artwork's backdrop is a uniform grid of 0.41-unit squares in #C4A88C,
// pitch 10.97 x 9.74, first dot at (11.68, 12.54). The fixed panel paints the
// same grid itself (and scrolls it in step with the banner) so the texture runs
// unbroken across the join instead of stopping where the track is inset.
// Rendered at banner scale the artwork's dots are heavily antialiased — they
// cover only ~0.22% of pixels and land around rgb(145,136,152) rather than the
// full #C4A88C. Drawing a crisp dot here would read much stronger than the
// banner's own texture, so the mark is softened to match.
// Calibrated against the artwork rendered at the same scale, measuring each dot
// as a connected blob in a dots-only band: the reference is ~4.2 px per dot
// (≈2.05px square) peaking at rgb(159,145,149), i.e. #C4A88C composited at
// alpha ≈0.63 over the violet. The gradient's soft edge dilutes the mark, so the
// stated alpha runs a little above that to land on the measured peak.
const DOT_HEX = '#C4A88C'; // the artwork's own dot colour
const DOT_SIZE = 0.41;
const DOT_PITCH_X = 10.97;
const DOT_PITCH_Y = 9.74;
const DOT_ORIGIN_X = 11.68;
const DOT_ORIGIN_Y = 12.54;
// The artwork clips its dot texture to this box (mask0 in the SVG), so the top
// and bottom edges of the banner carry no dots. The CSS grid tiles the whole
// element, so it must be clipped to match — otherwise extra rows appear above
// and below the artwork's, which reads as a broken grid at the edges.
const DOT_CLIP_TOP = 3.91;
const DOT_CLIP_BOTTOM = 306.74;

// Transparent PNG of the vertical "Chronicle of Innovation" wordmark (white
// text, alpha background). Native 94x588, ink filling essentially the whole file.
const TITLE_OVERLAY_SRC = '/display/Text wipro.png';
const TITLE_OVERLAY_ASPECT = 94 / 588; // w/h — keep the asset's own proportions

// Where the artwork's own title sits, as a fraction of banner height (measured:
// ink runs y 39.8..249.8 of 321). The wordmark is fitted to this band so it
// lands where the original did instead of stretching the full height.
const TITLE_BAND_TOP = 39.8 / SVG_VIEWBOX.height;
const TITLE_BAND_BOTTOM = 249.8 / SVG_VIEWBOX.height;

// The PNG's glyphs are set tighter than the artwork's, so filling the band edge
// to edge renders the wordmark noticeably larger than the original. Scale it
// down and keep it centred on the band.
const TITLE_OVERLAY_SCALE = 0.86;

// ---- two-person mode ----
//
// The screen splits the instant two fingers are down on opposite halves at the
// same time — see useZones.ts. There is no separation threshold and no time
// window to tune here: "both currently touching" is the whole condition.
//
// Seconds both zones must be idle before they start converging.
const DEFAULT_IDLE_MERGE_SEC = 30;
// How long the split/merge transition runs. The halves travel a quarter of the
// screen each, so this needs long enough to be legible as movement — at 420ms
// the earlier, much smaller version read as an instant re-layout — while still
// handing control to the arriving person promptly.
const SPLIT_ANIM_MS = 620;
// A drag must exceed this many px before it counts as a scroll rather than a
// tap — below it, the gesture opens the computer under the finger.
const DRAG_THRESHOLD_PX = 8;

interface Obstruction {
  x0: number;
  x1: number;
  yBottom: number;
}

interface OpenBubble {
  hotspot: ComputerHotspot;
  color: string;
  anchorX: number;
  anchorY: number;
  obstruction: Obstruction | null;
}

// Viewport position of a marker's "+" — the point the bubble tail aims at.
// When the hotspot has a tight computer box, the button spans the whole box, so
// the "+" is at its position WITHIN the box, not the box centre.
function markerAnchor(def: HotspotDef | null, rect: DOMRect) {
  if (def && def.box) {
    return {
      x: rect.left + ((def.cx - def.box[0]) / def.box[2]) * rect.width,
      y: rect.top + ((def.cy - def.box[1]) / def.box[3]) * rect.height,
    };
  }
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

// The "+" anchor plus, if the hotspot declares a fixed artwork element above it
// (`def.above`), that element's rectangle in the SAME viewport px, so the bubble
// can slide clear of it. Scale comes from the tapped box, so it stays correct
// regardless of the banner's scroll position.
function markerGeom(def: HotspotDef | null, rect: DOMRect): { x: number; y: number; obstruction: Obstruction | null } {
  const a = markerAnchor(def, rect);
  if (def && def.box && def.above) {
    const scale = rect.width / def.box[2]; // px per SVG unit (uniform fit)
    return {
      x: a.x,
      y: a.y,
      obstruction: {
        x0: a.x + (def.above[0] - def.cx) * scale,
        x1: a.x + (def.above[1] - def.cx) * scale,
        yBottom: a.y + (def.above[2] - def.cy) * scale,
      },
    };
  }
  return { x: a.x, y: a.y, obstruction: null };
}

export function ComputersTemplate(props: ComputersTemplateProps) {
  const cfg = props.config || {};
  const speed = typeof cfg.speed === 'number' && cfg.speed > 0 ? cfg.speed : DEFAULT_SPEED;
  const direction = cfg.direction === 'right' ? 'right' : 'left';
  const backgroundColor = cfg.backgroundColor || DEFAULT_BG;
  const bubbleTimeoutMs =
    (typeof cfg.bubbleTimeoutSec === 'number' && cfg.bubbleTimeoutSec > 0
      ? cfg.bubbleTimeoutSec
      : DEFAULT_BUBBLE_TIMEOUT_SEC) * 1000;
  // Two-person mode is opt-in: existing deployments keep the single-user
  // banner until an admin turns it on. `?multiUser=1` forces it for testing.
  const multiUser =
    cfg.multiUser === true ||
    (typeof window !== 'undefined' && window.location.search.indexOf('multiUser=1') !== -1);
  // `?idleMergeSec=N` shortens the convergence wait for testing — 30s of idle
  // is impractical to exercise by hand or in a browser test.
  const idleMergeOverride =
    typeof window !== 'undefined'
      ? Number(new URLSearchParams(window.location.search).get('idleMergeSec'))
      : NaN;
  const idleMergeSec =
    Number.isFinite(idleMergeOverride) && idleMergeOverride > 0
      ? idleMergeOverride
      : typeof cfg.idleMergeSec === 'number' && cfg.idleMergeSec > 0
        ? cfg.idleMergeSec
        : DEFAULT_IDLE_MERGE_SEC;

  const deviceId = config().deviceId;
  const { setStatus } = useHeartbeat({
    deviceId,
    templateType: 'custom11-computers',
    instanceId: props.instanceId,
    enabled: Boolean(deviceId),
  });

  const containerRef = useRef<HTMLDivElement>(null);

  // Measure the container in pixels so image sizing never depends on a
  // percentage-height chain (which collapses through flex items).
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize((prev) => (prev.w === r.width && prev.h === r.height ? prev : { w: r.width, h: r.height }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    if (size.h > 0) setStatus('playing');
  }, [size.h, setStatus]);

  // ---- resolved hotspot content, keyed by plus-icon (marker) index ----
  // Computer names/categories/sections are HARDCODED (data/computers.ts); the
  // admin config only supplies uploaded media (cfg.content), an optional marker
  // override, and per-category colours (cfg.categoryColors). Build one
  // ComputerHotspot per mapped marker by merging the two.
  const resolvedByMarker = useMemo(() => {
    const catColors = { ...DEFAULT_CATEGORY_COLORS, ...(cfg.categoryColors || {}) };
    const content = cfg.content || {};
    const map = new Map<number, { hotspot: ComputerHotspot; color: string }>();
    for (const comp of COMPUTERS) {
      const c = content[comp.id] || {};
      // A computer may claim several markers (same machine shown in more than one
      // place), so normalise to an array of marker indices.
      const rawMarker = c.marker !== undefined ? c.marker : comp.defaultMarker;
      const markers = Array.isArray(rawMarker) ? rawMarker : [rawMarker];
      const images = c.images || {};
      const sections = comp.sections.map((label, i) => ({
        id: `${comp.id}-s${i}`,
        label,
        items: images[label] || [],
      }));
      const color = catColors[categoryKey(comp.category)] || DEFAULT_CATEGORY_COLORS[UNCATEGORIZED];
      // Lutron signal doubles as the BACnet object instance; only positive
      // integers are meaningful, so anything else is treated as "no light".
      const signal = typeof c.signal === 'number' && Number.isInteger(c.signal) && c.signal >= 0
        ? c.signal
        : undefined;
      for (const marker of markers) {
        if (typeof marker !== 'number' || marker < 0 || marker >= HOTSPOTS.length) continue;
        // Last computer claiming a marker wins (admin should avoid collisions).
        map.set(marker, {
          hotspot: { index: marker, title: comp.name, category: comp.category, sections, signal },
          color,
        });
      }
    }
    return map;
  }, [cfg.content, cfg.categoryColors]);

  // Debug overlay (`?debugHotspots=1`) — show rings on ALL 38 markers to
  // verify alignment against the artwork.
  const debugHotspots = typeof window !== 'undefined'
    && window.location.search.indexOf('debugHotspots=1') !== -1;

  // Clickable markers: any marker with a mapped computer (or all in debug).
  const activeDefs = useMemo(
    () => HOTSPOTS.filter((d) => resolvedByMarker.has(d.index) || debugHotspots),
    [resolvedByMarker, debugHotspots],
  );

  // Distance (in SVG units) from each clickable marker to the nearest OTHER
  // computer — measured against ALL markers, not just the ones with content, so
  // the tap area can never stretch across a neighbouring computer even if that
  // neighbour has no content. Each computer's tap area grows toward this bound
  // so tapping anywhere on the computer (not just the tiny "+") opens it.
  const nearestByIndex = useMemo(() => {
    const m = new Map<number, number>();
    for (const a of activeDefs) {
      let nearest = Infinity;
      for (const b of HOTSPOTS) {
        if (b.index === a.index) continue;
        const d = Math.hypot(a.cx - b.cx, a.cy - b.cy);
        if (d < nearest) nearest = d;
      }
      m.set(a.index, nearest);
    }
    return m;
  }, [activeDefs]);

  // ---- bubble state ----
  //
  // Keyed by zone, so each person's open computer is independent: person A
  // reading about the 1985 machine does not close or move person B's bubble.
  // 'solo' is the merged (single-user) banner's key, so the same code path
  // serves both modes.
  type BubbleKey = 'solo' | 'a' | 'b';
  const [openMap, setOpenMap] = useState<Partial<Record<BubbleKey, OpenBubble>>>({});
  const idleTimersRef = useRef<Partial<Record<BubbleKey, ReturnType<typeof setTimeout>>>>({});
  // The tapped button + its hotspot def, kept so we can re-anchor the tail
  // after the banner freezes. Per-zone for the same reason as openMap.
  const openTargetRef = useRef<Partial<Record<BubbleKey, HTMLElement>>>({});
  const openDefRef = useRef<Partial<Record<BubbleKey, HotspotDef>>>({});
  const anchorCorrectedRef = useRef<Partial<Record<BubbleKey, boolean>>>({});

  // The zone engine is created further down (it needs measurements taken
  // after this point), but callbacks up here have to reach it. A ref keeps
  // that indirection explicit rather than reordering the whole component.
  const zoneEngineRef = useRef<ReturnType<typeof useZones> | null>(null);

  const closeBubble = useCallback((key: BubbleKey) => {
    const timer = idleTimersRef.current[key];
    if (timer) clearTimeout(timer);
    delete idleTimersRef.current[key];
    setOpenMap((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const armIdleTimer = useCallback((key: BubbleKey) => {
    const timer = idleTimersRef.current[key];
    if (timer) clearTimeout(timer);
    idleTimersRef.current[key] = setTimeout(() => closeBubble(key), bubbleTimeoutMs);
    // Interacting inside a box — paging through images, or opening it — is
    // engagement with that half, so tell the engine too. Without this the
    // zone's recency would date from the press that opened the box, and a
    // visitor who read for a minute would count as the STALER half and have
    // their view pulled away at the merge.
    if (key === 'a' || key === 'b') zoneEngineRef.current?.touchZone(key);
  }, [closeBubble, bubbleTimeoutMs]);

  useEffect(() => () => {
    for (const t of Object.values(idleTimersRef.current)) {
      if (t) clearTimeout(t);
    }
  }, []);

  const openBubble = useCallback(
    (key: BubbleKey, hotspot: ComputerHotspot, color: string, def: HotspotDef, target: HTMLElement) => {
      openTargetRef.current[key] = target;
      openDefRef.current[key] = def;
      anchorCorrectedRef.current[key] = false;
      const g = markerGeom(def, target.getBoundingClientRect());
      setOpenMap((prev) => ({
        ...prev,
        [key]: { hotspot, color, anchorX: g.x, anchorY: g.y, obstruction: g.obstruction },
      }));
      armIdleTimer(key);
    },
    [armIdleTimer],
  );

  // Opening the bubble pauses that zone's scroll, but the freeze lands a frame
  // or two after the tap — long enough on slow kiosk GPUs for the "+" to keep
  // sliding, leaving the tail pointing at empty space. Once the banner has
  // frozen, re-measure the icon on the next frame and snap the anchor (and
  // therefore the tail) back onto it. Runs once per open, per zone.
  const openKeys = Object.keys(openMap).join(',');
  useLayoutEffect(() => {
    const raf = requestAnimationFrame(() => {
      for (const k of Object.keys(openMap) as BubbleKey[]) {
        if (anchorCorrectedRef.current[k]) continue;
        const el = openTargetRef.current[k];
        if (!el) continue;
        anchorCorrectedRef.current[k] = true;
        const g = markerGeom(openDefRef.current[k] ?? null, el.getBoundingClientRect());
        setOpenMap((prev) => {
          const cur = prev[k];
          if (!cur) return prev;
          if (Math.abs(cur.anchorX - g.x) <= 0.5 && Math.abs(cur.anchorY - g.y) <= 0.5) return prev;
          return { ...prev, [k]: { ...cur, anchorX: g.x, anchorY: g.y, obstruction: g.obstruction } };
        });
      }
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKeys]);

  // ---- Lutron fixtures ----
  //
  // Driven from openMap rather than from the open/close callbacks, so every way
  // a bubble can appear or vanish is covered by construction: taps, tap-away,
  // the idle timeout, both zones open at once, and the a/b → solo promotion at
  // the zone merge (where the same bubble survives under a new key, and the lit
  // set is therefore unchanged — no pointless blink).
  const litSignals = useMemo(() => {
    const s = new Set<number>();
    for (const bubble of Object.values(openMap)) {
      const signal = bubble?.hotspot.signal;
      if (typeof signal === 'number') s.add(signal);
    }
    return s;
  }, [openMap]);

  useLightingSignals(litSignals);

  // One copy fitted to the display height.
  const copyWidth = size.h * SVG_ASPECT;

  // Preview/testing helper: `?openHotspot=N` auto-opens a bubble on load.
  useEffect(() => {
    if (!(size.h > 0)) return;
    const m = window.location.search.match(/openHotspot=(\d+)/);
    if (!m) return;
    const idx = parseInt(m[1], 10);
    const content = resolvedByMarker.get(idx);
    const def = HOTSPOTS.find((h) => h.index === idx);
    if (content && def) {
      setOpenMap({
        solo: {
          hotspot: content.hotspot,
          color: content.color,
          anchorX: (def.cx / SVG_VIEWBOX.width) * copyWidth,
          anchorY: (def.cy / SVG_VIEWBOX.height) * size.h,
          obstruction: def.above
            ? {
                x0: (def.above[0] / SVG_VIEWBOX.width) * copyWidth,
                x1: (def.above[1] / SVG_VIEWBOX.width) * copyWidth,
                yBottom: (def.above[2] / SVG_VIEWBOX.height) * size.h,
              }
            : null,
        },
      });
      armIdleTimer('solo');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.h > 0]);
  // Only scroll when the fitted banner is actually wider than the screen.
  const shouldScroll = copyWidth > 0 && size.w > 0 && copyWidth > size.w + 1;
  const durationSec = speed > 0 ? copyWidth / speed : 0;

  // ---- two-person zones ----
  //
  // The engine owns both offsets and the merge. In single-user mode it still
  // runs but never splits, and the banner keeps using its CSS animation — so
  // the default deployment is byte-for-byte the behaviour it had before.
  const zoneEngine = useZones({
    speed,
    direction,
    copyWidth,
    idleMergeSec,
    disabled: !multiUser || !shouldScroll,
    // While merged, the engine drives the banner, so the freeze that used to
    // come from pausing the CSS animation has to be told to it directly.
    mergedHeld: Boolean(openMap.solo),
  });
  zoneEngineRef.current = zoneEngine;
  const splitActive = multiUser && shouldScroll && zoneEngine.zones !== null;

  // A zone freezes only for its OWN bubble. This is what stops one person's tap
  // from halting the other person's banner.
  const zoneFrozen = (key: BubbleKey) => Boolean(openMap[key]);

  // The mirror of the split-time migration: when the zones merge, only 'solo'
  // is rendered, so a bubble still open under 'a' or 'b' would vanish. Move the
  // surviving one across. (Both zones being idle is a merge precondition, so at
  // most one bubble can normally be open here; if somehow both are, the
  // most recently opened wins.)
  const zonesActive = zoneEngine.zones !== null;

  // Drives the divider's sweep-in / fade-out. The zones themselves appear and
  // disappear instantly (the offsets must stay exact); only the divider is
  // animated, which is what actually reads as "the screen just split".
  const [splitAnim, setSplitAnim] = useState<'in' | 'out' | null>(null);
  const splitAnimFirstRunRef = useRef(true);
  useEffect(() => {
    // Skip the mount pass, or the banner would fade in once on first load as
    // though it had just merged.
    if (splitAnimFirstRunRef.current) {
      splitAnimFirstRunRef.current = false;
      return;
    }
    setSplitAnim(zonesActive ? 'in' : 'out');
    const id = setTimeout(() => setSplitAnim(null), SPLIT_ANIM_MS);
    return () => clearTimeout(id);
  }, [zonesActive]);

  // Per-finger drag bookkeeping. Keyed by pointerId so several fingers — two
  // people, or one person using two hands — are tracked independently and
  // concurrently. Nothing here is shared between pointers.
  //
  // Declared here, above every effect and handler that touches it: a `const`
  // read before its declaration is a temporal-dead-zone ReferenceError, and
  // React swallows those silently inside event handlers.
  const dragStateRef = useRef<
    Map<
      number,
      {
        startX: number;
        lastX: number;
        moved: boolean;
        /** bubble this press opened, so a drag can dismiss it again */
        openedKey?: BubbleKey;
      }
    >
  >(new Map());

  // A computer that was tapped by the very press that split the screen. It has
  // to be opened after the zones render, because the button that was pressed
  // belonged to the pre-split tree and is gone by then.
  const pendingOpenRef = useRef<{ zone: 'a' | 'b'; marker: number; pointerId: number } | null>(null);
  useLayoutEffect(() => {
    const p = pendingOpenRef.current;
    if (!p || !zonesActive) return;
    pendingOpenRef.current = null;
    const hit = resolvedByMarker.get(p.marker);
    const def = HOTSPOTS.find((h) => h.index === p.marker);
    if (!hit || !def) return;
    // Find the same marker inside the freshly rendered zone and anchor to it,
    // so the card's tail points at the computer the person actually touched.
    const half = p.zone === 'a' ? 0 : 1;
    const btns = document.querySelectorAll<HTMLElement>(`button[data-marker="${p.marker}"]`);
    let target: HTMLElement | null = null;
    for (const b of btns) {
      const r = b.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const inHalf = half === 0 ? cx < size.w * ZONE_SPLIT : cx >= size.w * ZONE_SPLIT;
      if (inHalf && r.width > 0) {
        target = b;
        break;
      }
    }
    if (!target) return;
    openBubble(p.zone, hit.hotspot, hit.color, def, target);
    const st = dragStateRef.current.get(p.pointerId);
    if (st) st.openedKey = p.zone;
  }, [zonesActive, resolvedByMarker, size.w, openBubble]);

  const prevZonesActiveRef = useRef(zonesActive);
  useEffect(() => {
    const was = prevZonesActiveRef.current;
    prevZonesActiveRef.current = zonesActive;
    if (was === zonesActive || zonesActive) return;
    setOpenMap((prev) => {
      const survivor = prev.b ?? prev.a;
      if (!survivor) return prev;
      const from: BubbleKey = prev.b ? 'b' : 'a';
      const next: typeof prev = { solo: survivor };
      openTargetRef.current.solo = openTargetRef.current[from];
      openDefRef.current.solo = openDefRef.current[from];
      anchorCorrectedRef.current.solo = true;
      for (const k of ['a', 'b'] as const) {
        delete openTargetRef.current[k];
        delete openDefRef.current[k];
        const timer = idleTimersRef.current[k];
        if (timer) clearTimeout(timer);
        delete idleTimersRef.current[k];
      }
      idleTimersRef.current.solo = setTimeout(() => closeBubble('solo'), bubbleTimeoutMs);
      return next;
    });
  }, [zonesActive, closeBubble, bubbleTimeoutMs]);

  // In split mode the offsets are driven by the engine, not CSS, so the freeze
  // has to be told to it — a paused animation would do nothing there.
  const heldA = Boolean(openMap.a);
  const heldB = Boolean(openMap.b);
  const setHeld = zoneEngine.setHeld;
  useEffect(() => {
    setHeld('a', heldA);
  }, [heldA, setHeld]);
  useEffect(() => {
    setHeld('b', heldB);
  }, [heldB, setHeld]);


  // Width of the fixed title panel in px. Only reserved while scrolling — with a
  // static banner the artwork's own title is still in place and untouched.
  const titlePanelW = shouldScroll ? (TITLE_PANEL_W / SVG_VIEWBOX.width) * copyWidth : 0;

  const wrapperStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    overflow: 'hidden',
    backgroundColor,
  };

  // The scrolling viewport. It starts one fade-width BEFORE the panel's right
  // edge, so there is real artwork underneath the panel's feathered strip for
  // the computers to dissolve into — rather than a hard clip at the boundary.
  const fadePx = shouldScroll ? (TITLE_FADE_W / SVG_VIEWBOX.height) * size.h : 0;
  const scrollViewportStyle: React.CSSProperties = {
    position: 'absolute',
    left: Math.max(0, titlePanelW - fadePx),
    top: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
    display: 'flex',
    // Center the single copy horizontally when it doesn't overflow (fallback).
    justifyContent: shouldScroll ? 'flex-start' : 'center',
    alignItems: 'center',
  };

  // The track. While merged, the original CSS animation drives it — cheaper on
  // the kiosk GPU, and unchanged from the single-user banner. While split, each
  // zone's offset comes from the rAF engine, so the transform is set directly
  // and the CSS animation is off (two clocks would drift apart).
  const trackStyle = (offsetPx: number | null, frozen: boolean): React.CSSProperties => ({
    display: 'flex',
    height: size.h > 0 ? `${size.h}px` : '100%',
    width: 'max-content',
    flex: 'none',
    ...(shouldScroll
      ? offsetPx !== null
        ? {
            willChange: 'transform',
            // Wrap into one copy width so the two side-by-side copies always
            // cover the viewport, exactly as the -50% keyframe did.
            transform: `translateX(${-(((offsetPx % copyWidth) + copyWidth) % copyWidth)}px)`,
          }
        : {
            willChange: 'transform',
            animationName: direction === 'right' ? 'computers-scroll-right' : 'computers-scroll-left',
            animationDuration: `${durationSec}s`,
            animationTimingFunction: 'linear',
            animationIterationCount: 'infinite',
            // Freeze the banner while a bubble is open so it stays anchored.
            animationPlayState: frozen ? 'paused' : 'running',
          }
      : {}),
  });

  const imgStyle: React.CSSProperties = {
    height: size.h > 0 ? `${size.h}px` : '100%',
    width: size.h > 0 ? `${copyWidth}px` : 'auto',
    display: 'block',
    userSelect: 'none',
    pointerEvents: 'none',
  };

  // Touch targets: each computer's hit area grows to cover the whole computer
  // (not just the "+"), but stays strictly inside the gap to the nearest
  // computer so it never crosses into the one beside it.
  const svgScale = size.h / SVG_VIEWBOX.height; // px per SVG unit (uniform fit)
  const maxHit = size.h * 0.3;

  // Region rect in px for the current fit. Same maths as the hotspot boxes:
  // x scales by copyWidth, y by the measured height.
  const regionRect = (r: (typeof PINNED_REGIONS)[number]) => ({
    left: (r.x / SVG_VIEWBOX.width) * copyWidth,
    top: (r.y / SVG_VIEWBOX.height) * size.h,
    width: (r.w / SVG_VIEWBOX.width) * copyWidth,
    height: (r.h / SVG_VIEWBOX.height) * size.h,
  });

  // The banner's dotted texture, reproduced in CSS and scrolling at the same
  // px/sec as the artwork. Used by every fixed overlay (title panel, legend) so
  // their backdrops keep moving in step instead of sitting frozen.
  // `xOffset`/`yOffset` are the overlay's own position within the banner; both
  // are subtracted so the grid stays on the artwork's phase no matter where the
  // overlay sits. Missing the x term put the legend's columns half a pitch off
  // the artwork's, which reads as two interleaved grids.
  //
  // `scrollPx` drives the texture in split mode: the dots must travel with that
  // zone's own offset rather than on the shared CSS clock, or a fixed overlay's
  // texture slides against the artwork behind it. null keeps the CSS animation.
  const dotLayerStyle = (
    yOffset = 0,
    xOffset = 0,
    animate = true,
    frozen = false,
    scrollPx: number | null = null,
  ): React.CSSProperties => {
    const unit = size.h / SVG_VIEWBOX.height;
    const pitchX = DOT_PITCH_X * unit;
    const pitchY = DOT_PITCH_Y * unit;
    // Side of the drawn mark. The artwork's dots are tiny SQUARES, and a
    // radial-gradient could not match them: across radii from 0.45 to 0.65px it
    // either vanished or snapped to a 6px blob against the reference's 4.2. An
    // inline SVG tile draws the square at whatever sub-pixel size the scale
    // calls for, and the browser antialiases it the way the banner's own dots
    // are antialiased — that soft edge is what makes the two match.
    const dotPx = Math.max(0.5, DOT_SIZE * unit * 0.96);
    const tile =
      `<svg xmlns='http://www.w3.org/2000/svg' width='${pitchX}' height='${pitchY}'>` +
      `<rect x='0' y='0' width='${dotPx}' height='${dotPx}' fill='${DOT_HEX}'/></svg>`;
    // Phase the grid so its rows and columns land on the artwork's. An overlay
    // that starts partway across or down the banner must subtract its own
    // origin, then wrap into [0,pitch) — a raw negative offset lands on a
    // different row and the seam shows as two mismatched grids.
    const wrap = (v: number, p: number) => ((v % p) + p) % p;
    // In split mode the zone's own scroll distance is folded into the phase, so
    // the texture advances with that zone instead of on the shared CSS clock.
    const scrollTerm = scrollPx === null ? 0 : scrollPx;
    const dotX = wrap(DOT_ORIGIN_X * unit - xOffset - scrollTerm, pitchX);
    const dotY = wrap(DOT_ORIGIN_Y * unit - yOffset, pitchY);
    // Match the artwork's own clip on the texture, in this layer's coordinates,
    // so no extra rows appear past the banner's first and last.
    const clipTop = DOT_CLIP_TOP * unit - yOffset;
    const clipBottom = DOT_CLIP_BOTTOM * unit - yOffset;
    const clip =
      `linear-gradient(to bottom, transparent ${clipTop}px, #000 ${clipTop}px, ` +
      `#000 ${clipBottom}px, transparent ${clipBottom}px)`;
    return {
      // The clip applies to the dots only. Callers needing an opaque backdrop
      // put it on a separate unmasked layer underneath, so the banner's colour
      // still runs edge to edge.
      WebkitMaskImage: clip,
      maskImage: clip,
      backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(tile)}")`,
      backgroundSize: `${pitchX}px ${pitchY}px`,
      backgroundPosition: `${dotX}px ${dotY}px`,
      ['--dot-from' as string]: `${dotX}px`,
      ['--dot-to' as string]: `${dotX - pitchX}px`,
      ['--dot-y' as string]: `${dotY}px`,
      // A layer that already travels with the banner (one inside a scrolling
      // copy) must NOT animate as well, or its dots move at double speed.
      // Nor may it animate when scrollPx is driving the phase directly.
      ...(animate && scrollPx === null
        ? {
            animationName: direction === 'right' ? 'computers-dots-right' : 'computers-dots-left',
            animationDuration: `${speed > 0 ? pitchX / speed : 0}s`,
            animationTimingFunction: 'linear',
            animationIterationCount: 'infinite',
            animationPlayState: frozen ? 'paused' : 'running',
          }
        : null),
    };
  };

  // `bubbleKey` routes taps inside this copy to the right zone's bubble slot.
  const renderCopy = (copyKey: string, interactive: boolean, bubbleKey: BubbleKey = 'solo') => (
    <div key={copyKey} style={{ position: 'relative', flex: 'none' }}>
      <img src={computersSvg} alt="computers" style={imgStyle} draggable={false} />
      {/* Hide the artwork's own legend on every copy — the pinned copy below
          re-draws it in a fixed position. A flat fill here would also erase the
          dot texture in that band (the artwork has ~82 dots per row there), so
          instead the band is repainted from the dots-free artwork: the legend
          graphics vanish, the texture stays. */}
      {size.h > 0 && PINNED_REGIONS.map((r) => {
        const rr = regionRect(r);
        return (
          <div
            key={`mask-${r.key}`}
            style={{ position: 'absolute', ...rr, pointerEvents: 'none' }}
          >
            {/* Opaque violet hides the artwork's own legend... */}
            <div style={{ position: 'absolute', inset: 0, backgroundColor }} />
            {/* ...and the dot grid is painted back on so the band keeps its
                texture. This layer scrolls WITH the copy, so the grid is drawn
                static — animating it too would double the dots' speed. */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                ...dotLayerStyle(rr.top, 0, false),
              }}
            />
          </div>
        );
      })}
      {/* Each copy carries its own baked-in title; blank it so only the fixed
          panel's wordmark is ever visible. */}
      {size.h > 0 && shouldScroll && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: (TITLE_PANEL_W / SVG_VIEWBOX.width) * copyWidth,
            height: size.h,
            backgroundColor,
            pointerEvents: 'none',
          }}
        />
      )}
      {size.h > 0 && HOTSPOTS.map((def) => {
        const content = resolvedByMarker.get(def.index);
        if (!content && !debugHotspots) return null;
        // Prefer the tight per-computer box (wraps the actual illustration);
        // fall back to an auto-square centred on the "+" when no box is defined.
        let left: number, top: number, w: number, h: number;
        if (def.box) {
          left = (def.box[0] / SVG_VIEWBOX.width) * copyWidth;
          top = (def.box[1] / SVG_VIEWBOX.height) * size.h;
          w = (def.box[2] / SVG_VIEWBOX.width) * copyWidth;
          h = (def.box[3] / SVG_VIEWBOX.height) * size.h;
        } else {
          const x = (def.cx / SVG_VIEWBOX.width) * copyWidth;
          const y = (def.cy / SVG_VIEWBOX.height) * size.h;
          const nearest = nearestByIndex.get(def.index) ?? Infinity;
          const hit = Math.min(maxHit, nearest * svgScale * 0.85);
          left = x - hit / 2;
          top = y - hit / 2;
          w = hit;
          h = hit;
        }
        return (
          <button
            key={def.index}
            type="button"
            // Lets the container's capture handler identify the computer under
            // a press that arrives before this button's own handler runs — the
            // case when that press is what splits the screen.
            data-marker={def.index}
            aria-label={content?.hotspot.title || `computer ${def.index + 1}`}
            onPointerDown={(e) => {
              if (!interactive || !content) return;
              e.stopPropagation();
              const st = dragStateRef.current.get(e.pointerId);
              // If this press split the screen, the capture handler already
              // opened this computer in the correct zone — don't open it twice.
              if (st?.openedKey) return;
              // The copy this button lives in already fixes the zone, but when
              // this very press caused the split the copy was rendered before
              // the zones existed. Prefer the engine's answer for the pointer.
              const key = (zoneEngine.zoneOf(e.pointerId) as BubbleKey | null) || bubbleKey;
              openBubble(key, content.hotspot, content.color, def, e.currentTarget);
              // Remember which press opened this, so if the finger goes on to
              // drag, onPointerMove can close it again.
              if (st) st.openedKey = key;
            }}
            style={{
              position: 'absolute',
              left,
              top,
              width: w,
              height: h,
              padding: 0,
              borderRadius: def.box ? '4%' : '16%',
              border: debugHotspots ? '2px solid red' : 'none',
              background: debugHotspots ? 'rgba(255,0,0,0.25)' : 'transparent',
              cursor: content ? 'pointer' : 'default',
            }}
          />
        );
      })}
    </div>
  );

  // One complete banner: the scrolling track plus the two pinned overlays. Both
  // the merged banner and each split zone render this — a zone is just a banner
  // in a narrower box with its own offset and its own bubble slot.
  //
  // `offsetPx` null means "use the shared CSS animation" (merged mode).
  const renderBanner = (bubbleKey: BubbleKey, offsetPx: number | null) => {
    const frozen = zoneFrozen(bubbleKey);
    // A frozen zone's dots must stop with it. In split mode the phase comes
    // from the offset, which the engine already stops advancing.
    const dotScroll = offsetPx;
    return (
      <>
        {/* Scrolling artwork, clipped to start after the title panel. */}
        <div style={scrollViewportStyle}>
          <div style={trackStyle(offsetPx, frozen)}>
            {renderCopy(`${bubbleKey}-a`, true, bubbleKey)}
            {shouldScroll && renderCopy(`${bubbleKey}-b`, true, bubbleKey)}
          </div>
        </div>
        {/* Fixed title panel. Painted with the same dotted texture as the banner
            (scrolling in step, so the grid never looks frozen), and its right edge
            feathered so computers dissolve into it instead of meeting a hard line. */}
        {size.h > 0 && shouldScroll && (() => {
        const bandH = size.h * (TITLE_BAND_BOTTOM - TITLE_BAND_TOP);
        const oh = bandH * TITLE_OVERLAY_SCALE;
        const ow = oh * TITLE_OVERLAY_ASPECT;
        // Keep the (now smaller) wordmark centred on the band it replaces.
        const oTop = size.h * TITLE_BAND_TOP + (bandH - oh) / 2;
        const unit = size.h / SVG_VIEWBOX.height; // px per SVG unit
        const fadePx = TITLE_FADE_W * unit;
        return (
          <div
            key="title-panel"
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              // Extend under the artwork by the fade distance; the mask below
              // makes that extra strip transparent so it blends rather than
              // covering the computers.
              width: titlePanelW + fadePx,
              height: size.h,
              pointerEvents: 'none',
              WebkitMaskImage: `linear-gradient(to right, #000 ${titlePanelW - fadePx}px, transparent ${titlePanelW + fadePx}px)`,
              maskImage: `linear-gradient(to right, #000 ${titlePanelW - fadePx}px, transparent ${titlePanelW + fadePx}px)`,
            }}
          >
            {/* Violet base + the dot grid, scrolling horizontally in step.
                Measured against the artwork rendered at this same scale: its
                dots are heavily antialiased (~0.22% of pixels, blended toward
                the background rather than full #C4A88C), so the tile is drawn
                at low opacity rather than as a solid mark — a crisp dot here
                reads far stronger than the banner's own texture. */}
            <div style={{ position: 'absolute', inset: 0, backgroundColor }} />
            <div style={{ position: 'absolute', inset: 0, ...dotLayerStyle(0, 0, true, frozen, dotScroll) }} />
            <img
              src={TITLE_OVERLAY_SRC}
              alt=""
              aria-hidden
              draggable={false}
              style={{
                position: 'absolute',
                left: (titlePanelW - ow) / 2,
                top: oTop,
                width: `${ow}px`,
                height: `${oh}px`,
                maxWidth: 'none',
                display: 'block',
                userSelect: 'none',
                pointerEvents: 'none',
              }}
            />
          </div>
        );
      })()}
        {/* Legend, held still while the artwork scrolls behind it. Shifted right
            by the title panel so the two never overlap. */}
        {size.h > 0 && shouldScroll && PINNED_REGIONS.map((r) => {
        const rect = regionRect(r);
        return (
          <div
            key={`pin-${r.key}`}
            style={{
              position: 'absolute',
              ...rect,
              left: rect.left + titlePanelW,
              width: Math.max(0, rect.width - titlePanelW),
              overflow: 'hidden',
              pointerEvents: 'none',
            }}
          >
            {/* No background and no synthesised dots here: the crop is drawn
                from the dots-free artwork and is transparent, so the banner
                scrolling underneath supplies the texture. That texture is the
                real thing — identical in size, colour and phase to its
                neighbours by construction — where a CSS grid rasterised at this
                box's height came out visibly taller than the artwork's rows. */}
            <img
              src={computersNoDotsSvg}
              alt=""
              aria-hidden
              draggable={false}
              style={{
                position: 'absolute',
                // The container was shifted right by titlePanelW, so pull the
                // artwork back by the same amount to keep the crop registered.
                left: -rect.left - titlePanelW,
                top: -rect.top,
                width: `${copyWidth}px`,
                height: `${size.h}px`,
                // The global `img { max-width: 100% }` reset would clamp this to
                // the narrow clipping parent, shrinking the artwork instead of
                // cropping it. Opt out so it overflows and is cropped by the
                // parent's overflow:hidden.
                maxWidth: 'none',
                display: 'block',
                userSelect: 'none',
                pointerEvents: 'none',
              }}
            />
          </div>
        );
        })}
      </>
    );
  };

  // ---- pointer handling ----
  //
  // A pointer that goes down anywhere on the banner may be: a tap on a computer,
  // a drag to scroll, or — if it lands far from the active zone while merged —
  // the second person arriving, which splits the screen.
  //
  // This runs in the CAPTURE phase. The hotspot buttons call stopPropagation on
  // pointerdown so a tap does not also scroll, which means a bubbling handler on
  // the container never sees a touch that lands on a computer — and those are
  // exactly the touches that signal a second person. Capture runs first, before
  // the button can stop anything.
  const onPointerDown = (e: React.PointerEvent) => {
    if (!multiUser || !shouldScroll) return;
    const rect = containerRef.current?.getBoundingClientRect();
    const frac = size.w > 0 ? (e.clientX - (rect?.left ?? 0)) / size.w : 0;
    // The engine decides the split from every finger currently down, so a
    // second person pressing at the same instant splits immediately. The
    // pointer type is passed so a mouse — which can only ever be one pointer —
    // can still split by clicking one half then the other.
    const wasSplit = zoneEngine.zones !== null;
    const zone = zoneEngine.pointerDown(e.pointerId, frac, e.pointerType);

    // If THIS press caused the split, any bubble the first person had open was
    // opened under 'solo' — a key that stops being rendered the moment the
    // zones appear, which would make their box vanish just as the second
    // person arrives. Move it to whichever half it was anchored in so it
    // survives the split untouched.
    if (!wasSplit && zone) {
      setOpenMap((prev) => {
        const solo = prev.solo;
        if (!solo) return prev;
        const soloZone: BubbleKey =
          size.w > 0 && solo.anchorX >= size.w * ZONE_SPLIT ? 'b' : 'a';
        const next = { ...prev };
        delete next.solo;
        next[soloZone] = solo;
        // Carry the anchor bookkeeping across with it, or the tail would
        // re-measure against the wrong zone on the next frame.
        openTargetRef.current[soloZone] = openTargetRef.current.solo;
        openDefRef.current[soloZone] = openDefRef.current.solo;
        anchorCorrectedRef.current[soloZone] = true;
        delete openTargetRef.current.solo;
        delete openDefRef.current.solo;
        const timer = idleTimersRef.current.solo;
        if (timer) {
          clearTimeout(timer);
          delete idleTimersRef.current.solo;
          idleTimersRef.current[soloZone] = setTimeout(
            () => closeBubble(soloZone),
            bubbleTimeoutMs,
          );
        }
        return next;
      });
    }

    // The press that causes the split lands on a button in the PRE-split tree.
    // React fires that button's own handler against the old render, and the
    // element is detached a moment later, so the arriving person's tap would
    // otherwise split the screen and open nothing. Remember which computer was
    // under the finger and open it once the new zones have rendered.
    if (!wasSplit && zone) {
      // Which computer was pressed? A plain hit-test is unreliable here: the
      // banner is still scrolling, and between the press and this handler the
      // button can slide out from under the point, leaving a bare div on top.
      // So take the marker whose box actually contains the press, falling back
      // to the nearest one within a small radius.
      let idx = NaN;
      let best = Infinity;
      for (const b of document.querySelectorAll<HTMLElement>('button[data-marker]')) {
        if (b.style.cursor !== 'pointer') continue;
        const r = b.getBoundingClientRect();
        if (r.width <= 0) continue;
        const inside =
          e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right);
        const dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
        const d = inside ? 0 : Math.hypot(dx, dy);
        if (d < best && d <= 24) {
          best = d;
          idx = Number(b.getAttribute('data-marker'));
        }
        if (d === 0) break;
      }
      if (Number.isFinite(idx)) {
        pendingOpenRef.current = { zone, marker: idx, pointerId: e.pointerId };
      }
    }
    dragStateRef.current.set(e.pointerId, {
      startX: e.clientX,
      lastX: e.clientX,
      moved: false,
    });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const st = dragStateRef.current.get(e.pointerId);
    if (!st) return;
    const dx = e.clientX - st.lastX;
    st.lastX = e.clientX;
    if (!st.moved && Math.abs(e.clientX - st.startX) > DRAG_THRESHOLD_PX) {
      st.moved = true;
      // Past the threshold this is a scroll, not a tap. If it began on a
      // computer, close the bubble that press opened so a drag across the
      // banner does not leave a trail of them.
      if (st.openedKey) closeBubble(st.openedKey);
    }
    if (st.moved) zoneEngine.pointerDrag(e.pointerId, dx);
  };

  const endPointer = (e: React.PointerEvent) => {
    // Always release the pointer in the engine, even when no drag state was
    // recorded for it. Bailing out when the map has no entry leaves the zone
    // stuck with dragging=true forever, and a zone that never goes idle can
    // never converge or merge.
    dragStateRef.current.delete(e.pointerId);
    zoneEngine.pointerUp(e.pointerId);
  };

  // A pointer released outside the window — or cancelled by the browser, which
  // happens on touch when a scroll gesture is claimed elsewhere — never
  // delivers pointerup to the container. Without this the zone keeps
  // dragging=true and can never go idle, so the halves never merge.
  useEffect(() => {
    const release = (ev: PointerEvent) => {
      dragStateRef.current.delete(ev.pointerId);
      zoneEngine.pointerUp(ev.pointerId);
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, [zoneEngine]);

  const soloBubble = openMap.solo;

  // A zone's clipping box, in px. Fixed halves — the divider never moves while
  // the split lasts; it only disappears at the merge.
  const zoneBox = (isSecond: boolean): React.CSSProperties => ({
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: isSecond ? size.w * ZONE_SPLIT : 0,
    width: size.w * ZONE_SPLIT,
    overflow: 'hidden',
  });

  return (
    <div
      ref={containerRef}
      style={wrapperStyle}
      onPointerDownCapture={onPointerDown}
      onPointerMoveCapture={onPointerMove}
      onPointerUpCapture={endPointer}
      onPointerCancelCapture={endPointer}
    >
      <style>{KEYFRAMES}</style>

      {splitActive && zoneEngine.zones ? (
        <>
          {/* Two independent banners. Each is clipped to its own half and
              carries its own offset, so neither person's scroll or selection
              touches the other's. */}
          {zoneEngine.zones.map((z, i) => (
            <div
              key={z.id}
              style={{
                ...zoneBox(i === 1),
                // Each half eases in from the centre line as the screen splits,
                // so the change is a visible movement rather than an instant
                // re-layout between two frames.
                ...(splitAnim === 'in'
                  ? {
                      animationName: i === 0 ? 'computers-zone-in-left' : 'computers-zone-in-right',
                      animationDuration: `${SPLIT_ANIM_MS}ms`,
                      animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                      animationFillMode: 'both',
                    }
                  : null),
              }}
            >
              {/* The banner renders at full screen width inside the clip, so a
                  zone shows a genuine slice of the same layout rather than a
                  squashed copy. */}
              <div style={{ position: 'absolute', top: 0, left: 0, width: size.w, height: size.h }}>
                {renderBanner(z.id, z.offset)}
              </div>
            </div>
          ))}
          {/* The divider. Deliberately soft — a hard rule would read as two
              separate screens rather than one shared banner. It sweeps open
              from the centre when the split happens, so the change announces
              itself instead of appearing between frames. */}
          <div
            aria-hidden
            style={{
              position: 'absolute',
              left: size.w * ZONE_SPLIT - 1,
              top: 0,
              width: 2,
              height: '100%',
              background: 'rgba(255,255,255,0.28)',
              pointerEvents: 'none',
              transformOrigin: 'center center',
              ...(splitAnim === 'in'
                ? {
                    animationName: 'computers-divider-flare',
                    animationDuration: `${SPLIT_ANIM_MS}ms`,
                    animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    animationFillMode: 'both',
                  }
                : null),
            }}
          />
        </>
      ) : (
        <>
          {/* Eased back in as the halves rejoin, mirroring the split. */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              ...(splitAnim === 'out'
                ? {
                    animationName: 'computers-merge-in',
                    animationDuration: `${SPLIT_ANIM_MS}ms`,
                    animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    animationFillMode: 'both',
                  }
                : null),
            }}
          >
            {/* Stay JS-driven while multi-user is enabled. Handing back to the
                CSS keyframes here would restart the loop at translateX(0) —
                the jump back to the beginning of the timeline that used to
                happen the instant the halves merged. The engine keeps
                advancing mergedOffset from wherever they converged, so the
                merged banner simply carries on. */}
            {renderBanner('solo', multiUser && shouldScroll ? zoneEngine.mergedOffset : null)}
          </div>
          {/* The zones are already gone, but the divider lingers for one beat
              and fades, so the merge is a visible event rather than a silent
              disappearance. */}
          {splitAnim === 'out' && size.w > 0 && (
            <div
              aria-hidden
              style={{
                position: 'absolute',
                left: size.w * ZONE_SPLIT - 1,
                top: 0,
                width: 2,
                height: '100%',
                background: 'rgba(255,255,255,0.28)',
                pointerEvents: 'none',
                transformOrigin: 'center center',
                animationName: 'computers-divider-out',
                animationDuration: `${SPLIT_ANIM_MS}ms`,
                animationTimingFunction: 'cubic-bezier(0.4, 0, 1, 1)',
                animationFillMode: 'both',
              }}
            />
          )}
        </>
      )}

      {/* One bubble per zone. Keyed by zone so each person's stays put. */}
      {splitActive && zoneEngine.zones
        ? zoneEngine.zones.map((z) => {
            const b = openMap[z.id];
            if (!b) return null;
            return (
              <InfoBubble
                key={z.id}
                hotspot={b.hotspot}
                bgColor={b.color}
                anchorX={b.anchorX}
                anchorY={b.anchorY}
                obstruction={b.obstruction}
                onClose={() => closeBubble(z.id)}
                onInteract={() => armIdleTimer(z.id)}
                // Keep this bubble's tap-to-close backdrop inside its own half,
                // or it would blanket the other person's zone: their tap would
                // hit this backdrop, closing this box instead of opening theirs.
                backdropBounds={{
                  left: z.id === 'a' ? 0 : size.w * ZONE_SPLIT,
                  width: size.w * ZONE_SPLIT,
                }}
              />
            );
          })
        : soloBubble && (
            <InfoBubble
              hotspot={soloBubble.hotspot}
              bgColor={soloBubble.color}
              anchorX={soloBubble.anchorX}
              anchorY={soloBubble.anchorY}
              obstruction={soloBubble.obstruction}
              onClose={() => closeBubble('solo')}
              onInteract={() => armIdleTimer('solo')}
            />
          )}
    </div>
  );
}

// Track holds two copies, so translating by -50% (or +50%) advances exactly one
// copy width — a seamless, gapless loop.
//
// The panel's dot grid scrolls via background-position rather than transform,
// so the texture keeps moving while the panel itself stays put. One cycle is
// exactly one dot pitch, which makes the loop invisible; the duration is set
// per-render so the dots travel at the same px/sec as the artwork.
const KEYFRAMES = `
@keyframes computers-scroll-left {
  from { transform: translateX(0); }
  to   { transform: translateX(-50%); }
}
@keyframes computers-scroll-right {
  from { transform: translateX(-50%); }
  to   { transform: translateX(0); }
}
@keyframes computers-dots-left {
  from { background-position: var(--dot-from) var(--dot-y); }
  to   { background-position: var(--dot-to) var(--dot-y); }
}
@keyframes computers-dots-right {
  from { background-position: var(--dot-to) var(--dot-y); }
  to   { background-position: var(--dot-from) var(--dot-y); }
}
/* The divider sweeps open from the middle of the screen when the banner
   splits, and retracts to nothing when the two halves merge again. Scaling on
   Y (not width) keeps it on the compositor. */
@keyframes computers-divider-in {
  from { transform: scaleY(0); opacity: 0; }
  to   { transform: scaleY(1); opacity: 1; }
}
@keyframes computers-divider-out {
  from { transform: scaleY(1); opacity: 1; }
  to   { transform: scaleY(0); opacity: 0; }
}
/* The split: the two halves start overlapped at the centre line — where the
   single banner was — and slide apart to their own sides. The travel is a
   quarter of the screen each, so the movement is unmistakable rather than the
   near-invisible nudge this used to be.
   Transform and opacity only: a brightness filter here would composite the
   whole banner every frame, and this hardware's integrated GPU is already
   documented as losing most of its frame rate to full-surface filters. */
@keyframes computers-zone-in-left {
  from { transform: translateX(25%);  opacity: 0.35; }
  to   { transform: translateX(0);    opacity: 1; }
}
@keyframes computers-zone-in-right {
  from { transform: translateX(-25%); opacity: 0.35; }
  to   { transform: translateX(0);    opacity: 1; }
}
/* The merge, mirrored: the rejoined banner settles in from a slight spread as
   the halves fold back together. */
@keyframes computers-merge-in {
  from { transform: scaleX(1.03); opacity: 0.35; }
  to   { transform: scaleX(1);    opacity: 1; }
}
/* The divider's glow flares as the halves part, then settles to a thin line. */
@keyframes computers-divider-flare {
  from { opacity: 0; transform: scaleX(1) scaleY(0.4); }
  45%  { opacity: 1; transform: scaleX(9) scaleY(1); }
  to   { opacity: 1; transform: scaleX(1) scaleY(1); }
}
`;
