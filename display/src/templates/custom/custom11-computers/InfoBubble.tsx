import { useCallback, useEffect, useMemo, useState } from 'react';
import { TiffImage, isTiffUrl } from '@/components/TiffImage';
import { PdfImage, isPdfUrl } from '@/components/PdfImage';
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
  /** bubble fill colour (per-category); falls back to the default yellow */
  bgColor?: string;
  /** viewport px of the tapped plus icon (centre) */
  anchorX: number;
  anchorY: number;
  onClose: () => void;
  /** called on any interaction inside the bubble (resets the idle timer) */
  onInteract: () => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Group.svg — white circle with a chevron in the bubble colour. `dir` mirrors it. */
function ArrowButton({ dir, onClick, disabled, size, chevron }: { dir: 'prev' | 'next'; onClick: () => void; disabled?: boolean; size: number; chevron: string }) {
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
        <path d="M3.45745 1.62463L2.20776 2.87432L3.45745 4.124" stroke={chevron} strokeWidth="0.79147" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

export function InfoBubble(props: InfoBubbleProps) {
  const { hotspot, anchorX, anchorY, onClose, onInteract } = props;
  const bg = props.bgColor || BUBBLE_BG;

  const sections = useMemo(
    () => (hotspot.sections || []).filter((s) => s && s.label),
    [hotspot.sections],
  );

  const [sectionIdx, setSectionIdx] = useState(0);
  const [itemIdx, setItemIdx] = useState(0);
  // PDF paging (a single PDF item can span many pages).
  const [pdfPage, setPdfPage] = useState(0);
  const [pdfPageCount, setPdfPageCount] = useState(1);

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

  // Reset PDF paging whenever the shown item changes.
  useEffect(() => {
    setPdfPage(0);
    setPdfPageCount(1);
  }, [sectionIdx, itemIdx, hotspot.index]);

  const activeSection = sections[sectionIdx];
  const items = activeSection?.items || [];
  const activeItem = items[itemIdx];
  const isPdf = isPdfUrl(activeItem?.url);

  const handlePdfPages = useCallback((n: number) => {
    setPdfPageCount((prev) => (prev === n ? prev : n));
  }, []);

  const selectSection = (i: number) => {
    onInteract();
    setSectionIdx(i);
    setItemIdx(0);
  };

  // Arrows flip PDF pages first, then advance to the next/previous item.
  const canStep = items.length > 1 || (isPdf && pdfPageCount > 1);
  const step = (delta: number) => {
    onInteract();
    if (!canStep) return;
    if (isPdf) {
      const nextPage = pdfPage + delta;
      if (nextPage >= 0 && nextPage < pdfPageCount) {
        setPdfPage(nextPage);
        return;
      }
    }
    if (items.length < 2) {
      // single multi-page PDF — wrap around its pages
      if (isPdf && pdfPageCount > 1) setPdfPage((pdfPage + delta + pdfPageCount) % pdfPageCount);
      return;
    }
    setItemIdx((prev) => (prev + delta + items.length) % items.length);
    setPdfPage(0);
  };

  // ---- geometry (all in px) ----
  // `u` = 1vh in px; keeps proportions consistent across resolutions while
  // letting us aim the tail in absolute coordinates.
  const u = vp.h / 100;
  const margin = 2 * u;

  // Compact bubble — kept small so it sits just above the tapped computer
  // without covering it (or the computers stacked above it).
  const W = Math.min(31 * u, vp.w * 0.28);
  const H = 20 * u;

  // Tail leans out of the bubble's bottom corner nearest the "+", pointing back
  // at it. Its height also sets how far the card floats above the icon — a
  // longer tail lifts the card higher (iconGap tracks it so the tip meets it).
  const tailW = 3 * u;
  const tailH = 4 * u;
  const iconGap = tailH; // bubble bottom → icon: tail spans the whole gap
  const cornerInset = 2 * u; // "+" sits this far from the box's NEAR corner

  // Prefer placing the bubble above the icon (tail at the bottom points down at
  // the "+"); fall back to below when there isn't room above.
  let placeAbove = true;
  let top = anchorY - iconGap - H;
  if (top < margin) {
    placeAbove = false;
    top = anchorY + iconGap;
  }
  top = clamp(top, margin, vp.h - H - margin);

  // Open toward the side with more room. A computer in the LEFT half opens the
  // card up-and-RIGHT so its body never spills over the left-edge section
  // labels; a computer in the RIGHT half opens up-and-LEFT. Either way the "+"
  // sits just inside the near corner, so almost nothing overhangs the tapped
  // computer's own side.
  const openRight = anchorX <= vp.w / 2;
  let left = openRight ? anchorX - cornerInset : anchorX + cornerInset - W;
  left = clamp(left, margin, vp.w - W - margin);

  // Apex of the tail lands exactly on the "+", clamped clear of the rounded
  // corners. It leans toward the card body (left when the box opens right).
  const apexInBox = clamp(anchorX - left, 1.6 * u, W - 1.6 * u);
  const tailLeanLeft = apexInBox <= W / 2;

  const pad = 1.4 * u;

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
          background: bg,
          borderRadius: 1.8 * u,
          padding: pad,
          boxSizing: 'border-box',
          display: 'flex',
          gap: 1.2 * u,
          fontFamily: 'inherit',
        }}
      >
        {/* tail — leans out of the corner nearest the "+", apex on the icon */}
        <svg
          aria-hidden="true"
          viewBox="0 0 10 10"
          preserveAspectRatio="none"
          style={{
            position: 'absolute',
            left: tailLeanLeft ? apexInBox : apexInBox - tailW,
            width: tailW,
            height: tailH,
            ...(placeAbove ? { bottom: -(tailH - 1) } : { top: -(tailH - 1) }),
          }}
        >
          {/* apex sits at the icon's x; the base runs back toward the card body
              so the tail tilts inward and always stays connected */}
          <path
            d={
              placeAbove
                ? (tailLeanLeft ? 'M0 0 L9 0 L0 10 Z' : 'M10 0 L1 0 L10 10 Z')
                : (tailLeanLeft ? 'M0 10 L9 10 L0 0 Z' : 'M10 10 L1 10 L10 0 Z')
            }
            fill={bg}
          />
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
            }}
          >
            {activeItem ? (
              isPdf ? (
                <PdfImage
                  url={activeItem.url}
                  page={pdfPage}
                  onPages={handlePdfPages}
                  alt={activeItem.caption || hotspot.title}
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                  loading={<span style={{ color: NAVY, opacity: 0.5, fontSize: 1.25 * u }}>Loading PDF…</span>}
                  fallback={<span style={{ color: NAVY, opacity: 0.5, fontSize: 1.25 * u }}>PDF unavailable</span>}
                />
              ) : isTiffUrl(activeItem.url) ? (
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

          <div style={{ display: 'flex', alignItems: 'center', gap: 0.8 * u, marginTop: 0.8 * u, minHeight: 2.4 * u }}>
            <div style={{ flex: '1 1 auto', minWidth: 0, color: NAVY, fontSize: 1.05 * u, lineHeight: 1.25 }}>
              {activeItem?.caption || ''}
              {items.length > 1 && (
                <span style={{ opacity: 0.55, marginLeft: 0.6 * u, fontSize: 0.9 * u }}>
                  {itemIdx + 1}/{items.length}
                </span>
              )}
              {isPdf && pdfPageCount > 1 && (
                <span style={{ opacity: 0.55, marginLeft: 0.6 * u, fontSize: 0.9 * u }}>
                  p{pdfPage + 1}/{pdfPageCount}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 0.8 * u, flex: 'none' }}>
              <ArrowButton dir="prev" onClick={() => step(-1)} disabled={!canStep} size={2.5 * u} chevron={bg} />
              <ArrowButton dir="next" onClick={() => step(1)} disabled={!canStep} size={2.5 * u} chevron={bg} />
            </div>
          </div>
        </div>

        {/* right column — section pills + title */}
        <div style={{ flex: '0 0 34%', display: 'flex', flexDirection: 'column', gap: 0.7 * u, minWidth: 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0.6 * u, overflowY: 'auto', flex: '1 1 auto', minHeight: 0 }}>
            {sections.map((s, i) => (
              <button
                key={s.id || i}
                type="button"
                onClick={() => selectSection(i)}
                style={{
                  padding: `${0.6 * u}px ${0.95 * u}px`,
                  borderRadius: 0.7 * u,
                  border: 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontSize: 1.1 * u,
                  fontWeight: 500,
                  lineHeight: 1.15,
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
              fontSize: 1.4 * u,
              lineHeight: 1.1,
              textTransform: 'uppercase',
              letterSpacing: '0.03em',
              paddingTop: 0.6 * u,
              borderTop: `1px solid ${NAVY}22`,
            }}
          >
            {hotspot.title}
          </div>
        </div>
      </div>
    </>
  );
}
