import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { config } from '@/lib/config';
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
  }, [quotes]);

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
      if (last !== null) {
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

  const searchButton = searchEnabled && !searchOpen && (
    <button
      type="button"
      onPointerDown={(e) => { e.preventDefault(); openSearch(); }}
      style={{
        position: 'absolute',
        top: '3vh',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 20,
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        height: '56px',
        padding: '0 26px',
        borderRadius: '28px',
        border: `1px solid ${accentColor}66`,
        backgroundColor: 'rgba(0,0,0,0.35)',
        backdropFilter: 'blur(6px)',
        color: textColor,
        fontFamily,
        fontSize: '1.15rem',
        fontWeight: 500,
        cursor: 'pointer',
        boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
        WebkitTapHighlightColor: 'transparent',
        touchAction: 'manipulation',
      }}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
        <circle cx="11" cy="11" r="7" stroke={accentColor} strokeWidth="2" />
        <path d="M21 21L16.65 16.65" stroke={accentColor} strokeWidth="2" strokeLinecap="round" />
      </svg>
      Search
    </button>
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
      }}
    >
      {searchButton}

      {/* Auto-scrolling quotes */}
      <div
        ref={viewportRef}
        style={{ width: '100%', height: '100%', overflow: 'hidden' }}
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
      </div>

      {/* Search overlay */}
      {searchOpen && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 40,
            backgroundColor: 'rgba(8,12,22,0.97)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Search bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              padding: '24px 28px',
              borderBottom: '1px solid rgba(255,255,255,0.08)',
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
                height: '54px',
                display: 'flex',
                alignItems: 'center',
                fontSize: '1.6rem',
                color: query ? textColor : 'rgba(255,255,255,0.4)',
                overflow: 'hidden',
                whiteSpace: 'nowrap',
              }}
            >
              {query || 'Search by author or keyword…'}
              <span
                style={{
                  display: 'inline-block',
                  width: '2px',
                  height: '1.8rem',
                  marginLeft: '2px',
                  backgroundColor: accentColor,
                  animation: 'none',
                }}
              />
            </div>
            <button
              type="button"
              onPointerDown={(e) => { e.preventDefault(); closeSearch(); }}
              style={{
                flexShrink: 0,
                height: '54px',
                padding: '0 24px',
                borderRadius: '14px',
                border: 'none',
                backgroundColor: 'rgba(255,255,255,0.10)',
                color: '#ffffff',
                fontFamily,
                fontSize: '1.1rem',
                fontWeight: 600,
                cursor: 'pointer',
                WebkitTapHighlightColor: 'transparent',
                touchAction: 'manipulation',
              }}
            >
              Close
            </button>
          </div>

          {/* Results */}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '18px 28px' }}>
            {filteredQuotes.length === 0 ? (
              <div
                style={{
                  marginTop: '12vh',
                  textAlign: 'center',
                  color: 'rgba(255,255,255,0.45)',
                  fontSize: '1.4rem',
                }}
              >
                No quotes match “{query}”.
              </div>
            ) : (
              filteredQuotes.map((item, i) => (
                <div
                  key={item.id || i}
                  style={{
                    padding: '20px 22px',
                    marginBottom: '14px',
                    borderRadius: '16px',
                    backgroundColor: 'rgba(255,255,255,0.05)',
                    border: '1px solid rgba(255,255,255,0.06)',
                  }}
                >
                  <p style={{ margin: 0, fontSize: '1.5rem', lineHeight: 1.4, color: textColor, fontStyle: 'italic' }}>
                    {'“'}{item.quote}{'”'}
                  </p>
                  {item.author && (
                    <p style={{ margin: '0.8rem 0 0', fontSize: '1.1rem', color: accentColor, fontWeight: 600 }}>
                      {'— '}{item.author}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Keyboard */}
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingBottom: '12px' }}>
            <OnScreenKeyboard
              accentColor={accentColor}
              onKey={(char) => setQuery((prev) => (prev + char).slice(0, 60))}
              onBackspace={() => setQuery((prev) => prev.slice(0, -1))}
              onClear={() => setQuery('')}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export { QuoteScrollTemplate };
export type { QuoteScrollTemplateProps };
