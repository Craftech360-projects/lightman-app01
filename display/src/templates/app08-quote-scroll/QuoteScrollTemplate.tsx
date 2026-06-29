import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { config } from '@/lib/config';
import { withAlpha } from '@/lib/color';
import type { QuoteScrollConfig, QuoteItem } from '@/lib/types';
import { OnScreenKeyboard } from './OnScreenKeyboard';

// ==========================================
// Types
// ==========================================

interface QuoteScrollTemplateProps {
  config: QuoteScrollConfig;
  instanceId: string;
}

const DEFAULT_SCROLL_SPEED = 40; // px / second
const DEFAULT_FONT_REM = 2.6;
const DEFAULT_SEARCH_IDLE_MS = 30000;
const MANUAL_RESUME_MS = 4000; // resume auto-scroll this long after a manual scroll

function normalizeSpeed(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_SCROLL_SPEED;
  const raw = Number(value);
  if (raw <= 0) return DEFAULT_SCROLL_SPEED;
  return Math.min(raw, 400);
}

function normalizeIdleMs(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_SEARCH_IDLE_MS;
  const raw = Number(value);
  if (raw <= 0) return DEFAULT_SEARCH_IDLE_MS;
  // Admin stores seconds; treat small numbers as seconds.
  if (raw <= 600) return raw * 1000;
  return raw;
}

// ==========================================
// QuoteScrollTemplate
// ==========================================

function QuoteScrollTemplate(props: QuoteScrollTemplateProps) {
  useAppShell();
  const cfg = props.config;

  const quotes: QuoteItem[] = useMemo(() => {
    return Array.isArray(cfg.quotes)
      ? cfg.quotes.filter((q) => q && (q.quote || q.author))
      : [];
  }, [cfg.quotes]);

  const speed = normalizeSpeed(cfg.scrollSpeed);
  const searchEnabled = cfg.searchEnabled !== false;
  const backgroundColor = cfg.backgroundColor || '#0f172a';
  const textColor = cfg.textColor || '#f8fafc';
  const accentColor = cfg.accentColor || '#c3b47d';
  const quoteFontRem = Number.isFinite(cfg.quoteFontSizeRem) && Number(cfg.quoteFontSizeRem) > 0
    ? Number(cfg.quoteFontSizeRem)
    : DEFAULT_FONT_REM;
  const fontFamily = cfg.fontFamily || 'system-ui, -apple-system, sans-serif';
  const searchIdleMs = normalizeIdleMs(cfg.searchInactivityTimeout);

  const { setStatus } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'app08-quote-scroll',
    instanceId: props.instanceId,
  });

  useEffect(() => {
    setStatus(quotes.length > 0 ? 'playing' : 'idle');
  }, [quotes.length, setStatus]);

  // ── Auto-scroll machinery ──
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const firstUnitRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef(0);
  const [unitHeight, setUnitHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);

  // ── Manual drag-scroll state (lets visitors scroll either way by touch) ──
  const draggingRef = useRef(false);
  const manualPauseRef = useRef(false);
  const dragStartYRef = useRef(0);
  const dragStartOffsetRef = useRef(0);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  // Measure the height of one quote-list copy and the viewport.
  useEffect(() => {
    const measure = () => {
      if (firstUnitRef.current) setUnitHeight(firstUnitRef.current.offsetHeight);
      if (viewportRef.current) setViewportHeight(viewportRef.current.offsetHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (firstUnitRef.current) ro.observe(firstUnitRef.current);
    if (viewportRef.current) ro.observe(viewportRef.current);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [quotes, searchOpen]);

  // How many copies to render so the viewport stays covered as one copy scrolls away.
  const repeats = unitHeight > 0 && viewportHeight > 0
    ? Math.max(2, Math.ceil(viewportHeight / unitHeight) + 1)
    : 2;

  const scrollPaused = searchOpen;

  useEffect(() => {
    if (scrollPaused || unitHeight <= 0 || quotes.length === 0) return;
    let rafId = 0;
    let last: number | null = null;
    const tick = (t: number) => {
      // Hold position while the visitor is dragging or just finished dragging.
      if (last !== null && !draggingRef.current && !manualPauseRef.current) {
        const dt = (t - last) / 1000;
        offsetRef.current += speed * dt;
        if (offsetRef.current >= unitHeight) {
          offsetRef.current -= unitHeight;
        }
        if (trackRef.current) {
          trackRef.current.style.transform = `translateY(${-offsetRef.current}px)`;
        }
      }
      last = t;
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [scrollPaused, unitHeight, speed, quotes.length]);

  // ── Manual drag-scroll (touch/mouse, both directions) ──
  // Drag up to advance, drag down to go back. The offset wraps modulo one
  // quote-list copy so the loop stays seamless in either direction.
  useEffect(() => {
    const el = viewportRef.current;
    // While searching, the viewport scrolls results natively — don't hijack it.
    if (!el || unitHeight <= 0 || searchOpen) return;

    const wrap = (v: number) => ((v % unitHeight) + unitHeight) % unitHeight;

    const onDown = (e: PointerEvent) => {
      draggingRef.current = true;
      manualPauseRef.current = true;
      if (resumeTimerRef.current) {
        clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
      dragStartYRef.current = e.clientY;
      dragStartOffsetRef.current = offsetRef.current;
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };

    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      const deltaY = e.clientY - dragStartYRef.current;
      offsetRef.current = wrap(dragStartOffsetRef.current - deltaY);
      if (trackRef.current) {
        trackRef.current.style.transform = `translateY(${-offsetRef.current}px)`;
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      try { el.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      // Let the visitor read before auto-scroll resumes.
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = setTimeout(() => { manualPauseRef.current = false; }, MANUAL_RESUME_MS);
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      if (resumeTimerRef.current) {
        clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
    };
  }, [unitHeight, searchOpen]);

  // Close the search overlay after a period of inactivity (kiosk auto-reset).
  useEffect(() => {
    if (!searchOpen) return;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const resetIdle = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        setSearchOpen(false);
        setQuery('');
      }, searchIdleMs);
    };
    const events = ['pointerdown', 'touchstart', 'keydown'] as const;
    events.forEach((e) => window.addEventListener(e, resetIdle));
    resetIdle();
    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      events.forEach((e) => window.removeEventListener(e, resetIdle));
    };
  }, [searchOpen, searchIdleMs]);

  const filteredQuotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return quotes;
    return quotes.filter((item) => {
      return (item.author || '').toLowerCase().includes(q)
        || (item.quote || '').toLowerCase().includes(q);
    });
  }, [quotes, query]);

  const openSearch = () => {
    setQuery('');
    setSearchOpen(true);
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setQuery('');
  };

  const renderQuoteBlock = (item: QuoteItem, key: string) => (
    <div
      key={key}
      style={{
        padding: '4.5vh 8vw',
        textAlign: 'center',
        boxSizing: 'border-box',
      }}
    >
      {item.quote && (
        <p
          style={{
            margin: 0,
            fontSize: `${quoteFontRem}rem`,
            lineHeight: 1.4,
            color: textColor,
            fontStyle: 'italic',
            fontWeight: 400,
          }}
        >
          {'“'}{item.quote}{'”'}
        </p>
      )}
      {item.author && (
        <p
          style={{
            margin: '1.4rem 0 0',
            fontSize: `${Math.max(1, quoteFontRem * 0.5)}rem`,
            color: accentColor,
            fontWeight: 600,
            letterSpacing: '0.02em',
          }}
        >
          {'— '}{item.author}
        </p>
      )}
    </div>
  );

  // A search match is shown distinctly from the normal scrolling quotes:
  // accent-colored text inside an accent-tinted, bordered card so the result
  // clearly stands apart from the plain quotes underneath.
  const renderResultCard = (item: QuoteItem, key: string) => (
    <div
      key={key}
      style={{
        width: '100%',
        maxWidth: '1100px',
        padding: '5vh 5vw',
        borderRadius: '24px',
        backgroundColor: withAlpha(accentColor, 0.14),
        border: `1.5px solid ${withAlpha(accentColor, 0.5)}`,
        boxShadow: `0 12px 40px ${withAlpha('#000000', 0.35)}`,
        textAlign: 'center',
        boxSizing: 'border-box',
      }}
    >
      {item.quote && (
        <p
          style={{
            margin: 0,
            fontSize: `${quoteFontRem}rem`,
            lineHeight: 1.4,
            color: accentColor,
            fontStyle: 'italic',
            fontWeight: 500,
          }}
        >
          {'“'}{item.quote}{'”'}
        </p>
      )}
      {item.author && (
        <p
          style={{
            margin: '1.4rem 0 0',
            fontSize: `${Math.max(1, quoteFontRem * 0.5)}rem`,
            color: withAlpha(textColor, 0.8),
            fontWeight: 600,
            letterSpacing: '0.02em',
          }}
        >
          {'— '}{item.author}
        </p>
      )}
    </div>
  );

  // Full-width search bar pinned at the top. Tap anywhere on it to start
  // searching; while searching it shows the typed query + a Close button.
  const caret = (
    <span
      style={{
        display: 'inline-block',
        width: '3px',
        height: '1.7rem',
        marginLeft: '4px',
        backgroundColor: accentColor,
        verticalAlign: 'middle',
        animation: 'qsBlink 1s step-end infinite',
      }}
    />
  );

  const searchBar = searchEnabled && (
    <div
      onPointerDown={searchOpen ? undefined : (e) => { e.preventDefault(); openSearch(); }}
      style={{
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        gap: '16px',
        width: '100%',
        boxSizing: 'border-box',
        minHeight: '74px',
        padding: '14px 28px',
        borderBottom: `1.5px solid ${withAlpha(accentColor, searchOpen ? 0.6 : 0.3)}`,
        backgroundColor: withAlpha(textColor, 0.06),
        backdropFilter: 'blur(6px)',
        cursor: searchOpen ? 'default' : 'pointer',
        touchAction: 'manipulation',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
        <circle cx="11" cy="11" r="7" stroke={accentColor} strokeWidth="2" />
        <path d="M21 21L16.65 16.65" stroke={accentColor} strokeWidth="2" strokeLinecap="round" />
      </svg>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          fontSize: '1.5rem',
          color: query ? textColor : withAlpha(textColor, 0.45),
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {query || 'Search by author or keyword…'}
        {searchOpen && caret}
      </div>
      {searchOpen && (
        <button
          type="button"
          onPointerDown={(e) => { e.preventDefault(); closeSearch(); }}
          style={{
            flexShrink: 0,
            height: '52px',
            padding: '0 22px',
            borderRadius: '14px',
            border: `1px solid ${withAlpha(textColor, 0.2)}`,
            backgroundColor: withAlpha(textColor, 0.12),
            color: textColor,
            fontFamily,
            fontSize: '1.05rem',
            fontWeight: 600,
            cursor: 'pointer',
            WebkitTapHighlightColor: 'transparent',
            touchAction: 'manipulation',
          }}
        >
          Close
        </button>
      )}
    </div>
  );

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        backgroundColor,
        fontFamily,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <style>{'@keyframes qsBlink { 0%, 100% { opacity: 1 } 50% { opacity: 0 } }'}</style>

      {searchBar}

      {/* Quote area. Auto-scrolls normally; opening search FREEZES it exactly
          where it was, and a results overlay shows the match(es) as you type. */}
      <div
        ref={viewportRef}
        style={{
          flex: 1,
          minHeight: 0,
          width: '100%',
          position: 'relative',
          overflow: 'hidden',
          touchAction: searchOpen ? 'auto' : 'none',
          cursor: searchOpen ? 'default' : 'grab',
        }}
      >
        {quotes.length === 0 ? (
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: textColor,
              opacity: 0.5,
              fontSize: '1.5rem',
            }}
          >
            No quotes configured.
          </div>
        ) : (
          // Always-mounted scroll track. Auto-scrolls when idle; frozen at its
          // current offset while searching (the rAF loop is paused).
          <div ref={trackRef} style={{ willChange: 'transform' }}>
            {Array.from({ length: repeats }, (_, copyIndex) => {
              const isFirst = copyIndex === 0;
              return (
                <div key={copyIndex} ref={isFirst ? firstUnitRef : undefined}>
                  {quotes.map((item, i) => renderQuoteBlock(item, `${copyIndex}-${item.id || i}`))}
                </div>
              );
            })}
          </div>
        )}

        {/* Search results overlay — only once a query is typed. An empty query
            leaves the frozen quotes visible underneath (scroll "stops there"). */}
        {searchOpen && quotes.length > 0 && query.trim() !== '' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 5,
              backgroundColor: withAlpha(backgroundColor, 0.96),
              backdropFilter: 'blur(2px)',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: filteredQuotes.length <= 1 ? 'center' : 'flex-start',
              padding: '5vh 6vw',
              gap: '3vh',
              boxSizing: 'border-box',
            }}
          >
            {filteredQuotes.length === 0 ? (
              <div
                style={{
                  margin: 'auto',
                  textAlign: 'center',
                  color: withAlpha(textColor, 0.6),
                  fontSize: '1.6rem',
                }}
              >
                No quotes match “{query}”.
              </div>
            ) : (
              filteredQuotes.map((item, i) => renderResultCard(item, `search-${item.id || i}`))
            )}
          </div>
        )}
      </div>

      {/* On-screen keyboard slides in below while searching */}
      {searchOpen && (
        <div style={{ flexShrink: 0, borderTop: `1px solid ${withAlpha(textColor, 0.15)}`, paddingBottom: '12px' }}>
          <OnScreenKeyboard
            accentColor={accentColor}
            textColor={textColor}
            onKey={(char) => setQuery((prev) => (prev + char).slice(0, 60))}
            onBackspace={() => setQuery((prev) => prev.slice(0, -1))}
            onClear={() => setQuery('')}
          />
        </div>
      )}
    </div>
  );
}

export { QuoteScrollTemplate };
export type { QuoteScrollTemplateProps };
