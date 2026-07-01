// ============================================================================
// Wipro brand tokens — museum kiosk media browser
//   Source: Wipro Brand Guide 2022.
//   - Key brand colour is the Wipro indigo (#351a55); the brand's premium look
//     is deep-indigo surfaces with white text (guide pp. 9, 12, 25).
//   - The multicolour "ripple" is used ONLY as a restrained 2-stop accent
//     (light-purple -> blue-green), never as a rainbow — keeps it on-brand
//     without being colourful.
//   - Fonts: Proxima Nova (display) / Wipro Akkurat (body) with Inter + Arial
//     system fallbacks (the guide names Arial as the on-screen substitute).
// ============================================================================

export const wipro = {
  // Type
  fontDisplay: "'Proxima Nova', 'Inter', 'Segoe UI', system-ui, Arial, sans-serif",
  fontBody: "'Wipro Akkurat', 'Inter', 'Segoe UI', system-ui, Arial, sans-serif",

  // Stage (dark, immersive — best backdrop for the media itself)
  stageBg: '#0b0912',
  surface: 'rgba(255,255,255,0.06)',
  hairline: 'rgba(255,255,255,0.12)',

  // Browse tray — LIGHT, neutral (brand "light-gray" background, guide p.16) so
  // it never feels heavy/dark against the carousel. Colour lives only in accents.
  panelBg: '#f5f5f7',
  panelText: '#26262b',
  panelMuted: '#71717a',
  panelBorder: '#e6e6ea',
  panelSurface: '#eaeaef',

  // Light text used OVER the dark media (attract title / time / hints)
  text: '#f4f2f8',
  textMuted: '#c9c5d6',

  // Slim scroll pointer
  railThumb: 'rgba(64,58,92,0.85)',
  railTrack: 'rgba(120,120,130,0.30)',

  // Brand palette (primary)
  indigo: '#351a55',
  blue: '#355493',
  blueGreen: '#3498b3',
  lightPurple: '#746fa7',

  // Single accent that reads on dark + the restrained 2-stop brand gradient
  accent: '#3498b3',
  accentRing: 'rgba(52,152,179,0.45)',
  gradient: 'linear-gradient(90deg, #746fa7 0%, #3498b3 100%)',
  gradientV: 'linear-gradient(180deg, #746fa7 0%, #3498b3 100%)',
} as const;
