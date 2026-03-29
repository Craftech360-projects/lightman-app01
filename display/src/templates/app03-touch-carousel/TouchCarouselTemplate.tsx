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
import { useCarouselInteraction } from '@/hooks/useCarouselInteraction';
import { CarouselStrip } from './CarouselStrip';
import { DocumentViewer } from './DocumentViewer';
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
  var isSlideshowMode = slideshowConfig.displayMode === 'slideshow';
  var isDocumentViewer = slideshowConfig.displayMode === 'document-viewer';

  var carousel = useCarouselInteraction({
    carouselTimeout: (slideshowConfig.carouselTimeout || 5) * 1000,
    inactivityTimeout: (slideshowConfig.inactivityTimeout || 30) * 1000,
  });

  var playlist = usePlaylist({
    playlistId: slideshowConfig.playlistId,
    defaultDuration: slideshowConfig.defaultDuration || 8,
    shuffle: slideshowConfig.shuffle || false,
    loop: slideshowConfig.loop !== undefined ? slideshowConfig.loop : true,
    autoAdvance: isDocumentViewer ? false : (isSlideshowMode ? true : carousel.isAutoPlaying),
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

  // Handle video ended — only advance if auto-playing
  var handleVideoEnded = useCallback(function () {
    if (isSlideshowMode || carousel.isAutoPlaying) {
      playlist.onItemComplete();
    }
  }, [carousel.isAutoPlaying, playlist.onItemComplete]);

  var handleError = useCallback(function (error: Error) {
    setStatus('error');
    appShell.send('error', { type: 'playback', message: error.message });
  }, [setStatus, appShell]);

  // Touch/click on main content → show carousel
  var handleContentTouch = useCallback(function () {
    carousel.showCarousel();
  }, [carousel.showCarousel]);

  // Thumbnail tap → jump to slide + reset carousel timer
  var handleThumbnailTap = useCallback(function (index: number) {
    playlist.goTo(index);
    carousel.resetCarouselTimer();
  }, [playlist.goTo, carousel.resetCarouselTimer]);

  // Document viewer activity handler (keeps idle timer alive)
  var handleDocActivity = useCallback(function () {
    if (hasIdle) idle.activate();
  }, [hasIdle, idle]);

  if (playlist.isLoading) return null; // AppShell shows loading

  var fit = slideshowConfig.fit || 'cover';
  var bg = slideshowConfig.backgroundColor || '#000';

  // Document Viewer mode: vertical pages with horizontal swipe between documents
  if (isDocumentViewer) {
    if (playlist.items.length === 0) return null;

    return (
      <div style={{ position: 'relative', width: '100%', height: '100%' }}>
        <DocumentViewer
          items={playlist.items}
          backgroundColor={bg}
          fit={fit}
          onActivity={handleDocActivity}
        />
        {hasIdle && slideshowConfig.idle && (
          <IdleScreen isIdle={idle.isIdle} idle={slideshowConfig.idle} />
        )}
      </div>
    );
  }

  if (!playlist.currentItem) return null;

  var currentItem = playlist.currentItem;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div
        style={{ width: '100%', height: '100%' }}
        onTouchStart={isSlideshowMode ? undefined : handleContentTouch}
        onMouseDown={isSlideshowMode ? undefined : handleContentTouch}
      >
        <TransitionLayer
          contentKey={currentItem.id + '-' + playlist.currentIndex}
          transition={slideshowConfig.transition || 'fade'}
          transitionDuration={slideshowConfig.transitionDuration || 800}
        >
          {currentItem.type === 'video' ? (
            <VideoPlayer
              src={currentItem.url}
              muted={false}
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
      </div>
      {hasIdle && slideshowConfig.idle && (
        <IdleScreen
          isIdle={idle.isIdle}
          idle={slideshowConfig.idle}
        />
      )}
      {!isSlideshowMode && (
        <CarouselStrip
          items={playlist.items}
          currentIndex={playlist.currentIndex}
          isVisible={carousel.isCarouselVisible}
          thumbSize={slideshowConfig.carouselHeight || 80}
          onThumbnailTap={handleThumbnailTap}
          onInteraction={carousel.resetCarouselTimer}
          onTouchActiveChange={carousel.setTouchActive}
        />
      )}
    </div>
  );
}

export { TouchCarouselTemplate };
export type { TouchCarouselTemplateProps };
