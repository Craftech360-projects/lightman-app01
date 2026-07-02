// Reveal rectangles in Map complete.svg native coordinates (viewBox 0 0 418.46
// 244.85). On press-hold we reveal the real Map complete artwork clipped to the
// active location's rectangle, so each callout (badge + leader line + text) is
// pixel-identical to the source design. The legend rect is revealed always.
//
// Values were derived from the exact text positions in Map complete.svg; nudge
// here if a callout is clipped or reveals a neighbour.

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

// Reveal-layer coordinate extents (see GlobalMap: viewBox 0 0 418.44 244.61).
export const REVEAL_W = 418.44;
export const REVEAL_H = 244.61;

// Extra thin corridor rects (Map complete coords) that reveal a callout's REAL
// leader line all the way to its pin, without dragging in neighbouring callouts.
// Only needed where the callout box doesn't already reach the pin.
export const revealLineRects: Record<string, Rect[]> = {
  italy: [{ x: 205, y: 109, w: 15, h: 22 }, { x: 214, y: 95, w: 13, h: 19 }],
  // Narrow corridor up-left to the MEXICO pin — kept left of the USA text.
  mexico: [{ x: 13, y: 149, w: 22, h: 29 }],
  // Maharashtra has TWO callouts: the gray "Wipro Pari …-Factory" box (sits up
  // beside Jaipur but its leader line runs down into the MAHARASHTRA pin) plus
  // a sliver bridging the vertical connector between that box and the main rect.
  maharashtra: [
    // Right edge stops at 352 so Jaipur's leader line (leaves its pin at
    // x≈352.8 heading up-right) stays hidden.
    { x: 303, y: 131, w: 49, h: 15 },
    { x: 346, y: 144, w: 6, h: 4 },
  ],
  // Hindupur / Chennai: corridor from each right-side callout badge to its pin.
  hindupur: [{ x: 360.5, y: 162.5, w: 11, h: 7 }],
  chennai: [{ x: 361.5, y: 176, w: 10, h: 4.5 }],
  // Bengaluru: vertical connector joining its two stacked callouts to the pin.
  bengaluru: [{ x: 348, y: 172.5, w: 11, h: 31.5 }],
};

export const legendRect: Rect = { x: 358, y: 15, w: 56, h: 63 };

export const revealRects: Record<string, Rect> = {
  brazil: { x: 113.3, y: 191.7, w: 60.1, h: 25.7 },
  usa: { x: 39.6, y: 93.2, w: 72.4, h: 69.0 },
  germany: { x: 153.0, y: 81.2, w: 70.2, h: 18.5 },
  romania: { x: 256.6, y: 72.7, w: 69.0, h: 27.0 },
  finland: { x: 255.4, y: 25.6, w: 62.4, h: 25.6 },
  israel: { x: 220.0, y: 119.0, w: 56.0, h: 19.0 },
  maharashtra: { x: 285.0, y: 147.0, w: 71.0, h: 15.0 },
  sweden: { x: 171.2, y: 12.9, w: 80.0, h: 34.0 },
  italy: { x: 158.0, y: 123.0, w: 51.0, h: 16.0 },
  mexico: { x: 27.0, y: 168.0, w: 69.0, h: 28.0 },
  canada: { x: 14.0, y: 36.2, w: 95.1, h: 46.6 },
  // Jaipur's callout is the orange one to the RIGHT of the pin only; the gray
  // box to the left belongs to Maharashtra (see revealLineRects.maharashtra).
  jaipur: { x: 352.0, y: 129.0, w: 58.0, h: 16.0 },
  // Bengaluru owns BOTH stacked callouts at the bottom-left (orange "Global
  // Engineering" + gray "Enterprises"); Hindupur and Chennai each own one of
  // the gray "Wipro Enterprises Private Limited" callouts to the RIGHT.
  bengaluru: { x: 289.8, y: 179.5, w: 59.0, h: 28.0 },
  chennai: { x: 370.5, y: 172.0, w: 40.0, h: 11.0 },
  hindupur: { x: 370.5, y: 156.8, w: 40.0, h: 12.0 },
};
