import React, { useMemo } from 'react';
import { locations } from '../../data/locations';
import { revealRects, revealLineRects, legendRect, REVEAL_W, REVEAL_H } from '../../data/revealRects';
import { usePressHold } from '../../hooks/usePressHold';
import mapSvgRaw from '../../svg/Map.svg?raw';
import mapCompleteRaw from '../../svg/map-complete.svg?raw';
import './GlobalMap.css';

// Idle base: Map.svg has empty gridline padding in its viewBox — the real map is
// the clip region below. Crop to it and stretch to fill.
const CROP_VIEWBOX = '112.21 37.59 418.44 244.61';
// Reveal layer: Map complete.svg content == Map.svg shifted by (112.21, 37.38),
// so this viewBox overlays the base within ~0.2 units (sub-pixel; callouts sit
// over ocean so clip edges are seamless).
const REVEAL_VIEWBOX = `0 0 ${REVEAL_W} ${REVEAL_H}`;
// Touch hotspot radius, in base viewBox units (~37px on a 3840-wide screen).
// Markers sit exactly on the pin glyphs; this covers the pin plus a small
// surround WITHOUT extending over the adjacent place-name labels.
const HOTSPOT_R = 4;

// Both SVGs use generic class names (.cls-1…) and ids (Layer_2, clippath) in
// embedded <style>/defs. Inlining both in one document would make those global
// names collide and restyle each other, so namespace each SVG's classes + ids.
function namespaceSvg(raw: string, prefix: string): string {
  return raw
    .replace(/cls-/g, `${prefix}cls-`)
    .replace(/id="/g, `id="${prefix}`)
    .replace(/url\(#/g, `url(#${prefix}`)
    .replace(/href="#/g, `href="#${prefix}`);
}

const CROPPED_MAP_SVG = namespaceSvg(mapSvgRaw, 'gmbase-')
  .replace(/viewBox="[^"]*"/, `viewBox="${CROP_VIEWBOX}"`)
  .replace(/<svg\b/, '<svg preserveAspectRatio="none"');

const REVEAL_MAP_SVG = namespaceSvg(mapCompleteRaw, 'gmrev-')
  .replace(/viewBox="[^"]*"/, `viewBox="${REVEAL_VIEWBOX}"`)
  .replace(/<svg\b/, '<svg preserveAspectRatio="none"');

// The south-India pins sit closer together than HOTSPOT_R, so their circles
// overlap and the top-most one would steal its neighbours' taps. Resolve the
// pressed location by nearest marker to the touch point instead.
function nearestLocationId(e: React.PointerEvent<SVGElement>): string | null {
  const svg = (e.currentTarget as SVGGraphicsElement).ownerSVGElement;
  const ctm = svg?.getScreenCTM();
  if (!svg || !ctm) return null;
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
  let bestId: string | null = null;
  let bestD = Infinity;
  for (const loc of locations) {
    const d = Math.hypot(pt.x - loc.marker.x, pt.y - loc.marker.y);
    if (d < bestD) {
      bestD = d;
      bestId = loc.id;
    }
  }
  return bestId;
}

interface GlobalMapProps {
  activeId: string | null;
  onActivate: (id: string) => void;
  onRelease: () => void;
}

export function GlobalMap({ activeId, onActivate, onRelease }: GlobalMapProps) {
  const { handlePointerDown, handleRelease } = usePressHold(onActivate, onRelease);
  const activeRect = activeId ? revealRects[activeId] ?? null : null;

  // clipPath in objectBoundingBox units (0..1 of the reveal layer box): legend
  // (always) + the active callout + its leader-line corridor(s). Union = all
  // visible, so the real artwork (badge + text + leader line) shows.
  const clipRects = useMemo(() => {
    const rects = [legendRect];
    if (activeRect) rects.push(activeRect);
    if (activeId && revealLineRects[activeId]) rects.push(...revealLineRects[activeId]);
    return rects.map((r, i) => (
      <rect
        key={i}
        x={r.x / REVEAL_W}
        y={r.y / REVEAL_H}
        width={r.w / REVEAL_W}
        height={r.h / REVEAL_H}
      />
    ));
  }, [activeRect, activeId]);

  return (
    <div className={activeId ? 'global-map' : 'global-map global-map--idle'}>
      <div className="global-map__frame">
        {/* Idle base map (cropped, stretched to fill) */}
        <div
          className="global-map__base"
          aria-label="Wipro global presence map"
          dangerouslySetInnerHTML={{ __html: CROPPED_MAP_SVG }}
        />

        {/* Reveal layer: the real Map complete artwork, clipped to the legend +
            the active location so callouts are pixel-identical to the design. */}
        <div
          className="global-map__reveal"
          style={{ clipPath: 'url(#gm-reveal-clip)', WebkitClipPath: 'url(#gm-reveal-clip)' }}
          dangerouslySetInnerHTML={{ __html: REVEAL_MAP_SVG }}
        />

        {/* Clip definition (objectBoundingBox: fractions of the reveal box) */}
        <svg className="global-map__clipdef" width="0" height="0" aria-hidden="true">
          <defs>
            <clipPath id="gm-reveal-clip" clipPathUnits="objectBoundingBox">
              {clipRects}
            </clipPath>
          </defs>
        </svg>

        {/* Transparent touch hotspots (over the idle map's pins) */}
        <svg
          className="global-map__hotspots"
          viewBox={CROP_VIEWBOX}
          preserveAspectRatio="none"
        >
          {locations.map((loc) => (
            <circle
              key={loc.id}
              className="global-map__hotspot"
              cx={loc.marker.x}
              cy={loc.marker.y}
              r={HOTSPOT_R}
              onPointerDown={(e) => handlePointerDown(nearestLocationId(e) ?? loc.id)(e)}
              onPointerUp={handleRelease}
              onPointerCancel={handleRelease}
              onPointerLeave={handleRelease}
              onContextMenu={(e) => e.preventDefault()}
            />
          ))}
        </svg>
      </div>
    </div>
  );
}
