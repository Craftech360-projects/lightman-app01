import { useEffect, useMemo, useState } from 'react';
import { TiffImage, isTiffUrl } from '@/components/TiffImage';
import type { ComputerHotspot } from './types';

// ==========================================
// InfoBubble — speech-bubble popup for a computer on the banner.
//
// Visual spec follows the supplied reference artwork:
//  - bubble background = Vector.svg (#F8F293 rounded rect with a tail)
//  - left: media area with caption underneath
//  - right: stacked section pills (active pill lavender #C3CCE8)
//  - bottom-right: computer title
//  - prev/next = Group.svg (white circle, #F8F293 chevron), right one mirrored
//
// Geometry is computed in pixels (kiosk resolution is fixed) so the tail can be
// aimed precisely at the tapped "+" icon: the bubble is placed just below the
// icon (or above, if there's no room) and the tail points back at it.
// ==========================================

const BUBBLE_BG = '#F8F293'; // Vector.svg fill
const NAVY = '#2A358B'; // artwork text/stroke color
const PILL_ACTIVE = '#C3CCE8';

interface InfoBubbleProps {
  hotspot: ComputerHotspot;
  /** viewport px of the tapped plus icon (centre) */
  anchorX: number;
  anchorY: number;
  onClose: () => void;
  /** called on any interaction inside the bubble (resets the idle timer) */
  onInteract: () => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Group.svg — white circle with a #F8F293 chevron. `dir` mirrors it. */
function ArrowButton({ dir, onClick, disabled, size }: { dir: 'prev' | 'next'; onClick: () => void; disabled?: boolean; size: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === 'prev' ? 'Previous' : 'Next'}
      style={{
        width: size,
        height: size,
        flex: 'none',
        padding: 0,
        border: 'none',
        background: 'transparent',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.4 : 1,
        transform: dir === 'next' ? 'scaleX(-1)' : undefined,
      }}
    >
      <svg width="100%" height="100%" viewBox="0 0 6 6" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2.95761 5.91521C4.59104 5.91521 5.9152 4.59104 5.9152 2.95761C5.9152 1.32417 4.59104 0 2.95761 0C1.32417 0 0 1.32417 0 2.95761C0 4.59104 1.32417 5.91521 2.95761 5.91521Z" fill="white" />
        <path d="M3.45745 1.62463L2.20776 2.87432L3.45745 4.124" stroke={BUBBLE_BG} strokeWidth="0.79147" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

export function InfoBubble(props: InfoBubbleProps) {
  const { hotspot, anchorX, anchorY, onClose, onInteract } = props;

  const sections = useMemo(
    () => (hotspot.sections || []).filter((s) => s && s.label),
    [hotspot.sections],
  );

  const [sectionIdx, setSectionIdx] = useState(0);
  const [itemIdx, setItemIdx] = useState(0);

  // Track viewport so geometry recomputes if the display resizes.
  const [vp, setVp] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1920,
    h: typeof window !== 'undefined' ? window.innerHeight : 1080,
  }));
  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Reset when the hotspot changes.
  useEffect(() => {
    setSectionIdx(0);
    setItemIdx(0);
  }, [hotspot.index]);

  const activeSection = sections[sectionIdx];
  const items = activeSection?.items || [];
  const activeItem = items[itemIdx];

  const selectSection = (i: number) => {
    onInteract();
    setSectionIdx(i);
    setItemIdx(0);
  };

  const step = (delta: number) => {
    onInteract();
    if (items.length < 2) return;
    setItemIdx((prev) => (prev + delta + items.length) % items.length);
  };

  // ---- geometry (all in px) ----
  // `u` = 1vh in px; keeps proportions consistent across resolutions while
  // letting us aim the tail in absolute coordinates.
  const u = vp.h / 100;
  const margin = 2 * u;

  // Compact bubble — kept small so it sits just above the tapped computer
  // without covering it (or the computers stacked above it).
  const W = Math.min(34 * u, vp.w * 0.30);
  const H = 22 * u;

  const tailW = 3.6 * u;
  const tailH = 2.6 * u;
  const iconGap = 2.2 * u; // bubble edge → icon centre (tail spans most of it)
  const tailInset = 5 * u; // tail (and the "+") sits this far from the LEFT edge

  // Prefer placing the bubble above the icon (tail at the bottom points down at
  // the "+"); fall back to below when there isn't room above.
  let placeAbove = true;
  let top = anchorY - iconGap - H;
  if (top < margin) {
    placeAbove = false;
    top = anchorY + iconGap;
  }
  top = clamp(top, margin, vp.h - H - margin);

  // Anchor the bubble's LEFT edge near the icon so the tail comes out of the
  // bottom-left corner and the card extends to the right from there.
  const left = clamp(anchorX - tailInset, margin, vp.w - W - margin);

  // Tail sits at the icon's x, kept clear of the rounded corners.
  const tailCx = clamp(anchorX - left, 2.5 * u, W - 2.5 * u);

  const pad = 1.7 * u;

  return (
    <>
      {/* backdrop — tap anywhere outside to close */}
      <div
        onPointerDown={onClose}
        style={{ position: 'fixed', inset: 0, zIndex: 40, background: 'transparent' }}
      />

      <div
        onPointerDown={(e) => { e.stopPropagation(); onInteract(); }}
        style={{
          position: 'fixed',
          zIndex: 41,
          left,
          top,
          width: W,
          height: H,
          background: BUBBLE_BG,
          borderRadius: 1.8 * u,
          padding: pad,
          boxSizing: 'border-box',
          display: 'flex',
          gap: 1.5 * u,
          fontFamily: 'inherit',
        }}
      >
        {/* tail — points back at the tapped plus icon */}
        <svg
          aria-hidden="true"
          viewBox="0 0 10 8"
          style={{
            position: 'absolute',
            left: tailCx - tailW / 2,
            width: tailW,
            height: tailH,
            ...(placeAbove ? { bottom: -(tailH - 1) } : { top: -(tailH - 1) }),
          }}
        >
          <path d={placeAbove ? 'M0 0 L10 0 L5 8 Z' : 'M5 0 L10 8 L0 8 Z'} fill={BUBBLE_BG} />
        </svg>

        {/* left column — media + caption + arrows */}
        <div style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div
            style={{
              flex: '1 1 auto',
              minHeight: 0,
              borderRadius: 0.9 * u,
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(42,53,139,0.06)',
            }}
          >
            {activeItem ? (
              isTiffUrl(activeItem.url) ? (
                <TiffImage
                  url={activeItem.url}
                  alt={activeItem.caption || hotspot.title}
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                  loading={<span style={{ color: NAVY, opacity: 0.5, fontSize: 1.25 * u }}>Decoding…</span>}
                  fallback={<span style={{ color: NAVY, opacity: 0.5, fontSize: 1.25 * u }}>Image unavailable</span>}
                />
              ) : (
                <img
                  src={activeItem.url}
                  alt={activeItem.caption || hotspot.title}
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                  draggable={false}
                />
              )
            ) : (
              <span style={{ color: NAVY, opacity: 0.5, fontSize: 1.25 * u }}>No media yet</span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 0.9 * u, marginTop: 0.9 * u, minHeight: 2.8 * u }}>
            <div style={{ flex: '1 1 auto', minWidth: 0, color: NAVY, fontSize: 1.25 * u, lineHeight: 1.2 }}>
              {activeItem?.caption || ''}
              {items.length > 1 && (
                <span style={{ opacity: 0.55, marginLeft: 0.7 * u, fontSize: 1.05 * u }}>
                  {itemIdx + 1}/{items.length}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 0.9 * u, flex: 'none' }}>
              <ArrowButton dir="prev" onClick={() => step(-1)} disabled={items.length < 2} size={2.9 * u} />
              <ArrowButton dir="next" onClick={() => step(1)} disabled={items.length < 2} size={2.9 * u} />
            </div>
          </div>
        </div>

        {/* right column — section pills + title */}
        <div style={{ flex: '0 0 36%', display: 'flex', flexDirection: 'column', gap: 0.9 * u, minWidth: 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0.9 * u, overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}>
            {sections.map((s, i) => (
              <button
                key={s.id || i}
                type="button"
                onClick={() => selectSection(i)}
                style={{
                  padding: `${0.8 * u}px ${1.15 * u}px`,
                  borderRadius: 0.9 * u,
                  border: 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontSize: 1.3 * u,
                  fontWeight: 500,
                  color: NAVY,
                  background: i === sectionIdx ? PILL_ACTIVE : '#ffffff',
                  flex: 'none',
                }}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div
            style={{
              color: NAVY,
              fontWeight: 800,
              fontSize: 1.65 * u,
              lineHeight: 1.1,
              textTransform: 'uppercase',
              letterSpacing: '0.03em',
            }}
          >
            {hotspot.title}
          </div>
        </div>
      </div>
    </>
  );
}
