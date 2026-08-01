// ==========================================
// custom13-art-explorer — editorial / gallery design tokens
// ==========================================
// A calm museum-catalog palette: gallery ink on paper, generous whitespace,
// hairline rules, subtle card lift. Shared by every sub-component so the
// template reads as one system.
//
// Two grounds are available while the background direction is being decided:
//   'grey' — matches custom08-museum-kiosk (#f2f2f5), the other touch kiosk.
//   'warm' — matches custom01-wipro-timeline's bone palette + its gradient.
// Pick one live with ?bg=grey / ?bg=warm on the display URL. Once chosen,
// collapse this to a single object and delete the switch.

export type BgVariant = 'grey' | 'warm';

export interface Theme {
  paper: string;      // page background
  ink: string;        // primary text / gallery black
  inkMuted: string;   // eyebrows, meta, page counters
  line: string;       // hairline dividers, card borders
  surface: string;    // cards, sheets, control bars
  frame: string;      // card media well, behind a decoding thumbnail
  scrim: string;      // viewer chrome / overlay scrim
  /** Bottom-up caption veil over an immersive photo, tinted to the ground. */
  captionScrim: string;
  /** Optional page-level gradient painted instead of a flat `paper` fill. */
  gradient?: string;
  /** Card shadows are tinted to the ground so they don't read as grey soot. */
  shadowCard: string;
  shadowCardActive: string;
}

const GREY: Theme = {
  paper: '#F2F2F5',
  ink: '#111114',
  inkMuted: '#6B6B72',
  line: '#E4E4E7',
  surface: '#FFFFFF',
  frame: '#E8E8EC',
  scrim: 'rgba(17,17,20,0.72)',
  captionScrim: 'linear-gradient(to top, rgba(17,17,20,0.66), rgba(17,17,20,0))',
  shadowCard: '0 1px 2px rgba(0,0,0,0.06), 0 8px 24px rgba(0,0,0,0.06)',
  shadowCardActive: '0 2px 4px rgba(0,0,0,0.10), 0 16px 40px rgba(0,0,0,0.12)',
};

// Warmed so white cards don't read as cold grey against beige: surface, line
// and ink all shift toward the custom01 bone family rather than staying neutral.
const WARM: Theme = {
  paper: '#CFC7B8',
  ink: '#2A2419',
  inkMuted: '#6E6553',
  line: '#C4BAA6',
  surface: '#F7F3EA',
  frame: '#DFD7C6',
  scrim: 'rgba(42,36,25,0.72)',
  captionScrim: 'linear-gradient(to top, rgba(42,36,25,0.70), rgba(42,36,25,0))',
  gradient: 'linear-gradient(to top, #BFB6A3 0%, #CFC7B8 42%, #E2DBCC 100%)',
  shadowCard: '0 1px 2px rgba(60,50,35,0.07), 0 8px 24px rgba(60,50,35,0.09)',
  shadowCardActive: '0 2px 4px rgba(60,50,35,0.12), 0 16px 40px rgba(60,50,35,0.16)',
};

export const THEMES: Record<BgVariant, Theme> = { grey: GREY, warm: WARM };

export function bgVariantFromUrl(): BgVariant {
  if (typeof window === 'undefined') return 'grey';
  const v = new URLSearchParams(window.location.search).get('bg');
  return v === 'warm' ? 'warm' : 'grey';
}

// Resolved once at module load so every component sees the same ground without
// threading a theme prop through the whole tree.
export const T: Theme = THEMES[bgVariantFromUrl()];

// `card` rounds the gallery cards. The card clips its media ('cover', so the
// thumbnail fills the frame), which means this radius is what a visitor sees on
// the thumbnail corners — 10px to match the media browser's strip thumbnails.
export const RADIUS = { card: 10, chip: 999, control: 8 } as const;

export const SHADOW = {
  card: T.shadowCard,
  cardActive: T.shadowCardActive,
} as const;

// Reuse the same easing app06 uses so motion feels consistent across templates.
export const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const ENTER_MS = 300;
export const EXIT_MS = 200;

// Mandatory project fonts — applied via the --app-font-family CSS var because
// display/src/index.css has `* { font-family: var(--app-font-family) !important }`,
// which would otherwise override an inline fontFamily.
export const FONT_HEADING = "'Cabinet Grotesk', system-ui, -apple-system, sans-serif";
export const FONT_BODY = "'General Sans', system-ui, -apple-system, sans-serif";

// A single fluid multiplier so px chrome scales up on 4K panels instead of
// staying physically tiny on a 3840×2160 display. 1 at 1920px-wide, capped at
// 1.6 so it never gets cartoonishly large. Computed once from the viewport.
export function uiScale(): number {
  if (typeof window === 'undefined') return 1;
  const w = window.innerWidth || 1920;
  return Math.min(1.6, Math.max(1, w / 1920));
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    !!window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
