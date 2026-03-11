import { useEffect, useCallback } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import { ImageSlide } from '@/components/core/ImageSlide';
import { TransitionLayer } from '@/components/core/TransitionLayer';
import { IdleScreen } from '@/components/core/IdleScreen';
import { usePlaylist } from '@/hooks/usePlaylist';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { config } from '@/lib/config';
import type { SlideshowConfig } from '@/lib/types';

// ==========================================
// Types
// ==========================================

interface TouchCarouselTemplateProps {
  config: SlideshowConfig;
  instanceId: string;
}

// ==========================================
// TouchCarouselTemplate
// ==========================================

function TouchCarouselTemplate(props: TouchCarouselTemplateProps) {
  var appShell = useAppShell();
  var slideshowConfig = props.config;

  var hasIdle = slideshowConfig.idle && slideshowConfig.idle.url;

  var playlist = usePlaylist({
    playlistId: slideshowConfig.playlistId,
    defaultDuration: slideshowConfig.defaultDuration || 8,
    shuffle: slideshowConfig.shuffle || false,
    loop: slideshowConfig.loop !== undefined ? slideshowConfig.loop : true,
  });

  var idleTimeout = config().idleTimeout || 300000;
  var idle = useIdleTimer({
    enabled: Boolean(hasIdle),
    schedule: slideshowConfig.schedule,
    inactivityTimeout: idleTimeout,
    hasContent: playlist.items.length > 0,
    hasContentError: Boolean(playlist.error),
  });

  var { setStatus, setCurrentContent } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'slideshow',
    instanceId: props.instanceId,
  });

  // Listen for content updates
  useContentUpdates({
    onPlaylistUpdated: function (playlistId) {
      if (playlistId === slideshowConfig.playlistId) {
        playlist.refresh();
      }
    },
  });

  // Update heartbeat based on playlist and idle state
  useEffect(function () {
    if (hasIdle && idle.isIdle) {
      setStatus('idle');
    } else if (playlist.currentItem) {
      setStatus('playing');
      setCurrentContent(playlist.currentItem.id);
    } else if (playlist.isLoading) {
      setStatus('loading');
    } else {
      setStatus('idle');
    }
  }, [hasIdle, idle.isIdle, playlist.currentItem, playlist.isLoading, setStatus, setCurrentContent]);

  // Listen for WebSocket idle command via AppShell
  useEffect(function () {
    if (hasIdle && appShell.isIdle) {
      idle.deactivate('command');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appShell.isIdle]);

  // When AppShell says not idle (activate command), activate our timer too
  useEffect(function () {
    if (hasIdle && !appShell.isIdle && idle.isIdle && idle.idleReason === 'command') {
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
      {hasIdle && slideshowConfig.idle && (
        <IdleScreen
          isIdle={idle.isIdle}
          idle={slideshowConfig.idle}
        />
      )}
    </div>
  );
}

export { TouchCarouselTemplate };
export type { TouchCarouselTemplateProps };
