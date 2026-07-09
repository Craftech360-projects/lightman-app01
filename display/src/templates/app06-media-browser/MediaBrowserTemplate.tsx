import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { IdleScreen } from '@/components/core/IdleScreen';
import { MediaStage } from '@/components/interactive/MediaStage';
import { MediaRail, RAIL_WIDTH } from '@/components/interactive/MediaRail';
import { prefetchDocument } from '@/components/interactive/ScrollableDocument';
import { usePlaylist } from '@/hooks/usePlaylist';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { getMediaType } from '@/lib/mediaType';
import { wipro } from '@/lib/wiproTheme';
import type { MediaExplorerConfig } from '@/lib/types';

// ==========================================
// Types
// ==========================================

interface MediaBrowserTemplateProps {
  config: MediaExplorerConfig;
  instanceId: string;
}

type Mode = 'attract' | 'browse';

const FONT = wipro.fontBody;
const DEFAULT_IMAGE_SEC = 3;
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

// Admin stores the idle timeout in SECONDS (field "Idle Timeout (sec)", 5–120),
// but useIdleTimer expects milliseconds.
function normalizeInactivityMs(value: number | undefined): number {
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw <= 0) return 30000;
  return raw <= 600 ? raw * 1000 : raw; // small numbers are seconds
}

// ==========================================
// MediaBrowserTemplate
//   ATTRACT  → full-width auto-play loop; media centred edge-to-edge (no rail
//              space reserved) with media-aware progress.
//   BROWSE   → touch opens the rail's slot (stage eases in) and fades in the
//              filmstrip + controls.
//   30s of no touch returns to ATTRACT (useIdleTimer 'inactivity').
// ==========================================

function MediaBrowserTemplate(props: MediaBrowserTemplateProps) {
  useAppShell();
  const config = props.config;
  const backgroundColor = config.backgroundColor || '#fff';

  const [mode, setMode] = useState<Mode>('attract');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [cycle, setCycle] = useState(0); // bumps on auto-advance to restart same/looping media
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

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

  // ─── Derived items ────────────────────────────────────────────
  const filteredItems = useMemo(() => {
    if (!selectedCategory) return items;
    return items.filter((it) => it.metadata && it.metadata.category === selectedCategory);
  }, [items, selectedCategory]);

  const stageItem = useMemo(() => {
    if (items.length === 0) return null;
    return items.find((it) => it.id === currentId) || items[0];
  }, [items, currentId]);

  // Initialise / repair the current item once the playlist arrives.
  useEffect(() => {
    if (!currentId && items.length > 0) setCurrentId(items[0].id);
  }, [items, currentId]);

  // ─── Prefetch: warm caches so switching items doesn't re-show "Loading…" ─────
  // Images go to the browser's byte cache; PDFs/TIFFs are pre-decoded into the
  // shared page cache (one at a time, after a short beat) so opening any item is
  // instant instead of showing "Loading document…" on first view.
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
    setMode('browse');
    idle.resetInactivityTimer();
  }, [idle]);

  // 30s of no interaction → back to the attract loop (full, un-filtered).
  useEffect(() => {
    if (idle.isIdle && idle.idleReason === 'inactivity') {
      setMode('attract');
      setSelectedCategory(null);
    }
  }, [idle.isIdle, idle.idleReason]);

  // ─── Step through the visible set (attract auto-advance + browse prev/next) ─
  // In attract there is no category filter, so filteredItems == the full list.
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
  const handleSelect = useCallback((id: string) => {
    setCurrentId(id);
    idle.resetInactivityTimer();
  }, [idle]);

  const handleCategoryChange = useCallback((cat: string | null) => {
    setSelectedCategory(cat);
    const list = cat ? items.filter((it) => it.metadata && it.metadata.category === cat) : items;
    if (list.length) setCurrentId(list[0].id);
    idle.resetInactivityTimer();
  }, [items, idle]);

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
  const railW = RAIL_WIDTH;

  const imageSec =
    stageItem && stageItem.duration && stageItem.duration > 0 ? stageItem.duration : DEFAULT_IMAGE_SEC;

  const containerStyle: React.CSSProperties = {
    position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
    backgroundColor, overflow: 'hidden',
    // Scope General Sans to this template (matches c-av02) via the cascading var.
    ['--app-font-family' as any]: "'General Sans', system-ui, -apple-system, sans-serif",
  };
  // Attract: the stage spans the full width so the media is centred edge-to-edge
  // from the first frame — no space reserved for the rail. Browse: touch opens up
  // the rail's slot (the stage eases in) and the rail fades in beside it.
  const stageWrapStyle: React.CSSProperties = {
    position: 'absolute', top: 0, left: 0, bottom: 0,
    right: isBrowse ? railW : 0,
    transition: reducedMotion ? 'none' : `right 340ms ${EASE}`,
  };
  const railWrapStyle: React.CSSProperties = {
    position: 'absolute', top: 0, bottom: 0, right: 0, width: railW + 'px',
    opacity: isBrowse ? 1 : 0,
    transition: reducedMotion ? 'none' : `opacity 260ms ${EASE}`,
    pointerEvents: isBrowse ? 'auto' : 'none',
    zIndex: 5,
  };

  return (
    <div style={containerStyle} onPointerDown={wake}>
      <div style={stageWrapStyle}>
        <MediaStage
          key={(stageItem ? stageItem.id : 'none') + ':' + cycle}
          item={stageItem}
          mode={mode}
          backgroundColor={backgroundColor}
          imageDurationSec={imageSec}
          documentScrollSpeed={config.documentScrollSpeed}
          audioEnabled={config.audioEnabled}
          videoLoop={items.length <= 1}
          reducedMotion={reducedMotion}
          onComplete={advance}
        />
      </div>

      <div style={railWrapStyle}>
        <MediaRail
          items={filteredItems}
          categories={config.categories}
          selectedCategory={selectedCategory}
          currentId={stageItem ? stageItem.id : null}
          onSelect={handleSelect}
          onCategoryChange={handleCategoryChange}
          reducedMotion={reducedMotion}
        />
      </div>

      <IdleScreen isIdle={offHoursIdle} idle={config.idle} />
    </div>
  );
}

export { MediaBrowserTemplate };
export type { MediaBrowserTemplateProps };
