import { useEffect, useState, useCallback } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { IdleScreen } from '@/components/core/IdleScreen';
import { TouchScroller } from '@/components/interactive/TouchScroller';
import { usePlaylist } from '@/hooks/usePlaylist';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { fetchWithTimeout } from '@/lib/api';
import { config } from '@/lib/config';
import type { TouchScrollConfig } from '@/lib/types';

// ==========================================
// Types
// ==========================================

interface ScrollSection {
  id: string;
  type: 'text' | 'image' | 'video' | 'heading';
  content: string;
  caption?: string;
  style?: Record<string, string>;
}

interface TouchScrollTemplateProps {
  config: TouchScrollConfig;
  instanceId: string;
}

// ==========================================
// TouchScrollTemplate
// ==========================================

function TouchScrollTemplate(props: TouchScrollTemplateProps) {
  useAppShell();
  var scrollConfig = props.config;

  // Determine content mode: playlist-based or legacy contentUrl
  var usePlaylistMode = Boolean(scrollConfig.playlistId);

  // Legacy content URL mode
  var contentUrlTuple = useState<ScrollSection[]>([]);
  var urlContent = contentUrlTuple[0];
  var setUrlContent = contentUrlTuple[1];
  var urlLoadingTuple = useState(!usePlaylistMode);
  var urlLoading = urlLoadingTuple[0];
  var setUrlLoading = urlLoadingTuple[1];
  var urlErrorTuple = useState<string | null>(null);
  var urlError = urlErrorTuple[0];
  var setUrlError = urlErrorTuple[1];

  // Playlist mode
  var playlist = usePlaylist({
    playlistId: scrollConfig.playlistId || '',
    defaultDuration: 0, // not used for scroll
    shuffle: false,
    loop: false,
    enabled: usePlaylistMode,
    autoAdvance: false, // no auto-advance in scroll mode
  });

  var idle = useIdleTimer({
    enabled: Boolean((scrollConfig.idle && scrollConfig.idle.url) || scrollConfig.resetToFirstFrame),
    inactivityTimeout: scrollConfig.inactivityTimeout || 30000,
    hasContent: usePlaylistMode ? playlist.items.length > 0 : urlContent.length > 0,
    hasContentError: usePlaylistMode ? Boolean(playlist.error) : urlError !== null,
  });

  var { setStatus } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'touch-scroll',
    instanceId: props.instanceId,
  });

  // Legacy: fetch content from URL
  var loadUrlContent = useCallback(
    async function () {
      if (usePlaylistMode || !scrollConfig.contentUrl) return;
      try {
        setUrlLoading(true);
        setUrlError(null);
        var response = await fetchWithTimeout(
          scrollConfig.contentUrl,
          { method: 'GET', headers: { 'Content-Type': 'application/json' } },
          10000
        );
        if (!response.ok) {
          throw new Error('Failed to fetch content: ' + response.status);
        }
        var data = await response.json();
        if (Array.isArray(data)) {
          setUrlContent(data);
        } else {
          throw new Error('Invalid content format');
        }
      } catch (err) {
        var message = err instanceof Error ? err.message : 'Failed to load content';
        setUrlError(message);
      } finally {
        setUrlLoading(false);
      }
    },
    [scrollConfig.contentUrl, usePlaylistMode]
  );

  useEffect(function () {
    if (!usePlaylistMode) loadUrlContent();
  }, [loadUrlContent, usePlaylistMode]);

  // Convert playlist items to scroll sections
  var playlistSections: ScrollSection[] = [];
  if (usePlaylistMode) {
    playlistSections = playlist.items.map(function (item, i) {
      return {
        id: item.id || String(i),
        type: item.type === 'video' ? 'video' : 'image',
        content: item.url,
        caption: undefined,
      } as ScrollSection;
    });
  }

  var sections = usePlaylistMode ? playlistSections : urlContent;
  var isLoading = usePlaylistMode ? playlist.isLoading : urlLoading;
  var hasError = usePlaylistMode ? Boolean(playlist.error) : urlError !== null;
  var errorMessage = usePlaylistMode
    ? (playlist.error ? playlist.error.message : '')
    : (urlError || '');

  useContentUpdates({
    onPlaylistUpdated: function (playlistId) {
      if (usePlaylistMode && playlistId === scrollConfig.playlistId) {
        playlist.refresh();
      }
    },
    onConfigUpdated: function () {
      if (!usePlaylistMode) loadUrlContent();
    },
  });

  useEffect(function () {
    if (isLoading) {
      setStatus('loading');
    } else if (hasError) {
      setStatus('error');
    } else {
      setStatus('playing');
    }
  }, [isLoading, hasError, setStatus]);

  if (isLoading) {
    return (
      <div style={{
        width: '100%', height: '100%', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: scrollConfig.backgroundColor || '#000',
        color: '#fff', fontSize: '2rem', fontFamily: 'system-ui',
      }}>
        Loading content...
      </div>
    );
  }

  if (hasError) {
    return (
      <div style={{
        width: '100%', height: '100%', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: scrollConfig.backgroundColor || '#000',
        color: '#f44', fontSize: '1.5rem', fontFamily: 'system-ui',
        textAlign: 'center', padding: '2rem',
      }}>
        <div>
          <div style={{ marginBottom: '1rem' }}>Error loading content</div>
          <div style={{ fontSize: '1rem', color: '#aaa' }}>{errorMessage}</div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative', overflow: 'hidden' }}>
      <TouchScroller
        content={sections}
        autoScroll={scrollConfig.autoScroll}
        autoScrollSpeed={scrollConfig.autoScrollSpeed}
        inactivityTimeout={scrollConfig.inactivityTimeout || 30000}
        onInteraction={idle.resetInactivityTimer}
        backgroundColor={scrollConfig.backgroundColor}
        fit={scrollConfig.fit}
        resetToFirstFrame={scrollConfig.resetToFirstFrame}
        isIdle={idle.isIdle}
      />
      {scrollConfig.idle && scrollConfig.idle.url && (
        <IdleScreen isIdle={idle.isIdle} idle={scrollConfig.idle} />
      )}
    </div>
  );
}

export { TouchScrollTemplate };
export type { TouchScrollTemplateProps };
