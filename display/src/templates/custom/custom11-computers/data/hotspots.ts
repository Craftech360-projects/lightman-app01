// ==========================================
// Plus-icon hotspot positions extracted from svg/computers.svg
// (viewBox 0 0 1712 321). Each entry is the centre of a "+" circle marker
// drawn next to a computer illustration, ordered left-to-right
// (chronological).
//
// cx/cy/color RE-DERIVED from svg/computers.svg, replacing generated values
// that had drifted from the artwork. They are now read straight out of the
// SVG: each marker is a disc-sized <path>, so its bounding-box centre is the
// exact centre and its `fill` is the exact colour — no rasterising, no
// estimate. Confirmed against a 4x raster: a real marker's neighbourhood is
// its own fill plus background showing through the "+" cut-out, which
// separates the 37 true markers from six similar-sized shapes elsewhere in
// the artwork.
//
// Three things were wrong with the generated values:
//   1. every centre sat exactly 0.5 units up-and-left of its marker, so
//      anything aimed at one landed short — invisible on a wide tap box,
//      obvious on a ring drawn concentric with the "+";
//   2. 30 of 37 colours were wrong. The multiset was right and the
//      assignment was not, i.e. the colours were shuffled between markers;
//   3. entries 31 and 37 point at empty background — the artwork has 37
//      markers, this table has 39 rows. They are flagged `missing` (see
//      HotspotDef) rather than removed, and MUST NOT be rendered.
//
// box/above are NOT re-derived and still come from the generator.
// Regenerating this file must reproduce all of the above or it will
// reintroduce the drift.
//
// `box` is a tight tap target [x, y, w, h] in the same viewBox coords,
// wrapping the computer illustration that marker sits on. Derived by
// rasterising the artwork and flood-filling each computer's inked pixels from
// its marker (clipped to the marker's Voronoi cell so boxes never cross into a
// neighbouring computer). The tap area uses `box`; the tail still points at
// (cx, cy). Computers that share one illustration (e.g. a terminal + its
// printer) get one box per marker that together cover the whole unit.
// ==========================================

export interface HotspotDef {
  /**
   * Set when this entry has no "+" in the current artwork. Two of the generated
   * rows point at empty background — see the note under the table — so they are
   * flagged rather than deleted: `index` is the stable id the admin config maps
   * content to, and the rows below are looked up by position in this array.
   * Consumers must skip these; drawing anything for one puts a marker, a tap
   * target, or a ping ring on blank artwork.
   */
  missing?: boolean;
  /** stable id: position in left-to-right order */
  index: number;
  /** centre x in SVG viewBox coords (0..1712) */
  cx: number;
  /** centre y in SVG viewBox coords (0..321) */
  cy: number;
  /** fill colour of the circle in the artwork */
  color: string;
  /** tight tap box [x, y, w, h] in SVG viewBox coords wrapping the computer */
  box?: [number, number, number, number];
  /**
   * A fixed artwork element sitting ABOVE this computer that the info bubble
   * must not cover — as [x0, x1, yBottom] in SVG viewBox coords (e.g. a
   * section-label strip). The bubble slides clear of this x-range instead of
   * opening straight up into it. Absent = clear headroom above → open normally.
   * (Derived from the artwork; see scripts note in the header.)
   */
  above?: [number, number, number];
}

export const SVG_VIEWBOX = { width: 1712, height: 321 };

export const HOTSPOTS: HotspotDef[] = [
  { index: 0, cx: 65.93, cy: 156.79, color: '#EFEB68', box: [57.4, 152.8, 47.6, 68.1], above: [58, 70, 93] },
  { index: 1, cx: 112.73, cy: 157.5, color: '#EFEB68', box: [107.2, 152, 51, 70] },
  { index: 2, cx: 167.02, cy: 157.5, color: '#C3CCE8', box: [161.7, 150.4, 44.6, 79.9] },
  { index: 3, cx: 214.88, cy: 145.1, color: '#EFEB68', box: [211.5, 140.1, 36.1, 81.1] },
  { index: 4, cx: 216, cy: 112.29, color: '#C3CCE8', box: [211.6, 107.3, 31.3, 29.2], above: [210, 222, 93] },
  { index: 5, cx: 265.6, cy: 158.08, color: '#EFEB68', box: [262.7, 151.1, 45.6, 64.1] },
  { index: 6, cx: 417.11, cy: 142.16, color: '#72BCE9', box: [415, 136.4, 39.4, 81.8] },
  { index: 7, cx: 470.26, cy: 164.94, color: '#C3CCE8', box: [466.5, 161.5, 40.4, 59.1] },
  { index: 8, cx: 368.52, cy: 145.1, color: '#EFEB68', box: [364.4, 140.8, 33.5, 76] },
  { index: 9, cx: 521.39, cy: 31.74, color: '#FFD756', box: [518.9, 25.8, 30.3, 36.1] },
  { index: 10, cx: 523.62, cy: 73.76, color: '#6D99D0', box: [518, 69.9, 27.5, 32.4] },
  { index: 11, cx: 521.39, cy: 114.76, color: '#72BCE9', box: [517.9, 110.8, 35.8, 37.3] },
  { index: 12, cx: 570.91, cy: 168.05, color: '#B897C6', box: [566.9, 162.9, 48.4, 57.4] },
  { index: 13, cx: 623.71, cy: 164.94, color: '#6D99D0', box: [618.5, 159.3, 45, 67.9] },
  { index: 14, cx: 775.09, cy: 155.15, color: '#C3CCE8', box: [772.1, 150.1, 44.3, 77.7] },
  { index: 15, cx: 877.09, cy: 164.94, color: '#6D99D0', box: [874.8, 159.7, 47, 65.3] },
  { index: 16, cx: 978.89, cy: 163.38, color: '#C3CCE8', box: [975.7, 158.4, 40, 62.8] },
  { index: 17, cx: 982.01, cy: 125.91, color: '#C3CCE8', box: [976.9, 121.9, 24.6, 30.5] },
  { index: 18, cx: 726.1, cy: 164.94, color: '#6D99D0', box: [722.4, 158.3, 41.3, 68.1] },
  { index: 19, cx: 1081.25, cy: 173.32, color: '#5DC1B7', box: [1077.5, 164.1, 46.4, 62.4] },
  { index: 20, cx: 877.98, cy: 128.52, color: '#6D99D0', box: [873.8, 123.9, 34.9, 29] },
  { index: 21, cx: 928.26, cy: 164.94, color: '#EA9F6C', box: [925.8, 160.5, 47, 62.4] },
  { index: 22, cx: 928.64, cy: 89.12, color: '#EA9F6C', box: [925.9, 85.1, 35.2, 30.7] },
  { index: 23, cx: 1081.25, cy: 136, color: '#5DC1B7', box: [1079, 129.1, 29, 28.1] },
  { index: 24, cx: 521.39, cy: 155.53, color: '#72BCE9', box: [517.6, 152.3, 47, 70.6] },
  { index: 25, cx: 928.64, cy: 125.88, color: '#EA9F6C', box: [921.7, 119, 41.5, 36] },
  { index: 26, cx: 1588.89, cy: 167.07, color: '#8FC964', box: [1582.9, 159, 45.3, 62.7] },
  { index: 27, cx: 1639.05, cy: 173.32, color: '#5DC1B7', box: [1635.5, 161.6, 41.5, 64.7] },
  { index: 28, cx: 1589.65, cy: 136, color: '#8FC964', box: [1585.1, 125.6, 32.7, 27.3] },
  { index: 29, cx: 1030.51, cy: 163.38, color: '#C3CCE8', box: [1026.5, 157.7, 43.9, 71.9] },
  { index: 30, cx: 1390.2, cy: 163.38, color: '#C3CCE8', box: [1386.3, 160, 42.6, 64.9] },
  { index: 31, cx: 338.42, cy: 169.68, color: '#5DC1B7', box: [313.1, 151.4, 50, 77.7], missing: true },
  { index: 32, cx: 979.57, cy: 92.09, color: '#C3CCE8', box: [976, 89, 36.3, 27.6] },
  { index: 33, cx: 472.86, cy: 120.11, color: '#C3CCE8', box: [468, 116.5, 26.3, 34.9] },
  { index: 34, cx: 675.18, cy: 164.94, color: '#8FC964', box: [671.1, 159.9, 43.6, 61.1] },
  { index: 35, cx: 673.8, cy: 128.52, color: '#8FC964', box: [669.7, 126.2, 28.5, 26.7] },
  { index: 36, cx: 979.78, cy: 56.9, color: '#C3CCE8', box: [976.2, 52.4, 29.7, 28.6] },
  { index: 37, cx: 419.43, cy: 63.86, color: '#C3CCE8', box: [407.6, 54, 43.1, 55.7], missing: true },
  { index: 38, cx: 1336.67, cy: 164.94, color: '#EA9F6C', box: [1329.3, 147.7, 52.6, 75.3] },
];
