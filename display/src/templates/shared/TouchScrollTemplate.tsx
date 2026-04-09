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
  const scrollConfig = props.config;
  const normalizedFit = scrollConfig.fit === 'cover' || scrollConfig.fit === 'contain'
    ? scrollConfig.fit
    : 'contain';

  // Determine content mode: playlist-based or legacy contentUrl
  const usePlaylistMode = Boolean(scrollConfig.playlistId);

  // Legacy content URL mode
  const contentUrlTuple = useState<ScrollSection[]>([]);
  const urlContent = contentUrlTuple[0];
  const setUrlContent = contentUrlTuple[1];
  const urlLoadingTuple = useState(!usePlaylistMode);
  const urlLoading = urlLoadingTuple[0];
  const setUrlLoading = urlLoadingTuple[1];
  const urlErrorTuple = useState<string | null>(null);
  const urlError = urlErrorTuple[0];
  const setUrlError = urlErrorTuple[1];

  // Playlist mode
  const playlist = usePlaylist({
    playlistId: scrollConfig.playlistId || '',
    defaultDuration: 0, // not used for scroll
    shuffle: false,
    loop: false,
    enabled: usePlaylistMode,
    autoAdvance: false, // no auto-advance in scroll mode
  });

  const idle = useIdleTimer({
    enabled: Boolean((scrollConfig.idle && scrollConfig.idle.url) || scrollConfig.resetToFirstFrame),
    inactivityTimeout: scrollConfig.inactivityTimeout || 30000,
    hasContent: usePlaylistMode ? playlist.items.length > 0 : urlContent.length > 0,
    hasContentError: usePlaylistMode ? Boolean(playlist.error) : urlError !== null,
  });

  const { setStatus } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'touch-scroll',
    instanceId: props.instanceId,
  });

  // Legacy: fetch content from URL
  const loadUrlContent = useCallback(
    async () => {
      if (usePlaylistMode || !scrollConfig.contentUrl) return;
      try {
        setUrlLoading(true);
        setUrlError(null);
        const response = await fetchWithTimeout(
          scrollConfig.contentUrl,
          { method: 'GET', headers: { 'Content-Type': 'application/json' } },
          10000
        );
        if (!response.ok) {
          throw new Error('Failed to fetch content: ' + response.status);
        }
        const data = await response.json();
        if (Array.isArray(data)) {
          setUrlContent(data);
        } else {
          throw new Error('Invalid content format');
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load content';
        setUrlError(message);
      } finally {
        setUrlLoading(false);
      }
    },
    [scrollConfig.contentUrl, usePlaylistMode]
  );

  useEffect(() => {
    if (!usePlaylistMode) loadUrlContent();
  }, [loadUrlContent, usePlaylistMode]);

  // Convert playlist items to scroll sections
  let playlistSections: ScrollSection[] = [];
  if (usePlaylistMode) {
    playlistSections = playlist.items.map((item, i) => {
      return {
        id: item.id || String(i),
        type: item.type === 'video' ? 'video' : 'image',
        content: item.url,
        caption: undefined,
      } as ScrollSection;
    });
  }

  const sections = usePlaylistMode ? playlistSections : urlContent;
  const isLoading = usePlaylistMode ? playlist.isLoading : urlLoading;
  const hasError = usePlaylistMode ? Boolean(playlist.error) : urlError !== null;
  const errorMessage = usePlaylistMode
    ? (playlist.error ? playlist.error.message : '')
    : (urlError || '');

  useContentUpdates({
    onPlaylistUpdated: (playlistId) => {
      if (usePlaylistMode && playlistId === scrollConfig.playlistId) {
        playlist.refresh();
      }
    },
    onConfigUpdated: () => {
      if (!usePlaylistMode) loadUrlContent();
    },
  });

  useEffect(() => {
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
        fit={normalizedFit}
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
