import React, { useCallback, useEffect, useRef } from 'react';
import type { PlaylistItem } from '@/lib/types';
import { getMediaType } from '@/lib/mediaType';
import { wipro } from '@/lib/wiproTheme';
import { DocThumbnail } from './DocThumbnail';

// ==========================================
// MediaRail
//   Right-side vertical filmstrip. Large poster thumbnails (real first-page
//   renders for PDF/TIFF, cover-cropped images, a branded play chip for video),
//   auto-centred on the active item. The active card gets an indigo ring +
//   subtle lift via box-shadow (no border → no layout shift). No text badges.
//   Body type is General Sans (scoped via --app-font-family).
// ==========================================

const FONT_BODY = "'General Sans', system-ui, -apple-system, sans-serif";

const THUMB_W = 150;
const THUMB_H = 118;
const RAIL_INSET_X = 22;
const THUMB_GAP = 14;

export const RAIL_WIDTH = THUMB_W + RAIL_INSET_X * 2; // 194

const RAIL_CSS = `
.lm-rail-scroll{ scrollbar-width:none; -ms-overflow-style:none; }
.lm-rail-scroll::-webkit-scrollbar{ display:none; width:0; height:0; }
`;

interface MediaRailProps {
  items: PlaylistItem[];
  categories?: string[];
  selectedCategory: string | null;
  currentId: string | null;
  onSelect: (id: string) => void;
  onCategoryChange: (category: string | null) => void;
  reducedMotion: boolean;
}

function fileLabel(url: string): string {
  try {
    const last = (url.split(/[?#]/)[0].split('/').pop() || '').trim();
    return decodeURIComponent(last).replace(/\.[^.]+$/, '') || 'Document';
  } catch {
    return 'Document';
  }
}

// Generic document glyph shown while a PDF/TIFF first page decodes (no text).
const DocFallback = () => (
  <div style={{
    width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#f3f0f8',
  }}>
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke={wipro.indigo} strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.8 }}>
      <path d="M14 3v5h5" />
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    </svg>
  </div>
);

export function MediaRail(props: MediaRailProps) {
  const { items, currentId, onSelect, reducedMotion } = props;

  const thumbRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const scrollElRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const currentItem = items.find((it) => it.id === currentId) || items[0] || null;

  // ─── Carousel scroll indicator ────────────────────────────────────────────
  // A slim vertical bar on the left that reflects how far the filmstrip is
  // scrolled (thumb height = viewport fraction, position = scroll fraction).
  // Written straight to the DOM to avoid re-rendering on every scroll frame.
  const MIN_THUMB = 34;
  const updateScrollbar = useCallback(() => {
    const el = scrollElRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!el || !track || !thumb) return;
    const scrollable = el.scrollHeight - el.clientHeight;
    if (scrollable <= 1) {
      track.style.opacity = '0';
      return;
    }
    track.style.opacity = '1';
    const trackH = track.clientHeight;
    const thumbH = Math.max(MIN_THUMB, trackH * (el.clientHeight / el.scrollHeight));
    const travel = trackH - thumbH;
    const y = (el.scrollTop / scrollable) * travel;
    thumb.style.height = thumbH + 'px';
    thumb.style.transform = 'translateY(' + y + 'px)';
  }, []);

  // Keep the indicator in sync with scrolling, resizes, and item-set changes.
  useEffect(() => {
    const el = scrollElRef.current;
    if (!el) return;
    const on = () => updateScrollbar();
    el.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    const id = requestAnimationFrame(updateScrollbar);
    return () => {
      el.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
      cancelAnimationFrame(id);
    };
  }, [updateScrollbar, items.length]);

  // Drag the indicator track to scroll the filmstrip.
  const railDrag = useRef(false);
  const scrollToPointer = (clientY: number) => {
    const el = scrollElRef.current;
    const track = trackRef.current;
    if (!el || !track) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    el.scrollTop = ratio * (el.scrollHeight - el.clientHeight);
    updateScrollbar();
  };
  const onTrackDown = (e: React.PointerEvent) => {
    railDrag.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    scrollToPointer(e.clientY);
  };
  const onTrackMove = (e: React.PointerEvent) => { if (railDrag.current) scrollToPointer(e.clientY); };
  const onTrackUp = () => { railDrag.current = false; };

  // Auto-centre the active thumbnail when the selection changes.
  useEffect(() => {
    if (!currentItem) return;
    const node = thumbRefs.current.get(currentItem.id);
    if (node && node.scrollIntoView) {
      node.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem ? currentItem.id : null, reducedMotion]);

  const renderThumb = (item: PlaylistItem, i: number) => {
    const mt = getMediaType(item);
    const isActive = currentItem ? item.id === currentItem.id : false;

    const cardStyle: React.CSSProperties = {
      flexShrink: 0, width: THUMB_W, height: THUMB_H, borderRadius: 12, overflow: 'hidden',
      position: 'relative', cursor: 'pointer', backgroundColor: '#fff',
      // Ring + lift via box-shadow so the active state never resizes the box.
      boxShadow: isActive
        ? `0 0 0 3px ${wipro.indigo}, 0 10px 22px rgba(53,26,85,0.24)`
        : '0 1px 5px rgba(0,0,0,0.10)',
      opacity: isActive ? 1 : 0.6,
      transform: isActive ? 'scale(1)' : 'scale(0.95)',
      transition: reducedMotion ? 'none' : 'box-shadow 220ms ease, opacity 220ms ease, transform 220ms ease',
      WebkitTapHighlightColor: 'transparent', transformOrigin: 'center',
    };

    let inner: React.ReactNode;
    if (mt === 'video') {
      inner = (
        <div style={{
          width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'linear-gradient(135deg, #f3f0f8 0%, #e6e0f0 100%)',
        }}>
          <div style={{
            width: 40, height: 40, borderRadius: '50%', backgroundColor: wipro.indigo,
            display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(53,26,85,0.35)',
          }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="#fff" aria-hidden>
              <path d="M8 5v14l11-7z" />
            </svg>
          </div>
        </div>
      );
    } else if (mt === 'pdf' || mt === 'tiff') {
      inner = <DocThumbnail url={item.url} kind={mt} fallback={<DocFallback />} />;
    } else {
      inner = (
        <img src={item.url} loading="lazy" draggable={false} alt=""
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }} />
      );
    }

    return (
      <div
        key={item.id + '-' + i}
        ref={(el) => { if (el) thumbRefs.current.set(item.id, el); else thumbRefs.current.delete(item.id); }}
        role="button"
        aria-label={fileLabel(item.url)}
        aria-pressed={isActive}
        style={cardStyle}
        onPointerDown={() => onSelect(item.id)}
      >
        {inner}
      </div>
    );
  };

  const trackHitStyle: React.CSSProperties = {
    position: 'absolute', left: 5, top: 24, bottom: 24, width: 14,
    display: 'flex', justifyContent: 'center', alignItems: 'stretch',
    cursor: 'pointer', touchAction: 'none', zIndex: 6, opacity: 0,
    transition: reducedMotion ? 'none' : 'opacity 220ms ease',
  };
  // Sharp pointed ends — same finishing as the c-av02 carousel progress bar.
  // The clip is on the track so the moving thumb inherits the pointed silhouette.
  const BAR_CLIP = 'polygon(50% 0%, 84% 10%, 84% 90%, 50% 100%, 16% 90%, 16% 10%)';
  const trackVisualStyle: React.CSSProperties = {
    width: 4, height: '100%', position: 'relative',
    backgroundColor: 'rgba(53,26,85,0.14)', clipPath: BAR_CLIP,
  };
  const thumbStyle: React.CSSProperties = {
    position: 'absolute', top: 0, left: 0, width: 4, height: 34,
    backgroundColor: wipro.indigo, willChange: 'transform',
  };

  return (
    <div style={{
      position: 'relative', width: '100%', height: '100%', backgroundColor: '#fff',
      ['--app-font-family' as any]: FONT_BODY,
    }}>
      <style>{RAIL_CSS}</style>
      <div
        ref={scrollElRef}
        className="lm-rail-scroll"
        style={{
          width: '100%', height: '100%', overflowY: 'auto', overflowX: 'hidden',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'safe center',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <div style={{
          display: 'flex', flexDirection: 'column', gap: THUMB_GAP, alignItems: 'center',
          paddingLeft: RAIL_INSET_X, paddingRight: RAIL_INSET_X, paddingTop: 24, paddingBottom: 24,
        }}>
          {items.map(renderThumb)}
        </div>
      </div>

      <div
        ref={trackRef}
        style={trackHitStyle}
        onPointerDown={onTrackDown}
        onPointerMove={onTrackMove}
        onPointerUp={onTrackUp}
        onPointerCancel={onTrackUp}
      >
        <div style={trackVisualStyle}>
          <div ref={thumbRef} style={thumbStyle} />
        </div>
      </div>
    </div>
  );
}
