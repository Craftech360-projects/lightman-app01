import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import type { WheelEvent as ReactWheelEvent, TouchEvent as ReactTouchEvent } from 'react';
import type { PlaylistItem } from '@/lib/types';

/**
 * DocumentViewer — Splitscreen document reader for C-AV03 and similar installations.
 *
 * Design flow (based on C-AV03 design reference):
 *
 * 1. HOMEPAGE: Two document cards side by side on 1920×1080 screen.
 *    Each shows the first page as a thumbnail with a caption below.
 *
 * 2. SELECTION: Tapped document gets a blue background highlight for ~1.2s,
 *    then transitions to the reading view.
 *
 * 3. READING (Splitscreen):
 *    - Left (~58%): Scrollable zoomed-in page content (all pages stacked vertically).
 *    - Right (~42%): Full-page overview thumbnail with a red dashed viewport indicator,
 *      source label, document caption, and page counter.
 *    - Home button (top-left) returns to the homepage.
 *
 * Metadata per playlist item:
 *   - documentIndex (number): groups items into documents
 *   - documentCaption (string): caption shown below thumbnails
 *   - documentSourceLabel (string): source attribution shown above the overview thumbnail
 */

interface DocumentViewerProps {
  items: PlaylistItem[];
  backgroundColor: string;
  fit: 'cover' | 'contain';
  onActivity: () => void;
}

interface DocumentGroup {
  documentIndex: number;
  pages: PlaylistItem[];
  caption: string;
  sourceLabel: string;
}

type ViewState = 'homepage' | 'selecting' | 'reading';

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

function clampZoom(value: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
}

function getTouchDistance(
  a: { clientX: number; clientY: number },
  b: { clientX: number; clientY: number }
): number {
  const dx = a.clientX - b.clientX;
  const dy = a.clientY - b.clientY;
  return Math.hypot(dx, dy);
}

// ── Grouping logic ──

function groupIntoDocuments(items: PlaylistItem[]): DocumentGroup[] {
  const groups: Record<number, PlaylistItem[]> = {};
  const ungrouped: PlaylistItem[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const docIdx = item.metadata?.documentIndex as number | undefined;
    if (docIdx !== undefined && docIdx !== null) {
      if (!groups[docIdx]) groups[docIdx] = [];
      groups[docIdx].push(item);
    } else {
      ungrouped.push(item);
    }
  }

  const result: DocumentGroup[] = [];
  const keys = Object.keys(groups).map(Number).sort((a, b) => { return a - b; });

  for (let k = 0; k < keys.length; k++) {
    const pages = groups[keys[k]];
    const first = pages[0];
    result.push({
      documentIndex: keys[k],
      pages: pages,
      caption:
        (first.metadata?.documentCaption as string)
        || (first.metadata?.caption as string)
        || '',
      sourceLabel:
        (first.metadata?.documentSourceLabel as string)
        || (first.metadata?.sourceLabel as string)
        || '',
    });
  }

  for (let u = 0; u < ungrouped.length; u++) {
    const ug = ungrouped[u];
    result.push({
      documentIndex: result.length,
      pages: [ug],
      caption:
        (ug.metadata?.documentCaption as string)
        || (ug.metadata?.caption as string)
        || '',
      sourceLabel:
        (ug.metadata?.documentSourceLabel as string)
        || (ug.metadata?.sourceLabel as string)
        || '',
    });
  }

  return result;
}

function splitCaption(caption: string): { firstLine: string; remaining: string } {
  const normalized = (caption || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { firstLine: '', remaining: '' };
  }

  const lines = normalized
    .split('\n')
    .map((line) => { return line.trim(); })
    .filter((line) => { return line.length > 0; });

  if (lines.length === 0) {
    return { firstLine: '', remaining: '' };
  }

  return {
    firstLine: lines[0],
    remaining: lines.slice(1).join('\n'),
  };
}

// ── Component ──

function DocumentViewer(props: DocumentViewerProps) {
  const items = props.items;
  const backgroundColor = props.backgroundColor;
  const onActivity = props.onActivity;

  const documents = useMemo(() => { return groupIntoDocuments(items); }, [items]);

  const [viewState, setViewState] = useState<ViewState>('homepage');
  const [selectedDocIndex, setSelectedDocIndex] = useState(-1);
  const [activeDocIndex, setActiveDocIndex] = useState(0);
  const [pageIndex, setPageIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [viewportRect, setViewportRect] = useState({ left: 0, top: 0, width: 100, height: 100 });
  const [overlayBox, setOverlayBox] = useState({ left: 0, top: 0, width: 0, height: 0, visible: false });

  const scrollRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const selectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overviewWrapRef = useRef<HTMLDivElement>(null);
  const overviewImgRef = useRef<HTMLImageElement>(null);
  const pinchStartDistanceRef = useRef(0);
  const pinchStartZoomRef = useRef(1);
  const pinchStartScrollRef = useRef({ left: 0, top: 0 });
  const pinchAnchorRef = useRef({ x: 0, y: 0 });
  const isPinchingRef = useRef(false);

  const currentDoc = documents[activeDocIndex] || documents[0];
  const totalPages = currentDoc ? currentDoc.pages.length : 0;

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  // Cleanup selection timer
  useEffect(() => {
    return () => {
      if (selectTimerRef.current) clearTimeout(selectTimerRef.current);
    };
  }, []);

  // ── Homepage → Selection → Reading ──

  const handleSelectDoc = useCallback((index: number) => {
    setSelectedDocIndex(index);
    setViewState('selecting');
    onActivity();

    selectTimerRef.current = setTimeout(() => {
      setActiveDocIndex(index);
      setPageIndex(0);
      setZoom(1);
      setViewportRect({ left: 0, top: 0, width: 100, height: 100 });
      setOverlayBox({ left: 0, top: 0, width: 0, height: 0, visible: false });
      setViewState('reading');
    }, 1200);
  }, [onActivity]);

  const handleGoHome = useCallback(() => {
    setViewState('homepage');
    setSelectedDocIndex(-1);
    setPageIndex(0);
    setZoom(1);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      scrollRef.current.scrollLeft = 0;
    }
    onActivity();
  }, [onActivity]);

  // ── Overlay box calculation (red dashed rect on the right-side thumbnail) ──

  const recalcOverlay = useCallback(() => {
    const img = overviewImgRef.current;
    const wrap = overviewWrapRef.current;
    if (!img || !wrap) {
      setOverlayBox((prev) => { return prev.visible ? { left: 0, top: 0, width: 0, height: 0, visible: false } : prev; });
      return;
    }

    const wrapRect = wrap.getBoundingClientRect();
    const imgRect = img.getBoundingClientRect();

    // If the image hasn't rendered yet
    if (imgRect.width === 0 || imgRect.height === 0) return;

    const relLeft = imgRect.left - wrapRect.left;
    const relTop = imgRect.top - wrapRect.top;

    const boxLeft = relLeft + (viewportRect.left / 100) * imgRect.width;
    const boxTop = relTop + (viewportRect.top / 100) * imgRect.height;
    const boxWidth = Math.max((viewportRect.width / 100) * imgRect.width, 4);
    const boxHeight = Math.max((viewportRect.height / 100) * imgRect.height, 4);

    setOverlayBox({
      left: boxLeft,
      top: boxTop,
      width: boxWidth,
      height: boxHeight,
      visible: true,
    });
  }, [viewportRect]);

  // Recalculate overlay when viewportRect or pageIndex changes
  useEffect(() => {
    if (viewState === 'reading') {
      recalcOverlay();
    }
  }, [viewState, viewportRect, pageIndex, recalcOverlay]);

  // ── Scroll tracking (left panel) ──

  const updateViewport = useCallback(() => {
    if (!scrollRef.current) return;
    const container = scrollRef.current;
    const containerRect = container.getBoundingClientRect();
    const containerMidY = containerRect.top + containerRect.height / 2;

    // Find which page is most visible
    let bestPage = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pageRefs.current.length; i++) {
      const el = pageRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const dist = Math.abs(rect.top + rect.height / 2 - containerMidY);
      if (dist < bestDist) {
        bestDist = dist;
        bestPage = i;
      }
    }

    setPageIndex(bestPage);

    // Calculate viewport rect relative to the current page
    const pageEl = pageRefs.current[bestPage];
    if (pageEl) {
      const pageRect = pageEl.getBoundingClientRect();
      if (pageRect.height > 0 && pageRect.width > 0) {
        const visTop = Math.max(0, containerRect.top - pageRect.top);
        const visBot = Math.min(pageRect.height, containerRect.bottom - pageRect.top);
        const visLeft = Math.max(0, containerRect.left - pageRect.left);
        const visRight = Math.min(pageRect.width, containerRect.right - pageRect.left);
        const visibleWidth = Math.max(0, visRight - visLeft);
        const visibleHeight = Math.max(0, visBot - visTop);
        setViewportRect({
          left: (visLeft / pageRect.width) * 100,
          top: (visTop / pageRect.height) * 100,
          width: (visibleWidth / pageRect.width) * 100,
          height: (visibleHeight / pageRect.height) * 100,
        });
      }
    }

    onActivity();
  }, [onActivity]);

  const applyZoomAtAnchor = useCallback(
    (
      nextZoomInput: number,
      anchor: { x: number; y: number },
      baseline?: { zoom: number; scrollLeft: number; scrollTop: number }
    ) => {
      const container = scrollRef.current;
      if (!container) return;

      const prevZoom = baseline?.zoom ?? zoomRef.current;
      const prevScrollLeft = baseline?.scrollLeft ?? container.scrollLeft;
      const prevScrollTop = baseline?.scrollTop ?? container.scrollTop;
      const nextZoom = clampZoom(nextZoomInput);

      if (Math.abs(nextZoom - prevZoom) < 0.001) return;

      const contentX = (prevScrollLeft + anchor.x) / prevZoom;
      const contentY = (prevScrollTop + anchor.y) / prevZoom;

      setZoom(nextZoom);

      requestAnimationFrame(() => {
        const current = scrollRef.current;
        if (!current) return;
        current.scrollLeft = contentX * nextZoom - anchor.x;
        current.scrollTop = contentY * nextZoom - anchor.y;
        updateViewport();
      });
    },
    [updateViewport]
  );

  const handleWheel = useCallback(
    (e: ReactWheelEvent<HTMLDivElement>) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const container = scrollRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      applyZoomAtAnchor(zoomRef.current * factor, {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });
      onActivity();
    },
    [applyZoomAtAnchor, onActivity]
  );

  const handleTouchStart = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>) => {
      if (e.touches.length !== 2) return;
      const container = scrollRef.current;
      if (!container) return;

      const t1 = e.touches[0];
      const t2 = e.touches[1];
      pinchStartDistanceRef.current = getTouchDistance(t1, t2);
      pinchStartZoomRef.current = zoomRef.current;
      pinchStartScrollRef.current = {
        left: container.scrollLeft,
        top: container.scrollTop,
      };

      const rect = container.getBoundingClientRect();
      pinchAnchorRef.current = {
        x: (t1.clientX + t2.clientX) / 2 - rect.left,
        y: (t1.clientY + t2.clientY) / 2 - rect.top,
      };

      isPinchingRef.current = true;
      onActivity();
    },
    [onActivity]
  );

  const handleTouchMove = useCallback(
    (e: ReactTouchEvent<HTMLDivElement>) => {
      if (e.touches.length !== 2 || !isPinchingRef.current) return;
      e.preventDefault();

      const distance = getTouchDistance(e.touches[0], e.touches[1]);
      if (pinchStartDistanceRef.current <= 0) return;

      const ratio = distance / pinchStartDistanceRef.current;
      applyZoomAtAnchor(
        pinchStartZoomRef.current * ratio,
        pinchAnchorRef.current,
        {
          zoom: pinchStartZoomRef.current,
          scrollLeft: pinchStartScrollRef.current.left,
          scrollTop: pinchStartScrollRef.current.top,
        }
      );
      onActivity();
    },
    [applyZoomAtAnchor, onActivity]
  );

  const handleTouchEnd = useCallback(() => {
    if (!isPinchingRef.current) return;
    isPinchingRef.current = false;
    pinchStartDistanceRef.current = 0;
  }, []);

  // Initialize viewport when entering reading mode
  useEffect(() => {
    if (viewState === 'reading') {
      pageRefs.current = [];
      setZoom(1);
      if (scrollRef.current) {
        scrollRef.current.scrollTop = 0;
        scrollRef.current.scrollLeft = 0;
      }
      const timer = setTimeout(updateViewport, 250);
      return () => { clearTimeout(timer); };
    }
  }, [viewState, activeDocIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (viewState !== 'reading') return;
    const id = requestAnimationFrame(updateViewport);
    return () => { cancelAnimationFrame(id); };
  }, [viewState, zoom, updateViewport]);

  useEffect(() => {
    if (viewState !== 'reading') return;
    const onResize = () => { updateViewport(); };
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('resize', onResize); };
  }, [viewState, updateViewport]);

  // ── Empty state ──

  if (!documents || documents.length === 0) {
    return (
      <div style={{
        width: '100%', height: '100%', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: backgroundColor, color: '#fff', opacity: 0.4,
      }}>
        No documents
      </div>
    );
  }

  // ════════════════════════════════════════════
  // HOMEPAGE / SELECTING
  // ════════════════════════════════════════════

  if (viewState === 'homepage' || viewState === 'selecting') {
    return (
      <div
        style={{
          width: '100%', height: '100%', backgroundColor: '#ffffff',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          gap: 48, padding: '48px 64px',
        }}
      >
        <style>{'\
          .doc-card:hover { box-shadow: 0 8px 32px rgba(0,0,0,0.12) !important; }\
        '}</style>

        {documents.map((doc, i) => {
          const isSelected = viewState === 'selecting' && selectedDocIndex === i;
          const firstPage = doc.pages[0];
          const captionParts = splitCaption(doc.caption || '');
          const hasSecondaryText = !!captionParts.remaining;
          const firstLineWeight = hasSecondaryText && i !== 0 ? 600 : 400;

          return (
            <div
              key={doc.documentIndex}
              className="doc-card"
              onClick={() => { if (viewState === 'homepage') handleSelectDoc(i); }}
              style={{
                flex: '1 1 0',
                maxWidth: 820,
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 24,
                cursor: viewState === 'homepage' ? 'pointer' : 'default',
                backgroundColor: isSelected ? 'rgba(130, 160, 255, 0.18)' : 'transparent',
                borderRadius: 16,
                padding: '28px 24px',
                transition: 'background-color 0.35s ease, box-shadow 0.25s ease',
                boxShadow: '0 2px 12px rgba(0,0,0,0.04)',
              }}
            >
              {/* Document thumbnail */}
              <div style={{
                flex: '1 1 0',
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}>
                {firstPage && (
                  <img
                    src={firstPage.url}
                    alt={doc.caption || 'Document ' + (i + 1)}
                    draggable={false}
                    style={{
                      maxWidth: '100%',
                      maxHeight: '100%',
                      objectFit: 'contain',
                      boxShadow: 'none',
                    }}
                  />
                )}
              </div>

              {/* Bottom caption on each homepage card */}
              <div style={{ textAlign: 'center' }}>
                {doc.caption ? (
                  <div style={{
                    color: '#333',
                    fontSize: 16,
                    lineHeight: 1.35,
                    maxWidth: 500,
                    margin: '0 auto',
                    paddingLeft: 14,
                    paddingRight: 14,
                  }}>
                    <div style={{ fontWeight: firstLineWeight }}>
                      {captionParts.firstLine}
                    </div>
                    {hasSecondaryText && (
                      <div style={{ marginTop: 4, fontWeight: 400, whiteSpace: 'pre-line' as const }}>
                        {captionParts.remaining}
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ color: '#999', fontSize: 13 }}>
                    Document {i + 1}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // ════════════════════════════════════════════
  // READING VIEW (Splitscreen)
  // ════════════════════════════════════════════

  return (
    <div style={{
      width: '100%', height: '100%', backgroundColor: '#ffffff',
      display: 'flex', overflow: 'hidden',
    }}>
      {/* Hide scrollbar in WebKit browsers */}
      <style>{'\
        .doc-scroll-panel::-webkit-scrollbar { width: 8px; }\
        .doc-scroll-panel::-webkit-scrollbar-track { background: transparent; }\
        .doc-scroll-panel::-webkit-scrollbar-thumb { background: rgba(0,0,0,0.15); border-radius: 4px; }\
        .doc-scroll-panel::-webkit-scrollbar-thumb:hover { background: rgba(0,0,0,0.25); }\
        .doc-home-btn:hover { background-color: rgba(0,0,0,0.65) !important; }\
      '}</style>

      {/* ── LEFT PANEL: Scrollable zoomed reader ── */}
      <div style={{
        flex: '1 1 0',
        height: '100%',
        position: 'relative',
        borderRight: '1px solid #e0e0e0',
      }}>
        {/* Home button */}
        <div
          className="doc-home-btn"
          onClick={handleGoHome}
          style={{
            position: 'absolute', top: 36, left: 36, zIndex: 30,
            width: 48, height: 48, borderRadius: 24,
            backgroundColor: 'rgba(0,0,0,0.50)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer',
            transition: 'background-color 200ms',
            boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
          }}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path
              d="M3 12L5 10M5 10L12 3L19 10M5 10V20C5 20.55 5.45 21 6 21H9M19 10L21 12M19 10V20C19 20.55 18.55 21 18 21H15M9 21C9.55 21 10 20.55 10 20V16C10 15.45 10.45 15 11 15H13C13.55 15 14 15.45 14 16V20C14 20.55 14.45 21 15 21M9 21H15"
              stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            />
          </svg>
        </div>

        {/* Scrollable content — all pages stacked vertically */}
        <div
          ref={scrollRef}
          className="doc-scroll-panel"
          onScroll={updateViewport}
          onWheel={handleWheel}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          style={{
            width: '100%',
            height: '100%',
            overflow: 'auto',
            touchAction: 'pan-x pan-y',
          }}
        >
          <div style={{ width: `${zoom * 100}%`, minWidth: '100%' }}>
            {currentDoc.pages.map((page, idx) => {
              return (
                <div
                  key={page.id + '-' + idx}
                  ref={(el) => { pageRefs.current[idx] = el; }}
                  style={{ width: '100%' }}
                >
                  {page.type === 'video' ? (
                    <video
                      src={page.url}
                      autoPlay
                      muted={false}
                      loop
                      playsInline
                      draggable={false}
                      style={{
                        width: '100%', height: 'auto', display: 'block',
                        pointerEvents: 'none',
                      }}
                    />
                  ) : (
                    <img
                      src={page.url}
                      alt={'Page ' + (idx + 1)}
                      draggable={false}
                      loading={idx > 1 ? 'lazy' : 'eager'}
                      onLoad={idx === 0 ? updateViewport : undefined}
                      style={{
                        width: '100%', height: 'auto', display: 'block',
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── RIGHT PANEL: Page overview + viewport indicator ── */}
      <div style={{
        width: 420,
        minWidth: 420,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '28px 24px',
        backgroundColor: '#f5f5f5',
      }}>
        {/* Source label (above the thumbnail) */}
        {currentDoc.sourceLabel && (
          <div style={{
            color: '#777',
            fontSize: 11,
            textAlign: 'center',
            lineHeight: 1.5,
            maxWidth: 360,
          }}>
            {currentDoc.sourceLabel}
          </div>
        )}

        <div style={{
          width: '100%',
          flex: '1 1 0',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'flex-start',
        }}>
          {/* Page overview thumbnail with red viewport box */}
          <div
            ref={overviewWrapRef}
            style={{
              width: '100%',
              maxHeight: currentDoc.caption ? 'calc(100% - 44px)' : '100%',
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            <img
              ref={overviewImgRef}
              src={currentDoc.pages[pageIndex]?.url || currentDoc.pages[0]?.url}
              alt={'Page ' + (pageIndex + 1) + ' overview'}
              draggable={false}
              onLoad={recalcOverlay}
              style={{
                maxWidth: '100%',
                maxHeight: '100%',
                objectFit: 'contain',
                display: 'block',
                border: '1px solid #d0d0d0',
              }}
            />

            {/* Red dashed viewport indicator */}
            {overlayBox.visible && (
              <div style={{
                position: 'absolute',
                left: overlayBox.left,
                top: overlayBox.top,
                width: overlayBox.width,
                height: overlayBox.height,
                border: '2px dashed rgba(200, 40, 60, 0.7)',
                backgroundColor: 'rgba(200, 40, 60, 0.04)',
                pointerEvents: 'none',
                transition: 'left 120ms ease-out, top 120ms ease-out, width 120ms ease-out, height 120ms ease-out',
                boxSizing: 'border-box',
              }} />
            )}
          </div>

          {/* Document caption directly below overview image */}
          {currentDoc.caption && (
            (() => {
              const captionParts = splitCaption(currentDoc.caption);
              const hasSecondaryText = !!captionParts.remaining;
              const firstLineWeight = hasSecondaryText && activeDocIndex !== 0 ? 600 : 400;
              return (
                <div style={{
                  marginTop: 10,
                  color: '#444',
                  fontSize: 14,
                  lineHeight: 1.35,
                  textAlign: 'center',
                  maxWidth: 370,
                  paddingLeft: 12,
                  paddingRight: 12,
                }}>
                  <div style={{ fontWeight: firstLineWeight }}>
                    {captionParts.firstLine}
                  </div>
                  {hasSecondaryText && (
                    <div style={{ marginTop: 4, fontWeight: 400, whiteSpace: 'pre-line' as const }}>
                      {captionParts.remaining}
                    </div>
                  )}
                </div>
              );
            })()
          )}
        </div>

        {/* Page counter */}
        <div style={{
          color: '#888',
          fontSize: 13,
          marginTop: 10,
        }}>
          Page {pageIndex + 1} of {totalPages}
        </div>
      </div>
    </div>
  );
}

export { DocumentViewer };
export type { DocumentViewerProps };
