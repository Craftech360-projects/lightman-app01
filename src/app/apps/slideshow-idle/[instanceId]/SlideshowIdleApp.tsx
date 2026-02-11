'use client';

import { useEffect, useCallback } from 'react';
import { AppShell, useAppShell } from '@/components/core/AppShell';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import { ImageSlide } from '@/components/core/ImageSlide';
import { TransitionLayer } from '@/components/core/TransitionLayer';
import { IdleScreen } from '@/components/core/IdleScreen';
import { usePlaylist } from '@/hooks/usePlaylist';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { config } from '@/lib/config';
import type { SlideshowIdleConfig } from '@/lib/types';

// ==========================================
// SlideshowIdleContent - Inner component
// ==========================================

function SlideshowIdleContent() {
  var appShell = useAppShell();
  var slideshowConfig = appShell.config as SlideshowIdleConfig;

  var playlist = usePlaylist({
    playlistId: slideshowConfig.playlistId,
    defaultDuration: slideshowConfig.defaultDuration || 8,
    shuffle: slideshowConfig.shuffle || false,
    loop: slideshowConfig.loop !== undefined ? slideshowConfig.loop : true,
  });

  var idle = useIdleTimer({
    enabled: true,
    schedule: slideshowConfig.schedule,
    hasContent: playlist.items.length > 0,
    hasContentError: Boolean(playlist.error),
  });

  var { setStatus, setCurrentContent } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'slideshow-idle',
    instanceId: appShell.instanceId,
  });

  // Listen for content updates
  useContentUpdates({
    onPlaylistUpdated: function (playlistId) {
      if (playlistId === slideshowConfig.playlistId) {
        playlist.refresh();
      }
    },
  });

  // Update heartbeat status based on idle and playlist state
  useEffect(function () {
    if (idle.isIdle) {
      setStatus('idle');
    } else if (playlist.currentItem) {
      setStatus('playing');
      setCurrentContent(playlist.currentItem.id);
    } else if (playlist.isLoading) {
      setStatus('loading');
    } else {
      setStatus('idle');
    }
  }, [idle.isIdle, playlist.currentItem, playlist.isLoading, setStatus, setCurrentContent]);

  // Listen for WebSocket idle command via AppShell
  // When AppShell sets isIdle true (from command:idle), sync with useIdleTimer
  useEffect(function () {
    if (appShell.isIdle) {
      idle.deactivate('command');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appShell.isIdle]);

  // When AppShell says not idle (activate command), activate our timer too
  useEffect(function () {
    if (!appShell.isIdle && idle.isIdle && idle.idleReason === 'command') {
      idle.activate();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appShell.isIdle]);

  // Handle video ended (advance to next item)
  var handleVideoEnded = useCallback(function () {
    playlist.onItemComplete();
  }, [playlist.onItemComplete]);

  var handleError = useCallback(function (error: Error) {
    setStatus('error');
    appShell.send('error', { type: 'playback', message: error.message });
  }, [setStatus, appShell]);

  if (playlist.isLoading) return null; // AppShell shows loading
  if (!playlist.currentItem) return null;

  var currentItem = playlist.currentItem;
  var fit = slideshowConfig.fit || 'cover';
  var bg = slideshowConfig.backgroundColor || '#000';

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <TransitionLayer
        contentKey={currentItem.id + '-' + playlist.currentIndex}
        transition={slideshowConfig.transition || 'fade'}
        transitionDuration={slideshowConfig.transitionDuration || 800}
      >
        {currentItem.type === 'video' ? (
          <VideoPlayer
            src={currentItem.url}
            muted={true}
            fit={fit}
            backgroundColor={bg}
            loop={false}
            autoPlay={true}
            onEnded={handleVideoEnded}
            onError={handleError}
          />
        ) : (
          <ImageSlide
            src={currentItem.url}
            fit={fit}
            backgroundColor={bg}
          />
        )}
      </TransitionLayer>
      {slideshowConfig.idle && (
        <IdleScreen
          isIdle={idle.isIdle}
          idle={slideshowConfig.idle}
        />
      )}
    </div>
  );
}

// ==========================================
// SlideshowIdleApp - Exported client component
// ==========================================

interface SlideshowIdleAppProps {
  instanceId: string;
}

export function SlideshowIdleApp(props: SlideshowIdleAppProps) {
  return (
    <AppShell
      instanceId={props.instanceId}
      templateType="slideshow-idle"
      enableIdle={true}
    >
      <SlideshowIdleContent />
    </AppShell>
  );
}
