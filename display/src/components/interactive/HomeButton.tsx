import { useState } from 'react';

// ==========================================
// HomeButton — the one "leave this surface" control.
//   A white house glyph in a dark scrim circle, top-left. Defined once and used
//   by every template (document reader, media browser stage, art explorer
//   viewers) so the icon, the position and the size can't drift apart again.
//   Geometry is the reader's original button, which is what c-av02 shows.
//   `scale` lets the 4K templates size it up (uiScale) without forking the style.
// ==========================================

const INSET = 36;
const SIZE = 48;

/** Space (pre-scale) the button occupies down the top-left corner, for any
 *  surface that needs to keep its own top content clear of it. Derived, not
 *  hard-coded, so resizing the button can't leave content overlapping it on one
 *  surface and not another. */
export const HOME_CLEARANCE = INSET + SIZE + 24;

export interface HomeButtonProps {
  onHome: () => void;
  /** Fluid multiplier for 4K panels (see the templates' `uiScale()`). */
  scale?: number;
  label?: string;
}

export function HomeButton({ onHome, scale = 1, label = 'Home' }: HomeButtonProps) {
  const [hover, setHover] = useState(false);
  // 48px floor keeps the touch target legal even if a caller scales down.
  const size = Math.max(48, Math.round(SIZE * scale));
  const inset = Math.round(INSET * scale);
  const glyph = Math.round(24 * scale);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      // pointerdown, not click, so it fires on first touch; stopPropagation keeps
      // a template's own "any touch wakes browse" handler from undoing the exit.
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onHome(); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onHome(); } }}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      style={{
        position: 'absolute', top: inset, left: inset, zIndex: 30,
        width: size, height: size, borderRadius: size / 2,
        backgroundColor: hover ? 'rgba(0,0,0,0.65)' : 'rgba(0,0,0,0.50)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer',
        transition: 'background-color 200ms',
        boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
      }}
    >
      <svg width={glyph} height={glyph} viewBox="0 0 24 24" fill="none">
        <path
          d="M3 12L5 10M5 10L12 3L19 10M5 10V20C5 20.55 5.45 21 6 21H9M19 10L21 12M19 10V20C19 20.55 18.55 21 18 21H15M9 21C9.55 21 10 20.55 10 20V16C10 15.45 10.45 15 11 15H13C13.55 15 14 15.45 14 16V20C14 20.55 14.45 21 15 21M9 21H15"
          stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
