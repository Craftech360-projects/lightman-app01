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

// Neutral placeholder while a PDF/doc cover decodes (mirrors CarouselStrip), and
// the permanent frame for media that has no visual cover at all (audio).
const CoverPlaceholder = ({ glyph }: { glyph?: React.ReactNode }) => (
  <div style={{
    width: '100%', height: '100%', backgroundColor: T.frame,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  }}>
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={T.inkMuted}
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {glyph || (
        <>
          <path d="M14 3v5h5" />
          <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        </>
      )}
    </svg>
  </div>
);

type MarkerKind = 'photo' | 'video' | 'audio' | 'pdf' | 'tiff' | 'document';

// What each marker means to a visitor, and to a screen reader.
const MARKER_LABEL: Record<MarkerKind, string> = {
  photo: 'image',
  video: 'video',
  audio: 'audio',
  pdf: 'PDF',
  tiff: 'scan',
  document: 'document',
};

// getMediaType has no 'audio' kind — an audio file falls through to 'image' and
// would render as a broken <img>. Detected here so the card can show the right
// badge and a placeholder instead.
function isAudioItem(item: PlaylistItem): boolean {
  const meta = (item.metadata || {}) as Record<string, unknown>;
  const mime = String(meta.mimeType || '').toLowerCase();
  const url = (item.url || '').toLowerCase().split(/[?#]/)[0];
  return String(item.type) === 'audio'
    || String(meta.type) === 'audio'
    || mime.startsWith('audio/')
    || /\.(mp3|wav|ogg|oga|m4a|aac|flac|wma|opus)$/.test(url);
}

// Icon-only glyphs at ~15px, so each one has to survive at thumbnail size: the
// photo frame, the play triangle and the paper sheet are distinguishable by
// silhouette alone, not by internal detail.
const MARKER_GLYPH: Record<MarkerKind, React.ReactNode> = {
  photo: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <path d="M21 15l-4.5-4.5L5 21" />
    </>
  ),
  // Filled: a stroked triangle reads as an outline arrow at this size.
  video: <path d="M8 5v14l11-7z" fill="currentColor" stroke="none" />,
  // Level bars — a waveform silhouette nothing else here shares.
  audio: <path d="M4 11v2M8 7.5v9M12 4.5v15M16 8.5v7M20 10.5v3" />,
  // Sheet with a turned corner plus body lines — "a page of text", i.e. a PDF.
  pdf: (
    <>
      <path d="M14 3v5h5" />
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M8.5 13h7M8.5 17h4.5" />
    </>
  ),
  // Same sheet, but holding a picture — a scanned page rather than a text one.
  tiff: (
    <>
      <path d="M14 3v5h5" />
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <circle cx="9.2" cy="12.6" r="1.1" />
      <path d="M7.5 18l3-3 2 2 2-2 2.5 3" />
    </>
  ),
  // Two stacked sheets — a multi-page document, distinct from any single file.
  document: (
    <>
      <path d="M15 2H9a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V6z" />
      <path d="M15 2v4h4" />
      <path d="M4 8v11a2 2 0 0 0 2 2h9" />
    </>
  ),
};

// Type marker — every card carries one, so a visitor can tell at a glance what a
// tap will open (a photo, a clip, a PDF, a multi-page document) without waiting
// for a thumbnail to decode or reading the title.
function TypeMarker({ kind, scale }: { kind: MarkerKind; scale: number }) {
  const s = Math.round(34 * scale);
  const g = Math.round(15 * scale);
  return (
    <div
      title={MARKER_LABEL[kind]}
      style={{
        position: 'absolute', top: Math.round(10 * scale), left: Math.round(10 * scale), zIndex: 2,
        width: s, height: s, borderRadius: RADIUS.chip,
        backgroundColor: T.scrim, color: '#fff',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <svg width={g} height={g} viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {MARKER_GLYPH[kind]}
      </svg>
    </div>
  );
}

export function GalleryCard({ item, isDocument, scale, onTap }: GalleryCardProps) {
  const [hover, setHover] = useState(false);
  const mediaType = getMediaType(item);
  const isAudio = isAudioItem(item);
  // One badge per media type. A grouped multi-page document wins over its pages'
  // own type — that card opens a set of pages, not the single file behind it.
  const markerKind: MarkerKind =
    isDocument
      ? 'document'
      : isAudio
        ? 'audio'
        : mediaType === 'pdf'
          ? 'pdf'
          : mediaType === 'tiff'
            ? 'tiff'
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
  if (isAudio) {
    // No frame to show — an <img> pointed at an MP3 just renders broken.
    media = <CoverPlaceholder glyph={MARKER_GLYPH.audio} />;
  } else if (mediaType === 'video') {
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
      aria-label={title ? `${title} — ${MARKER_LABEL[markerKind]}` : MARKER_LABEL[markerKind]}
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
