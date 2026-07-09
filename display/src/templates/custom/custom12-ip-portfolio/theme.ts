// Teal palette derived from the reference design (IT 24 screen.ai, page 2).
export const HEADING_FONT = "'Cabinet Grotesk', system-ui, -apple-system, sans-serif";
export const BODY_FONT = "'General Sans', system-ui, -apple-system, sans-serif";

export const COLORS = {
  // Left (IP) panel
  ipBg: '#e4f3ef',
  ipHeading: '#12897a',
  ipText: '#0d5c50',
  ipMuted: '#5a938a',
  ipCard: '#ffffff',
  ipCardTint: '#f2faf8',

  // Right (Patent) panel
  patentBgTop: '#a6e1d6',
  patentBgBottom: '#5cbfae',
  patentHeading: '#0e6f60',
  patentText: '#0b4c43',
  patentMuted: '#3d7a70',
  patentCard: 'rgba(255,255,255,0.55)',
  patentCardSolid: '#ffffff',

  ink: '#0d4a42',
  white: '#ffffff',
};

// Monochrome teal scale for categorical series (dark → light), mirrors the
// gradient donut / bars in the reference.
export const TEAL_SCALE = [
  '#0e6f60',
  '#2a8676',
  '#3f9a89',
  '#54ac9b',
  '#69bdad',
  '#7fccbd',
  '#96d8ca',
  '#aee2d7',
  '#c6ece3',
  '#dbf3ee',
];

// Pick a color from the scale for index i of n items (spreads across the ramp).
export function scaleColor(i: number, n: number): string {
  if (n <= 1) return TEAL_SCALE[0];
  const t = i / (n - 1);
  const idx = Math.round(t * (TEAL_SCALE.length - 1));
  return TEAL_SCALE[idx];
}
