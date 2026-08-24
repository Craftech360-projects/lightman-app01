import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { TiffImage, isTiffUrl, prefetchTiff } from '@/components/TiffImage';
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
  /**
   * A fixed artwork element sitting above this computer (viewport px) that the
   * bubble must not cover — e.g. a section-label strip. When present and the
   * card would open up into it, the card slides clear of its x-range (or drops
   * below the computer if it can't). Null/undefined = clear headroom above.
   */
  obstruction?: { x0: number; x1: number; yBottom: number } | null;
  onClose: () => void;
  /** called on any interaction inside the bubble (resets the idle timer) */
  onInteract: () => void;
  /**
   * Horizontal band this bubble owns, as viewport px `[left, width]`. The
   * tap-to-close backdrop is confined to it.
   *
   * In two-person mode the screen is split in half and each half has its own
   * bubble. A full-width backdrop would then cover the OTHER half too, so the
   * second person's taps would land on the first person's backdrop — closing
   * their box and never reaching the computer underneath. Omit for the normal
   * single-user banner, where full width is correct.
   */
  backdropBounds?: { left: number; width: number } | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// Entrance timing.
//
// What makes an entrance feel abrupt is not its length but how fast it leaves
// the mark. An ease-out — and an overshoot curve especially — is at its
// steepest in the first frames: the previous 240ms / cubic-bezier(.34,1.56,..)
// was 40% grown after 24ms and half grown after 30ms, so it snapped and then
// spent the rest of its run creeping the last few pixels. Longer alone would
// not have fixed that; it would have been the same snap with a longer tail.
//
// This curve is deliberately slow off the line — 8% grown at 48ms, half grown
// at 124ms, four times more gradual — with the travel in the middle, and it
// still overshoots to +1.4% at 360ms so the card settles rather than stopping
// dead. Measured off the curve, not eyeballed.
//
// `both` fill matters as much as the curve: without it the card paints at full
// size for one frame before the animation takes hold, which is its own snap.
const BUBBLE_IN: CSSProperties = {
  animationName: 'computers-bubble-in',
  animationDuration: '480ms',
  animationTimingFunction: 'cubic-bezier(0.30, 0.05, 0.20, 1.35)',
  animationFillMode: 'both',
};

/**
 * Text that auto-shrinks its font to fit the width it's given. Starts at
 * `maxFont` and steps down (never below `minFont`) until it no longer overflows
 * horizontally — so long titles like "SPARCWORKSTATION SLC" stay inside the
 * card instead of spilling out. Re-measures whenever `deps` change (title swap,
 * resize).
 */
function FitText({ text, maxFont, minFont, deps, style }: {
  text: string;
  maxFont: number;
  minFont: number;
  deps: unknown[];
  style: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [font, setFont] = useState(maxFont);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let size = maxFont;
    el.style.fontSize = `${size}px`;
    let guard = 0;
    while (el.scrollWidth > el.clientWidth + 0.5 && size > minFont && guard < 120) {
      size -= 0.5;
      el.style.fontSize = `${size}px`;
      guard++;
    }
    setFont(size);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return <div ref={ref} style={{ ...style, fontSize: font }}>{text}</div>;
}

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

// Glyphs are drawn in ArrowButton's 6x6 disc space so every round control in
// the card shares one centre and one rhythm. Close = a cross; expand = a
// diagonal with a corner bracket at each end (the standard "make it bigger").
// Each glyph carries its own stroke weight: they have different element counts
// and different spans, so a single shared weight makes one of them blob and the
// other disappear. These two are tuned to sit at the same optical weight as the
// chevron next to them.
const GLYPH_CLOSE = {
  paths: ['M1.81 1.81L4.11 4.11', 'M4.11 1.81L1.81 4.11'],
  strokeWidth: '0.62',
};
// Expand = one diagonal shaft with an arrowhead at each end, pushing apart.
// For a 45-degree shaft the head's two arms fall exactly on the horizontal and
// the vertical, which is why they read as clean right angles rather than
// skewed barbs.
//
// The weight and the head length are what make or break it, and both are set
// for the 1.9u disc this is drawn on — NOT for the 2.5u arrows the other
// glyphs are tuned against. An earlier version ran the shaft the full corner
// to corner at stroke 0.76 with longer arms: at the button's real 20px each
// head fused with the end of the shaft into a single blob, and the whole mark
// read as a dumbbell. Pulling the stroke to 0.5 and the arms back to 0.75
// units keeps a gap of clear white inside each head, so it still reads as an
// arrowhead at 2.6px per arm. Do not thicken this without re-checking it at
// actual size — it is legible by a small margin, not a large one.
const GLYPH_EXPAND = {
  paths: [
    'M1.7 4.3L4.3 1.7', // shaft, corner to corner
    'M3.55 1.7H4.3V2.45', // head, top-right
    'M2.45 4.3H1.7V3.55', // head, bottom-left
  ],
  strokeWidth: '0.5',
};

/**
 * The same white disc as ArrowButton (Group.svg), with an arbitrary glyph
 * stroked in the bubble colour. Used for expand and close so they read as
 * members of the same family as the prev/next arrows rather than bolted-on
 * chrome. `strokeWidth` is looser than the chevron's default only for glyphs
 * with finer detail, which would otherwise clog at bubble size.
 */
function CircleButton({ label, onClick, size, glyphColor, glyph, hitPad = 0, strokeWidth }: {
  label: string;
  onClick: () => void;
  size: number;
  glyphColor: string;
  glyph: { paths: string[]; strokeWidth: string };
  /**
   * Overrides the glyph's own stroke weight. The weights on the glyphs are
   * tuned for a disc drawn at arrow size; a disc drawn much smaller renders
   * them hairline, so the corner close asks for a heavier one to keep the same
   * optical weight on screen.
   */
  strokeWidth?: string;
  /**
   * Invisible touch margin around the disc, in px. The disc stays the size it
   * is drawn at; only the area a finger may land in grows. Used by the small
   * corner close, which is deliberately tiny but still has to be tappable on a
   * kiosk. `content-box` keeps the padding OUTSIDE the given size, so adding it
   * never shrinks the drawn disc.
   */
  hitPad?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      style={{
        boxSizing: 'content-box',
        width: size,
        height: size,
        flex: 'none',
        padding: hitPad,
        border: 'none',
        background: 'transparent',
        cursor: 'pointer',
      }}
    >
      <svg width="100%" height="100%" viewBox="0 0 6 6" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2.95761 5.91521C4.59104 5.91521 5.9152 4.59104 5.9152 2.95761C5.9152 1.32417 4.59104 0 2.95761 0C1.32417 0 0 1.32417 0 2.95761C0 4.59104 1.32417 5.91521 2.95761 5.91521Z" fill="white" />
        {glyph.paths.map((d, i) => (
          <path key={i} d={d} stroke={glyphColor} strokeWidth={strokeWidth ?? glyph.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </svg>
    </button>
  );
}

export function InfoBubble(props: InfoBubbleProps) {
  const { hotspot, anchorX, anchorY, obstruction, onClose, onInteract, backdropBounds } = props;
  const bg = props.bgColor || BUBBLE_BG;

  const sections = useMemo(
    () => (hotspot.sections || []).filter((s) => s && s.label),
    [hotspot.sections],
  );

  const [sectionIdx, setSectionIdx] = useState(0);
  const [itemIdx, setItemIdx] = useState(0);
  // Full-size view of the same item, layered over the bubble (never replacing
  // it), so backing out lands on the bubble exactly as it was left.
  const [expanded, setExpanded] = useState(false);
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
    setExpanded(false);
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

  // Warm the cache for every image in the active section as soon as it opens, so
  // stepping through them with the arrows is instant (no "Loading…" flash after
  // the first pass). TIFFs are pre-decoded; plain images are preloaded into the
  // browser cache. Decoding is concurrency-gated, so this stays gentle on kiosks.
  useEffect(() => {
    for (const it of items) {
      const u = it?.url;
      if (!u) continue;
      if (isTiffUrl(u)) prefetchTiff(u);
      else if (!isPdfUrl(u)) { const img = new Image(); img.src = u; }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSection]);

  // Escape backs out one level at a time — full view first, then the bubble.
  // Kiosks are touch-only, but this keeps the browser preview usable.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      onInteract();
      if (expanded) setExpanded(false);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded, onClose, onInteract]);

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

  // The media and the caption are rendered identically in the compact bubble and
  // in the expanded view — only the type sizes differ. Keeping each in one place
  // means a change to how a PDF/TIFF/image is shown reaches both automatically.
  const renderMedia = (textPx: number) => {
    const fit: CSSProperties = { width: '100%', height: '100%', objectFit: 'contain', display: 'block' };
    const note = (t: string) => <span style={{ color: NAVY, opacity: 0.5, fontSize: textPx }}>{t}</span>;
    if (!activeItem) return note('No media yet');
    const alt = activeItem.caption || hotspot.title;
    if (isPdf) {
      return (
        <PdfImage
          url={activeItem.url}
          page={pdfPage}
          onPages={handlePdfPages}
          alt={alt}
          style={fit}
          loading={note('Loading PDF…')}
          fallback={note('PDF unavailable')}
        />
      );
    }
    if (isTiffUrl(activeItem.url)) {
      return (
        <TiffImage
          url={activeItem.url}
          alt={alt}
          style={fit}
          loading={note('Loading…')}
          fallback={note('Image unavailable')}
        />
      );
    }
    return <img src={activeItem.url} alt={alt} style={fit} draggable={false} />;
  };

  const captionBody = (subPx: number) => (
    <>
      {activeItem?.caption || ''}
      {items.length > 1 && (
        <span style={{ opacity: 0.55, marginLeft: 0.6 * u, fontSize: subPx }}>
          {itemIdx + 1}/{items.length}
        </span>
      )}
      {isPdf && pdfPageCount > 1 && (
        <span style={{ opacity: 0.55, marginLeft: 0.6 * u, fontSize: subPx }}>
          p{pdfPage + 1}/{pdfPageCount}
        </span>
      )}
    </>
  );

  // ---- geometry (all in px) ----
  // `u` = 1vh in px; keeps proportions consistent across resolutions while
  // letting us aim the tail in absolute coordinates.
  const u = vp.h / 100;
  const margin = 2 * u;

  // ---- the band this bubble is allowed to occupy ----
  //
  // In two-person mode the screen is split down the middle and each half is a
  // different person's banner, so a card that spills past the divider lands on
  // top of the other person's timeline. `backdropBounds` already describes this
  // bubble's own half, so every horizontal placement below is clamped to that
  // band rather than to the viewport. Absent (single-user) = the whole screen,
  // which is what the maths did before.
  const zoneL = backdropBounds ? backdropBounds.left : 0;
  const zoneW = backdropBounds ? backdropBounds.width : vp.w;
  const zoneR = zoneL + zoneW;

  // Compact bubble — kept small so it sits just above the tapped computer
  // without covering it (or the computers stacked above it). Capped to the band
  // as well: a card wider than its own half has no legal position, and the
  // clamps below would then have to let it overhang.
  const W = Math.min(31 * u, vp.w * 0.28, zoneW - 2 * margin);
  const H = 20 * u;

  // Tail leans out of the bubble's bottom corner nearest the "+", pointing back
  // at it. Its height also sets how far the card floats above the icon — a
  // longer tail lifts the card higher (iconGap tracks it so the tip meets it).
  const tailW = 3 * u;
  const tailH = 8 * u; // taller tail → card floats higher above the computer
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

  // Open toward the side with more room, measured within the band. A computer
  // in the band's LEFT half opens the card up-and-RIGHT so its body never
  // spills over the left-edge section labels; one in the RIGHT half opens
  // up-and-LEFT. Either way the "+" sits just inside the near corner, so almost
  // nothing overhangs the tapped computer's own side.
  const openRight = anchorX <= zoneL + zoneW / 2;
  let left = openRight ? anchorX - cornerInset : anchorX + cornerInset - W;
  left = clamp(left, zoneL + margin, zoneR - W - margin);

  // Obstruction avoidance — if the artwork has a fixed element above this
  // computer (e.g. the "COMPUTERS" section-label strip) and the card, opening
  // upward, would cover it, slide the card clear of the element's x-range. Pick
  // whichever side of the element has room; if neither does (element too wide),
  // drop the card below the computer instead.
  if (obstruction && placeAbove) {
    const gap = 1 * u;
    const hitsY = top < obstruction.yBottom + gap; // card reaches up into the band
    const hitsX = left + W > obstruction.x0 - gap && left < obstruction.x1 + gap;
    if (hitsY && hitsX) {
      const roomRight = zoneR - margin - (obstruction.x1 + gap); // space to its right
      const roomLeft = obstruction.x0 - gap - (zoneL + margin); // space to its left
      if (roomRight >= W) {
        left = clamp(obstruction.x1 + gap, zoneL + margin, zoneR - W - margin);
      } else if (roomLeft >= W) {
        left = clamp(obstruction.x0 - gap - W, zoneL + margin, zoneR - W - margin);
      } else {
        placeAbove = false;
        top = clamp(anchorY + iconGap, margin, vp.h - H - margin);
      }
    }
  }

  const pad = 1.4 * u;

  // Expanded view fills this bubble's own band, for the same reason the
  // tap-to-close backdrop is bounded: in two-person mode a full-width overlay
  // would black out the other visitor's half of the banner.
  const exLeft = zoneL;
  const exBand = zoneW;
  // Deliberately not fullscreen — big enough to read the media comfortably
  // (~3x the bubble's area) while the banner stays visible around it, so the
  // expanded card still reads as belonging to the computer that was tapped.
  const exW = Math.max(20 * u, Math.min(exBand - 4 * u, 84 * u));
  const exH = Math.max(20 * u, Math.min(vp.h - 6 * u, 58 * u));

  // Tail as a LEADER (drawn in absolute viewport coords, not inside the card):
  // its base sits on the card edge nearest the icon and its apex lands exactly
  // on the "+". Because it's not clipped to the card footprint, it still points
  // correctly even when the card was slid sideways to dodge an obstruction and
  // the "+" now lies outside the card. The base x is clamped to stay clear of
  // the rounded corners; the apex tracks the icon so the tail can slant.
  const radius = 1.8 * u;
  const baseX = clamp(anchorX, left + radius + tailW / 2, left + W - radius - tailW / 2);
  const edgeY = placeAbove ? top + H : top; // card edge the tail grows from
  // Tuck the tail's base a few px INTO the card (which renders above the tail) so
  // the triangle passes continuously through the card edge. Without this overlap
  // the two separate layers meet exactly at edgeY and sub-pixel rounding leaves a
  // faint hairline/seam between the tail and the box on some placements.
  const overlap = 0.8 * u;
  const baseY = placeAbove ? edgeY - overlap : edgeY + overlap;
  const tailPath = `M ${baseX - tailW / 2} ${baseY} L ${baseX + tailW / 2} ${baseY} L ${anchorX} ${anchorY} Z`;

  return (
    <>
      {/* Pin the bubble to Cabinet Grotesk (the computers/app default font) even
          on kiosks whose device font is General Sans. A class selector beats the
          app-wide `* { font-family: var(--app-font-family) !important }` rule:
          both are !important, so the higher-specificity class selector wins. */}
      <style>{`.computers-info-bubble, .computers-info-bubble * { font-family: 'Cabinet Grotesk', system-ui, sans-serif !important; }
@keyframes computers-bubble-in { from { opacity: 0; transform: scale(0.76); } to { opacity: 1; transform: scale(1); } }
@keyframes computers-panel-in { from { opacity: 0; transform: scale(0.92); } to { opacity: 1; transform: scale(1); } }
@keyframes computers-fade-in  { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .computers-anim { animation: none !important; } }`}</style>

      {/* backdrop — tap outside to close. Confined to this bubble's own half of
          the screen when one is given, so it cannot intercept the other
          person's taps in two-person mode. */}
      <div
        onPointerDown={onClose}
        style={{
          position: 'fixed',
          top: 0,
          bottom: 0,
          left: backdropBounds ? backdropBounds.left : 0,
          width: backdropBounds ? backdropBounds.width : '100%',
          zIndex: 40,
          background: 'transparent',
        }}
      />

      {/* leader tail — drawn in absolute viewport coords so it always reaches
          the "+", even when the card slid sideways to dodge an obstruction */}
      <svg
        aria-hidden="true"
        className="computers-anim"
        width={vp.w}
        height={vp.h}
        style={{
          position: 'fixed', left: 0, top: 0, zIndex: 41, pointerEvents: 'none', overflow: 'visible',
          // Same animation and the same origin as the card. The tail is a
          // separate layer, so without this it would snap to full length while
          // the card was still growing and the two would visibly disagree.
          transformOrigin: `${anchorX}px ${anchorY}px`,
          ...BUBBLE_IN,
        }}
      >
        <path d={tailPath} fill={bg} />
      </svg>

      <div
        className="computers-info-bubble computers-anim"
        onPointerDown={(e) => { e.stopPropagation(); onInteract(); }}
        style={{
          // Scaled up from the "+" rather than from its own middle, so the card
          // reads as coming OUT of the computer that was tapped instead of
          // materialising over it. The origin is the anchor expressed in the
          // card's own box; it sits outside that box whenever the card had to
          // slide sideways to dodge an obstruction, which is legal and still
          // grows the card from the right place.
          transformOrigin: `${anchorX - left}px ${anchorY - top}px`,
          ...BUBBLE_IN,
          position: 'fixed',
          zIndex: 42,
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
        {/* close — a small disc on the card's top-right corner.

            Size is set by the CORNER, not by the artwork. Matching the
            artwork's "+" exactly (4.26/321 of screen height = 1.33u) was tried
            and reads as floating: at 1.33u the disc is SMALLER than the card's
            1.8u corner radius, so it sits on a broad sweep of curve with no
            corner to hold on to. Anything a little over the radius reads as
            fixed to the corner instead — hence 1.9u, still well under the 2.5u
            prev/next arrows.

            It STRADDLES the corner — half on the card, half off it — rather
            than sitting wholly inside or hanging off the edge. That is a single
            point: the disc's centre goes ON the corner's rounded edge itself,
            where the 45-degree diagonal crosses it. The corner arc is centred
            `cardRadius` in from both edges with radius `cardRadius`, so the
            crossing point is `cardRadius - cardRadius/sqrt(2)` in from each —
            and putting the disc's centre there splits it evenly across the
            boundary at whatever radius the card happens to use.

            Small enough that `hitPad` has to give a finger somewhere to land;
            the disc itself is unchanged by it. */}
        {(() => {
          const cardRadius = 1.8 * u;
          const closeSize = 1.9 * u; // must stay ABOVE cardRadius — see above
          // Where the corner's curve meets the diagonal, measured in from each edge.
          const onCorner = cardRadius - cardRadius / Math.SQRT2;
          const inset = onCorner - closeSize / 2; // negative — the disc overhangs
          const closeHit = 0.8 * u;
          return (
            <div style={{ position: 'absolute', top: inset - closeHit, right: inset - closeHit, zIndex: 2 }}>
              <CircleButton
                label="Close"
                onClick={onClose}
                size={closeSize}
                glyphColor={bg}
                glyph={GLYPH_CLOSE}
                hitPad={closeHit}
                // The disc is 1.9u against the arrows' 2.5u, so the cross is
                // stroked heavier by that ratio to land at the same weight on
                // screen rather than reading as a finer mark.
                strokeWidth="0.85"
              />
            </div>
          );
        })()}

        {/* left column — media + caption + arrows */}
        <div style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div
            style={{
              position: 'relative',
              flex: '1 1 auto',
              minHeight: 0,
              borderRadius: 0.9 * u,
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {renderMedia(1.25 * u)}
            {/* expand — on the media it acts on, in its bottom-right corner,
                flush right so it stacks into one column with the "next" arrow
                below it.

                1.9u, matching the corner close rather than the 2.5u arrows.
                That split is the point: prev/next are what a visitor uses to
                move through the content, so they stay full size, while expand
                and close are secondary chrome and share the smaller disc. */}
            <div style={{ position: 'absolute', right: 0, bottom: 0.5 * u, zIndex: 1 }}>
              <CircleButton
                label="Expand"
                onClick={() => { onInteract(); setExpanded(true); }}
                size={1.9 * u}
                glyphColor={bg}
                // No strokeWidth override: unlike the shared close cross, this
                // glyph has only one caller, so its weight is tuned for this
                // disc in the definition itself.
                glyph={GLYPH_EXPAND}
              />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 0.8 * u, marginTop: 0.8 * u, minHeight: 2.4 * u }}>
            <div style={{ flex: '1 1 auto', minWidth: 0, color: NAVY, fontSize: 1.05 * u, lineHeight: 1.25 }}>
              {captionBody(0.9 * u)}
            </div>
            <div style={{ display: 'flex', gap: 0.8 * u, flex: 'none' }}>
              <ArrowButton dir="prev" onClick={() => step(-1)} disabled={!canStep} size={2.5 * u} chevron={bg} />
              <ArrowButton dir="next" onClick={() => step(1)} disabled={!canStep} size={2.5 * u} chevron={bg} />
            </div>
          </div>
        </div>

        {/* right column — section pills + title */}
        {/* This column used to give up 2.7u of headroom to clear a row of two
            full-size buttons. The close now straddles the corner, so most of it
            is outside the card entirely: its lowest point lands ~1.48u from the
            card's top, barely past where the content box starts (`pad`, 1.4u).
            0.4u clears that with room to spare, and the pills keep the rest. */}
        <div style={{ flex: '0 0 34%', display: 'flex', flexDirection: 'column', gap: 0.7 * u, minWidth: 0, paddingTop: 0.4 * u }}>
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

          <FitText
            text={hotspot.title}
            maxFont={1.4 * u}
            minFont={0.85 * u}
            deps={[hotspot.title, u, W]}
            style={{
              color: NAVY,
              fontWeight: 800,
              lineHeight: 1.1,
              textTransform: 'uppercase',
              letterSpacing: '0.03em',
              paddingTop: 0.6 * u,
              borderTop: `1px solid ${NAVY}22`,
            }}
          />
        </div>
      </div>

      {/* ---- expanded view ----
          Layered OVER the bubble rather than replacing it, so the cross (or a
          tap on the dimmed backdrop, or Escape) drops straight back to the
          bubble with the same section, item and PDF page still selected.
          Confined to `backdropBounds` so one visitor expanding cannot black out
          the other's half in two-person mode. */}
      {expanded && (
        <div
          className="computers-info-bubble computers-anim"
          onPointerDown={(e) => { e.stopPropagation(); onInteract(); setExpanded(false); }}
          style={{
            // The dim washes in rather than slamming on; the card behind it is
            // still visible through the first frames, which keeps the expanded
            // view feeling like a layer over the bubble and not a scene change.
            animation: 'computers-fade-in 260ms ease-out both',
            position: 'fixed',
            top: 0,
            bottom: 0,
            left: exLeft,
            width: exBand,
            zIndex: 50,
            background: 'rgba(42, 53, 139, 0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            className="computers-anim"
            onPointerDown={(e) => { e.stopPropagation(); onInteract(); }}
            style={{
              // Opens from its own centre, not from the marker: by this point
              // the visitor is looking at the card, not at the banner. Starts
              // closer to full size than the bubble does — the same 0.82 on
              // something this large reads as a lurch.
              animation: 'computers-panel-in 340ms cubic-bezier(0.30, 0.05, 0.25, 1) both',
              width: exW,
              height: exH,
              background: bg,
              borderRadius: 1.8 * u,
              padding: 1.8 * u,
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              gap: 1.2 * u,
            }}
          >
            {/* header — title, then the cross that returns to the bubble */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 1.5 * u, flex: 'none' }}>
              <FitText
                text={hotspot.title}
                maxFont={2.4 * u}
                minFont={1.2 * u}
                deps={[hotspot.title, u, exW]}
                style={{
                  flex: '1 1 auto',
                  minWidth: 0,
                  color: NAVY,
                  fontWeight: 800,
                  lineHeight: 1.1,
                  textTransform: 'uppercase',
                  letterSpacing: '0.03em',
                }}
              />
              <CircleButton
                label="Close full view"
                onClick={() => { onInteract(); setExpanded(false); }}
                size={3.2 * u}
                glyphColor={bg}
                glyph={GLYPH_CLOSE}
              />
            </div>

            {/* sections stay reachable here, laid out as a row rather than the
                bubble's cramped vertical stack */}
            {sections.length > 1 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 0.8 * u, flex: 'none' }}>
                {sections.map((s, i) => (
                  <button
                    key={s.id || i}
                    type="button"
                    onClick={() => selectSection(i)}
                    style={{
                      padding: `${0.55 * u}px ${1.1 * u}px`,
                      borderRadius: 0.7 * u,
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: 1.25 * u,
                      fontWeight: 500,
                      lineHeight: 1.15,
                      color: NAVY,
                      background: i === sectionIdx ? PILL_ACTIVE : '#ffffff',
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            <div
              style={{
                flex: '1 1 auto',
                minHeight: 0,
                borderRadius: 1.2 * u,
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {renderMedia(1.8 * u)}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 1.2 * u, flex: 'none', minHeight: 3.2 * u }}>
              <div style={{ flex: '1 1 auto', minWidth: 0, color: NAVY, fontSize: 1.35 * u, lineHeight: 1.3 }}>
                {captionBody(1.1 * u)}
              </div>
              <div style={{ display: 'flex', gap: 1 * u, flex: 'none' }}>
                <ArrowButton dir="prev" onClick={() => step(-1)} disabled={!canStep} size={3.2 * u} chevron={bg} />
                <ArrowButton dir="next" onClick={() => step(1)} disabled={!canStep} size={3.2 * u} chevron={bg} />
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
