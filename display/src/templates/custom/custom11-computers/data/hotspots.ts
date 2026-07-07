// ==========================================
// Plus-icon hotspot positions extracted from svg/computers.svg
// (viewBox 0 0 1712 321). Each entry is the centre of a "+" circle marker
// drawn next to a computer illustration, ordered left-to-right
// (chronological). Generated — do not edit by hand.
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
  { index: 0, cx: 65.93, cy: 156.79, color: '#EFEB68', box: [55, 129.5, 34, 88], above: [58, 70, 93] },
  { index: 1, cx: 112.73, cy: 157.50, color: '#EFEB68', box: [108, 149, 25.2, 68.5] },
  { index: 2, cx: 153.76, cy: 163.54, color: '#EFEB68', box: [133.2, 149, 51.1, 68.5] },
  { index: 3, cx: 167.02, cy: 157.50, color: '#C3CCE8', box: [165, 149, 25.9, 44.5] },
  { index: 4, cx: 214.88, cy: 145.10, color: '#EFEB68', box: [210, 129, 30.2, 88.5], above: [210, 222, 93] },
  { index: 5, cx: 216.00, cy: 112.29, color: '#C3CCE8', box: [214, 110, 20, 18.7] },
  { index: 6, cx: 265.60, cy: 158.08, color: '#EFEB68', box: [263.5, 149, 35, 68] },
  { index: 7, cx: 368.52, cy: 145.10, color: '#EFEB68', box: [350, 147, 44, 70] },
  { index: 8, cx: 417.11, cy: 142.16, color: '#72BCE9', box: [414, 62.5, 33.5, 155] },
  { index: 9, cx: 470.26, cy: 164.94, color: '#C3CCE8', box: [443.5, 142.5, 52.3, 75] },
  { index: 10, cx: 472.86, cy: 120.11, color: '#C3CCE8', box: [461, 118, 33, 24] },
  { index: 11, cx: 521.39, cy: 31.74, color: '#FFD756', box: [516, 26.5, 34, 26.3] },
  { index: 12, cx: 521.39, cy: 114.76, color: '#72BCE9', box: [516, 94.3, 44, 40.7] },
  { index: 13, cx: 521.39, cy: 155.53, color: '#72BCE9', box: [495.8, 135.5, 50.3, 82] },
  { index: 14, cx: 523.62, cy: 73.76, color: '#6D99D0', box: [516, 52.8, 44, 41.5] },
  { index: 15, cx: 570.91, cy: 168.05, color: '#B897C6', box: [546.1, 138.5, 51.2, 79] },
  { index: 16, cx: 623.71, cy: 164.94, color: '#6D99D0', box: [617.5, 161.5, 31.5, 56] },
  { index: 17, cx: 673.80, cy: 128.52, color: '#8FC964', box: [668.5, 122, 26, 24.5] },
  { index: 18, cx: 675.18, cy: 164.94, color: '#8FC964', box: [668.5, 146.7, 32, 70.8] },
  { index: 19, cx: 726.10, cy: 164.94, color: '#6D99D0', box: [701, 161.5, 49.6, 56] },
  { index: 20, cx: 775.09, cy: 155.15, color: '#C3CCE8', box: [759.5, 149, 54, 68.5] },
  { index: 21, cx: 877.09, cy: 164.94, color: '#6D99D0', box: [867, 147, 35.5, 70.5] },
  { index: 22, cx: 877.98, cy: 128.52, color: '#6D99D0', box: [867, 120.5, 36.3, 26] },
  { index: 23, cx: 928.26, cy: 164.94, color: '#EA9F6C', box: [903, 145.5, 50.6, 72] },
  { index: 24, cx: 928.64, cy: 89.12, color: '#EA9F6C', box: [922, 87, 31, 20.5] },
  { index: 25, cx: 928.64, cy: 125.88, color: '#EA9F6C', box: [922, 108, 33, 37] },
  { index: 26, cx: 978.89, cy: 163.38, color: '#C3CCE8', box: [954, 144.6, 50.5, 72.9] },
  { index: 27, cx: 979.57, cy: 92.09, color: '#C3CCE8', box: [974.5, 74.5, 41.5, 34.5] },
  { index: 28, cx: 979.78, cy: 56.90, color: '#C3CCE8', box: [974.5, 51.5, 22, 23] },
  { index: 29, cx: 982.01, cy: 125.91, color: '#C3CCE8', box: [974.5, 109, 42, 35.6] },
  { index: 30, cx: 1030.51, cy: 163.38, color: '#C3CCE8', box: [1025.5, 161.5, 28, 56] },
  { index: 31, cx: 1081.25, cy: 136.00, color: '#5DC1B7', box: [1075.5, 118, 33, 36.5] },
  { index: 32, cx: 1081.25, cy: 173.32, color: '#5DC1B7', box: [1055.9, 155, 64.1, 62.5] },
  { index: 33, cx: 1336.67, cy: 164.94, color: '#EA9F6C', box: [1328, 159, 35.4, 58.5] },
  { index: 34, cx: 1390.20, cy: 163.38, color: '#C3CCE8', box: [1363.5, 159, 64, 58.5] },
  { index: 35, cx: 1588.89, cy: 167.07, color: '#8FC964', box: [1583, 151.5, 31, 66] },
  { index: 36, cx: 1589.65, cy: 136.00, color: '#8FC964', box: [1583, 126.5, 28.5, 25] },
  { index: 37, cx: 1639.05, cy: 173.32, color: '#5DC1B7', box: [1634.5, 159, 44.5, 58.5] },
];
