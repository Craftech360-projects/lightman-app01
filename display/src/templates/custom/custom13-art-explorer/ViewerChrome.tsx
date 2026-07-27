import React from 'react';
import { T, RADIUS, EASE, FONT_BODY } from './tokens';

// ==========================================
// ViewerChrome — shared immersive-viewer controls: a Back button (top-left) and
// optional prev/next arrows. Used by PhotoViewer and VideoViewer so the two
// detail surfaces share one control language. 44px+ touch targets, aria-labels.
// ==========================================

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

// Back — an icon-only arrow anchored bottom-left, so it sits with the caption
// rather than floating over the top of the media.
export function BackButton({ scale, onBack, label = 'Back' }: { scale: number; onBack: () => void; label?: string }) {
  return (
    <button
      aria-label={label}
      onPointerDown={(e) => { e.preventDefault(); onBack(); }}
      style={{
        ...ROUND(scale, 56),
        position: 'absolute', bottom: Math.round(28 * scale), left: Math.round(28 * scale), zIndex: 6,
        ['--app-font-family' as string]: FONT_BODY,
      }}
    >
      <svg width={Math.round(24 * scale)} height={Math.round(24 * scale)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 18l-6-6 6-6" />
      </svg>
    </button>
  );
}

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
