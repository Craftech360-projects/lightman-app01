import React, { memo, useRef } from 'react';
import {
  portraitPins,
  PORTRAIT_W,
  PORTRAIT_H,
  PORTRAIT_HOTSPOT_R,
} from '../../data/portraitPins';
import { usePressHold } from '../../hooks/usePressHold';
import { useCalloutReveal } from '../../hooks/useCalloutReveal';
import portraitRaw from '../../svg/portrait.svg?raw';
import legendRaw from '../../svg/legend.svg?raw';
import './PortraitMap.css';

// Legend card, drawn from its own standalone export rather than from the
// 40x55 corner of the main artboard. Placed at the exact bounds the original
// occupied, measured from the source file.
const LEGEND_BOX = { x: 333.84, y: 395.71, w: 39.51, h: 54.78 };
const LEGEND_SVG = legendRaw
  .replace(/id="/g, 'id="pmleg-')
  .replace(/url\(#/g, 'url(#pmleg-')
  .replace(/href="#/g, 'href="#pmleg-');

// portrait.svg is pre-annotated (see scripts/partition.py): every path that
// belongs to a location's callout card carries data-callout="<id>", and each
// of the 15 pin teardrop glyphs carries data-pin="<id>" (added by matching
// each path's tip coordinate against portraitPins.ts). Map geometry and the
// legend stay untagged and therefore always visible — hiding/animating is
// done purely by attribute selector, so no part of the artwork can ever be
// clipped or erased.
// The export carries width="387" height="689". Those intrinsic dimensions make
// some engines rasterise the vector at that size before the layer is scaled,
// which is exactly what softens the small type. Stripping them (the viewBox is
// what matters) lets the svg rasterise at the element's real pixel size.
const SVG_MARKUP = portraitRaw
  .replace(/<svg\b[^>]*>/, (tag) =>
    tag
      .replace(/\swidth="[^"]*"/, '')
      .replace(/\sheight="[^"]*"/, '')
      .replace(/<svg\b/, '<svg preserveAspectRatio="none"'),
  );

/**
 * Resolve which pin a press belongs to by nearest marker, so the tightly
 * clustered south-India pins (bengaluru / chennai / hindupur sit ~4 units
 * apart) do not steal each other's touches.
 */
function nearestPinId(e: React.PointerEvent<SVGElement>): string | null {
  const svg = (e.currentTarget as SVGGraphicsElement).ownerSVGElement;
  const ctm = svg?.getScreenCTM();
  if (!svg || !ctm) return null;
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
  let bestId: string | null = null;
  let bestD = Infinity;
  for (const pin of portraitPins) {
    const d = Math.hypot(pt.x - pin.x, pt.y - pin.y);
    if (d < bestD) {
      bestD = d;
      bestId = pin.id;
    }
  }
  return bestId;
}

/**
 * The two static SVG layers, isolated behind `memo` so React never re-diffs
 * them.
 *
 * `dangerouslySetInnerHTML` takes a fresh object literal on every render, and
 * React answers that by rebuilding the subtree — which meant every single press
 * re-parsed 2.3 MB of markup and threw away the nodes underneath it, taking the
 * measurements and reveal classes on them with it. With no props there is
 * nothing to compare, so the artwork is parsed once for the life of the page.
 */
const StaticArtwork = memo(function StaticArtwork() {
  return (
    <>
      <div
        className="portrait-map__art"
        aria-label="Wipro global presence map"
        dangerouslySetInnerHTML={{ __html: SVG_MARKUP }}
      />

      {/* Legend, positioned over the region the original occupied. */}
      <div
        className="portrait-map__legend"
        style={{
          left: `${(LEGEND_BOX.x / PORTRAIT_W) * 100}%`,
          top: `${(LEGEND_BOX.y / PORTRAIT_H) * 100}%`,
          width: `${(LEGEND_BOX.w / PORTRAIT_W) * 100}%`,
          height: `${(LEGEND_BOX.h / PORTRAIT_H) * 100}%`,
        }}
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: LEGEND_SVG }}
      />
    </>
  );
});

interface PortraitMapProps {
  activeId: string | null;
  onActivate: (id: string) => void;
  onRelease: () => void;
}

/**
 * Portrait world map.
 *
 * A single copy of the artwork. All callouts are hidden by default via CSS;
 * pressing a pin reveals exactly that location's cards and releasing hides
 * them again, leaving the map itself untouched at all times.
 *
 * The reveal is staged rather than instantaneous — see `useCalloutReveal`,
 * which marks the held location's paths and lets PortraitMap.css draw each of
 * its cards in turn. `data-active` still drives the idle attract loop.
 */
export function PortraitMap({ activeId, onActivate, onRelease }: PortraitMapProps) {
  const { handlePointerDown, handleRelease } = usePressHold(onActivate, onRelease);
  const rootRef = useRef<HTMLDivElement>(null);
  useCalloutReveal(rootRef, activeId);

  return (
    <div className="portrait-map" ref={rootRef} data-active={activeId ?? ''}>
      <StaticArtwork />

      {/* Transparent press targets over the 15 pins. */}
      <svg
        className="portrait-map__hotspots"
        viewBox={`0 0 ${PORTRAIT_W} ${PORTRAIT_H}`}
        preserveAspectRatio="none"
      >
        {portraitPins.map((pin) => (
          <circle
            key={pin.id}
            className="portrait-map__hotspot"
            cx={pin.x}
            cy={pin.y}
            r={PORTRAIT_HOTSPOT_R}
            onPointerDown={(e) => handlePointerDown(nearestPinId(e) ?? pin.id)(e)}
            onPointerUp={handleRelease}
            onPointerCancel={handleRelease}
            onPointerLeave={handleRelease}
            onContextMenu={(e) => e.preventDefault()}
          />
        ))}
      </svg>
    </div>
  );
}
