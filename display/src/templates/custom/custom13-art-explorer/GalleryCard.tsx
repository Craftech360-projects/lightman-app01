import React, { useState } from 'react';
import type { PlaylistItem } from '@/lib/types';
import { getMediaType } from '@/lib/mediaType';
import { TiffImage, isTiffUrl } from '@/components/TiffImage';
import { PdfImage, isPdfUrl } from '@/components/PdfImage';
import { T, RADIUS, SHADOW, EASE, FONT_HEADING, FONT_BODY } from './tokens';

// ==========================================
// GalleryCard — one item in the grid browse home.
//   Thumbnail (per-type decoding, reused from the CarouselStrip patterns) with a
//   type badge, and a title + optional eyebrow below in the editorial style.
// ==========================================

export interface GalleryCardProps {
  item: PlaylistItem;
  /** True when this card represents a multi-page document (opens the reader). */
  isDocument: boolean;
  scale: number;
  onTap: () => void;
}

function titleFromItem(item: PlaylistItem): string {
  const m = (item.metadata || {}) as Record<string, unknown>;
  for (const key of ['caption', 'title', 'name', 'contentName', 'documentCaption']) {
    const v = m[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function eyebrowFromItem(item: PlaylistItem): string {
  const c = ((item.metadata || {}) as Record<string, unknown>).category;
  return typeof c === 'string' && c.trim() ? c.trim() : '';
}

// Neutral placeholder while a PDF/doc cover decodes (mirrors CarouselStrip).
const CoverPlaceholder = () => (
  <div style={{
    width: '100%', height: '100%', backgroundColor: T.frame,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  }}>
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={T.inkMuted}
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 3v5h5" />
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    </svg>
  </div>
);

// Type marker — icon only, no text label. Photos get nothing (a photo card
// showing a photo is self-evident); video and document cards keep a small glyph
// so a still frame still reads as "this plays" / "this opens as pages".
function TypeMarker({ kind, scale }: { kind: 'photo' | 'video' | 'document'; scale: number }) {
  if (kind === 'photo') return null;
  const s = Math.round(34 * scale);
  return (
    <div style={{
      position: 'absolute', top: Math.round(10 * scale), left: Math.round(10 * scale), zIndex: 2,
      width: s, height: s, borderRadius: RADIUS.chip,
      backgroundColor: T.scrim, color: '#fff',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {kind === 'video' ? (
        <svg width={Math.round(15 * scale)} height={Math.round(15 * scale)} viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
      ) : (
        <svg width={Math.round(15 * scale)} height={Math.round(15 * scale)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3v5h5" /><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /></svg>
      )}
    </div>
  );
}

export function GalleryCard({ item, isDocument, scale, onTap }: GalleryCardProps) {
  const [hover, setHover] = useState(false);
  const mediaType = getMediaType(item);
  const markerKind: 'photo' | 'video' | 'document' =
    isDocument || mediaType === 'pdf' || mediaType === 'tiff'
      ? 'document'
      : mediaType === 'video'
        ? 'video'
        : 'photo';

  const title = titleFromItem(item);
  const eyebrow = eyebrowFromItem(item);

  const cardStyle: React.CSSProperties = {
    display: 'flex', flexDirection: 'column',
    backgroundColor: T.surface,
    border: `1px solid ${T.line}`,
    borderRadius: RADIUS.card,
    overflow: 'hidden',
    cursor: 'pointer',
    boxShadow: hover ? SHADOW.cardActive : SHADOW.card,
    transform: hover ? 'translateY(-2px)' : 'translateY(0)',
    transition: `box-shadow ${240}ms ${EASE}, transform ${240}ms ${EASE}`,
  };

  // 4:3 media frame — a calm, catalog-like ratio that suits mixed media.
  const frameStyle: React.CSSProperties = {
    position: 'relative', width: '100%', aspectRatio: '4 / 3',
    backgroundColor: T.frame, overflow: 'hidden',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  };
  const mediaStyle: React.CSSProperties = {
    width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none',
  };

  let media: React.ReactNode;
  if (mediaType === 'video') {
    // First-frame still via a media fragment (muted, never plays) — same cheap
    // preview trick the CarouselStrip uses.
    media = (
      <video src={item.url + '#t=0.1'} muted playsInline preload="metadata" tabIndex={-1} style={mediaStyle} />
    );
  } else if (isPdfUrl(item.url)) {
    media = (
      <PdfImage url={item.url} page={0} targetWidth={480} style={mediaStyle}
        loading={<CoverPlaceholder />} fallback={<CoverPlaceholder />} alt="" />
    );
  } else if (isTiffUrl(item.url)) {
    media = <TiffImage url={item.url} maxSize={480} style={mediaStyle} alt="" />;
  } else {
    media = <img src={item.url} loading="lazy" draggable={false} style={mediaStyle} alt={title} />;
  }

  return (
    <div
      style={cardStyle}
      role="button"
      tabIndex={0}
      aria-label={title ? `${title} — ${markerKind}` : markerKind}
      onPointerDown={onTap}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTap(); } }}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <div style={frameStyle}>
        <TypeMarker kind={markerKind} scale={scale} />
        {media}
      </div>
      {(eyebrow || title) && (
        <div style={{
          display: 'flex', flexDirection: 'column', gap: 4 * scale,
          padding: `${12 * scale}px ${14 * scale}px ${14 * scale}px`,
        }}>
          {eyebrow && (
            <div style={{
              ['--app-font-family' as string]: FONT_BODY,
              color: T.inkMuted, fontSize: 11 * scale, fontWeight: 600,
              letterSpacing: '0.16em', textTransform: 'uppercase',
            }}>{eyebrow}</div>
          )}
          {title && (
            <div style={{
              ['--app-font-family' as string]: FONT_HEADING,
              color: T.ink, fontSize: 18 * scale, fontWeight: 600, lineHeight: 1.2,
              letterSpacing: '-0.01em',
              overflow: 'hidden', display: '-webkit-box',
              WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as React.CSSProperties['WebkitBoxOrient'],
            }}>{title}</div>
          )}
        </div>
      )}
    </div>
  );
}
