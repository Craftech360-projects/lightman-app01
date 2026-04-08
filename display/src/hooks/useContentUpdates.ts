'use client';

import { useEffect, useRef } from 'react';
import type { WSEvent, WSContentUpdated, WSPlaylistUpdated, WSConfigUpdated, AnyAppConfig } from '@/lib/types';
import { wsManager } from '@/lib/ws';

interface UseContentUpdatesOptions {
  enabled?: boolean;
  onContentUpdated?: (contentId: string, newUrl: string) => void;
  onPlaylistUpdated?: (playlistId: string) => void;
  onConfigUpdated?: (config: AnyAppConfig) => void;
}

export function useContentUpdates(options: UseContentUpdatesOptions) {
  const { enabled = true, onContentUpdated, onPlaylistUpdated, onConfigUpdated } = options;

  const onContentUpdatedRef = useRef(onContentUpdated);
  const onPlaylistUpdatedRef = useRef(onPlaylistUpdated);
  const onConfigUpdatedRef = useRef(onConfigUpdated);

  // Keep refs current
  useEffect(() => {
    onContentUpdatedRef.current = onContentUpdated;
    onPlaylistUpdatedRef.current = onPlaylistUpdated;
    onConfigUpdatedRef.current = onConfigUpdated;
  });

  useEffect(() => {
    if (!enabled) return;

    const handleContentUpdated = (event: WSEvent) => {
      const payload = event.payload as WSContentUpdated;
      if (onContentUpdatedRef.current && payload?.contentId && payload?.newUrl) {
        onContentUpdatedRef.current(payload.contentId, payload.newUrl);
      }
    };

    const handlePlaylistUpdated = (event: WSEvent) => {
      const payload = event.payload as WSPlaylistUpdated;
      if (onPlaylistUpdatedRef.current && payload?.playlistId) {
        onPlaylistUpdatedRef.current(payload.playlistId);
      }
    };

    const handleConfigUpdated = (event: WSEvent) => {
      const payload = event.payload as WSConfigUpdated;
      if (onConfigUpdatedRef.current && payload?.config) {
        onConfigUpdatedRef.current(payload.config);
      }
    };

    wsManager.on('content:updated', handleContentUpdated);
    wsManager.on('playlist:updated', handlePlaylistUpdated);
    wsManager.on('config:updated', handleConfigUpdated);

    return () => {
      wsManager.off('content:updated', handleContentUpdated);
      wsManager.off('playlist:updated', handlePlaylistUpdated);
      wsManager.off('config:updated', handleConfigUpdated);
    };
  }, [enabled]);
}
