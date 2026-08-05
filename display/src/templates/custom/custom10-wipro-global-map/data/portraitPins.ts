// ==========================================
// Portrait map — pin positions
// ==========================================
// Extracted directly from `svg/portrait.svg` geometry (not measured by eye):
// the 15 location markers are the only #231F20 teardrop paths in the lower band
// with a 1.6 x 2.2 bounding box. Identities were assigned by matching the
// vertical ordering and the intra-cluster x-ordering against the original
// landscape dataset in `locations.ts` — both agree exactly.
//
// Coordinates are in the portrait svg's own viewBox space (0 0 387 689).
// `x` is the marker centre; `y` is the teardrop TIP, i.e. the point that sits
// on the actual geographic location.

export interface PortraitPin {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export const portraitPins: readonly PortraitPin[] = [
  { id: 'sweden', x: 222.96, y: 413.26 },
  { id: 'finland', x: 235.85, y: 424.61 },
  { id: 'romania', x: 236.64, y: 451.06 },
  { id: 'canada', x: 10.51, y: 454.44 },
  { id: 'germany', x: 202.76, y: 456.63 },
  { id: 'italy', x: 206.98, y: 472.28 },
  { id: 'usa', x: 34.81, y: 476.4 },
  { id: 'israel', x: 252.3, y: 503.47 },
  { id: 'jaipur', x: 325.92, y: 513.94 },
  { id: 'mexico', x: 17.7, y: 525.62 },
  { id: 'maharashtra', x: 327.91, y: 531.0 },
  { id: 'hindupur', x: 336.01, y: 538.53 },
  { id: 'bengaluru', x: 332.25, y: 542.82 },
  { id: 'chennai', x: 336.53, y: 547.12 },
  { id: 'brazil', x: 102.95, y: 579.31 },
];

/** Portrait svg viewBox dimensions. */
export const PORTRAIT_W = 387;
export const PORTRAIT_H = 689;

/**
 * Touch hotspot radius in portrait units. The India pins sit ~4 units apart, so
 * this is deliberately small; `nearestPinId` resolves overlaps by distance.
 */
export const PORTRAIT_HOTSPOT_R = 5;
