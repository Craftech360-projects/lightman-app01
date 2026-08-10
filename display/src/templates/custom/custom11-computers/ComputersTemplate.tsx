import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useLightingSignal } from '@/hooks/useLightingSignal';
import { config } from '@/lib/config';
import computersSvg from './svg/computers.svg';
import { HOTSPOTS, SVG_VIEWBOX } from './data/hotspots';
import type { HotspotDef } from './data/hotspots';
import { COMPUTERS, DEFAULT_CATEGORY_COLORS, UNCATEGORIZED, categoryKey } from './data/computers';
import { InfoBubble } from './InfoBubble';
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
// ==========================================

interface ComputersTemplateProps {
  config: ComputersConfig;
  instanceId: string;
}

const DEFAULT_SPEED = 60; // px/sec
const DEFAULT_BG = '#606AA5'; // the SVG's own background color
const DEFAULT_BUBBLE_TIMEOUT_SEC = 30;
const SVG_ASPECT = SVG_VIEWBOX.width / SVG_VIEWBOX.height;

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
  const [open, setOpen] = useState<OpenBubble | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The tapped button + its hotspot def, kept so we can re-anchor the tail
  // after the banner freezes.
  const openTargetRef = useRef<HTMLElement | null>(null);
  const openDefRef = useRef<HotspotDef | null>(null);
  const anchorCorrectedRef = useRef(false);

  // Lutron fixture for the open computer — lit while its bubble is open, handed
  // back to Lutron when it closes.
  const { assert: assertLight, release: releaseLight } = useLightingSignal();

  const closeBubble = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = null;
    releaseLight();
    setOpen(null);
  }, [releaseLight]);

  const armIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(closeBubble, bubbleTimeoutMs);
  }, [closeBubble, bubbleTimeoutMs]);

  useEffect(() => () => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
  }, []);

  const openBubble = useCallback((hotspot: ComputerHotspot, color: string, def: HotspotDef, target: HTMLElement) => {
    openTargetRef.current = target;
    openDefRef.current = def;
    anchorCorrectedRef.current = false;
    const g = markerGeom(def, target.getBoundingClientRect());
    setOpen({ hotspot, color, anchorX: g.x, anchorY: g.y, obstruction: g.obstruction });
    // No-ops when the computer has no signal configured, and releases whatever
    // the previous bubble had lit.
    assertLight(hotspot.signal);
    armIdleTimer();
  }, [armIdleTimer, assertLight]);

  // Opening the bubble pauses the scroll (see animationPlayState below), but the
  // freeze lands a frame or two after the tap — long enough on slow kiosk GPUs
  // for the "+" to keep sliding, leaving the tail pointing at empty space. Once
  // the banner has frozen, re-measure the icon on the next frame and snap the
  // anchor (and therefore the tail) back onto it. Runs once per open.
  useLayoutEffect(() => {
    if (!open || anchorCorrectedRef.current) return;
    const el = openTargetRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      anchorCorrectedRef.current = true;
      const g = markerGeom(openDefRef.current, el.getBoundingClientRect());
      setOpen((prev) =>
        prev && (Math.abs(prev.anchorX - g.x) > 0.5 || Math.abs(prev.anchorY - g.y) > 0.5)
          ? { ...prev, anchorX: g.x, anchorY: g.y, obstruction: g.obstruction }
          : prev,
      );
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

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
      setOpen({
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
      });
      assertLight(content.hotspot.signal);
      armIdleTimer();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.h > 0]);
  // Only scroll when the fitted banner is actually wider than the screen.
  const shouldScroll = copyWidth > 0 && size.w > 0 && copyWidth > size.w + 1;
  const durationSec = speed > 0 ? copyWidth / speed : 0;

  const wrapperStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    overflow: 'hidden',
    backgroundColor,
    display: 'flex',
    // Center the single copy horizontally when it doesn't overflow (fallback).
    justifyContent: shouldScroll ? 'flex-start' : 'center',
    alignItems: 'center',
  };

  const trackStyle: React.CSSProperties = {
    display: 'flex',
    height: size.h > 0 ? `${size.h}px` : '100%',
    width: 'max-content',
    flex: 'none',
    ...(shouldScroll
      ? {
          willChange: 'transform',
          animationName: direction === 'right' ? 'computers-scroll-right' : 'computers-scroll-left',
          animationDuration: `${durationSec}s`,
          animationTimingFunction: 'linear',
          animationIterationCount: 'infinite',
          // Freeze the banner while a bubble is open so it stays anchored.
          animationPlayState: open ? 'paused' : 'running',
        }
      : {}),
  };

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

  const renderCopy = (copyKey: string, interactive: boolean) => (
    <div key={copyKey} style={{ position: 'relative', flex: 'none' }}>
      <img src={computersSvg} alt="computers" style={imgStyle} draggable={false} />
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
            aria-label={content?.hotspot.title || `computer ${def.index + 1}`}
            onPointerDown={(e) => {
              if (!interactive || !content) return;
              e.stopPropagation();
              openBubble(content.hotspot, content.color, def, e.currentTarget);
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

  return (
    <div ref={containerRef} style={wrapperStyle}>
      <style>{KEYFRAMES}</style>
      <div style={trackStyle}>
        {renderCopy('a', true)}
        {shouldScroll && renderCopy('b', true)}
      </div>
      {open && (
        <InfoBubble
          hotspot={open.hotspot}
          bgColor={open.color}
          anchorX={open.anchorX}
          anchorY={open.anchorY}
          obstruction={open.obstruction}
          onClose={closeBubble}
          onInteract={armIdleTimer}
        />
      )}
    </div>
  );
}

// Track holds two copies, so translating by -50% (or +50%) advances exactly one
// copy width — a seamless, gapless loop.
const KEYFRAMES = `
@keyframes computers-scroll-left {
  from { transform: translateX(0); }
  to   { transform: translateX(-50%); }
}
@keyframes computers-scroll-right {
  from { transform: translateX(-50%); }
  to   { transform: translateX(0); }
}
`;
