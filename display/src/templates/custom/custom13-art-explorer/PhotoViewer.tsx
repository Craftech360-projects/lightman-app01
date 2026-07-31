import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PlaylistItem } from '@/lib/types';
import { T, EASE, FONT_HEADING, FONT_BODY } from './tokens';
import { BackButton, NavArrow } from './ViewerChrome';

// ==========================================
// PhotoViewer — immersive zoomable photo.
//   • Pinch + double-tap to zoom (1×–4×) and pan while zoomed.
//   • Swipe left/right (when NOT zoomed) to move to the prev/next photo.
//   • Caption + eyebrow overlay along the bottom; Back + arrows from ViewerChrome.
//   The parent supplies the photo list and current index so navigation stays in
//   the grid's filtered set.
// ==========================================

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const SWIPE_THRESHOLD = 60; // px horizontal to trigger prev/next when not zoomed

export interface PhotoViewerProps {
  items: PlaylistItem[];
  index: number;
  scale: number;
  onIndex: (i: number) => void;
  onBack: () => void;
  onActivity: () => void;
}

function captionFromItem(item: PlaylistItem): string {
  const m = (item.metadata || {}) as Record<string, unknown>;
  for (const key of ['caption', 'title', 'name', 'contentName']) {
    const v = m[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}
function eyebrowFromItem(item: PlaylistItem): string {
  const c = ((item.metadata || {}) as Record<string, unknown>).category;
  return typeof c === 'string' && c.trim() ? c.trim() : '';
}

function dist(a: { clientX: number; clientY: number }, b: { clientX: number; clientY: number }) {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

export function PhotoViewer(props: PhotoViewerProps) {
  const { items, index, scale, onIndex, onBack, onActivity } = props;
  const item = items[index];

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // Gesture bookkeeping.
  const pointers = useRef<Map<number, { clientX: number; clientY: number }>>(new Map());
  const pinchStart = useRef<{ dist: number; zoom: number } | null>(null);
  const panStart = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const lastTap = useRef(0);

  // Reset zoom/pan whenever the photo changes.
  useEffect(() => { setZoom(1); setPan({ x: 0, y: 0 }); }, [item?.id]);

  const canPrev = index > 0;
  const canNext = index < items.length - 1;
  const goPrev = useCallback(() => { if (canPrev) onIndex(index - 1); }, [canPrev, index, onIndex]);
  const goNext = useCallback(() => { if (canNext) onIndex(index + 1); }, [canNext, index, onIndex]);

  const resetZoom = () => { setZoom(1); setPan({ x: 0, y: 0 }); };

  const onPointerDown = (e: React.PointerEvent) => {
    onActivity();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

    if (pointers.current.size === 2) {
      const [a, b] = Array.from(pointers.current.values());
      pinchStart.current = { dist: dist(a, b), zoom };
      swipeStart.current = null;
    } else if (pointers.current.size === 1) {
      if (zoom > 1) {
        panStart.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      } else {
        swipeStart.current = { x: e.clientX, y: e.clientY };
      }
      // Double-tap to toggle zoom.
      const now = Date.now();
      if (now - lastTap.current < 300) {
        if (zoom > 1) resetZoom(); else setZoom(2.4);
        lastTap.current = 0;
      } else {
        lastTap.current = now;
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

    if (pointers.current.size === 2 && pinchStart.current) {
      const [a, b] = Array.from(pointers.current.values());
      const ratio = dist(a, b) / (pinchStart.current.dist || 1);
      const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinchStart.current.zoom * ratio));
      setZoom(next);
      if (next <= 1) setPan({ x: 0, y: 0 });
      return;
    }

    if (zoom > 1 && panStart.current) {
      setPan({
        x: panStart.current.panX + (e.clientX - panStart.current.x),
        y: panStart.current.panY + (e.clientY - panStart.current.y),
      });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    // Horizontal swipe → prev/next, only when not zoomed.
    if (zoom <= 1 && swipeStart.current && pointers.current.size === 1) {
      const dx = e.clientX - swipeStart.current.x;
      const dy = e.clientY - swipeStart.current.y;
      if (Math.abs(dx) > SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy)) {
        if (dx > 0) goPrev(); else goNext();
      }
    }
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchStart.current = null;
    if (pointers.current.size === 0) { panStart.current = null; swipeStart.current = null; }
  };

  const caption = item ? captionFromItem(item) : '';
  const eyebrow = item ? eyebrowFromItem(item) : '';

  return (
    <div style={{
      position: 'absolute', inset: 0, backgroundColor: T.paper, overflow: 'hidden',
      ...(T.gradient ? { backgroundImage: T.gradient } : null),
    }}>
      <div
        style={{
          position: 'absolute', inset: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          touchAction: 'none', cursor: zoom > 1 ? 'grab' : 'default',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {item && (
          <img
            src={item.url}
            alt={caption}
            draggable={false}
            style={{
              maxWidth: '100%', maxHeight: '100%', objectFit: 'contain',
              userSelect: 'none', pointerEvents: 'none',
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transition: pinchStart.current || panStart.current ? 'none' : `transform 200ms ${EASE}`,
            }}
          />
        )}
      </div>

      <BackButton scale={scale} onBack={onBack} />
      {zoom <= 1 && canPrev && <NavArrow scale={scale} dir="prev" onTap={goPrev} />}
      {zoom <= 1 && canNext && <NavArrow scale={scale} dir="next" onTap={goNext} />}

      {(eyebrow || caption) && (
        <div style={{
          position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 4,
          // Left padding clears the bottom-left Back arrow.
          padding: `${Math.round(56 * scale)}px ${Math.round(40 * scale)}px ${Math.round(34 * scale)}px ${Math.round(108 * scale)}px`,
          background: T.captionScrim,
          display: 'flex', flexDirection: 'column', gap: Math.round(6 * scale),
          pointerEvents: 'none',
        }}>
          {eyebrow && (
            <div style={{
              ['--app-font-family' as string]: FONT_BODY,
              color: 'rgba(255,255,255,0.82)', fontSize: Math.round(12 * scale), fontWeight: 600,
              letterSpacing: '0.16em', textTransform: 'uppercase',
            }}>{eyebrow}</div>
          )}
          {caption && (
            <div style={{
              ['--app-font-family' as string]: FONT_HEADING,
              color: '#fff', fontSize: Math.round(30 * scale), fontWeight: 600,
              letterSpacing: '-0.01em', lineHeight: 1.15,
            }}>{caption}</div>
          )}
        </div>
      )}
    </div>
  );
}
