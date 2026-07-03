import { useEffect, useMemo, useState } from 'react';
import type { ComputerHotspot } from './types';

// ==========================================
// InfoBubble — speech-bubble popup for a computer on the banner.
//
// Visual spec follows the supplied reference artwork:
//  - bubble background = Vector.svg (#F8F293 rounded rect with a tail at the
//    bottom-left, redrawn here as CSS + an SVG tail so it can flex to content)
//  - left: media area with caption underneath
//  - right: stacked section pills (active pill lavender #C3CCE8)
//  - bottom-right: computer title
//  - prev/next = Group.svg (white circle, #F8F293 chevron), right one mirrored
// ==========================================

const BUBBLE_BG = '#F8F293'; // Vector.svg fill
const NAVY = '#2A358B'; // artwork text/stroke color
const PILL_ACTIVE = '#C3CCE8';

interface InfoBubbleProps {
  hotspot: ComputerHotspot;
  /** viewport px of the tapped plus icon */
  anchorX: number;
  onClose: () => void;
  /** called on any interaction inside the bubble (resets the idle timer) */
  onInteract: () => void;
}

/** Group.svg — white circle with a #F8F293 chevron. `dir` mirrors it. */
function ArrowButton({ dir, onClick, disabled }: { dir: 'prev' | 'next'; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === 'prev' ? 'Previous' : 'Next'}
      style={{
        width: '5.2vh',
        height: '5.2vh',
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
  const { hotspot, anchorX, onClose, onInteract } = props;

  const sections = useMemo(
    () => (hotspot.sections || []).filter((s) => s && s.label),
    [hotspot.sections],
  );

  const [sectionIdx, setSectionIdx] = useState(0);
  const [itemIdx, setItemIdx] = useState(0);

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

  // ---- geometry ----
  // Bubble sized relative to display height (kiosk-safe), tail anchored
  // toward the tapped plus icon, clamped to the viewport.
  const bubbleW = 'min(92vh, 60vw)';
  const bubbleH = '64vh';
  // left edge: near the anchor, clamped 2vh from either side
  const left = `clamp(2vh, calc(${Math.round(anchorX)}px - 10vh), calc(100vw - ${bubbleW} - 2vh))`;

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
          top: '46%',
          transform: 'translateY(-50%)',
          width: bubbleW,
          height: bubbleH,
          background: BUBBLE_BG,
          borderRadius: '3.4vh',
          padding: '3.6vh',
          boxSizing: 'border-box',
          display: 'flex',
          gap: '3vh',
          fontFamily: 'inherit',
        }}
      >
        {/* tail (Vector.svg bottom-left spike) */}
        <svg
          aria-hidden="true"
          style={{ position: 'absolute', left: '4vh', bottom: '-4.6vh', width: '6vh', height: '5vh' }}
          viewBox="0 0 12 10"
        >
          <path d="M0 0 H12 L0 10 Z" fill={BUBBLE_BG} />
        </svg>

        {/* left column — media + caption + arrows */}
        <div style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div
            style={{
              flex: '1 1 auto',
              minHeight: 0,
              borderRadius: '1.2vh',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(42,53,139,0.06)',
            }}
          >
            {activeItem ? (
              <img
                src={activeItem.url}
                alt={activeItem.caption || hotspot.title}
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                draggable={false}
              />
            ) : (
              <span style={{ color: NAVY, opacity: 0.5, fontSize: '2.2vh' }}>No media yet</span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '2vh', marginTop: '2vh', minHeight: '5.2vh' }}>
            <div style={{ flex: '1 1 auto', minWidth: 0, color: NAVY, fontSize: '2.1vh', lineHeight: 1.3 }}>
              {activeItem?.caption || ''}
              {items.length > 1 && (
                <span style={{ opacity: 0.55, marginLeft: '1.2vh', fontSize: '1.8vh' }}>
                  {itemIdx + 1}/{items.length}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: '1.6vh', flex: 'none' }}>
              <ArrowButton dir="prev" onClick={() => step(-1)} disabled={items.length < 2} />
              <ArrowButton dir="next" onClick={() => step(1)} disabled={items.length < 2} />
            </div>
          </div>
        </div>

        {/* right column — section pills + title */}
        <div style={{ flex: '0 0 30%', display: 'flex', flexDirection: 'column', gap: '1.6vh', minWidth: 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.6vh', overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}>
            {sections.map((s, i) => (
              <button
                key={s.id || i}
                type="button"
                onClick={() => selectSection(i)}
                style={{
                  padding: '1.5vh 2.2vh',
                  borderRadius: '1.6vh',
                  border: 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontSize: '2.2vh',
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
              fontSize: '2.8vh',
              lineHeight: 1.15,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            {hotspot.title}
          </div>
        </div>
      </div>
    </>
  );
}
