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
const BAR_IDLE_MS = 8000;      // hide the search bar this long after the last touch
const SEARCH_BAR_H = 108;      // px height of the search bar (top inset for results)

// Typography: headings (author names, decorative marks, UI labels) use Cabinet
// Grotesk; quote body + input text use General Sans. The display app sets a
// global `* { font-family: ... !important }`, so per-element fonts have to be
// pinned with !important via classes (higher specificity than `*`).
const HEADING_FONT = "'Cabinet Grotesk', system-ui, -apple-system, sans-serif";
const BODY_FONT = "'General Sans', system-ui, -apple-system, sans-serif";

const STYLE_BLOCK = `
@keyframes qsBlink { 0%, 100% { opacity: 1 } 50% { opacity: 0 } }
@keyframes qsFadeIn { from { opacity: 0 } to { opacity: 1 } }
@keyframes qsCardIn { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: none } }
.qs-author, .qs-mark, .qs-ui { font-family: ${HEADING_FONT} !important; }
.qs-quote, .qs-search-text, .qs-empty { font-family: ${BODY_FONT} !important; }
.qs-kb-wrap button { font-family: ${HEADING_FONT} !important; }
.qs-kb-wrap button:active { transform: translateY(1.5px); filter: brightness(1.3); }
.qs-ui:active { filter: brightness(1.2); }
.qs-results { animation: qsFadeIn 200ms ease both; }
.qs-card { animation: qsCardIn 300ms cubic-bezier(0.22, 1, 0.36, 1) both; cursor: pointer; }
/* !important: a running animation's fill state would otherwise beat the press state. */
.qs-card:active { transform: scale(0.985) !important; }
.qs-detail { animation: qsFadeIn 220ms ease both; }
.qs-back:active { transform: scale(0.92); }
`;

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
  // Defaults are drawn from the Wipro brand palette (brand guide 2022):
  // white background, Wipro Blue body text, Strong Pink (ADA) accent.
  const backgroundColor = cfg.backgroundColor || '#ffffff';
  const textColor = cfg.textColor || '#4e4f4f';   // Wipro Gray (soft, eye-friendly — not the logo blue)
  const accentColor = cfg.accentColor || '#BE266A'; // Strong Pink (ADA)
  const quoteFontRem = Number.isFinite(cfg.quoteFontSizeRem) && Number(cfg.quoteFontSizeRem) > 0
    ? Number(cfg.quoteFontSizeRem)
    : DEFAULT_FONT_REM;
  const searchIdleMs = normalizeIdleMs(cfg.searchInactivityTimeout);

  // Author name size — enlarged so the attribution reads as a highlighted
  // nameplate (the focal accent of each quote).
  const authorFontRem = Math.max(1.6, quoteFontRem * 0.72);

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
  // Tap-to-dismiss: where a pointer went down inside the quote/results area
  // while searching, so a tap (no drag) can close search without the Close btn.
  const searchTapStartRef = useRef<{ x: number; y: number } | null>(null);
  // Same idea for a result card: a tap opens that quote on its own, a drag just
  // scrolls a long results list.
  const cardTapStartRef = useRef<{ x: number; y: number } | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  // A single result the visitor tapped — shown alone, full size, with a back
  // button that returns to the result list.
  const [selected, setSelected] = useState<QuoteItem | null>(null);
  // The search bar hides during the idle auto-scroll and reveals on touch.
  const [barVisible, setBarVisible] = useState(false);

  // Clear any lingering manual-scroll pause so the auto-scroll loop resumes
  // cleanly. Called whenever search closes (tap, Close button, or inactivity) —
  // without this, a drag that happened just before opening search leaves
  // manualPauseRef stuck true and the quotes stay frozen after search vanishes.
  const resumeAutoScroll = () => {
    draggingRef.current = false;
    manualPauseRef.current = false;
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  };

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
        // Inactivity → search (and any opened quote) vanishes and the quotes
        // resume auto-scrolling.
        setSearchOpen(false);
        setQuery('');
        setSelected(null);
        resumeAutoScroll();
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

  // Reveal the search bar on any touch, then hide it again once the visitor
  // stops interacting — the idle attract screen is just the scrolling quotes.
  // (`showBar` below keeps it up while a search is actually open, regardless of
  // this timer.)
  useEffect(() => {
    if (!searchEnabled) return;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    const onActivity = () => {
      setBarVisible(true);
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => setBarVisible(false), BAR_IDLE_MS);
    };
    const events = ['pointerdown', 'touchstart', 'keydown'] as const;
    events.forEach((e) => window.addEventListener(e, onActivity));
    return () => {
      if (hideTimer) clearTimeout(hideTimer);
      events.forEach((e) => window.removeEventListener(e, onActivity));
    };
  }, [searchEnabled]);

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
    setSelected(null);
    setSearchOpen(true);
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setQuery('');
    setSelected(null);
    resumeAutoScroll();
  };

  // Bar is shown when recently touched, or forced visible while searching. A
  // single opened quote reads on its own — bar and keyboard step aside, leaving
  // just the quote and the back button.
  const showBar = searchEnabled && (barVisible || searchOpen) && !selected;

  // Reworked attribution: a short accent rule + the author name set as a
  // museum-style nameplate (Cabinet Grotesk, bold, uppercase, tracked out).
  // The two sit as one tight unit so the name reads as part of the quote
  // rather than a tiny detached afterthought.
  const renderAttribution = (author: string, opts?: { color?: string; ruleOpacity?: number }) => (
    <div
      style={{
        marginTop: '1.6rem',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      <span
        style={{
          width: '54px',
          height: '2px',
          borderRadius: '2px',
          backgroundColor: accentColor,
          opacity: opts?.ruleOpacity ?? 0.6,
          marginBottom: '0.85rem',
        }}
      />
      <span
        className="qs-author"
        style={{
          fontSize: `${authorFontRem}rem`,
          lineHeight: 1.15,
          fontWeight: 700,
          letterSpacing: '0.01em',
          color: opts?.color ?? accentColor,
        }}
      >
        {author}
      </span>
    </div>
  );

  const renderQuoteBlock = (item: QuoteItem, key: string) => (
    <div
      key={key}
      style={{
        padding: '2.8vh 9vw',
        textAlign: 'center',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      {item.quote && (
        <p
          className="qs-quote"
          style={{
            margin: 0,
            maxWidth: '1100px',
            fontSize: `${quoteFontRem}rem`,
            lineHeight: 1.45,
            letterSpacing: '-0.01em',
            color: textColor,
            fontWeight: 400,
          }}
        >
          {item.quote}
        </p>
      )}
      {item.author && renderAttribution(item.author)}
    </div>
  );

  // A search match is shown distinctly from the normal scrolling quotes:
  // the same nameplate treatment inside an accent-tinted, bordered card so the
  // result clearly stands apart from the plain quotes underneath.
  // Minimal search result: a light, clean white card (no heavy tint), compact
  // padding, smaller quote text, and a small understated attribution. Reads as
  // a calm, scannable list rather than big bold blocks.
  const renderResultCard = (item: QuoteItem, key: string, index: number) => (
    <div
      key={key}
      className="qs-card"
      role="button"
      onPointerDown={(e) => { cardTapStartRef.current = { x: e.clientX, y: e.clientY }; }}
      onPointerUp={(e) => {
        const start = cardTapStartRef.current;
        cardTapStartRef.current = null;
        // Tap → open this quote alone. A drag was a scroll, not a choice.
        if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 14) {
          setSelected(item);
        }
      }}
      style={{
        width: '100%',
        maxWidth: '860px',
        padding: '3.4vh 5vw',
        borderRadius: '18px',
        backgroundColor: '#ffffff',
        border: `1px solid ${withAlpha('#000000', 0.07)}`,
        boxShadow: `0 4px 20px ${withAlpha('#000000', 0.05)}`,
        textAlign: 'center',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        animationDelay: `${Math.min(index * 0.04, 0.28)}s`,
      }}
    >
      {item.quote && (
        <p
          className="qs-quote"
          style={{
            margin: 0,
            maxWidth: '720px',
            fontSize: `${quoteFontRem * 0.72}rem`,
            lineHeight: 1.5,
            color: textColor,
            fontWeight: 400,
          }}
        >
          {item.quote}
        </p>
      )}
      {item.author && (
        <div style={{ marginTop: '1.3rem', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <span
            style={{
              width: '38px',
              height: '2px',
              borderRadius: '2px',
              backgroundColor: accentColor,
              opacity: 0.55,
              marginBottom: '0.75rem',
            }}
          />
          <span
            className="qs-author"
            style={{
              fontSize: `${Math.max(1.15, quoteFontRem * 0.46)}rem`,
              lineHeight: 1.2,
              fontWeight: 700,
              letterSpacing: '0.01em',
              color: accentColor,
            }}
          >
            {item.author}
          </span>
        </div>
      )}
    </div>
  );

  // Full-width search region pinned at the top. Tap the pill to start
  // searching; while searching it shows the typed query, an accent focus ring,
  // and a Close button.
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
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 20,
        display: 'flex',
        alignItems: 'center',
        gap: '16px',
        width: '100%',
        boxSizing: 'border-box',
        padding: '20px 5vw',
        borderBottom: `1px solid ${withAlpha(accentColor, searchOpen ? 0.5 : 0.16)}`,
        backgroundColor: withAlpha(textColor, 0.04),
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
        cursor: searchOpen ? 'default' : 'pointer',
        touchAction: 'manipulation',
        WebkitTapHighlightColor: 'transparent',
        // Hidden (slid up, non-interactive) until touched; slides down on reveal.
        transform: showBar ? 'translateY(0)' : 'translateY(-100%)',
        opacity: showBar ? 1 : 0,
        pointerEvents: showBar ? 'auto' : 'none',
        transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease, border-color 160ms ease',
      }}
    >
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          gap: '18px',
          height: '68px',
          padding: '0 30px',
          borderRadius: '999px',
          backgroundColor: withAlpha(textColor, searchOpen ? 0.1 : 0.06),
          border: `1.5px solid ${withAlpha(accentColor, searchOpen ? 0.7 : 0.22)}`,
          boxShadow: searchOpen ? `0 0 0 4px ${withAlpha(accentColor, 0.12)}` : 'none',
          transition: 'border-color 160ms ease, box-shadow 160ms ease, background-color 160ms ease',
        }}
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
          <circle cx="11" cy="11" r="7" stroke={accentColor} strokeWidth="2" />
          <path d="M21 21L16.65 16.65" stroke={accentColor} strokeWidth="2" strokeLinecap="round" />
        </svg>
        <div
          className="qs-search-text"
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: '1.5rem',
            color: query ? textColor : withAlpha(textColor, 0.42),
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {query ? (
            <>{query}{searchOpen && caret}</>
          ) : (
            // Empty: caret sits at the START (where typing begins), with the
            // placeholder to its right — like a real text field.
            <>{searchOpen && caret}Search by author or keyword</>
          )}
        </div>
      </div>
      {searchOpen && (
        <button
          type="button"
          className="qs-ui"
          aria-label="Close search"
          onPointerDown={(e) => { e.preventDefault(); closeSearch(); }}
          style={{
            flexShrink: 0,
            width: '68px',
            height: '68px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 0,
            borderRadius: '999px',
            border: `1.5px solid ${withAlpha(accentColor, 0.4)}`,
            backgroundColor: withAlpha(accentColor, 0.12),
            color: accentColor,
            cursor: 'pointer',
            WebkitTapHighlightColor: 'transparent',
            touchAction: 'manipulation',
          }}
        >
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 6 L18 18 M18 6 L6 18" stroke={accentColor} strokeWidth="2.6" strokeLinecap="round" />
          </svg>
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
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <style>{STYLE_BLOCK}</style>

      {searchBar}

      {/* Quote area. Auto-scrolls normally; opening search FREEZES it exactly
          where it was, and a results overlay shows the match(es) as you type. */}
      <div
        ref={viewportRef}
        onPointerDown={searchOpen && !selected ? (e) => { searchTapStartRef.current = { x: e.clientX, y: e.clientY }; } : undefined}
        onPointerUp={searchOpen && !selected ? (e) => {
          const start = searchTapStartRef.current;
          searchTapStartRef.current = null;
          // A tap on a result card opens that quote instead of dismissing.
          if ((e.target as HTMLElement).closest?.('.qs-card')) return;
          // A tap (not a drag/scroll) anywhere in the quote/results area
          // dismisses search and returns to the auto-scroll view — no need to
          // hit Close. A drag still scrolls a long results list.
          if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 14) {
            closeSearch();
          }
        } : undefined}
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
            className="qs-empty"
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: textColor,
              opacity: 0.5,
              fontSize: '1.6rem',
            }}
          >
            No quotes yet.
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
            className="qs-results"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 5,
              backgroundColor,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: filteredQuotes.length <= 1 ? 'center' : 'flex-start',
              // Top inset clears the search bar overlay, which now floats above.
              padding: `${SEARCH_BAR_H + 24}px 6vw 4vh`,
              gap: '2vh',
              boxSizing: 'border-box',
            }}
          >
            {filteredQuotes.length === 0 ? (
              <div
                className="qs-empty"
                style={{
                  margin: 'auto',
                  textAlign: 'center',
                  color: withAlpha(textColor, 0.6),
                  fontSize: '1.6rem',
                }}
              >
                No quotes match &ldquo;{query}&rdquo;.
              </div>
            ) : (
              <>
                {filteredQuotes.length > 1 && (
                  <div
                    className="qs-author"
                    style={{
                      fontSize: '0.9rem',
                      fontWeight: 600,
                      letterSpacing: '0.16em',
                      textTransform: 'uppercase',
                      color: withAlpha(textColor, 0.5),
                      marginBottom: '0.6vh',
                    }}
                  >
                    {filteredQuotes.length} matches
                  </div>
                )}
                {filteredQuotes.map((item, i) => renderResultCard(item, `search-${item.id || i}`, i))}
              </>
            )}
          </div>
        )}

        {/* Single quote, opened from a search result: shown on its own at full
            reading size, with a back button returning to the result list. */}
        {searchOpen && selected && (
          <>
            <div
              className="qs-detail"
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: 12,
                backgroundColor,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'safe center',
                padding: '15vh 8vw 8vh',
                gap: 0,
                boxSizing: 'border-box',
              }}
            >
              <div
                style={{
                  width: '100%',
                  maxWidth: '1100px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                }}
              >
                {selected.quote && (
                  <p
                    className="qs-quote"
                    style={{
                      margin: 0,
                      fontSize: `${quoteFontRem}rem`,
                      lineHeight: 1.45,
                      letterSpacing: '-0.01em',
                      color: textColor,
                      fontWeight: 400,
                    }}
                  >
                    {selected.quote}
                  </p>
                )}
                {selected.author && renderAttribution(selected.author)}
              </div>
            </div>

            <button
              type="button"
              className="qs-back"
              aria-label="Back to results"
              onPointerDown={(e) => { e.preventDefault(); setSelected(null); }}
              style={{
                position: 'absolute',
                top: '3.2vh',
                left: '3vw',
                zIndex: 14,
                width: '62px',
                height: '62px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                borderRadius: '999px',
                border: `1px solid ${withAlpha(textColor, 0.12)}`,
                backgroundColor: withAlpha(textColor, 0.04),
                cursor: 'pointer',
                touchAction: 'manipulation',
                WebkitTapHighlightColor: 'transparent',
                transition: 'transform 120ms ease',
              }}
            >
              {/* Bold return arrow: head pointing left, tail curling down-right. */}
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M10.5 5 L3.5 11.5 L10.5 18"
                  stroke={textColor}
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M4.4 11.5 H14.6 a4.9 4.9 0 0 1 0 9.8 H12.4"
                  stroke={textColor}
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </>
        )}
      </div>

      {/* On-screen keyboard slides in below while searching (not while a single
          quote is open — that view is just the quote and the back button). */}
      {searchOpen && !selected && (
        <div className="qs-kb-wrap" style={{ flexShrink: 0, borderTop: `1px solid ${withAlpha(textColor, 0.15)}`, paddingBottom: '12px' }}>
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
