import { useMemo } from 'react';
import type { PlaylistItem } from '@/lib/types';
import { TiffImage, isTiffUrl } from '@/components/TiffImage';
import { PdfImage, isPdfUrl } from '@/components/PdfImage';

interface CarouselStripProps {
  items: PlaylistItem[];
  currentIndex: number;
  isVisible: boolean;
  thumbSize?: number; // px, default 80
  onThumbnailTap: (index: number) => void;
  onInteraction: () => void;
  onTouchActiveChange?: (active: boolean) => void;
  // ── app06 combined mode ──
  /** Fit ALL thumbnails into the rail height at once — no scrolling. Each thumb
   *  shrinks to share the height and is shown complete ('contain') with white
   *  padding. (app03 keeps its centered, cropped layout by default.) */
  fitAll?: boolean;
  /** Parallel to `items`: mark which entries are multi-page documents so they get a
   *  small "document" badge (they open the splitscreen reader instead of a still). */
  documentFlags?: boolean[];
  /** Thumbnail corner radius in px. Default 6 (app03's original look). */
  cornerRadius?: number;
}

const BAR_CLIP = 'polygon(50% 0%, 84% 10%, 84% 90%, 50% 100%, 16% 90%, 16% 10%)';

// Neutral placeholder shown while a PDF cover's first page decodes (or if it fails).
const PdfCoverPlaceholder = () => (
  <div style={{
    width: '100%', height: '100%', backgroundColor: '#f2f2f2',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  }}>
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#b0b0b0"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 3v5h5" />
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    </svg>
  </div>
);

// Small play glyph so a first-frame still is still recognisable as a video.
const VideoBadge = () => (
  <div style={{
    position: 'absolute', top: 4, left: 4, zIndex: 2,
    width: 20, height: 20, borderRadius: 5,
    backgroundColor: 'rgba(0,0,0,0.62)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  }}>
    <svg width="11" height="11" viewBox="0 0 24 24" fill="#fff">
      <path d="M8 5v14l11-7z" />
    </svg>
  </div>
);

// Small stacked-pages glyph shown on document covers.
const DocBadge = () => (
  <div style={{
    position: 'absolute', top: 4, right: 4, zIndex: 2,
    width: 20, height: 20, borderRadius: 5,
    backgroundColor: 'rgba(0,0,0,0.62)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  }}>
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 3v5h5" />
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    </svg>
  </div>
);

function CarouselStrip(props: CarouselStripProps) {
  const items = props.items;
  const currentIndex = props.currentIndex;
  const isVisible = props.isVisible;
  const thumbSize = props.thumbSize || 80;
  const onThumbnailTap = props.onThumbnailTap;
  const onInteraction = props.onInteraction;
  const fitAll = props.fitAll || false;
  const documentFlags = props.documentFlags;
  const cornerRadius = props.cornerRadius ?? 6;
  void props.onTouchActiveChange;

  const railInsetX = 18;
  const thumbGap = 2;
  const thumbOuterWidth = thumbSize + 44;
  const thumbOuterHeight = Math.max(40, thumbSize - 12);
  const visibleThumbWidth = Math.max(24, thumbOuterWidth - 6);
  const visibleThumbHeight = Math.max(22, thumbOuterHeight - 4);
  const listHeight = useMemo(() => {
    if (items.length === 0) return 0;
    return items.length * thumbOuterHeight + (items.length - 1) * thumbGap;
  }, [items.length, thumbOuterHeight]);

  const railWidth = thumbOuterWidth + railInsetX * 2 + 30;
  const containerStyle: React.CSSProperties = {
    position: 'fixed',
    top: 0,
    right: 0,
    bottom: 0,
    width: railWidth,
    zIndex: 100,
    transform: isVisible ? 'translateX(0)' : 'translateX(100%)',
    transition: 'transform 300ms ease-in-out',
    willChange: 'transform',
    backgroundColor: '#fff',
    touchAction: 'none',
  };

  const contentWrapStyle: React.CSSProperties = {
    position: 'absolute',
    top: '50%',
    left: 0,
    right: 0,
    transform: 'translateY(-50%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: railInsetX,
    paddingRight: railInsetX,
    gap: 18,
  };

  const progressBarContainerStyle: React.CSSProperties = {
    width: 4,
    backgroundColor: '#000',
    height: listHeight,
    clipPath: BAR_CLIP,
  };

  const scrollContainerStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: thumbGap,
    alignItems: 'center',
    justifyContent: 'center',
  };

  const renderThumb = (item: PlaylistItem, i: number) => {
    const isActive = i === currentIndex;
    const isDocument = documentFlags ? documentFlags[i] : false;
    // Fit mode: shrink to complete ('contain') with white padding. Default: cropped.
    const objectFit: React.CSSProperties['objectFit'] = fitAll ? 'contain' : 'cover';

    // Where the rounded corners actually come from. In the default (app03) layout
    // the thumbnail is cropped 'cover' and fills its frame, so the frame's radius
    // rounds the picture itself. Fit mode letterboxes instead — rounding the frame
    // there would only clip white padding against the white rail, i.e. nothing you
    // can see. So in fit mode the media element hugs the picture at its own aspect
    // ratio and carries the radius, and the corners you see are the image's.
    const mediaElStyle: React.CSSProperties = fitAll
      ? {
          maxWidth: '100%', maxHeight: '100%', width: 'auto', height: 'auto',
          objectFit,
          borderRadius: cornerRadius,
          display: 'block',
          pointerEvents: 'none',
        }
      : {
          width: '100%', height: '100%',
          objectFit,
          display: 'block',
          pointerEvents: 'none',
        };

    const thumbStyle: React.CSSProperties = {
      // Fit mode: each thumb is a flex item that shares the rail height (capped so a
      // short list isn't blown up), so ALL items fit without scrolling.
      flexShrink: 1,
      flexGrow: fitAll ? 1 : 0,
      flexBasis: fitAll ? 0 : 'auto',
      width: thumbOuterWidth,
      height: fitAll ? undefined : thumbOuterHeight,
      minHeight: fitAll ? 0 : undefined,
      maxHeight: fitAll ? thumbOuterHeight : undefined,
      borderRadius: cornerRadius,
      overflow: 'hidden',
      border: isActive ? '2px solid #000' : '2px solid transparent',
      cursor: 'pointer',
      opacity: isActive ? 1 : 0.92,
      transition: 'border-color 200ms, opacity 200ms',
      position: 'relative',
      transform: 'translateZ(0)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    };

    const mediaFrameStyle: React.CSSProperties = {
      width: fitAll ? '100%' : visibleThumbWidth,
      height: fitAll ? '100%' : visibleThumbHeight,
      borderRadius: cornerRadius,
      overflow: 'hidden',
      backgroundColor: '#fff',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    };

    return (
      <div
        key={item.id + '-' + i}
        style={thumbStyle}
        onPointerDown={() => {
          onThumbnailTap(i);
          onInteraction();
        }}
      >
        {isDocument && <DocBadge />}
        {item.type === 'video' && <VideoBadge />}
        <div style={mediaFrameStyle}>
          {item.type === 'video' ? (
            // First-frame preview: seek to 0.1s via the media fragment and let the
            // browser paint that frame (muted, never plays). Cheaper than autoplay.
            <video
              src={item.url + '#t=0.1'}
              muted
              playsInline
              preload="metadata"
              tabIndex={-1}
              style={{ ...mediaElStyle, backgroundColor: '#fff' }}
            />
          ) : isPdfUrl(item.url) ? (
            <PdfImage
              url={item.url}
              page={0}
              targetWidth={240}
              style={mediaElStyle}
              loading={<PdfCoverPlaceholder />}
              fallback={<PdfCoverPlaceholder />}
              alt=""
            />
          ) : isTiffUrl(item.url) ? (
            <TiffImage
              url={item.url}
              maxSize={240}
              style={mediaElStyle}
              alt=""
            />
          ) : (
            <img
              src={item.url}
              loading="lazy"
              draggable={false}
              style={mediaElStyle}
              alt=""
            />
          )}
        </div>
      </div>
    );
  };

  // ── Fit-all layout (app06): full-height spine + every thumbnail fit into the
  //    rail height at once. No scrolling — thumbnails shrink to share the space
  //    and are shown complete ('contain') with white padding. ──
  if (fitAll) {
    return (
      <div style={containerStyle}>
        <div style={{
          display: 'flex',
          height: '100%',
          alignItems: 'stretch',
          paddingLeft: railInsetX,
          paddingRight: railInsetX,
          gap: 18,
        }}>
          <div style={{
            width: 4,
            backgroundColor: '#000',
            height: '100%',
            clipPath: BAR_CLIP,
            flexShrink: 0,
          }} />
          <div
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 0,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              gap: thumbGap,
              alignItems: 'center',
              justifyContent: 'center',
              paddingTop: 16,
              paddingBottom: 16,
            }}
          >
            {items.map(renderThumb)}
          </div>
        </div>
      </div>
    );
  }

  // ── Default layout (app03): centered, non-scrolling column ──
  return (
    <div style={containerStyle}>
      <div style={contentWrapStyle}>
        <div style={progressBarContainerStyle} />
        <div style={scrollContainerStyle}>
          {items.map(renderThumb)}
        </div>
      </div>
    </div>
  );
}

export { CarouselStrip };
export type { CarouselStripProps };
