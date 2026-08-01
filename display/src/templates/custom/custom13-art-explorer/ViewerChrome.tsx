import React from 'react';
import { T, RADIUS, EASE } from './tokens';

// ==========================================
// ViewerChrome — the template's control language, in one place.
//
//   HomeButton — leaves the current surface and returns to the grid. Not defined
//   here: it is the project-wide button from `components/interactive/HomeButton`,
//   re-exported so this template's viewers (photo, video) show the exact control
//   the document reader and the media browser show — same house glyph, same
//   top-left corner, same size — just scaled for 4K panels.
//   NavArrow  — prev/next within the current photo set. The chevrons live here
//   because they're this template's own idiom; the house is everyone's.
//
// 44px+ touch targets, aria-labels.
// ==========================================

export { HomeButton, HOME_CLEARANCE } from '@/components/interactive/HomeButton';

const ROUND = (scale: number, base: number): React.CSSProperties => ({
  width: Math.max(48, Math.round(base * scale)),
  height: Math.max(48, Math.round(base * scale)),
  borderRadius: RADIUS.chip,
  backgroundColor: T.scrim,
  color: '#fff',
  border: 'none', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  transition: `background-color 180ms ${EASE}, opacity 180ms ${EASE}`,
});

export function NavArrow({ scale, dir, onTap }: { scale: number; dir: 'prev' | 'next'; onTap: () => void }) {
  return (
    <button
      aria-label={dir === 'prev' ? 'Previous' : 'Next'}
      onPointerDown={(e) => { e.preventDefault(); onTap(); }}
      style={{
        ...ROUND(scale, 60),
        position: 'absolute', top: '50%', zIndex: 5,
        [dir === 'prev' ? 'left' : 'right']: Math.round(24 * scale),
        transform: 'translateY(-50%)',
      }}
    >
      <svg width={Math.round(26 * scale)} height={Math.round(26 * scale)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        {dir === 'prev' ? <path d="M15 18l-6-6 6-6" /> : <path d="M9 6l6 6-6 6" />}
      </svg>
    </button>
  );
}
