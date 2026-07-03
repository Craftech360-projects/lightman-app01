import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { config } from '@/lib/config';
import computersSvg from './svg/computers.svg';
import { HOTSPOTS, SVG_VIEWBOX } from './data/hotspots';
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

interface OpenBubble {
  hotspot: ComputerHotspot;
  anchorX: number;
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

  // ---- hotspot content (admin-configured), keyed by plus-icon index ----
  const hotspotContent = useMemo(() => {
    const map = new Map<number, ComputerHotspot>();
    for (const h of cfg.hotspots || []) {
      if (!h || typeof h.index !== 'number') continue;
      const hasContent = Boolean(h.title) || (h.sections || []).some((s) => s.label);
      if (hasContent) map.set(h.index, h);
    }
    return map;
  }, [cfg.hotspots]);

  // Debug overlay (`?debugHotspots=1`) — show rings on ALL 38 markers to
  // verify alignment against the artwork.
  const debugHotspots = typeof window !== 'undefined'
    && window.location.search.indexOf('debugHotspots=1') !== -1;

  // ---- bubble state ----
  const [open, setOpen] = useState<OpenBubble | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const closeBubble = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = null;
    setOpen(null);
  }, []);

  const armIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(closeBubble, bubbleTimeoutMs);
  }, [closeBubble, bubbleTimeoutMs]);

  useEffect(() => () => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
  }, []);

  const openBubble = useCallback((hotspot: ComputerHotspot, target: HTMLElement) => {
    const r = target.getBoundingClientRect();
    setOpen({ hotspot, anchorX: r.left + r.width / 2 });
    armIdleTimer();
  }, [armIdleTimer]);

  // One copy fitted to the display height.
  const copyWidth = size.h * SVG_ASPECT;

  // Preview/testing helper: `?openHotspot=N` auto-opens a bubble on load.
  useEffect(() => {
    if (!(size.h > 0)) return;
    const m = window.location.search.match(/openHotspot=(\d+)/);
    if (!m) return;
    const idx = parseInt(m[1], 10);
    const content = hotspotContent.get(idx);
    const def = HOTSPOTS.find((h) => h.index === idx);
    if (content && def) {
      setOpen({ hotspot: content, anchorX: (def.cx / SVG_VIEWBOX.width) * copyWidth });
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

  // Touch target: generous hit area centred on each plus icon.
  const hitSize = Math.max(40, size.h * 0.055);

  const renderCopy = (copyKey: string, interactive: boolean) => (
    <div key={copyKey} style={{ position: 'relative', flex: 'none' }}>
      <img src={computersSvg} alt="computers" style={imgStyle} draggable={false} />
      {size.h > 0 && HOTSPOTS.map((def) => {
        const content = hotspotContent.get(def.index);
        if (!content && !debugHotspots) return null;
        const x = (def.cx / SVG_VIEWBOX.width) * copyWidth;
        const y = (def.cy / SVG_VIEWBOX.height) * size.h;
        return (
          <button
            key={def.index}
            type="button"
            aria-label={content?.title || `computer ${def.index + 1}`}
            onPointerDown={(e) => {
              if (!interactive || !content) return;
              e.stopPropagation();
              openBubble(content, e.currentTarget);
            }}
            style={{
              position: 'absolute',
              left: x - hitSize / 2,
              top: y - hitSize / 2,
              width: hitSize,
              height: hitSize,
              padding: 0,
              borderRadius: '50%',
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
          anchorX={open.anchorX}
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
