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
import { BannerMinimap } from './BannerMinimap';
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
// ---- attract mode (cfg.autoBubble) ----
//
// A banner that only ever reacts to taps reads as a video wall, and visitors
// walk past without discovering the computers are tappable. So on an idle
// banner one computer opens its own bubble — the same bubble a tap opens, on a
// marker that is actually on screen, picked at random from the ones with
// something to show — holds it long enough to read, then closes and lets the
// banner run on, and a few seconds later another does the same.
//
// It steps aside the moment anyone is actually using the wall: the next card is
// held off until a much longer quiet period has passed since the last touch.
// See AUTO_* below and pickAutoHotspot.
//
// A split screen gets this per half rather than not at all. Each half runs its
// own timer against its own quiet period and picks from the computers visible
// in that half, so one person tapping their side does not stop the empty side
// from offering a card to the next visitor — the case attract mode exists for.
// A self-opened card deliberately does NOT count as engagement (see
// armIdleTimer), or a banner nobody was touching would keep re-arming itself
// and the two halves would never rejoin.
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

// ---- the scrolling artwork, as a bitmap ----
//
// The banner loops by holding two identical copies and jumping the track back
// by one copy width at the end of each lap. The pixels either side of that jump
// are identical, but the browser cannot know that: the visible region of the
// track's layer changes completely, every tile in it is invalidated, and the
// artwork under them has to be drawn again.
//
// Drawing it again means replaying computers.svg — 17,434 paths, 6.3MB. That is
// hundreds of milliseconds of RasterTask in one frame, once per lap, and it
// lands exactly on the lap boundary. It was always there; the travelling
// wordmark only made it findable, because the wordmark reaching the pinned
// title IS the lap boundary.
//
// So the artwork is rasterised ONCE into a bitmap and the copies are given that
// instead. Re-drawing a bitmap is a blit. This is the same defence the minimap
// documents for the same reason — an SVG <img> sitting on a continuously
// scrolling banner is re-rasterised for as long as it is on screen.
//
// Capped so the canvas stays a sane size on very tall displays; past this the
// bitmap is upscaled a little, which is far cheaper than the alternative.
const MAX_RASTER_W = 8192;

let rasterKey = '';
let rasterPromise: Promise<string | null> | null = null;

function rasteriseBanner(cssW: number): Promise<string | null> {
  const w = Math.max(1, Math.round(Math.min(cssW, MAX_RASTER_W)));
  const h = Math.max(1, Math.round(w / (SVG_VIEWBOX.width / SVG_VIEWBOX.height)));
  const key = `${w}x${h}`;
  if (rasterPromise && rasterKey === key) return rasterPromise;
  rasterKey = key;
  rasterPromise = new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        // A blob URL, not a data URL: at this size the base64 string would be
        // tens of megabytes of JavaScript before the browser ever decoded it.
        c.toBlob((b) => resolve(b ? URL.createObjectURL(b) : null), 'image/png');
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = computersSvg;
  });
  return rasterPromise;
}

// ---- when the travelling title is on ----
//
// The banner starts each lap with the artwork's left edge against the panel, so
// at progress 0 a copy's own wordmark is sitting immediately beside the pinned
// one — which is what a page refresh showed, and it reads as though the mark
// never travelled at all. It has to be off there.
//
// Progress is measured the same way in both drive modes: 0 = this copy's left
// edge at the panel, 1 = one lap later. Over a lap a copy's wordmark starts at
// the panel (already arrived, so: off), leaves to the left, and the NEXT copy's
// comes round from the far edge to take its place — genuinely crossing the
// screen over roughly 0.72..1.0.
//
// A HARD switch, not a fade, and the threshold is chosen so nothing pops: at
// p = 0.04 this copy's mark is ~13 units past the viewport's left clip and the
// next copy's is ~1687 units off the right-hand edge, so both are invisible at
// the moment it flips. `visibility` also costs nothing — two discrete style
// changes a lap.
//
// Fading here instead was measurably worse. An opacity animation promotes the
// mark to its own compositor layer inside the track, and the place it fades is
// exactly where it slides under the fixed panel — a masked element that already
// repaints every frame for its scrolling dot grid. Blending an animating layer
// through that mask, per frame, is what made the approach stutter. The mark
// does not need it: the viewport is clipped at the panel's opaque edge and the
// panel's own feather dissolves the mark on the way in, which is what was on
// screen before any of this was added.
const travellingTitleShown = (p: number) => p > 0.04;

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

// How long the banner stays parked after a touch. Deliberately its own number
// rather than bubbleTimeoutSec: an open info box is someone reading and can
// afford half a minute, while a bare touch is someone glancing, and a wall that
// sits dead that long reads as broken to everyone else walking past.
const DEFAULT_TOUCH_PAUSE_SEC = 10;

// ---- attract mode ----
//
// Two different waits, and the distinction matters.
//
// MIN/MAX is the gap between self-opening bubbles on a banner nobody is using:
// one card closes, a few seconds pass, the next opens. Short, because with the
// hall empty the point is to keep showing what a tap would do. The wait is
// drawn from the range each time, so setting them apart breaks up the rhythm;
// equal, as here, is a steady beat.
const DEFAULT_AUTO_MIN_SEC = 15;
const DEFAULT_AUTO_MAX_SEC = 15;
// QUIET is the separate, much longer hold after a VISITOR touches the banner.
// It exists because these two waits want opposite things: the idle gap should
// be short so the wall keeps offering, while a card that opens by itself just
// after someone has been tapping reads as the wall talking over them. The two
// used to be a single number, so shortening the gap would also have made
// attract mode barge in on people.
const DEFAULT_AUTO_QUIET_SEC = 60;
// A self-opened bubble holds for less time than a tapped one: nobody asked for
// it, and it freezes the banner while it is up. Touching it hands over to the
// full bubbleTimeoutSec, so a visitor who starts reading is never cut off.
const DEFAULT_AUTO_DWELL_SEC = 12;
// Fraction of the screen width a candidate's "+" must clear at each edge. A
// marker part-way off the edge would anchor the tail at the screen border and
// open the card half in empty space. It also buys time: at these margins the
// chosen computer stays comfortably on screen for the seconds between the pick
// and the banner actually coming to a stop.
const AUTO_EDGE_MARGIN = 0.14;
// Computers shown recently are not eligible again, so the sequence reads as a
// tour of the timeline rather than the same machine twice in a row.
const AUTO_RECENT_MEMORY = 6;
// Nothing eligible on screen yet (still measuring, or mid-transition) — look
// again shortly rather than forfeiting this turn entirely.
const AUTO_RETRY_MS = 4000;

// An Animation's elapsed time in ms, or null if it has none (cancelled, or
// never started). Typed CSSNumberish; a document timeline always hands back a
// plain number, but the object form is tolerated rather than assumed.
function animMs(anim: Animation): number | null {
  const raw = anim.currentTime as number | { value?: number } | null;
  if (typeof raw === 'number') return raw;
  if (raw && typeof raw.value === 'number') return raw.value;
  return null;
}

interface Obstruction {
  x0: number;
  x1: number;
  yBottom: number;
}

// Which viewport a bubble, a freeze or an attract timer belongs to. 'solo' is
// the merged (single-user) banner; 'a' and 'b' are the two halves of a split.
// Module scope so the attract scheduler below can be typed against it.
type BubbleKey = 'solo' | 'a' | 'b';

interface OpenBubble {
  hotspot: ComputerHotspot;
  color: string;
  anchorX: number;
  anchorY: number;
  obstruction: Obstruction | null;
  /** opened by attract mode rather than by a visitor. Only the fixtures care:
   *  see `cfg.autoBubbleLight`. */
  auto?: boolean;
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

/** A computer attract mode has chosen to open by itself. */
interface AutoPick {
  def: HotspotDef;
  el: HTMLElement;
  content: { hotspot: ComputerHotspot; color: string };
}

/**
 * One attract-mode timer, for one viewport.
 *
 * Called once per viewport — 'solo', 'a', 'b' — rather than looping inside a
 * single effect, and that is the whole reason it is a hook. A shared effect
 * would depend on every half's open state, so a card opening on one side (or a
 * visitor arriving there) would tear the effect down and restart the OTHER
 * side's wait from a fresh random gap. On a split banner where one person is
 * busy tapping, the idle half would then never get a card at all.
 *
 * Each timer re-arms by construction: the effect tears down the moment this
 * viewport's bubble opens and schedules a fresh wait once it closes.
 */
function useAttractSchedule(a: {
  key: BubbleKey;
  /** attract is on AND this viewport currently exists */
  enabled: boolean;
  /** this viewport already has a bubble up, so there is nothing to schedule */
  open: boolean;
  minMs: number;
  maxMs: number;
  quietMs: number;
  dwellMs: number;
  /** ms timestamp of the last touch on THIS viewport. A ref, so a touch never
   *  re-runs the effect — it only moves the target the next wake-up reads. */
  activityRef: React.MutableRefObject<number>;
  pick: (key: BubbleKey) => AutoPick | null;
  onFire: (key: BubbleKey, pick: AutoPick, dwellMs: number) => void;
}) {
  const { key, enabled, open, minMs, maxMs, quietMs, dwellMs, activityRef, pick, onFire } = a;
  useEffect(() => {
    if (!enabled || open) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (ms: number) => {
      timer = setTimeout(fire, ms);
    };
    const fire = () => {
      // Someone has been using this viewport recently — mid-gesture, or only
      // just let go. Stand down until the full quiet period has passed since
      // their LAST touch, rather than opening a card under their finger.
      // Rescheduling for exactly the remainder keeps this a single timer: each
      // touch pushes the wake-up out instead of leaving it to poll.
      const quietFor = Date.now() - activityRef.current;
      if (quietFor < quietMs) {
        schedule(quietMs - quietFor);
        return;
      }
      const chosen = pick(key);
      if (!chosen) {
        schedule(AUTO_RETRY_MS);
        return;
      }
      onFire(key, chosen, dwellMs);
    };
    schedule(minMs + Math.random() * (maxMs - minMs));
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [key, enabled, open, minMs, maxMs, quietMs, dwellMs, activityRef, pick, onFire]);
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
  // `?touchPauseSec=N` for testing; `config.touchPauseSec` to tune a device.
  // Read off the free-form config rather than declared in ComputersConfig,
  // which is being edited elsewhere right now.
  const touchPauseOverride =
    typeof window !== 'undefined'
      ? Number(new URLSearchParams(window.location.search).get('touchPauseSec'))
      : NaN;
  const touchPauseMs =
    (Number.isFinite(touchPauseOverride) && touchPauseOverride > 0
      ? touchPauseOverride
      : typeof cfg.touchPauseSec === 'number' && cfg.touchPauseSec > 0
        ? cfg.touchPauseSec
        : DEFAULT_TOUCH_PAUSE_SEC) * 1000;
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

  // ---- attract mode settings ----
  //
  // On unless an admin turns it off. `?autoBubble=0` disables it for a preview
  // or a screenshot; `?autoBubble=1` forces it back on. The min/max/dwell
  // overrides exist because the natural waits are far too long to sit through
  // when checking the behaviour by hand.
  const autoParam =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('autoBubble')
      : null;
  const autoBubbleOn =
    autoParam === '0' || autoParam === 'off'
      ? false
      : autoParam !== null
        ? true
        : cfg.autoBubble !== false;
  const autoSec = (key: string, cfgVal: unknown, fallback: number) => {
    const q =
      typeof window !== 'undefined'
        ? Number(new URLSearchParams(window.location.search).get(key))
        : NaN;
    if (Number.isFinite(q) && q > 0) return q;
    return typeof cfgVal === 'number' && cfgVal > 0 ? cfgVal : fallback;
  };
  const autoMinMs = autoSec('autoBubbleMinSec', cfg.autoBubbleMinSec, DEFAULT_AUTO_MIN_SEC) * 1000;
  // Never below the minimum: a max under it would make the random range empty
  // and the wait collapse to whatever Math.random happened to return.
  const autoMaxMs = Math.max(
    autoMinMs,
    autoSec('autoBubbleMaxSec', cfg.autoBubbleMaxSec, DEFAULT_AUTO_MAX_SEC) * 1000,
  );
  const autoDwellMs =
    autoSec('autoBubbleDwellSec', cfg.autoBubbleDwellSec, DEFAULT_AUTO_DWELL_SEC) * 1000;
  const autoQuietMs =
    autoSec('autoBubbleQuietSec', cfg.autoBubbleQuietSec, DEFAULT_AUTO_QUIET_SEC) * 1000;
  // Self-opened bubbles drive the artifact's light the same way a tapped one
  // does, since the point is that they are indistinguishable from a tap. Set
  // false where the fixture should only ever answer to a person.
  const autoBubbleLight = cfg.autoBubbleLight !== false;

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

  // `?minimap=0` drops the overview strip — a clean A/B when measuring the
  // banner's frame rate, and a way to see the artwork unobstructed.
  const minimapOn = typeof window === 'undefined'
    || window.location.search.indexOf('minimap=0') === -1;

  // Clickable markers: any marker with a mapped computer (or all in debug).
  // `missing` rows have no "+" in the artwork — drawing a marker, a tap target
  // or a ping ring for one puts it on blank background. Excluded even in debug,
  // where the overlay exists to check alignment against real markers.
  const activeDefs = useMemo(
    () => HOTSPOTS.filter((d) => !d.missing && (resolvedByMarker.has(d.index) || debugHotspots)),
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
  // serves both modes. See BubbleKey at module scope.
  const [openMap, setOpenMap] = useState<Partial<Record<BubbleKey, OpenBubble>>>({});
  // Which viewports have their minimap window held by a finger. A scrubbed
  // banner is frozen exactly the way an open info box freezes it, so the
  // artwork stays where it is put instead of drifting out from under the drag.
  const [scrubbing, setScrubbing] = useState<Partial<Record<BubbleKey, boolean>>>({});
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

  // Attract mode's quiet period, per split half. Declared here because
  // armIdleTimer below stamps them; the merged banner's equivalent
  // (`lastActivityRef`) lives with the rest of the attract section further
  // down. One per half rather than one shared clock: a person working their
  // side of a split must hold cards off their own half only — the other half
  // may be standing empty, and that is exactly where a card should open.
  const activityARef = useRef(0);
  const activityBRef = useRef(0);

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

  // `holdMs` overrides the idle timeout for this one arming — attract mode uses
  // it to give a bubble nobody asked for a shorter stay. Every later call comes
  // from a real interaction and omits it, so touching a self-opened bubble
  // promotes it to the normal timeout.
  //
  // `auto` marks the one arming that is NOT a person: the card attract mode
  // just opened by itself.
  const armIdleTimer = useCallback((key: BubbleKey, holdMs?: number, auto?: boolean) => {
    const timer = idleTimersRef.current[key];
    if (timer) clearTimeout(timer);
    idleTimersRef.current[key] = setTimeout(() => closeBubble(key), holdMs ?? bubbleTimeoutMs);
    if (key !== 'a' && key !== 'b') return;
    // A card that opened by itself is not engagement, and must not be recorded
    // as any. Stamping the half here would restart the idle countdown the two
    // zones use to find their way back together — so a split banner nobody was
    // touching would keep re-arming itself and never rejoin. The moment the
    // visitor actually touches the card, onInteract arms without `auto` and the
    // half counts as used again.
    if (auto) return;
    // Interacting inside a box — paging through images, or opening it — is
    // engagement with that half, so tell the engine too. Without this the
    // zone's recency would date from the press that opened the box, and a
    // visitor who read for a minute would count as the STALER half and have
    // their view pulled away at the merge.
    zoneEngineRef.current?.touchZone(key);
    // Same reasoning for attract mode's own quiet period: someone reading this
    // half is using it, so no card may open on top of them.
    (key === 'a' ? activityARef : activityBRef).current = Date.now();
  }, [closeBubble, bubbleTimeoutMs]);

  useEffect(() => () => {
    for (const t of Object.values(idleTimersRef.current)) {
      if (t) clearTimeout(t);
    }
  }, []);

  const openBubble = useCallback(
    (
      key: BubbleKey,
      hotspot: ComputerHotspot,
      color: string,
      def: HotspotDef,
      target: HTMLElement,
      opts?: { holdMs?: number; auto?: boolean },
    ) => {
      openTargetRef.current[key] = target;
      openDefRef.current[key] = def;
      anchorCorrectedRef.current[key] = false;
      const g = markerGeom(def, target.getBoundingClientRect());
      setOpenMap((prev) => ({
        ...prev,
        [key]: {
          hotspot,
          color,
          anchorX: g.x,
          anchorY: g.y,
          obstruction: g.obstruction,
          auto: opts?.auto,
        },
      }));
      armIdleTimer(key, opts?.holdMs, opts?.auto);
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
      // A bubble attract mode opened by itself lights its computer only if the
      // site wants it to. Left on, an unattended banner switches a fixture
      // every half-minute from open to close, all day — worth being able to
      // turn off without giving up the self-opening bubbles themselves.
      if (bubble?.auto && !autoBubbleLight) continue;
      const signal = bubble?.hotspot.signal;
      if (typeof signal === 'number') s.add(signal);
    }
    return s;
  }, [openMap, autoBubbleLight]);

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
    mergedHeld: Boolean(openMap.solo) || Boolean(scrubbing.solo),
  });
  zoneEngineRef.current = zoneEngine;
  const splitActive = multiUser && shouldScroll && zoneEngine.zones !== null;

  // A zone freezes only for its OWN bubble. This is what stops one person's tap
  // from halting the other person's banner.
  // A held minimap window freezes it the same way, so the artwork stays put
  // under the drag.
  const zoneFrozen = (key: BubbleKey) => Boolean(openMap[key]) || Boolean(scrubbing[key]);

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
        /** Single-user only. Two-person mode hands each move's dx straight to
         *  the engine, but with no engine running there is nothing holding a
         *  running total, so the drag is measured from where it started:
         *  where the finger was when it crossed the threshold, and the banner
         *  offset at that moment. Absolute rather than accumulated, so a long
         *  drag cannot creep away from the finger. */
        anchorX?: number;
        anchorOffset?: number;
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

  // ---- attract mode ----
  //
  // Timestamp of the last touch anywhere on the banner. Recorded in the capture
  // handler below, before any of its own early returns, so it is kept in
  // single-user mode too.
  const lastActivityRef = useRef(0);
  // Markers shown recently, newest first.
  const autoRecentRef = useRef<number[]>([]);

  // Choose a computer to open by itself: on screen, clear of both edges, not
  // one of the last few, and — preferably — with media to show.
  //
  // The pick is made from the live DOM rather than from scroll offsets: the
  // marker buttons are already laid out inside the (possibly duplicated,
  // possibly split) track, so their rectangles are the truth about what a
  // visitor can actually see, at whatever position the banner has reached.
  //
  // `key` names the viewport to pick for. A split half is a viewport in its own
  // right: only the markers inside it are visible to the person standing at it,
  // it is half as wide, and it carries its own pinned title panel at its own
  // left edge. Scoping the query and the edge margins to that half is what
  // keeps a card from being "chosen" behind the divider or under the panel —
  // the other half's markers are clipped, not absent, so a query against the
  // whole root would happily pick one nobody can see.
  const pickAutoHotspot = useCallback((key: BubbleKey): AutoPick | null => {
    const root = containerRef.current;
    if (!root) return null;
    const scope =
      key === 'solo' ? root : root.querySelector<HTMLElement>(`[data-zone="${key}"]`);
    if (!scope) return null;
    const viewRect = scope.getBoundingClientRect();
    if (viewRect.width <= 0) return null;
    const margin = viewRect.width * AUTO_EDGE_MARGIN;
    // The fixed title panel hides the first stretch of the track. Its width is
    // set by the banner's HEIGHT while the margin is set by its WIDTH, so on a
    // tall, narrow banner — or on a split half, which is half the width at the
    // same height — the margin alone does not clear it, and a computer still
    // behind the panel would be "chosen" with the card pointing at nothing.
    const panelW = shouldScroll ? (TITLE_PANEL_W / SVG_VIEWBOX.width) * copyWidth : 0;
    const minX = viewRect.left + Math.max(margin, panelW + margin * 0.5);
    const maxX = viewRect.right - margin;
    if (minX >= maxX) return null;
    const centreX = viewRect.left + viewRect.width / 2;

    // The banner renders two copies of the artwork, so the same marker can be
    // on screen twice. Keep whichever copy sits closer to the middle — it has
    // the longest run before it scrolls out.
    const best = new Map<number, { def: HotspotDef; el: HTMLElement; dist: number }>();
    for (const el of scope.querySelectorAll<HTMLElement>('button[data-marker]')) {
      const idx = Number(el.getAttribute('data-marker'));
      if (!resolvedByMarker.has(idx)) continue;
      const def = HOTSPOTS.find((h) => h.index === idx);
      if (!def) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0) continue;
      const a = markerAnchor(def, r);
      if (a.x < minX || a.x > maxX) continue;
      const dist = Math.abs(a.x - centreX);
      const prev = best.get(idx);
      if (!prev || dist < prev.dist) best.set(idx, { def, el, dist });
    }
    if (best.size === 0) return null;

    const recent = autoRecentRef.current;
    let pool = [...best.values()];
    // A self-opened card that says "No media yet" is worse than no card at all,
    // so those are only used when the banner has nothing else to offer.
    const withMedia = pool.filter((c) =>
      resolvedByMarker.get(c.def.index)?.hotspot.sections.some((s) => s.items.length > 0),
    );
    if (withMedia.length > 0) pool = withMedia;
    const fresh = pool.filter((c) => !recent.includes(c.def.index));
    if (fresh.length > 0) pool = fresh;

    const chosen = pool[Math.floor(Math.random() * pool.length)];
    const content = resolvedByMarker.get(chosen.def.index);
    if (!content) return null;
    return { def: chosen.def, el: chosen.el, content };
  }, [resolvedByMarker, shouldScroll, copyWidth]);

  const soloOpen = Boolean(openMap.solo);
  const aOpen = Boolean(openMap.a);
  const bOpen = Boolean(openMap.b);

  // Open the chosen card. Shared by all three schedulers, so a card that opens
  // in a split half is the same card, on the same terms, as one on the merged
  // banner — including the shared "recently shown" memory, which keeps the two
  // halves from offering the same computer at the same moment.
  const fireAutoBubble = useCallback(
    (key: BubbleKey, pick: AutoPick, holdMs: number) => {
      autoRecentRef.current = [pick.def.index, ...autoRecentRef.current].slice(0, AUTO_RECENT_MEMORY);
      openBubble(key, pick.content.hotspot, pick.content.color, pick.def, pick.el, {
        holdMs,
        auto: true,
      });
    },
    [openBubble],
  );

  const sized = size.h > 0 && size.w > 0;
  // A half converging on the other is on its way back to being one banner. A
  // card opening now would freeze it mid-travel and stall the rejoin in plain
  // sight, so attract mode stands aside for the few seconds that takes and the
  // merged scheduler picks it up on the other side.
  const zoneAttractOn = autoBubbleOn && sized && splitActive && !zoneEngine.converging;

  // One scheduler per viewport. The merged banner runs only while merged; each
  // half runs only while split, and each keeps its own quiet period, so a
  // visitor working one side never suppresses the card that draws the next
  // person to the other.
  useAttractSchedule({
    key: 'solo',
    enabled: autoBubbleOn && sized && !zonesActive,
    open: soloOpen,
    minMs: autoMinMs,
    maxMs: autoMaxMs,
    quietMs: autoQuietMs,
    dwellMs: autoDwellMs,
    activityRef: lastActivityRef,
    pick: pickAutoHotspot,
    onFire: fireAutoBubble,
  });
  useAttractSchedule({
    key: 'a',
    enabled: zoneAttractOn,
    open: aOpen,
    minMs: autoMinMs,
    maxMs: autoMaxMs,
    quietMs: autoQuietMs,
    dwellMs: autoDwellMs,
    activityRef: activityARef,
    pick: pickAutoHotspot,
    onFire: fireAutoBubble,
  });
  useAttractSchedule({
    key: 'b',
    enabled: zoneAttractOn,
    open: bOpen,
    minMs: autoMinMs,
    maxMs: autoMaxMs,
    quietMs: autoQuietMs,
    dwellMs: autoDwellMs,
    activityRef: activityBRef,
    pick: pickAutoHotspot,
    onFire: fireAutoBubble,
  });

  // In split mode the offsets are driven by the engine, not CSS, so the freeze
  // has to be told to it — a paused animation would do nothing there.
  const heldA = Boolean(openMap.a) || Boolean(scrubbing.a);
  const heldB = Boolean(openMap.b) || Boolean(scrubbing.b);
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
    // The banner implements its own drag from pointer events, so the browser
    // must hand over the whole gesture rather than keeping the option to treat
    // a horizontal swipe as a pan. The global `touch-action: manipulation` on
    // body only rules out double-tap zoom; panning stays on the table, and a
    // drag the compositor decides to claim arrives as a pointercancel with the
    // move stream cut off — the banner simply does not follow the finger.
    touchAction: 'none',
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

  // ---- where-am-I minimap ----
  //
  // The overview strip at the top needs the banner's CURRENT scroll position.
  // Each track element is kept here and asked for it directly, so there is one
  // source of truth and the strip can never drift from the artwork.
  //
  // NEVER read this with getComputedStyle. It was written that way first, and
  // it made single-user mode stutter while two-person mode stayed smooth —
  // which is the tell. Single-user is the only mode driven by a CSS keyframe
  // animation, and asking for the computed transform of a compositor-animated
  // element forces Blink to resolve that animation on the main thread on every
  // sample. Measured over 6s: 452 UpdateLayoutTree against 359 without the
  // strip, i.e. one forced style recalc per sample, on top of whatever the
  // de-composited banner then costs to repaint.
  //
  // So each mode is read the cheap way instead, and neither touches style
  // resolution:
  //   two-person — the transform is an inline string WE set, so parse it;
  //   single-user — take the position from the animation's own clock.
  const trackRefs = useRef<Partial<Record<BubbleKey, HTMLDivElement | null>>>({});
  // Element.getAnimations() does resolve style, so the Animation object is
  // fetched once and kept. Reading currentTime off it afterwards does not.
  const trackAnimRef = useRef<Partial<Record<BubbleKey, Animation | null>>>({});

  // Anything that re-writes the keyframes (a resize changes the duration, a
  // direction flip swaps the animation) makes a cached Animation stale.
  useEffect(() => {
    trackAnimRef.current = {};
  }, [durationSec, copyWidth, direction, shouldScroll]);

  const readTrackOffset = useCallback(
    (key: string) => {
      const k = key as BubbleKey;
      const el = trackRefs.current[k];
      if (!el) return null;

      // Two-person mode (and the merged banner while multi-user is on): the
      // engine's offset is written straight onto the element, so reading it
      // back is a plain string read.
      const inline = el.style.transform;
      if (inline) {
        const m = /translateX\((-?[\d.]+)px\)/.exec(inline);
        // Translated LEFT as the banner advances, so negate to get distance
        // travelled.
        if (m) return -parseFloat(m[1]);
      }

      // Single-user: the CSS keyframes drive it. The timing function is linear
      // and one iteration covers exactly one copy width, so elapsed time maps
      // straight onto position. A paused animation holds its currentTime, which
      // is what freezes the window with the banner when an info box opens.
      if (!(durationSec > 0) || !(copyWidth > 0)) return null;
      // currentTime is the only read here that costs nothing. Both
      // getAnimations() and playState resolve style, so neither may sit in the
      // per-sample path — measured over 2000 reads with style dirtied between
      // each: currentTime 0.6ms (= baseline), playState 4.0ms,
      // getAnimations() 5.3ms, getComputedStyle().transform 34.1ms.
      //
      // A cancelled animation reports currentTime null, so staleness is
      // detected for free and getAnimations() runs only when there is actually
      // nothing to read.
      let anim = trackAnimRef.current[k] || null;
      let ms = anim ? animMs(anim) : null;
      if (ms === null) {
        anim = el.getAnimations()[0] || null;
        trackAnimRef.current[k] = anim;
        ms = anim ? animMs(anim) : null;
      }
      if (ms === null) return null;
      const progress = (((ms / 1000) % durationSec) + durationSec) % durationSec / durationSec;
      // Scrolling right runs the same keyframes backwards.
      return (direction === 'right' ? 1 - progress : progress) * copyWidth;
    },
    [durationSec, copyWidth, direction],
  );

  // ---- scrubbing from the minimap ----
  //
  // Dragging the strip's window travels the timeline. The position has to be
  // pushed into whichever mechanism owns the banner, which is the same split as
  // reading it back:
  //
  //   two-person — the engine owns the offset, so hand it the new one;
  //   single-user — the CSS keyframes own it, so SEEK the animation rather than
  //     taking the transform over. Handing the track an inline transform here
  //     would mean handing it back on release, and the keyframes restart at
  //     translateX(0) when they resume — the jump back to 1980 this file warns
  //     about elsewhere. Seeking leaves the animation in charge throughout, so
  //     it simply carries on from wherever it was dropped.
  const applyScrub = useCallback(
    (key: string, offset: number) => {
      const k = key as BubbleKey;
      if (!(copyWidth > 0)) return;
      if (multiUser && shouldScroll) {
        zoneEngine.scrubTo(k, offset);
        return;
      }
      const el = trackRefs.current[k];
      if (!el || !(durationSec > 0)) return;
      let anim = trackAnimRef.current[k] || null;
      if (!anim || animMs(anim) === null) {
        anim = el.getAnimations()[0] || null;
        trackAnimRef.current[k] = anim;
      }
      if (!anim) return;
      // The inverse of the mapping the minimap reads back with.
      const progress = offset / copyWidth;
      const fraction = direction === 'right' ? 1 - progress : progress;
      anim.currentTime = (((fraction % 1) + 1) % 1) * durationSec * 1000;
    },
    [copyWidth, durationSec, direction, multiUser, shouldScroll, zoneEngine],
  );

  // Freeze one viewport while something other than the clock is driving its
  // position — a minimap scrub, or a finger dragging the artwork itself. The
  // same freeze an open info box uses, so the banner cannot drift out from
  // under the gesture while a hand is holding it still.
  const beginHold = useCallback((key: string) => {
    setScrubbing((prev) => (prev[key as BubbleKey] ? prev : { ...prev, [key]: true }));
  }, []);

  const beginScrub = useCallback(
    (key: string) => {
      // Travelling the timeline from the strip abandons whatever was open: a
      // scrub crosses decades, and the tail would point at a computer no
      // longer anywhere near the screen. Dragging the artwork is gentler and
      // keeps to the existing rule instead — it dismisses only the bubble that
      // same press opened.
      closeBubble(key as BubbleKey);
      beginHold(key);
    },
    [closeBubble, beginHold],
  );

  // ---- touch to pause ----
  //
  // Touching the banner ANYWHERE stops it, not only touching a computer. It
  // stays stopped while a finger is down and for a quiet period after the last
  // one lifts, then carries on from where it was left. Without this the only
  // way to stop a moving wall is to hit one of the computers exactly, which on
  // a banner this size is a moving target.
  //
  // The pause is DEFAULT_TOUCH_PAUSE_SEC, and it ends on its own — a tap does
  // not toggle it back. Tapping again during it just buys another full pause.
  //
  // A DRAG is exempt: it holds the banner while the finger is down, then hands
  // it straight back on release. Someone who has just placed the banner by hand
  // has already said where they want it, and parking it afterwards only makes
  // them wait to carry on.
  //
  // Split zones are deliberately left out: a finger down already stops its own
  // half (the engine treats it as dragging), and holding a zone for the quiet
  // period on top of that would keep it from ever converging, which is what
  // the two halves use to find their way back together.
  // One timer per viewport. Split halves park independently: one person letting
  // go must not start the other's banner moving, and must not restart their own
  // early either.
  const touchPauseRef = useRef<Partial<Record<BubbleKey, ReturnType<typeof setTimeout>>>>({});

  const clearTouchPause = useCallback((key: BubbleKey) => {
    const timer = touchPauseRef.current[key];
    if (timer) {
      clearTimeout(timer);
      delete touchPauseRef.current[key];
    }
  }, []);

  const endHold = useCallback((key: string) => {
    setScrubbing((prev) => {
      if (!prev[key as BubbleKey]) return prev;
      const next = { ...prev };
      delete next[key as BubbleKey];
      return next;
    });
  }, []);

  /** A finger went down on this viewport: stop, and cancel any pending resume
   *  so a second touch during the pause extends it rather than being cut
   *  short by the timer the first one left running. */
  const holdForTouch = useCallback(
    (key: BubbleKey) => {
      clearTouchPause(key);
      beginHold(key);
    },
    [clearTouchPause, beginHold],
  );

  /** Hand a viewport back to the clock now, with no pause. Only the
   *  split/merge safety net needs this; every ordinary release parks first. */
  const resumeNow = useCallback(
    (key: BubbleKey) => {
      clearTouchPause(key);
      endHold(key);
    },
    [clearTouchPause, endHold],
  );

  /** Leave the banner where it is for the pause, then let the clock take it
   *  back. Every release ends here — a tap, a drag of the artwork, or a
   *  minimap scrub — so whatever a visitor just put in front of themselves
   *  stays there long enough to actually look at. */
  const parkThenResume = useCallback(
    (key: BubbleKey) => {
      clearTouchPause(key);
      touchPauseRef.current[key] = setTimeout(() => {
        delete touchPauseRef.current[key];
        endHold(key);
      }, touchPauseMs);
    },
    [clearTouchPause, endHold, touchPauseMs],
  );

  /** Letting go of the minimap window parks the banner on what was just
   *  scrubbed to, same as any other release. Split zones resume as before —
   *  the engine owns their motion. */
  const endScrubHold = useCallback(
    (key: string) => parkThenResume(key as BubbleKey),
    [parkThenResume],
  );

  // Safety net for a press that splits the screen: the hold is taken under
  // 'solo' before the zones exist, and 'solo' stops being rendered the moment
  // they do, so it would sit there frozen and reappear at the merge.
  useEffect(() => {
    // Splitting: a hold taken under 'solo' would sit frozen unrendered and
    // reappear at the merge. Merging: a half's hold would outlive the half,
    // and re-splitting later would start that side already stopped.
    if (zonesActive) {
      // Both halves have just been touched — two fingers landing at once is
      // what split the screen. Start each half's attract clock from here, or
      // these refs would still hold whatever they held before the split (zero
      // the first time), which reads as "idle since the epoch" and would open a
      // card under the arriving person's hand a few seconds later. The press
      // itself cannot do this: when it runs, the zones do not exist yet.
      const t = Date.now();
      activityARef.current = t;
      activityBRef.current = t;
      resumeNow('solo');
    } else {
      resumeNow('a');
      resumeNow('b');
    }
  }, [zonesActive, resumeNow]);

  useEffect(
    () => () => {
      for (const timer of Object.values(touchPauseRef.current)) {
        if (timer) clearTimeout(timer);
      }
    },
    [],
  );

  // Swapped in once ready; until then the copies keep the SVG, so the banner
  // still paints on the first frame rather than waiting on the raster.
  const [artworkSrc, setArtworkSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!(copyWidth > 0) || !(size.h > 0)) return;
    let cancelled = false;
    rasteriseBanner(copyWidth).then((url) => {
      if (!cancelled) setArtworkSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [copyWidth, size.h]);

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
  const renderCopy = (
    copyKey: string,
    interactive: boolean,
    bubbleKey: BubbleKey = 'solo',
    offsetPx: number | null = null,
  ) => (
    <div key={copyKey} style={{ position: 'relative', flex: 'none' }}>
      <img src={artworkSrc || computersSvg} alt="computers" style={imgStyle} draggable={false} />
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
      {/* ---- the travelling title ----
          Each copy carries its own baked-in wordmark at the head of the
          artwork, drawn as outlined paths. It is blanked here — violet, with
          the dot grid painted back so the band keeps its texture instead of
          going flat — and re-drawn from the same PNG the fixed panel uses, at
          the same size and offset. Same asset, same geometry, so the two read
          as one piece of type rather than two similar ones.

          Why re-draw it rather than just hide it: THIS copy scrolls, so it
          marks where the timeline begins. It enters at the far edge of the
          screen once a lap, leading the first computer in, and crosses the
          whole width to the pinned wordmark — which stays put as the heading.

          Geometry ends the journey, with no per-frame work: the viewport is
          clipped at the panel's opaque edge (44.5 units in) and the pinned
          wordmark ends at 40.2, so the mark dissolves into the panel's feather
          and is wiped in the ~4 units before the two would touch. The only
          thing driven by the clock is whether it is shown at all — see
          travellingTitleShown, which keeps it off at progress 0, where this
          copy's own wordmark is parked beside the pinned one and would
          otherwise greet every page load as a second, stationary title. */}
      {size.h > 0 && shouldScroll && (() => {
        const panelW = (TITLE_PANEL_W / SVG_VIEWBOX.width) * copyWidth;
        // Identical to the fixed panel's own sizing, so the travelling mark and
        // the pinned one are the same size and sit on the same band.
        const bandH = size.h * (TITLE_BAND_BOTTOM - TITLE_BAND_TOP);
        const oh = bandH * TITLE_OVERLAY_SCALE;
        const ow = oh * TITLE_OVERLAY_ASPECT;
        return (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: panelW,
              height: size.h,
              pointerEvents: 'none',
            }}
          >
            <div style={{ position: 'absolute', inset: 0, backgroundColor }} />
            {/* Static grid: this layer travels with the copy, so animating it
                too would run the dots at double the artwork's speed. */}
            <div style={{ position: 'absolute', inset: 0, ...dotLayerStyle(0, 0, false) }} />
            <img
              src={TITLE_OVERLAY_SRC}
              alt=""
              aria-hidden
              draggable={false}
              style={{
                position: 'absolute',
                left: (panelW - ow) / 2,
                top: size.h * TITLE_BAND_TOP + (bandH - oh) / 2,
                width: `${ow}px`,
                height: `${oh}px`,
                maxWidth: 'none',
                display: 'block',
                userSelect: 'none',
                pointerEvents: 'none',
                // Merged/single-user runs on the CSS clock, so the fade does
                // too — no JS in the scroll path. Split mode has no track
                // animation to ride (the rAF engine writes the transform), and
                // it re-renders every frame anyway, so the same curve is just
                // evaluated here.
                ...(offsetPx === null
                  ? {
                      animationName: 'computers-title-in',
                      animationDuration: `${durationSec}s`,
                      animationTimingFunction: 'linear',
                      animationIterationCount: 'infinite',
                      animationDirection: direction === 'right' ? 'reverse' : 'normal',
                      animationPlayState: zoneFrozen(bubbleKey) ? 'paused' : 'running',
                    }
                  : {
                      visibility:
                        copyWidth > 0 &&
                        travellingTitleShown(
                          (((offsetPx % copyWidth) + copyWidth) % copyWidth) / copyWidth,
                        )
                          ? 'visible'
                          : 'hidden',
                    }),
              }}
            />
          </div>
        );
      })()}
      {/* Ping rings, one per LIVE marker — rendered before the buttons so the
          transparent hit areas stay on top and the rings can never swallow a
          tap. `activeDefs` is already the set with content (plus every marker
          in debug), so scenery computers stay quiet and only what can actually
          be opened advertises itself.

          Paused with the zone, exactly like the track and the dot texture: when
          a bubble is open its zone stands still, and rings pinging on a frozen
          banner would look like the scroll had broken. */}
      {size.h > 0 && activeDefs.map((def) => {
        const d = PLUS_PING_D * svgScale;
        return (
          <span
            key={`ping-${def.index}`}
            className="computers-plus-ping"
            aria-hidden
            style={{
              position: 'absolute',
              left: (def.cx / SVG_VIEWBOX.width) * copyWidth - d / 2,
              top: (def.cy / SVG_VIEWBOX.height) * size.h - d / 2,
              width: d,
              height: d,
              borderRadius: '50%',
              // The marker's own colour from the artwork, so a ring always
              // belongs to the dot it comes from. Crisp edge plus a soft fill:
              // the ring alone is legible but flat, and the faint glow gives it
              // body at kiosk viewing distance. Kept weak on purpose — pushed
              // any stronger it hazes the illustration it sits on.
              // Thin: the border scales with the ring, so a heavy line here
              // ends up heavier still by the time the ring is at full extent.
              border: `${Math.max(1, 0.45 * svgScale)}px solid ${def.color}`,
              background: `radial-gradient(circle, ${def.color}40 0%, transparent 68%)`,
              boxSizing: 'border-box',
              pointerEvents: 'none',
              opacity: 0,
              animationName: 'computers-plus-ping',
              animationDuration: `${PLUS_PING_SEC}s`,
              animationTimingFunction: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
              animationIterationCount: 'infinite',
              // Negative, and stepped by a figure that does not divide the
              // cycle, so markers start mid-ping rather than all waiting for a
              // first beat together — and no two neighbours ever land in step.
              animationDelay: `${-((def.index * 0.41) % PLUS_PING_SEC).toFixed(2)}s`,
              animationPlayState: zoneFrozen(bubbleKey) ? 'paused' : 'running',
            }}
          />
        );
      })}
      {size.h > 0 && HOTSPOTS.map((def) => {
        const content = resolvedByMarker.get(def.index);
        if (def.missing) return null;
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
          <div
            ref={(el) => {
              trackRefs.current[bubbleKey] = el;
            }}
            style={trackStyle(offsetPx, frozen)}
          >
            {renderCopy(`${bubbleKey}-a`, true, bubbleKey, offsetPx)}
            {shouldScroll && renderCopy(`${bubbleKey}-b`, true, bubbleKey, offsetPx)}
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
    // Attract mode watches this: any touch, including one that opens nothing
    // and one on a banner that isn't in multi-user mode, restarts its quiet
    // period. Recorded before the early return below for exactly that reason.
    lastActivityRef.current = Date.now();
    // The same stamp for the half that was touched, while split. Taken from the
    // x position rather than from the engine's answer further down, because
    // that answer comes after this handler's early returns — and a press on the
    // minimap, which returns immediately below, is still this half being used.
    if (zonesActive && size.w > 0) {
      const left = containerRef.current?.getBoundingClientRect().left ?? 0;
      const ref = (e.clientX - left) / size.w < ZONE_SPLIT ? activityARef : activityBRef;
      ref.current = Date.now();
    }
    // A press that starts on the minimap belongs to the strip, not the banner.
    // This runs in the CAPTURE phase, so the strip's own stopPropagation could
    // never head it off — it has to be recognised here. Without it a scrub
    // would also drag the artwork, and on a two-person banner a second person
    // reaching for the strip would read as them arriving and split the screen.
    if ((e.target as HTMLElement | null)?.closest?.('[data-minimap]')) return;
    if (!shouldScroll) return;
    // Any touch stops the merged banner, wherever it lands — on a computer, on
    // the background, anywhere. Split halves are excluded: the engine already
    // stops the half a finger is on.
    // Merged: hold the one banner. Split: the press belongs to a half, but
    // which one is only known after the engine has seen it, so that case is
    // handled below once `zone` is resolved.
    if (!splitActive) holdForTouch('solo');
    // Single-user: nothing to split and no engine to tell, but the banner is
    // still draggable — record the press so onPointerMove can turn it into a
    // scroll. Everything below this point is two-person bookkeeping.
    if (!multiUser) {
      dragStateRef.current.set(e.pointerId, {
        startX: e.clientX,
        lastX: e.clientX,
        moved: false,
      });
      return;
    }
    const rect = containerRef.current?.getBoundingClientRect();
    const frac = size.w > 0 ? (e.clientX - (rect?.left ?? 0)) / size.w : 0;
    // The engine decides the split from every finger currently down, so a
    // second person pressing at the same instant splits immediately. The
    // pointer type is passed so a mouse — which can only ever be one pointer —
    // can still split by clicking one half then the other.
    const wasSplit = zoneEngine.zones !== null;
    const zone = zoneEngine.pointerDown(e.pointerId, frac, e.pointerType);
    // This half now has a finger on it: cancel any park still counting down on
    // it, so a fresh touch always gets a fresh pause.
    if (zone) holdForTouch(zone);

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
      if (!multiUser) {
        // Measure from here rather than from the press, or the banner would
        // jump the threshold distance the moment the drag is recognised.
        st.anchorX = e.clientX;
        st.anchorOffset = readTrackOffset('solo') ?? 0;
        // Stop the clock for the duration, so the artwork stays where the hand
        // puts it instead of sliding on underneath a stationary finger.
        beginHold('solo');
      }
    }
    if (!st.moved) return;
    if (multiUser) {
      zoneEngine.pointerDrag(e.pointerId, dx);
      return;
    }
    // Single-user. Dragging right pulls earlier content into view, i.e. moves
    // the banner back down the timeline — the same sign convention the engine
    // uses. Routed through applyScrub so the CSS keyframes are seeked rather
    // than overridden; see the note there.
    if (st.anchorX !== undefined && st.anchorOffset !== undefined) {
      applyScrub('solo', st.anchorOffset - (e.clientX - st.anchorX));
    }
  };

  const endPointer = (e: React.PointerEvent) => {
    // Always release the pointer in the engine, even when no drag state was
    // recorded for it. Bailing out when the map has no entry leaves the zone
    // stuck with dragging=true forever, and a zone that never goes idle can
    // never converge or merge.
    // Which half this pointer belonged to, read BEFORE pointerUp — that call
    // forgets the pointer, and afterwards there is no way back to its zone.
    const zone = zoneEngine.zoneOf(e.pointerId) as BubbleKey | null;
    dragStateRef.current.delete(e.pointerId);
    zoneEngine.pointerUp(e.pointerId);

    if (splitActive) {
      // Park just this half, and only once ITS own last finger is up. The other
      // half is untouched — one person letting go must not stop or start the
      // other's banner.
      if (!zone) return;
      const stillHeld = [...dragStateRef.current.keys()].some(
        (pid) => zoneEngine.zoneOf(pid) === zone,
      );
      if (!stillHeld) parkThenResume(zone);
      return;
    }

    // Wait for the LAST finger — otherwise one of two fingers lifting would
    // restart the banner while the other is still holding it.
    if (dragStateRef.current.size > 0) return;
    // Every release parks the banner for the pause, then it starts again on
    // its own — a tap, and equally a drag: someone who has just dragged to a
    // machine wants to look at it, not watch it slide away. Touching again
    // during the pause simply buys another full one, since the press cancels
    // the pending timer on the way down and this schedules a fresh one.
    //
    // An info box still open keeps its own freeze regardless — zoneFrozen ORs
    // the two — so this timer can never hand the banner back while someone is
    // still reading.
    parkThenResume('solo');
  };

  // A pointer released outside the window — or cancelled by the browser, which
  // happens on touch when a scroll gesture is claimed elsewhere — never
  // delivers pointerup to the container. Without this the zone keeps
  // dragging=true and can never go idle, so the halves never merge.
  useEffect(() => {
    const release = (ev: PointerEvent) => {
      // Park the same way an in-container release does, or a hold taken on the
      // way down would never be lifted and that half would stay frozen for
      // good. Read the zone before pointerUp forgets the pointer.
      const zone = zoneEngine.zoneOf(ev.pointerId) as BubbleKey | null;
      dragStateRef.current.delete(ev.pointerId);
      zoneEngine.pointerUp(ev.pointerId);
      if (zone) {
        const stillHeld = [...dragStateRef.current.keys()].some(
          (pid) => zoneEngine.zoneOf(pid) === zone,
        );
        if (!stillHeld) parkThenResume(zone);
      } else if (dragStateRef.current.size === 0) {
        parkThenResume('solo');
      }
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, [zoneEngine, parkThenResume]);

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

  // The slice of artwork a viewport actually shows, for the minimap's outline.
  // The scrolling viewport is inset behind the fixed title panel, so that strip
  // is title rather than timeline and is not part of the window.
  const minimapViewportInset = Math.max(0, titlePanelW - fadePx);
  const zoneW = size.w * ZONE_SPLIT;

  return (
    <div
      ref={containerRef}
      className="computers-root"
      style={wrapperStyle}
      onPointerDownCapture={onPointerDown}
      onPointerMoveCapture={onPointerMove}
      onPointerUpCapture={endPointer}
      onPointerCancelCapture={endPointer}
      // Kill native drag-and-drop for the whole banner. `touch-action: none`
      // above only settles who owns a TOUCH gesture; it says nothing about the
      // browser's drag-and-drop, which a mouse or pen press-and-move still
      // starts. When it fires, Chrome lifts a translucent snapshot of whatever
      // it decided the drag source was and floats it under the cursor — the
      // "ghost copy of the artwork" — while the banner's own pointer-driven
      // scroll gets nothing, because the drag swallows the move stream.
      //
      // Every <img> here already sets draggable={false}, so this is not about
      // one stray image: a selection is a drag source too, and preventing the
      // dragstart at the root closes off every source at once, whatever it was.
      onDragStart={(e) => e.preventDefault()}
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
              // Attract mode scopes its search for a computer to open to this
              // element — the half's own clipping box. See pickAutoHotspot.
              data-zone={z.id}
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

      {/* The whole timeline in miniature, pinned at the top, with the slice
          currently on screen outlined. Only meaningful while the banner is
          wider than the screen — a static banner is already all visible.
          Rendered before the bubbles so an open info box covers it rather than
          being covered by it. */}
      {minimapOn && shouldScroll && size.h > 0 && size.w > 0 &&
        (splitActive && zoneEngine.zones
          ? // One strip per half, centred over its own zone. A single shared
            // strip would make each person read the other's position off the
            // same picture; this way each half answers only for itself.
            zoneEngine.zones.map((z, i) => (
              <BannerMinimap
                key={`minimap-${z.id}`}
                bannerHeight={size.h}
                slotWidth={zoneW}
                centerX={zoneW * (i === 0 ? 0.5 : 1.5)}
                copyWidth={copyWidth}
                backgroundColor={backgroundColor}
                windowKey={z.id}
                viewportWidthPx={Math.max(0, zoneW - minimapViewportInset)}
                readOffset={readTrackOffset}
                onScrub={applyScrub}
                onScrubStart={beginScrub}
                onScrubEnd={endScrubHold}
              />
            ))
          : (
            <BannerMinimap
              bannerHeight={size.h}
              slotWidth={size.w}
              centerX={size.w / 2}
              copyWidth={copyWidth}
              backgroundColor={backgroundColor}
              windowKey="solo"
              viewportWidthPx={Math.max(0, size.w - minimapViewportInset)}
              readOffset={readTrackOffset}
              onScrub={applyScrub}
              onScrubStart={beginScrub}
              onScrubEnd={endScrubHold}
            />
          ))}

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
// ---- "+" marker ping -------------------------------------------------------
// Most of this artwork is scenery; only the computers with content are
// tappable, and their "+" is tiny — measured off the raster it is a disc of
// exactly 2.0 SVG units in radius, about 13px on a 1080p kiosk. Left alone on a
// scrolling banner it reads as part of the illustration rather than an
// invitation, so each live marker sends out a slow ring.
//
// The ring starts just outside the disc (4.6 units) and expands to 2.4x, i.e. a
// final radius of 5.5 units — it stays close to the marker it belongs to rather
// than sweeping across the artwork. The tightest pair of markers in the artwork
// sits 30.3 units apart, so neighbouring rings never come near each other.
const PLUS_PING_D = 4.6; // base ring diameter, SVG units
const PLUS_PING_SEC = 3.4; // one ping plus its rest beat

const KEYFRAMES = `
@keyframes computers-scroll-left {
  from { transform: translateX(0); }
  to   { transform: translateX(-50%); }
}
@keyframes computers-scroll-right {
  from { transform: translateX(-50%); }
  to   { transform: translateX(0); }
}
/* The travelling wordmark. Same duration and play state as the track, so it
   stays in phase with the scroll; reversed when the banner runs right, exactly
   as computers-scroll-right reverses computers-scroll-left. Must match
   travellingTitleShown above. Visibility only — nothing here may animate a
   composited property, or the mark gets its own layer and has to blend through
   the fixed panel's mask on every frame it overlaps it. */
@keyframes computers-title-in {
  0%    { visibility: hidden; }
  3.9%  { visibility: hidden; }
  4%    { visibility: visible; }
  100%  { visibility: visible; }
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
/* The "+" ping. Transform and opacity only, under the same constraint as the
   split animations above — this hardware loses most of its frame rate to
   anything that repaints, so no filter, no box-shadow, no animated radius.
   The ring reaches full extent at 70% and then holds invisible, which builds
   the rest beat into the cycle: a continuous throb reads as decoration, a ping
   with a pause between reads as "touch me". */
@keyframes computers-plus-ping {
  0%   { transform: scale(1);   opacity: 0; }
  10%  { opacity: 0.8; }
  70%  { transform: scale(2.4); opacity: 0; }
  100% { transform: scale(2.4); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .computers-plus-ping { animation: none !important; }
}
/* Nothing in the banner is text to select or an image to drag away: a press is
   always either a tap on a computer or a drag of the artwork, both handled from
   pointer events. Without this a press-and-move can start a browser text
   selection, which is itself a drag source and puts a ghost of the page under
   the cursor. Paired with the onDragStart guard on the root — the guard stops
   the drag, this stops the selection that leads to one. */
.computers-root, .computers-root * {
  -webkit-user-drag: none;
  -webkit-user-select: none;
  user-select: none;
}
/* The divider's glow flares as the halves part, then settles to a thin line. */
@keyframes computers-divider-flare {
  from { opacity: 0; transform: scaleX(1) scaleY(0.4); }
  45%  { opacity: 1; transform: scaleX(9) scaleY(1); }
  to   { opacity: 1; transform: scaleX(1) scaleY(1); }
}
`;
