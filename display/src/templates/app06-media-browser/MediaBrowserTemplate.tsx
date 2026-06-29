import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { IdleScreen } from '@/components/core/IdleScreen';
import { MediaGallery } from '@/components/interactive/MediaGallery';
import { MediaViewer } from '@/components/interactive/MediaViewer';
import { usePlaylist } from '@/hooks/usePlaylist';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { getMediaType } from '@/lib/mediaType';
import type { MediaExplorerConfig } from '@/lib/types';

// ==========================================
// Types
// ==========================================

interface MediaBrowserTemplateProps {
  config: MediaExplorerConfig;
  instanceId: string;
}

// Admin stores the idle timeout in SECONDS (field "Idle Timeout (sec)", 5–120),
// but useIdleTimer expects milliseconds. Without this, a value like 30 would make
// the kiosk go idle after 30ms and constantly reset the preview to the first item.
function normalizeInactivityMs(value: number | undefined): number {
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw <= 0) return 30000;
  return raw <= 600 ? raw * 1000 : raw; // small numbers are seconds
}

// ==========================================
// MediaBrowserTemplate
// ==========================================

function MediaBrowserTemplate(props: MediaBrowserTemplateProps) {
  useAppShell();
  const explorerConfig = props.config;

  // previewId = item shown in the large preview (defaults to the first item)
  // viewerId  = item opened fullscreen (null = closed)
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  // ─── Hooks ────────────────────────────────────────────────────

  const playlist = usePlaylist({
    playlistId: explorerConfig.playlistId,
    defaultDuration: 5,
    shuffle: false,
    loop: false,
    enabled: true,
  });

  const idle = useIdleTimer({
    enabled: true,
    inactivityTimeout: normalizeInactivityMs(explorerConfig.inactivityTimeout),
    hasContent: playlist.items.length > 0,
    hasContentError: playlist.error !== null,
  });

  const heartbeat = useHeartbeat({
    deviceId: explorerConfig.deviceId,
    templateType: explorerConfig.templateType,
    instanceId: explorerConfig.instanceId,
    enabled: true,
  });

  useContentUpdates({
    enabled: true,
    onPlaylistUpdated: (playlistId) => {
      if (playlistId === explorerConfig.playlistId) {
        playlist.refresh();
      }
    },
  });

  // ─── Category filtering ───────────────────────────────────────

  const filteredItems = useMemo(() => {
    if (!selectedCategory) return playlist.items;
    return playlist.items.filter((item) => {
      const itemCategory = item.metadata && item.metadata.category;
      return itemCategory === selectedCategory;
    });
  }, [playlist.items, selectedCategory]);

  // The preview defaults to the first item, and falls back to it whenever the
  // current selection isn't in the (possibly category-filtered) list.
  const effectivePreviewId = useMemo(() => {
    if (previewId && filteredItems.some((item) => item.id === previewId)) {
      return previewId;
    }
    return filteredItems.length > 0 ? filteredItems[0].id : null;
  }, [previewId, filteredItems]);

  // ─── Update heartbeat status ──────────────────────────────────

  useEffect(() => {
    if (idle.isIdle) {
      heartbeat.setStatus('idle');
    } else if (playlist.isLoading) {
      heartbeat.setStatus('loading');
    } else if (playlist.error) {
      heartbeat.setStatus('error');
    } else {
      heartbeat.setStatus('playing');
    }
  }, [idle.isIdle, playlist.isLoading, playlist.error]);

  useEffect(() => {
    const current = viewerId || effectivePreviewId;
    heartbeat.setCurrentContent(current || undefined);
  }, [viewerId, effectivePreviewId]);

  // When the kiosk goes idle, drop back to the default (first item) preview
  // and close any open fullscreen viewer so it's fresh for the next visitor.
  useEffect(() => {
    if (idle.isIdle) {
      setViewerId(null);
      setPreviewId(null);
    }
  }, [idle.isIdle]);

  // ─── Selection handlers ───────────────────────────────────────

  const handleSelectPreview = useCallback((itemId: string) => {
    setPreviewId(itemId);
    idle.resetInactivityTimer();
  }, [idle]);

  const handleOpenViewer = useCallback((itemId: string) => {
    setViewerId(itemId);
    idle.resetInactivityTimer();
  }, [idle]);

  const handleViewerClose = useCallback(() => {
    setViewerId(null);
    idle.resetInactivityTimer();
  }, [idle]);

  const handleCategoryChange = useCallback((category: string | null) => {
    setSelectedCategory(category);
    setPreviewId(null);
    idle.resetInactivityTimer();
  }, [idle]);

  // ─── Error/loading states ─────────────────────────────────────

  if (playlist.error) {
    const errorStyle: React.CSSProperties = {
      position: 'fixed',
      top: 0,
      left: 0,
      width: '100vw',
      height: '100vh',
      backgroundColor: '#000',
      color: '#fff',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '18px',
      fontFamily: 'system-ui, -apple-system, sans-serif',
    };

    return React.createElement(
      'div',
      { style: errorStyle },
      'Failed to load media gallery'
    );
  }

  if (playlist.isLoading) {
    const loadingStyle: React.CSSProperties = {
      position: 'fixed',
      top: 0,
      left: 0,
      width: '100vw',
      height: '100vh',
      backgroundColor: '#000',
      color: '#fff',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '18px',
      fontFamily: 'system-ui, -apple-system, sans-serif',
    };

    return React.createElement(
      'div',
      { style: loadingStyle },
      'Loading media...'
    );
  }

  // ─── Main render ──────────────────────────────────────────────

  const backgroundColor = explorerConfig.backgroundColor || '#000';

  const containerStyle: React.CSSProperties = {
    position: 'fixed',
    top: 0,
    left: 0,
    width: '100vw',
    height: '100vh',
    backgroundColor,
    overflow: 'hidden',
  };

  // The fullscreen viewer (zoom/swipe) is only for images & videos — PDFs and
  // TIFFs scroll inline in the preview, so keep them out of the swipe set.
  const viewerItems = filteredItems.filter((item) => {
    const t = getMediaType(item);
    return t === 'image' || t === 'video';
  });

  return React.createElement(
    'div',
    { style: containerStyle },
    React.createElement(MediaGallery, {
      items: filteredItems,
      categories: explorerConfig.categories,
      selectedCategory: selectedCategory,
      previewId: effectivePreviewId,
      onSelectPreview: handleSelectPreview,
      onOpenPreview: handleOpenViewer,
      onCategoryChange: handleCategoryChange,
      backgroundColor,
      documentScrollSpeed: explorerConfig.documentScrollSpeed,
    }),
    viewerId && React.createElement(MediaViewer, {
      items: viewerItems,
      selectedItemId: viewerId,
      onClose: handleViewerClose,
    }),
    React.createElement(IdleScreen, {
      isIdle: idle.isIdle,
      idle: explorerConfig.idle,
    })
  );
}

export { MediaBrowserTemplate };
export type { MediaBrowserTemplateProps };
