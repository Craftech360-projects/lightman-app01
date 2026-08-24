import { useEffect, useRef } from 'react';
// The dots-free artwork: at minimap scale the texture is sub-pixel noise, and
// this variant carries ~4800 fewer paths to rasterise.
import computersNoDotsSvg from './svg/computers-nodots.svg';
import { SVG_VIEWBOX } from './data/hotspots';

// ==========================================
// custom11-computers — "you are here" minimap
//
// The banner is several screens wide and scrolls continuously, so a visitor has
// no way to tell which part of the timeline is in front of them. This draws the
// WHOLE artwork as a small strip pinned to the top of the screen, with a bright
// window outlining the slice currently on screen. In two-person mode each half
// gets its own strip, showing that half's own position.
//
// The window's position is read from the live DOM transform of the scrolling
// track rather than recomputed here. That is the one source that is correct in
// every mode the banner has — the CSS keyframe animation, the rAF-driven offset
// used in two-person mode, a finger drag, and the freeze while an info box is
// open — with no timing logic duplicated from the template.
//
// ---- why this is a canvas and not an <img> ----
//
// It was an <img> of the SVG first, and that cost more than doubled the page's
// raster load. Measured over a fixed 6s window on the same machine: 1007ms of
// RasterTask without the strip, 2431ms with it. An SVG <img> is re-rasterised
// from its ~5000 paths whenever its tiles are invalidated, and sitting on top
// of a continuously scrolling banner invalidates it constantly. Two defences,
// both needed:
//
//   1. The artwork is rasterised ONCE into a canvas bitmap, shared by every
//      strip on screen. Re-drawing a bitmap is a blit; replaying 5000 paths is
//      not.
//   2. The strip is pushed onto its own compositor layer, so the banner
//      scrolling beneath it cannot invalidate it at all.
//
// Nothing here re-renders either: the strip is static markup and the window is
// moved by writing `transform` straight onto its element. At banner speed the
// window crosses the whole map over one loop, i.e. a few px per second, so
// sampling at SAMPLE_MS is smooth for a fraction of a frame's work.
//
// Keep blurred shadows off everything in here. This hardware's integrated GPU
// is already documented as losing most of its frame rate to full-surface
// filters, and a blurred shadow on the moving window is that same cost on every
// step it takes. The window is a bare outline for the same reason it has no
// shadow: anything filled or feathered inside it reads as a glow.
//
// The offset itself comes from the template's readOffset, which is careful to
// avoid getComputedStyle — see the note beside it. Sampling the computed
// transform of the CSS-animated track is what made single-user mode stutter.
// ==========================================

const SVG_ASPECT = SVG_VIEWBOX.width / SVG_VIEWBOX.height;

// Size. Height-led, so the strip keeps the same visual weight on any display,
// then capped against the width of the slot it sits in — which is the whole
// screen normally, but only half of it per strip once the banner splits.
const MAP_H_FRAC = 0.1; // of banner height
const MAP_MAX_W_FRAC = 0.42; // of the slot's width
const MAP_TOP_FRAC = 0.028; // gap above the strip, as a fraction of height

// How often the window is repositioned. The banner covers one copy width per
// loop, so on screen this window moves single-digit px/sec — 60ms steps land
// well under a pixel apart and read as continuous motion.
const SAMPLE_MS = 60;

// Everything outside the window is knocked back by this much, so the outlined
// slice is the brightest thing on the strip. Baked into the bitmap rather than
// laid over it as a second element: one less surface to composite, and it never
// changes.
const SCRIM = 'rgba(20,22,52,0.3)';

// ---- the shared bitmap ----
//
// Rasterised at the artwork's native size. Every strip is drawn smaller than
// this (a 4K panel's is ~1150 CSS px against the artwork's 1712), so the source
// always has at least as many pixels as the destination and the downscale stays
// crisp. Done once per page load, shared by both strips in split mode.
let rasterPromise: Promise<HTMLCanvasElement | null> | null = null;

function rasteriseArtwork(): Promise<HTMLCanvasElement | null> {
  if (rasterPromise) return rasterPromise;
  rasterPromise = new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = SVG_VIEWBOX.width;
        c.height = SVG_VIEWBOX.height;
        const ctx = c.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, c.width, c.height);
        ctx.fillStyle = SCRIM;
        ctx.fillRect(0, 0, c.width, c.height);
        resolve(c);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = computersNoDotsSvg;
  });
  return rasterPromise;
}

interface BannerMinimapProps {
  /** measured banner (screen) height in px */
  bannerHeight: number;
  /** width of the region this strip is centred in — the screen, or one half */
  slotWidth: number;
  /** centre of that region, in px from the banner's left edge */
  centerX: number;
  /** width of one full copy of the artwork at banner scale, in px */
  copyWidth: number;
  /** the banner's own backdrop colour, painted behind the transparent artwork */
  backgroundColor: string;
  /** key of the track this strip follows ('solo', or a zone id) */
  windowKey: string;
  /** width of artwork actually visible in this viewport, in banner px */
  viewportWidthPx: number;
  /** current scroll offset of a track, in banner px; null if not measurable */
  readOffset: (key: string) => number | null;
  /** drag the window: put this viewport at `offset` banner px. */
  onScrub: (key: string, offset: number) => void;
  /** the window was grabbed / released — the banner holds still in between */
  onScrubStart: (key: string) => void;
  onScrubEnd: (key: string) => void;
}

export function BannerMinimap(props: BannerMinimapProps) {
  const {
    bannerHeight,
    slotWidth,
    centerX,
    copyWidth,
    backgroundColor,
    windowKey,
    viewportWidthPx,
    readOffset,
    onScrub,
    onScrubStart,
    onScrubEnd,
  } = props;

  const mapW = Math.min(bannerHeight * MAP_H_FRAC * SVG_ASPECT, slotWidth * MAP_MAX_W_FRAC);
  const mapH = mapW / SVG_ASPECT;
  // Banner px -> minimap px. The map shows exactly one copy of the artwork, so
  // an offset wrapped into [0, copyWidth) maps straight onto it.
  const scale = copyWidth > 0 ? mapW / copyWidth : 0;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const winRef = useRef<HTMLDivElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Last position written to the window, in minimap px. The drag needs to know
  // where the box currently is to decide whether it was grabbed, and by where.
  const winXRef = useRef(0);
  // The live drag: which pointer owns it, and how far into the box it was
  // grabbed, so the box keeps its position under the finger instead of
  // snapping its edge there.
  const dragRef = useRef<{ pointerId: number; grabDx: number } | null>(null);

  // The loop reads everything through this ref, so it is installed once and
  // survives the per-frame re-renders two-person mode does.
  const liveRef = useRef({ windowKey, copyWidth, mapW, scale, readOffset });
  liveRef.current = { windowKey, copyWidth, mapW, scale, readOffset };

  // Blit the shared bitmap into this strip's own canvas. Re-run only when the
  // size changes (a resize, or the split halving the slot).
  useEffect(() => {
    let cancelled = false;
    if (!(mapW > 0)) return;
    rasteriseArtwork().then((src) => {
      const c = canvasRef.current;
      if (cancelled || !src || !c) return;
      // Cap the device-pixel ratio: past 2x the extra pixels are invisible at
      // this size and only cost memory and blit time.
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.max(1, Math.round(mapW * dpr));
      c.height = Math.max(1, Math.round(mapH * dpr));
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(src, 0, 0, c.width, c.height);
    });
    return () => {
      cancelled = true;
    };
  }, [mapW, mapH]);

  useEffect(() => {
    let raf = 0;
    let last = -Infinity;
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      // While the window is being dragged it follows the banner every frame:
      // the position still comes from the banner, so the box can never promise
      // a place the artwork has not actually gone to.
      const gate = dragRef.current ? 0 : SAMPLE_MS;
      if (t - last < gate) return;
      last = t;
      const live = liveRef.current;
      const el = winRef.current;
      if (live.copyWidth <= 0 || !el) return;
      const off = live.readOffset(live.windowKey);
      if (off === null) return;
      // Wrap into one copy — the track loops, so laps carry no meaning.
      const x = (((off % live.copyWidth) + live.copyWidth) % live.copyWidth) * live.scale;
      winXRef.current = x;
      el.style.transform = `translateX(${x}px)`;
      // The visible slice can straddle the end of the artwork (the banner loops
      // seamlessly), so a second outline trails one map width behind and shows
      // the part that has already come round to the start.
      if (wrapRef.current) wrapRef.current.style.transform = `translateX(${x - live.mapW}px)`;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Release the hold if the strip goes away mid-drag (the banner splitting or
  // merging under someone's finger), or the banner would stay frozen forever.
  useEffect(
    () => () => {
      if (dragRef.current) {
        dragRef.current = null;
        onScrubEnd(windowKey);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  if (!(mapW > 0) || !(copyWidth > 0)) return null;

  const border = Math.max(2, mapH * 0.028);
  const radius = Math.max(3, mapH * 0.1);
  const winW = Math.max(border * 2, viewportWidthPx * scale);

  // Where the press landed, in minimap px from the strip's left edge.
  const localX = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = rootRef.current?.getBoundingClientRect();
    return e.clientX - (r?.left ?? 0);
  };

  // Turn a window position into the banner offset it represents, wrapped into
  // one copy. The strip covers exactly one copy, so this is a straight scale.
  const offsetForWindowX = (x: number) => {
    const off = x / scale;
    return ((off % copyWidth) + copyWidth) % copyWidth;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) return;
    const px = localX(e);
    const x = winXRef.current;
    // Grabbing the box itself keeps it under the finger; pressing the bare
    // strip jumps the box there first, centred, then drags from there. Both
    // ends of a box straddling the loop point count as the box.
    const inside = (start: number) => px >= start && px <= start + winW;
    const grabDx = inside(x) ? px - x : inside(x - mapW) ? px - (x - mapW) : winW / 2;
    dragRef.current = { pointerId: e.pointerId, grabDx };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.style.cursor = 'grabbing';
    onScrubStart(windowKey);
    onScrub(windowKey, offsetForWindowX(px - grabDx));
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    onScrub(windowKey, offsetForWindowX(localX(e) - d.grabDx));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    e.currentTarget.style.cursor = 'grab';
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    onScrubEnd(windowKey);
  };

  const windowStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    height: '100%',
    width: winW,
    boxSizing: 'border-box',
    border: `${border}px solid rgba(255,255,255,0.95)`,
    borderRadius: radius,
    // Outline only. A white wash inside the box reads as a glow rather than as
    // a frame, and the scrim behind already separates it from the rest.
    background: 'transparent',
    pointerEvents: 'none',
    // Moved every sample, so keep it on the compositor.
    willChange: 'transform',
    // Parked off-strip until the first sample lands, so the window never
    // flashes at the left edge on the frame it mounts.
    transform: 'translateX(-9999px)',
  };

  return (
    <div
      aria-hidden
      ref={rootRef}
      // The template's own capture handlers look for this and leave pointers
      // that start here alone — a scrub must not also drag the banner, and on a
      // two-person banner it must not read as the second person arriving and
      // split the screen.
      data-minimap="1"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      style={{
        position: 'absolute',
        left: centerX - mapW / 2,
        top: bannerHeight * MAP_TOP_FRAC,
        width: mapW,
        height: mapH,
        boxSizing: 'border-box',
        overflow: 'hidden',
        borderRadius: radius,
        backgroundColor,
        border: '1px solid rgba(255,255,255,0.28)',
        // The strip is a scrubber: drag the window to travel the timeline.
        pointerEvents: 'auto',
        cursor: 'grab',
        // A drag across a touch screen must not also pan or zoom the page.
        touchAction: 'none',
        // Its own compositor layer, and paint contained to it. Without this the
        // banner scrolling underneath invalidates the strip's tiles every frame
        // and the whole thing is re-rastered along with it.
        transform: 'translateZ(0)',
        contain: 'paint',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          pointerEvents: 'none',
        }}
      />
      <div ref={winRef} style={windowStyle} />
      <div ref={wrapRef} style={windowStyle} />
    </div>
  );
}
