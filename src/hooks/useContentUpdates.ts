'use client';

import { useEffect, useCallback, useRef } from 'react';
import type { WSEvent, WSContentUpdated, WSPlaylistUpdated, WSConfigUpdated, AnyAppConfig } from '@/lib/types';
import { wsManager } from '@/lib/ws';

interface UseContentUpdatesOptions {
  enabled?: boolean;
  onContentUpdated?: (contentId: string, newUrl: string) => void;
  onPlaylistUpdated?: (playlistId: string) => void;
  onConfigUpdated?: (config: AnyAppConfig) => void;
}

export function useContentUpdates(options: UseContentUpdatesOptions) {
  var { enabled = true, onContentUpdated, onPlaylistUpdated, onConfigUpdated } = options;

  var onContentUpdatedRef = useRef(onContentUpdated);
  var onPlaylistUpdatedRef = useRef(onPlaylistUpdated);
  var onConfigUpdatedRef = useRef(onConfigUpdated);

  // Keep refs current
  useEffect(function() {
    onContentUpdatedRef.current = onContentUpdated;
    onPlaylistUpdatedRef.current = onPlaylistUpdated;
    onConfigUpdatedRef.current = onConfigUpdated;
  });

  useEffect(function() {
    if (!enabled) return;

    function handleContentUpdated(event: WSEvent) {
      var payload = event.payload as WSContentUpdated;
      if (onContentUpdatedRef.current && payload && payload.contentId && payload.newUrl) {
        onContentUpdatedRef.current(payload.contentId, payload.newUrl);
      }
    }

    function handlePlaylistUpdated(event: WSEvent) {
      var payload = event.payload as WSPlaylistUpdated;
      if (onPlaylistUpdatedRef.current && payload && payload.playlistId) {
        onPlaylistUpdatedRef.current(payload.playlistId);
      }
    }

    function handleConfigUpdated(event: WSEvent) {
      var payload = event.payload as WSConfigUpdated;
      if (onConfigUpdatedRef.current && payload && payload.config) {
        onConfigUpdatedRef.current(payload.config);
      }
    }

    wsManager.on('content:updated', handleContentUpdated);
    wsManager.on('playlist:updated', handlePlaylistUpdated);
    wsManager.on('config:updated', handleConfigUpdated);

    return function() {
      wsManager.off('content:updated', handleContentUpdated);
      wsManager.off('playlist:updated', handlePlaylistUpdated);
      wsManager.off('config:updated', handleConfigUpdated);
    };
  }, [enabled]);
}
