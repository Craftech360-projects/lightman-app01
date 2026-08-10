import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { IdleScreen } from '@/components/core/IdleScreen';
import { MediaStage } from '@/components/interactive/MediaStage';
import { CarouselStrip } from '@/components/interactive/CarouselStrip';
import { DocumentViewer, groupIntoDocuments } from '@/components/interactive/DocumentViewer';
import { HomeButton } from '@/components/interactive/HomeButton';
import { prefetchDocument } from '@/components/interactive/ScrollableDocument';
import { StageTransition } from '@/components/interactive/StageTransition';
import { usePlaylist } from '@/hooks/usePlaylist';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { useInteractionTelemetry } from '@/hooks/useInteractionTelemetry';
import { getMediaType } from '@/lib/mediaType';
import { wipro } from '@/lib/wiproTheme';
import type { MediaExplorerConfig, PlaylistItem } from '@/lib/types';

// ==========================================
// Types
// ==========================================

interface MediaBrowserTemplateProps {
  config: MediaExplorerConfig;
  instanceId: string;
}

type Mode = 'attract' | 'browse' | 'reading';

const FONT = wipro.fontBody;
const DEFAULT_IMAGE_SEC = 3;
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const THUMB_SIZE = 100; // px — carousel strip thumbnail size
const THUMB_RADIUS = 10; // px — rounded strip thumbnails
// Extra breathing room above the attract caption, so it sits lower on the stage
// than the browse one (where the strip already tightens the frame).
const ATTRACT_CAPTION_OFFSET = 24; // px
const STRIP_WIDTH = THUMB_SIZE + 110; // mirrors CarouselStrip's internal rail width

// Items that carry a documentIndex are pages of a multi-page document (authored via
// the Document Builder); everything else is standalone carousel media.
function hasDocumentIndex(item: PlaylistItem): boolean {
  const di = item.metadata?.documentIndex;
  return di !== undefined && di !== null;
}

// Admin stores the idle timeout in SECONDS (field "Idle Timeout (sec)", 5–120),
// but useIdleTimer expects milliseconds.
function normalizeInactivityMs(value: number | undefined): number {
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw <= 0) return 30000;
  return raw <= 600 ? raw * 1000 : raw; // small numbers are seconds
}

// ==========================================
// MediaBrowserTemplate — combined carousel + document viewer
//   ATTRACT  → auto-play loop over the carousel media.
//   BROWSE   → touch opens the carousel strip: standalone media + a cover per
//              document. Tapping media shows it in the stage; tapping a document
//              cover opens the splitscreen reader. Home returns to ATTRACT.
//   READING  → app03-style DocumentViewer for the tapped document; Home returns
//              to BROWSE.
//   Every mode frames its media the same way — inset, contained, rounded — and
//   carries the same top-left Home button.
//   30s of no touch returns to ATTRACT (useIdleTimer 'inactivity').
// ==========================================

function MediaBrowserTemplate(props: MediaBrowserTemplateProps) {
  useAppShell();
  const config = props.config;
  const backgroundColor = config.backgroundColor || '#fff';
  const track = useInteractionTelemetry();

  const [mode, setMode] = useState<Mode>('attract');
  // Mirrors `mode` for callbacks that must read it without re-subscribing.
  const modeRef = useRef<Mode>('attract');
  modeRef.current = mode;
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [cycle, setCycle] = useState(0); // bumps on auto-advance to restart same/looping media
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [readingDocIndex, setReadingDocIndex] = useState(0);

  // ─── Hooks ────────────────────────────────────────────────────
  // autoAdvance:false — the stage drives advancement per media type.
  const playlist = usePlaylist({
    playlistId: config.playlistId,
    defaultDuration: DEFAULT_IMAGE_SEC,
    shuffle: false,
    loop: true,
    enabled: true,
    autoAdvance: false,
  });
  const items = playlist.items;

  const idle = useIdleTimer({
    enabled: true,
    inactivityTimeout: normalizeInactivityMs(config.inactivityTimeout),
    hasContent: items.length > 0,
    hasContentError: playlist.error !== null,
  });

  const heartbeat = useHeartbeat({
    deviceId: config.deviceId,
    templateType: config.templateType,
    instanceId: config.instanceId,
    enabled: true,
  });

  useContentUpdates({
    enabled: true,
    onPlaylistUpdated: (playlistId) => {
      if (playlistId === config.playlistId) playlist.refresh();
    },
  });

  const reducedMotion = useRef(
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  ).current;

  // ─── Split content: standalone carousel media vs. grouped documents ──────────
  const carouselItems = useMemo(
    () => items.filter((it) => !hasDocumentIndex(it)),
    [items]
  );
  const documentGroups = useMemo(
    () => groupIntoDocuments(items.filter(hasDocumentIndex)),
    [items]
  );

  // ─── Derived items ────────────────────────────────────────────
  const filteredItems = useMemo(() => {
    if (!selectedCategory) return carouselItems;
    return carouselItems.filter((it) => it.metadata && it.metadata.category === selectedCategory);
  }, [carouselItems, selectedCategory]);

  const stageItem = useMemo(() => {
    if (carouselItems.length === 0) return null;
    return carouselItems.find((it) => it.id === currentId) || carouselItems[0];
  }, [carouselItems, currentId]);

  // The browse strip lists standalone media first, then one cover per document.
  const browseItems = useMemo(
    () => [...filteredItems, ...documentGroups.map((g) => g.pages[0])],
    [filteredItems, documentGroups]
  );
  const documentFlags = useMemo(
    () => [...filteredItems.map(() => false), ...documentGroups.map(() => true)],
    [filteredItems, documentGroups]
  );
  const stripCurrentIndex = useMemo(() => {
    if (mode === 'reading') return filteredItems.length + readingDocIndex;
    const idx = browseItems.findIndex((it) => stageItem && it.id === stageItem.id);
    return idx < 0 ? 0 : idx;
  }, [mode, readingDocIndex, browseItems, stageItem, filteredItems.length]);

  // Initialise / repair the current item once the playlist arrives.
  useEffect(() => {
    if (!currentId && carouselItems.length > 0) setCurrentId(carouselItems[0].id);
  }, [carouselItems, currentId]);

  // ─── Prefetch: warm caches so switching items doesn't re-show "Loading…" ─────
  useEffect(() => {
    if (items.length === 0) return;
    let cancelled = false;

    for (const it of items) {
      if (getMediaType(it) === 'image') {
        const im = new Image();
        im.src = it.url;
      }
    }

    const docs = items.filter((it) => {
      const t = getMediaType(it);
      return t === 'pdf' || t === 'tiff';
    });
    const timer = window.setTimeout(() => {
      (async () => {
        for (const it of docs) {
          if (cancelled) return;
          await prefetchDocument(it.url, getMediaType(it) as 'pdf' | 'tiff');
        }
      })();
    }, 800);

    return () => { cancelled = true; clearTimeout(timer); };
  }, [items]);

  // ─── Mode transitions ─────────────────────────────────────────
  // Any touch wakes BROWSE; the idle hook's global listeners reset the timer.
  const wake = useCallback(() => {
    // Only the attract -> browse transition is a wake. Reporting every touch
    // here would double-count the strip taps and Home below. Read through a ref
    // rather than emitting inside the setMode updater — React may invoke that
    // updater twice, which would send the event twice.
    if (modeRef.current === 'attract') track('screensaver-wake');
    setMode((m) => (m === 'reading' ? m : 'browse'));
    idle.resetInactivityTimer();
  }, [idle, track]);

  // 30s of no interaction → back to the attract loop (full, un-filtered).
  useEffect(() => {
    if (idle.isIdle && idle.idleReason === 'inactivity') {
      setMode('attract');
      setSelectedCategory(null);
    }
  }, [idle.isIdle, idle.idleReason]);

  // ─── Step through the visible set (attract auto-advance) ──────────────────────
  const step = useCallback((dir: 1 | -1) => {
    setCurrentId((cur) => {
      const list = filteredItems;
      if (list.length === 0) return cur;
      const idx = list.findIndex((it) => it.id === cur);
      const ni = idx < 0 ? 0 : (idx + dir + list.length) % list.length;
      return list[ni].id;
    });
    setCycle((c) => c + 1);
  }, [filteredItems]);
  const advance = useCallback(() => step(1), [step]);

  // ─── Browse interactions ──────────────────────────────────────
  // Tapping a strip entry: standalone media shows in the stage; a document cover
  // opens the splitscreen reader.
  const handleStripTap = useCallback((index: number) => {
    if (index >= filteredItems.length) {
      const docIndex = index - filteredItems.length;
      setReadingDocIndex(docIndex);
      setMode('reading');
      // Opening a document is the deeper engagement, so it gets its own event.
      track('poi-open', { target: `document-${docIndex + 1}` });
    } else {
      const it = browseItems[index];
      if (it) setCurrentId(it.id);
      track('navigate', { target: `media-${index + 1}` });
    }
    idle.resetInactivityTimer();
  }, [filteredItems.length, browseItems, idle, track]);

  const handleActivity = useCallback(() => {
    idle.resetInactivityTimer();
  }, [idle]);

  // Home from BROWSE = leave the browse surface for the attract loop, the same
  // place the 30s inactivity timeout lands on (filter cleared with it). Touching
  // the screen again brings the strip straight back.
  const goHome = useCallback(() => {
    track('navigate', { target: 'home' });
    setMode('attract');
    setSelectedCategory(null);
    idle.resetInactivityTimer();
  }, [idle, track]);

  // ─── Heartbeat ────────────────────────────────────────────────
  const offHoursIdle =
    idle.isIdle && idle.idleReason !== 'inactivity';

  useEffect(() => {
    if (offHoursIdle) heartbeat.setStatus('idle');
    else if (playlist.isLoading) heartbeat.setStatus('loading');
    else if (playlist.error) heartbeat.setStatus('error');
    else heartbeat.setStatus('playing');
  }, [offHoursIdle, playlist.isLoading, playlist.error]);

  useEffect(() => {
    heartbeat.setCurrentContent(currentId || undefined);
  }, [currentId]);

  // ─── Error / loading ──────────────────────────────────────────
  const fullScreenMsg = (text: string) =>
    React.createElement(
      'div',
      {
        style: {
          position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
          backgroundColor: '#000', color: '#fff', display: 'flex',
          alignItems: 'center', justifyContent: 'center', fontSize: '18px', fontFamily: FONT,
        },
      },
      text
    );

  if (playlist.error) return fullScreenMsg('Failed to load media gallery');
  if (playlist.isLoading) return fullScreenMsg('Loading media…');

  // ─── Layout ───────────────────────────────────────────────────
  const isBrowse = mode === 'browse';

  const imageSec =
    stageItem && stageItem.duration && stageItem.duration > 0 ? stageItem.duration : DEFAULT_IMAGE_SEC;

  const containerStyle: React.CSSProperties = {
    position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
    backgroundColor, overflow: 'hidden',
    // Scope General Sans to this template (matches c-av02) via the cascading var.
    ['--app-font-family' as any]: "'General Sans', system-ui, -apple-system, sans-serif",
  };

  // ─── READING: splitscreen document reader ─────────────────────
  const readingDoc = documentGroups[readingDocIndex];
  if (mode === 'reading' && readingDoc) {
    return (
      <div style={containerStyle}>
        <DocumentViewer
          items={readingDoc.pages}
          backgroundColor="#ffffff"
          fit="contain"
          onActivity={handleActivity}
          homeTimeoutSec={config.documentHomeTimeoutSec}
          initialState="reading"
          initialDocIndex={0}
          onExit={() => setMode('browse')}
        />
        <IdleScreen isIdle={offHoursIdle} idle={config.idle} />
      </div>
    );
  }

  // ─── ATTRACT / BROWSE: carousel ───────────────────────────────
  // `cycle` is part of the key so re-showing the same item (a one-item attract
  // loop) still restarts it; that also makes it a self-transition, which reads
  // as a soft re-entry rather than a jump cut.
  const stageKey = (stageItem ? stageItem.id : 'none') + ':' + cycle;
  const stageTransition = reducedMotion ? 'none' : (config.transition || 'fade');
  const stageTransitionMs = Number.isFinite(Number(config.transitionDuration))
    ? Math.max(0, Number(config.transitionDuration))
    : 500;

  const stageWrapStyle: React.CSSProperties = {
    position: 'absolute', top: 0, left: 0, bottom: 0,
    right: isBrowse ? STRIP_WIDTH : 0,
    transition: reducedMotion ? 'none' : `right 340ms ${EASE}`,
  };

  return (
    <div style={containerStyle} onPointerDown={wake}>
      <div style={stageWrapStyle}>
        <StageTransition
          contentKey={stageKey}
          transition={stageTransition}
          durationMs={stageTransitionMs}
        >
          <MediaStage
            key={stageKey}
            item={stageItem}
            mode={isBrowse ? 'browse' : 'attract'}
            backgroundColor={backgroundColor}
            imageDurationSec={imageSec}
            documentScrollSpeed={config.documentScrollSpeed}
            audioEnabled={config.audioEnabled}
            videoLoop={carouselItems.length <= 1}
            reducedMotion={reducedMotion}
            disableImageScroll={true}
            captionOffset={isBrowse ? 0 : ATTRACT_CAPTION_OFFSET}
            onComplete={advance}
          />
        </StageTransition>
      </div>

      {/* Same house glyph, same corner, same size as the document reader's — the
          one control that means "leave what you're in". */}
      {isBrowse && <HomeButton onHome={goHome} label="Back to the loop" />}

      {isBrowse && browseItems.length > 0 && (
        <CarouselStrip
          items={browseItems}
          currentIndex={stripCurrentIndex}
          isVisible={true}
          thumbSize={THUMB_SIZE}
          cornerRadius={THUMB_RADIUS}
          fitAll
          documentFlags={documentFlags}
          onThumbnailTap={handleStripTap}
          onInteraction={handleActivity}
        />
      )}

      <IdleScreen isIdle={offHoursIdle} idle={config.idle} />
    </div>
  );
}

export { MediaBrowserTemplate };
export type { MediaBrowserTemplateProps };
