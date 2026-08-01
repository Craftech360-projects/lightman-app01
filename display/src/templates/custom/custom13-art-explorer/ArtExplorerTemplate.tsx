import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { IdleScreen } from '@/components/core/IdleScreen';
import { DocumentViewer, groupIntoDocuments } from '@/components/interactive/DocumentViewer';
import { prefetchDocument } from '@/components/interactive/ScrollableDocument';
import { usePlaylist } from '@/hooks/usePlaylist';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { getMediaType } from '@/lib/mediaType';
import type { PlaylistItem } from '@/lib/types';
import { T, FONT_BODY, uiScale, prefersReducedMotion } from './tokens';
import { GalleryGrid } from './GalleryGrid';
import type { GridEntry } from './GalleryGrid';
import { PhotoViewer } from './PhotoViewer';
import { VideoViewer } from './VideoViewer';
import { AttractLoop } from './AttractLoop';
import { HomeButton } from './ViewerChrome';
import type { ArtExplorerConfig } from './types';

// ==========================================
// ArtExplorerTemplate (custom13) — editorial revamp of app06-media-browser.
//
//   ATTRACT  → full-screen auto-play loop over the standalone media.
//   GRID     → touch opens a browsable grid of type-aware cards + category chips.
//   PHOTO    → immersive zoomable photo (swipe prev/next within the photo set).
//   VIDEO    → immersive video with a full transport bar (contain, no crop).
//   READING  → the existing splitscreen DocumentViewer for a tapped document.
//   30s of no touch anywhere returns to ATTRACT (useIdleTimer 'inactivity').
//
// Reuses app06's proven building blocks (MediaStage attract logic via AttractLoop,
// DocumentViewer, VideoPlayer, the media-type helpers, playlist/idle/heartbeat
// hooks) — only the browse home and the photo/video detail surfaces are new.
// ==========================================

interface Props {
  config: ArtExplorerConfig;
  instanceId: string;
}

type Mode = 'attract' | 'grid' | 'photo' | 'video' | 'reading';

const DEFAULT_IMAGE_SEC = 5;

// Items carrying a documentIndex are pages of a multi-page document; everything
// else is standalone carousel media. (Mirrors MediaBrowserTemplate.)
function hasDocumentIndex(item: PlaylistItem): boolean {
  const di = item.metadata?.documentIndex;
  return di !== undefined && di !== null;
}

// Admin stores idle timeout in SECONDS (5–120); useIdleTimer wants ms.
function normalizeInactivityMs(value: number | undefined): number {
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw <= 0) return 30000;
  return raw <= 600 ? raw * 1000 : raw;
}

function categoryOf(item: PlaylistItem): string | null {
  const c = (item.metadata as Record<string, unknown> | undefined)?.category;
  return typeof c === 'string' && c.trim() ? c.trim() : null;
}

export function ArtExplorerTemplate({ config, instanceId }: Props) {
  useAppShell();
  // The theme ground wins over config.backgroundColor: every surface in this
  // template (cards, grid, viewers) is painted from T, so honouring an arbitrary
  // config colour here would only tint the outermost container and leave the
  // light surfaces on top — which is exactly what made the seed's '#1a1a2e'
  // look like it did nothing. Drop backgroundColor from the app config.
  const backgroundColor = T.paper;

  const [mode, setMode] = useState<Mode>('attract');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [attractIndex, setAttractIndex] = useState(0);
  const [attractCycle, setAttractCycle] = useState(0);
  const [photoIndex, setPhotoIndex] = useState(0);        // index into the photo-only set
  const [videoItem, setVideoItem] = useState<PlaylistItem | null>(null);
  const [readingDocIndex, setReadingDocIndex] = useState<number>(-1); // grouped-doc index, -1 = none
  const [singlePageDoc, setSinglePageDoc] = useState<PlaylistItem | null>(null); // standalone PDF/TIFF

  const [scale, setScale] = useState<number>(() => uiScale());
  const reducedMotion = useMemo(() => prefersReducedMotion(), []);

  // Recompute the fluid 4K scale on resize/rotate.
  useEffect(() => {
    const onResize = () => setScale(uiScale());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // ─── Hooks ────────────────────────────────────────────────────
  const playlist = usePlaylist({
    playlistId: config.playlistId,
    defaultDuration: DEFAULT_IMAGE_SEC,
    shuffle: false,
    loop: true,
    enabled: true,
    autoAdvance: false, // AttractLoop drives advancement per media type.
  });
  const items = playlist.items;

  const idle = useIdleTimer({
    enabled: true,
    inactivityTimeout: normalizeInactivityMs(config.inactivityTimeout),
    hasContent: items.length > 0,
    hasContentError: playlist.error !== null,
  });

  const heartbeat = useHeartbeat({
    deviceId: config.deviceId || '',
    templateType: config.templateType || 'custom13-art-explorer',
    instanceId: config.instanceId || instanceId,
    enabled: true,
  });

  useContentUpdates({
    enabled: true,
    onPlaylistUpdated: (playlistId) => {
      if (playlistId === config.playlistId) playlist.refresh();
    },
  });

  // ─── Split content: standalone media vs. grouped documents ───────────────────
  const standaloneItems = useMemo(() => items.filter((it) => !hasDocumentIndex(it)), [items]);
  const documentGroups = useMemo(
    () => groupIntoDocuments(items.filter(hasDocumentIndex)),
    [items]
  );

  // Category chips: config-provided, else derived from item metadata.
  const categories = useMemo(() => {
    if (config.categories && config.categories.length) return config.categories;
    const set = new Set<string>();
    for (const it of standaloneItems) { const c = categoryOf(it); if (c) set.add(c); }
    return Array.from(set);
  }, [config.categories, standaloneItems]);

  // Filtered standalone media for the current category.
  const filteredMedia = useMemo(() => {
    if (!selectedCategory) return standaloneItems;
    return standaloneItems.filter((it) => categoryOf(it) === selectedCategory);
  }, [standaloneItems, selectedCategory]);

  // Grid entries: standalone media first, then one cover per document.
  const gridEntries: GridEntry[] = useMemo(() => [
    ...filteredMedia.map((item) => ({ item, isDocument: false })),
    ...documentGroups.map((g) => ({ item: g.pages[0], isDocument: true })),
  ], [filteredMedia, documentGroups]);

  // Photo-only subset (for swipe prev/next in the PhotoViewer), taken from the
  // filtered media so navigation stays within what the visitor is browsing.
  const photoItems = useMemo(
    () => filteredMedia.filter((it) => getMediaType(it) === 'image'),
    [filteredMedia]
  );

  // Attract steps over ALL standalone media (unfiltered), edge-to-edge.
  const attractItem = standaloneItems.length ? standaloneItems[attractIndex % standaloneItems.length] : null;

  // ─── Prefetch: warm image + document caches (as app06 does). ─────────────────
  useEffect(() => {
    if (items.length === 0) return;
    let cancelled = false;
    for (const it of items) {
      if (getMediaType(it) === 'image') { const im = new Image(); im.src = it.url; }
    }
    const docs = items.filter((it) => { const t = getMediaType(it); return t === 'pdf' || t === 'tiff'; });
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
  const wake = useCallback(() => {
    setMode((m) => (m === 'attract' ? 'grid' : m));
    idle.resetInactivityTimer();
  }, [idle]);

  const handleActivity = useCallback(() => { idle.resetInactivityTimer(); }, [idle]);

  // 30s of no interaction → back to the attract loop (unfiltered).
  useEffect(() => {
    if (idle.isIdle && idle.idleReason === 'inactivity') {
      setMode('attract');
      setSelectedCategory(null);
    }
  }, [idle.isIdle, idle.idleReason]);

  // Attract auto-advance: step to the next standalone item.
  const advanceAttract = useCallback(() => {
    setAttractIndex((i) => (standaloneItems.length ? (i + 1) % standaloneItems.length : 0));
    setAttractCycle((c) => c + 1);
  }, [standaloneItems.length]);

  // ─── Open a grid entry into the right detail surface. ─────────────────────────
  const openEntry = useCallback((index: number) => {
    idle.resetInactivityTimer();
    const entry = gridEntries[index];
    if (!entry) return;
    if (entry.isDocument) {
      // Map the tapped document cover to its group index.
      const docIdx = index - filteredMedia.length;
      setSinglePageDoc(null);
      setReadingDocIndex(Math.max(0, docIdx));
      setMode('reading');
      return;
    }
    const kind = getMediaType(entry.item);
    if (kind === 'video') {
      setVideoItem(entry.item);
      setMode('video');
    } else if (kind === 'pdf' || kind === 'tiff') {
      // A standalone (non-grouped) document opens the reader with a single page.
      setReadingDocIndex(-1);
      setSinglePageDoc(entry.item);
      setMode('reading');
    } else {
      const pIdx = photoItems.findIndex((p) => p.id === entry.item.id);
      setPhotoIndex(pIdx < 0 ? 0 : pIdx);
      setMode('photo');
    }
  }, [gridEntries, filteredMedia.length, photoItems, idle]);

  const backToGrid = useCallback(() => {
    setMode('grid');
    setSinglePageDoc(null);
    setReadingDocIndex(-1);
    setVideoItem(null);
    idle.resetInactivityTimer();
  }, [idle]);

  // ─── Heartbeat status ─────────────────────────────────────────
  const offHoursIdle = idle.isIdle && idle.idleReason !== 'inactivity';
  useEffect(() => {
    if (offHoursIdle) heartbeat.setStatus('idle');
    else if (playlist.isLoading) heartbeat.setStatus('loading');
    else if (playlist.error) heartbeat.setStatus('error');
    else heartbeat.setStatus('playing');
  }, [offHoursIdle, playlist.isLoading, playlist.error]);

  // ─── Loading / error ──────────────────────────────────────────
  const fullMsg = (text: string) => (
    <div style={{
      position: 'fixed', inset: 0, backgroundColor: T.paper, color: T.ink,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 18, ['--app-font-family' as string]: FONT_BODY,
    }}>{text}</div>
  );
  if (playlist.error) return fullMsg('Failed to load gallery');
  if (playlist.isLoading) return fullMsg('Loading gallery…');

  const containerStyle: React.CSSProperties = {
    position: 'fixed', inset: 0, backgroundColor, overflow: 'hidden',
    // The warm ground carries a vertical gradient (matching custom01); the grey
    // ground is a flat fill and leaves this undefined.
    ...(T.gradient ? { backgroundImage: T.gradient } : null),
    // Body defaults to General Sans; headings opt back into Cabinet Grotesk.
    ['--app-font-family' as string]: FONT_BODY,
  };

  const galleryTitle = config.name || 'Gallery';
  const imageSec = attractItem?.duration && attractItem.duration > 0 ? attractItem.duration : DEFAULT_IMAGE_SEC;
  const attractTransition = config.transition || 'fade';
  const attractTransitionMs = Number.isFinite(Number(config.transitionDuration))
    ? Math.max(0, Number(config.transitionDuration))
    : 600;

  // Resolve the document(s) to read.
  const readingPages: PlaylistItem[] | null =
    singlePageDoc ? [singlePageDoc]
    : (readingDocIndex >= 0 && documentGroups[readingDocIndex]) ? documentGroups[readingDocIndex].pages
    : null;

  return (
    <div style={containerStyle} onPointerDown={mode === 'attract' ? wake : undefined}>
      {mode === 'attract' && (
        <AttractLoop
          item={attractItem}
          cycle={attractCycle}
          backgroundColor={backgroundColor}
          imageDurationSec={imageSec}
          documentScrollSpeed={config.documentScrollSpeed}
          videoLoop={standaloneItems.length <= 1}
          reducedMotion={reducedMotion}
          scale={scale}
          transition={attractTransition}
          transitionMs={attractTransitionMs}
          onComplete={advanceAttract}
        />
      )}

      {mode === 'grid' && (
        <GalleryGrid
          title={galleryTitle}
          entries={gridEntries}
          categories={categories}
          selectedCategory={selectedCategory}
          onSelectCategory={(c) => { setSelectedCategory(c); handleActivity(); }}
          onOpen={openEntry}
          onActivity={handleActivity}
          scale={scale}
          columns={config.gridColumns}
        />
      )}

      {mode === 'photo' && (
        <PhotoViewer
          items={photoItems}
          index={photoIndex}
          scale={scale}
          onIndex={(i) => { setPhotoIndex(i); handleActivity(); }}
          onBack={backToGrid}
          onActivity={handleActivity}
        />
      )}

      {mode === 'video' && videoItem && (
        <VideoViewer
          item={videoItem}
          scale={scale}
          audioEnabled={config.audioEnabled}
          onBack={backToGrid}
          onActivity={handleActivity}
        />
      )}

      {mode === 'reading' && readingPages && (
        <DocumentViewer
          items={readingPages}
          backgroundColor={T.surface}
          fit="contain"
          onActivity={handleActivity}
          homeTimeoutSec={config.documentHomeTimeoutSec}
          initialState="reading"
          initialDocIndex={0}
          onExit={backToGrid}
          pageBorder={T.line}
          renderHome={(exit) => <HomeButton scale={scale} onHome={exit} />}
        />
      )}

      <IdleScreen isIdle={offHoursIdle} idle={config.idle} />
    </div>
  );
}
