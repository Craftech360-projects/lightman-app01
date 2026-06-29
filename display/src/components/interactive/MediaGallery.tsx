import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PlaylistItem } from '@/lib/types';
import { getMediaType } from '@/lib/mediaType';
import { ScrollableDocument } from './ScrollableDocument';
import { DocThumbnail } from './DocThumbnail';

// ==========================================
// Types
// ==========================================

interface MediaGalleryProps {
  items: PlaylistItem[];
  categories?: string[];
  selectedCategory: string | null;
  /** Item currently shown in the large preview (defaults to the first item). */
  previewId: string | null;
  /** Tap a thumbnail -> swap the large preview. */
  onSelectPreview: (itemId: string) => void;
  /** Tap the large preview -> open the fullscreen viewer (images/videos only). */
  onOpenPreview: (itemId: string) => void;
  onCategoryChange: (category: string | null) => void;
  /** Layout background color (default #000). */
  backgroundColor?: string;
  /** Auto-scroll speed (px/sec) for PDF/TIFF previews. */
  documentScrollSpeed?: number;
}

// ==========================================
// Design tokens (clean dark gallery — Inter, no heavy shadows for kiosk GPUs)
// ==========================================

const FONT = "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif";
const ACCENT = '#ffffff';
const TEXT_MUTED = '#a1a1aa';
const SURFACE = 'rgba(255,255,255,0.05)';
const BORDER = 'rgba(255,255,255,0.12)';
const DRAG_THRESHOLD = 8; // px before a mouse press becomes a drag (drag-threshold rule)

const THUMB_W = 208;
const THUMB_H = 117; // 16:9

// One-time CSS for hidden scrollbars (inline styles can't target ::-webkit-scrollbar).
const STRIP_CSS = `
.lm-mb-scroll{ scrollbar-width:none; -ms-overflow-style:none; }
.lm-mb-scroll::-webkit-scrollbar{ display:none; width:0; height:0; }
`;

// ==========================================
// Small hook: respect prefers-reduced-motion
// ==========================================

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

// ==========================================
// Component
//   Layout: [header / category pills] · [hero preview + caption] · [filmstrip]
// ==========================================

export function MediaGallery(props: MediaGalleryProps) {
  const items = props.items;
  const categories = props.categories;
  const selectedCategory = props.selectedCategory;
  const previewId = props.previewId;
  const onSelectPreview = props.onSelectPreview;
  const onOpenPreview = props.onOpenPreview;
  const onCategoryChange = props.onCategoryChange;
  const backgroundColor = props.backgroundColor || '#000';
  const documentScrollSpeed = props.documentScrollSpeed;

  const reducedMotion = usePrefersReducedMotion();

  // Filmstrip scroll plumbing
  const stripRef = useRef<HTMLDivElement | null>(null);
  const thumbRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const drag = useRef({ active: false, startX: 0, startScroll: 0, moved: false });
  const [edges, setEdges] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });

  const previewItem = items.find((it) => it.id === previewId) || items[0] || null;
  const previewIndex = previewItem ? items.findIndex((it) => it.id === previewItem.id) : -1;

  // ─── Labels ───────────────────────────────────────────────────

  function fileLabel(url: string): string {
    try {
      const last = (url.split(/[?#]/)[0].split('/').pop() || '').trim();
      const decoded = decodeURIComponent(last).replace(/\.[^.]+$/, '');
      return decoded || 'Document';
    } catch {
      return 'Document';
    }
  }

  function itemLabel(item: PlaylistItem | null): string {
    if (!item) return '';
    const meta = (item.metadata || {}) as Record<string, unknown>;
    const candidate = meta.title || meta.caption || meta.name;
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    return fileLabel(item.url);
  }

  function typeBadge(item: PlaylistItem | null): string {
    if (!item) return '';
    const t = getMediaType(item);
    return t === 'pdf' ? 'PDF' : t === 'tiff' ? 'TIFF' : t === 'video' ? 'VIDEO' : 'IMAGE';
  }

  // ─── Filmstrip: edges, wheel, drag, auto-center ───────────────

  const updateEdges = useCallback(() => {
    const el = stripRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdges({ left: el.scrollLeft > 2, right: el.scrollLeft < max - 2 });
  }, []);

  // Recompute reachable edges whenever the item set changes.
  useEffect(() => {
    updateEdges();
  }, [items, updateEdges]);

  // Map vertical wheel to horizontal scroll (desktop mouse) + keep edges fresh.
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (delta === 0) return;
      e.preventDefault();
      el.scrollLeft += delta;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', updateEdges, { passive: true });
    const onResize = () => updateEdges();
    window.addEventListener('resize', onResize);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', updateEdges);
      window.removeEventListener('resize', onResize);
    };
  }, [updateEdges]);

  // Keep the active thumbnail centered in the strip when the selection changes
  // (also runs after the kiosk idles back to the first item).
  useEffect(() => {
    if (!previewItem) return;
    const node = thumbRefs.current.get(previewItem.id);
    if (node && node.scrollIntoView) {
      node.scrollIntoView({
        inline: 'center',
        block: 'nearest',
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewItem ? previewItem.id : null, reducedMotion]);

  // Touch uses native momentum scroll (the old code's preventDefault was the bug
  // that blocked it). Mouse gets drag-to-scroll with a movement threshold so a
  // click still selects.
  const onPointerDown = (e: React.PointerEvent) => {
    drag.current.moved = false;
    if (e.pointerType !== 'mouse') {
      drag.current.active = false;
      return;
    }
    const el = stripRef.current;
    if (!el) return;
    drag.current.active = true;
    drag.current.startX = e.clientX;
    drag.current.startScroll = el.scrollLeft;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current.active) return;
    const el = stripRef.current;
    if (!el) return;
    const dx = e.clientX - drag.current.startX;
    if (Math.abs(dx) > DRAG_THRESHOLD) drag.current.moved = true;
    if (drag.current.moved) el.scrollLeft = drag.current.startScroll - dx;
  };

  const endDrag = () => {
    drag.current.active = false;
  };

  const scrollByPage = (dir: 1 | -1) => {
    const el = stripRef.current;
    if (!el) return;
    const amount = Math.max(el.clientWidth * 0.8, THUMB_W + 16) * dir;
    el.scrollBy({ left: amount, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const handleThumbActivate = (id: string) => {
    // Suppress the click that fires at the end of a mouse drag.
    if (drag.current.moved) {
      drag.current.moved = false;
      return;
    }
    onSelectPreview(id);
  };

  // ─── Category filter bar ──────────────────────────────────────

  function getCategoryButtonStyle(isActive: boolean): React.CSSProperties {
    return {
      flexShrink: 0,
      minWidth: '96px',
      minHeight: '48px',
      padding: '0 22px',
      fontSize: '15px',
      fontWeight: isActive ? 600 : 500,
      letterSpacing: '0.2px',
      fontFamily: FONT,
      color: isActive ? '#09090b' : '#e4e4e7',
      backgroundColor: isActive ? ACCENT : SURFACE,
      border: `1px solid ${isActive ? ACCENT : BORDER}`,
      borderRadius: '999px',
      cursor: 'pointer',
      userSelect: 'none',
      WebkitTapHighlightColor: 'transparent',
      transform: 'translateZ(0)',
      transition: 'background-color 200ms ease, color 200ms ease, border-color 200ms ease',
    };
  }

  function renderCategoryFilter(): any {
    if (!categories || categories.length === 0) return null;

    const headerStyle: React.CSSProperties = {
      flexShrink: 0,
      width: '100%',
      backgroundColor,
      borderBottom: `1px solid ${BORDER}`,
      boxSizing: 'border-box',
      padding: '16px 24px',
    };
    const rowStyle: React.CSSProperties = {
      display: 'flex',
      gap: '12px',
      alignItems: 'center',
      justifyContent: 'center',
      overflowX: 'auto',
      overflowY: 'hidden',
      WebkitOverflowScrolling: 'touch',
    };

    const buttons: any[] = [
      React.createElement(
        'button',
        {
          key: 'all',
          'aria-pressed': selectedCategory === null,
          style: getCategoryButtonStyle(selectedCategory === null),
          onClick: () => onCategoryChange(null),
        },
        'All'
      ),
    ];
    categories.forEach((cat) => {
      buttons.push(
        React.createElement(
          'button',
          {
            key: cat,
            'aria-pressed': selectedCategory === cat,
            style: getCategoryButtonStyle(selectedCategory === cat),
            onClick: () => onCategoryChange(cat),
          },
          cat
        )
      );
    });

    return React.createElement(
      'div',
      { style: headerStyle },
      React.createElement('div', { className: 'lm-mb-scroll', style: rowStyle }, buttons)
    );
  }

  // ─── Doc card (PDF/TIFF placeholder) ──────────────────────────

  function renderDocCard(url: string, badge: string, iconSize: 'sm' | 'lg'): any {
    const big = iconSize === 'lg';
    const wrapStyle: React.CSSProperties = {
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: big ? '24px' : '10px',
      padding: '14px',
      boxSizing: 'border-box',
      background: 'linear-gradient(135deg, #27272a 0%, #18181b 100%)',
      textAlign: 'center',
    };
    const badgeStyle: React.CSSProperties = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: big ? '110px' : '52px',
      height: big ? '134px' : '64px',
      borderRadius: '6px',
      backgroundColor: '#e4e4e7',
      color: '#b91c1c',
      fontSize: big ? '28px' : '14px',
      fontWeight: 700,
      letterSpacing: '0.5px',
      fontFamily: FONT,
    };
    const labelStyle: React.CSSProperties = {
      maxWidth: '100%',
      color: '#e8e8e8',
      fontSize: big ? '20px' : '13px',
      fontFamily: FONT,
      lineHeight: 1.3,
      overflow: 'hidden',
      display: '-webkit-box',
      WebkitLineClamp: 2,
      WebkitBoxOrient: 'vertical' as any,
      wordBreak: 'break-word',
    };
    return React.createElement(
      'div',
      { style: wrapStyle },
      React.createElement('div', { style: badgeStyle }, badge),
      React.createElement('div', { style: labelStyle }, fileLabel(url))
    );
  }

  function getThumbnailStyle(url: string): React.CSSProperties {
    return {
      width: '100%',
      height: '100%',
      backgroundImage: 'url(' + url + ')',
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
      backgroundColor: '#18181b',
    };
  }

  function getPlayIconStyle(): React.CSSProperties {
    return {
      position: 'absolute',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      width: '40px',
      height: '40px',
      borderRadius: '999px',
      backgroundColor: 'rgba(0,0,0,0.55)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      pointerEvents: 'none',
    };
  }

  function playTriangle(): any {
    return React.createElement('div', {
      style: {
        width: 0,
        height: 0,
        borderStyle: 'solid',
        borderWidth: '8px 0 8px 13px',
        borderColor: 'transparent transparent transparent #ffffff',
        marginLeft: '3px',
      },
    });
  }

  // ─── Hero preview ─────────────────────────────────────────────

  function renderPreview(item: PlaylistItem | null): any {
    if (!item) {
      const emptyStyle: React.CSSProperties = {
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        alignItems: 'center',
        justifyContent: 'center',
        color: TEXT_MUTED,
        fontSize: '18px',
        fontFamily: FONT,
      };
      return React.createElement('div', { style: emptyStyle }, 'No media available');
    }

    const mediaType = getMediaType(item);
    const openViewer = (e: any) => {
      e.preventDefault();
      onOpenPreview(item.id);
    };

    if (mediaType === 'video') {
      return React.createElement('video', {
        key: item.id,
        ref: (el: HTMLVideoElement | null) => {
          if (el) el.muted = true;
        },
        src: item.url,
        loop: true,
        autoPlay: true,
        playsInline: true,
        onClick: openViewer,
        style: {
          maxWidth: '100%',
          maxHeight: '100%',
          objectFit: 'contain',
          borderRadius: '12px',
          backgroundColor: '#000',
          cursor: 'pointer',
        },
      });
    }

    if (mediaType === 'pdf' || mediaType === 'tiff') {
      return React.createElement(ScrollableDocument, {
        key: item.id,
        url: item.url,
        kind: mediaType,
        backgroundColor,
        scrollSpeed: documentScrollSpeed,
      });
    }

    return React.createElement('img', {
      key: item.id,
      src: item.url,
      alt: itemLabel(item),
      draggable: false,
      onClick: openViewer,
      style: {
        maxWidth: '100%',
        maxHeight: '100%',
        objectFit: 'contain',
        borderRadius: '12px',
        userSelect: 'none',
        cursor: 'pointer',
      },
    });
  }

  function renderCaptionBar(): any {
    if (!previewItem) return null;
    const mediaType = getMediaType(previewItem);
    const expandable = mediaType === 'image' || mediaType === 'video';

    const barStyle: React.CSSProperties = {
      flexShrink: 0,
      display: 'flex',
      alignItems: 'center',
      gap: '14px',
      padding: '14px 28px 0',
      boxSizing: 'border-box',
      fontFamily: FONT,
    };
    const badgeStyle: React.CSSProperties = {
      flexShrink: 0,
      fontSize: '11px',
      fontWeight: 700,
      letterSpacing: '1px',
      color: '#d4d4d8',
      backgroundColor: SURFACE,
      border: `1px solid ${BORDER}`,
      borderRadius: '6px',
      padding: '5px 10px',
    };
    const titleStyle: React.CSSProperties = {
      flex: '1 1 auto',
      minWidth: 0,
      color: '#fafafa',
      fontSize: '18px',
      fontWeight: 600,
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    };
    const metaStyle: React.CSSProperties = {
      flexShrink: 0,
      display: 'flex',
      alignItems: 'center',
      gap: '14px',
      color: TEXT_MUTED,
      fontSize: '14px',
      fontWeight: 500,
      fontVariantNumeric: 'tabular-nums',
    };

    const right: any[] = [];
    if (expandable) {
      right.push(
        React.createElement('span', { key: 'hint', style: { color: TEXT_MUTED } }, 'Tap to enlarge')
      );
    }
    if (previewIndex >= 0 && items.length > 1) {
      right.push(
        React.createElement(
          'span',
          { key: 'count', style: { color: '#e4e4e7' } },
          `${previewIndex + 1} / ${items.length}`
        )
      );
    }

    return React.createElement(
      'div',
      { style: barStyle },
      React.createElement('span', { style: badgeStyle }, typeBadge(previewItem)),
      React.createElement('span', { style: titleStyle }, itemLabel(previewItem)),
      React.createElement('div', { style: metaStyle }, right)
    );
  }

  // ─── Filmstrip ────────────────────────────────────────────────

  function getThumbItemStyle(isActive: boolean): React.CSSProperties {
    return {
      position: 'relative',
      width: `${THUMB_W}px`,
      height: `${THUMB_H}px`,
      flexShrink: 0,
      backgroundColor: '#18181b',
      borderRadius: '10px',
      overflow: 'hidden',
      cursor: 'pointer',
      userSelect: 'none',
      boxSizing: 'border-box',
      border: isActive ? `3px solid ${ACCENT}` : '3px solid transparent',
      opacity: isActive ? 1 : 0.55,
      transform: isActive ? 'translateZ(0) scale(1.0)' : 'translateZ(0) scale(0.96)',
      WebkitTapHighlightColor: 'transparent',
      transition: 'opacity 160ms ease, border-color 160ms ease, transform 160ms ease',
    };
  }

  function renderThumb(item: PlaylistItem): any {
    const mediaType = getMediaType(item);
    const isActive = previewItem ? item.id === previewItem.id : false;

    return React.createElement(
      'div',
      {
        key: item.id,
        ref: (el: HTMLDivElement | null) => {
          if (el) thumbRefs.current.set(item.id, el);
          else thumbRefs.current.delete(item.id);
        },
        role: 'button',
        'aria-label': itemLabel(item),
        'aria-pressed': isActive,
        style: getThumbItemStyle(isActive),
        onClick: () => handleThumbActivate(item.id),
      },
      mediaType === 'pdf'
        ? React.createElement(DocThumbnail, {
            url: item.url,
            kind: 'pdf',
            fallback: renderDocCard(item.url, 'PDF', 'sm'),
          })
        : mediaType === 'tiff'
          ? React.createElement(DocThumbnail, {
              url: item.url,
              kind: 'tiff',
              fallback: renderDocCard(item.url, 'TIFF', 'sm'),
            })
          : React.createElement('div', { style: getThumbnailStyle(item.url) }),
      mediaType === 'video' &&
        React.createElement('div', { style: getPlayIconStyle() }, playTriangle())
    );
  }

  function renderArrow(dir: 1 | -1, visible: boolean): any {
    const isLeft = dir === -1;
    const wrapStyle: React.CSSProperties = {
      position: 'absolute',
      top: 0,
      bottom: 0,
      [isLeft ? 'left' : 'right']: 0,
      width: '88px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: isLeft ? 'flex-start' : 'flex-end',
      padding: isLeft ? '0 0 0 12px' : '0 12px 0 0',
      pointerEvents: visible ? 'auto' : 'none',
      opacity: visible ? 1 : 0,
      background: isLeft
        ? `linear-gradient(90deg, ${backgroundColor} 30%, rgba(0,0,0,0) 100%)`
        : `linear-gradient(270deg, ${backgroundColor} 30%, rgba(0,0,0,0) 100%)`,
      transition: 'opacity 180ms ease',
      zIndex: 2,
    };
    const btnStyle: React.CSSProperties = {
      width: '56px',
      height: '56px',
      minWidth: '56px',
      borderRadius: '999px',
      border: `1px solid ${BORDER}`,
      backgroundColor: 'rgba(24,24,27,0.92)',
      color: '#fff',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      cursor: 'pointer',
      WebkitTapHighlightColor: 'transparent',
    };
    const path = isLeft ? 'M15 18l-6-6 6-6' : 'M9 6l6 6-6 6';
    const icon = React.createElement(
      'svg',
      { width: 26, height: 26, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
      React.createElement('path', {
        d: path,
        stroke: 'currentColor',
        strokeWidth: 2.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      })
    );
    return React.createElement(
      'div',
      { style: wrapStyle },
      React.createElement(
        'button',
        {
          'aria-label': isLeft ? 'Scroll left' : 'Scroll right',
          tabIndex: visible ? 0 : -1,
          style: btnStyle,
          onClick: () => scrollByPage(dir),
        },
        icon
      )
    );
  }

  function renderFilmstrip(): any {
    if (items.length <= 1) return null;

    const sectionStyle: React.CSSProperties = {
      position: 'relative',
      flexShrink: 0,
      width: '100%',
      backgroundColor,
      borderTop: `1px solid ${BORDER}`,
      boxSizing: 'border-box',
    };
    const scrollStyle: React.CSSProperties = {
      display: 'flex',
      gap: '16px',
      alignItems: 'center',
      width: '100%',
      overflowX: 'auto',
      overflowY: 'hidden',
      padding: '22px 28px',
      boxSizing: 'border-box',
      WebkitOverflowScrolling: 'touch',
      overscrollBehaviorX: 'contain',
      cursor: drag.current.active ? 'grabbing' : 'default',
    };

    return React.createElement(
      'div',
      { style: sectionStyle },
      React.createElement(
        'div',
        {
          ref: stripRef,
          className: 'lm-mb-scroll',
          style: scrollStyle,
          onPointerDown,
          onPointerMove,
          onPointerUp: endDrag,
          onPointerLeave: endDrag,
          onPointerCancel: endDrag,
        },
        items.map(renderThumb)
      ),
      renderArrow(-1, edges.left),
      renderArrow(1, edges.right)
    );
  }

  // ─── Main render ──────────────────────────────────────────────

  const containerStyle: React.CSSProperties = {
    position: 'relative',
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor,
    fontFamily: FONT,
  };

  const previewPaneStyle: React.CSSProperties = {
    flex: '1 1 auto',
    minHeight: 0,
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '28px 28px 8px',
    boxSizing: 'border-box',
    overflow: 'hidden',
  };

  return React.createElement(
    'div',
    { style: containerStyle },
    React.createElement('style', null, STRIP_CSS),
    renderCategoryFilter(),
    React.createElement('div', { style: previewPaneStyle }, renderPreview(previewItem)),
    renderCaptionBar(),
    renderFilmstrip()
  );
}
