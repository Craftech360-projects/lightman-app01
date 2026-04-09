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
import { CarouselStrip } from './CarouselStrip';
import { DocumentViewer } from './DocumentViewer';
import { config } from '@/lib/config';
import type { SlideshowConfig, PlaylistItem } from '@/lib/types';

// ==========================================
// Types
// ==========================================

interface TouchCarouselTemplateProps {
  config: SlideshowConfig;
  instanceId: string;
}

function captionFromItem(item: PlaylistItem, index: number): string {
  const metadata = (item.metadata || {}) as Record<string, unknown>;
  const candidates = [
    metadata.caption,
    metadata.title,
    metadata.name,
    metadata.contentName,
    metadata.documentCaption,
  ];

  for (let i = 0; i < candidates.length; i++) {
    const value = candidates[i];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }

  const rawName = item.url.split('?')[0].split('/').pop() || '';
  const withoutExt = rawName.replace(/\.[^.]+$/, '').trim();
  if (withoutExt.length > 0) {
    return decodeURIComponent(withoutExt).replace(/[_-]+/g, ' ');
  }

  return item.type === 'video' ? `Video ${index + 1}` : `Image ${index + 1}`;
}

// ==========================================
// TouchCarouselTemplate
// ==========================================

function TouchCarouselTemplate(props: TouchCarouselTemplateProps) {
  const appShell = useAppShell();
  const slideshowConfig = props.config;

  const hasIdle = slideshowConfig.idle && slideshowConfig.idle.url;
  const isSlideshowMode = slideshowConfig.displayMode === 'slideshow';
  const isDocumentViewer = slideshowConfig.displayMode === 'document-viewer';
  const isCarouselMode = !isSlideshowMode && !isDocumentViewer;
  const thumbSize = slideshowConfig.carouselHeight || 80;
  const carouselRailWidth = thumbSize + 56;

  const playlist = usePlaylist({
    playlistId: slideshowConfig.playlistId,
    defaultDuration: slideshowConfig.defaultDuration || 8,
    shuffle: slideshowConfig.shuffle || false,
    loop: slideshowConfig.loop !== undefined ? slideshowConfig.loop : true,
    autoAdvance: !isDocumentViewer,
  });

  const idleTimeout = config().idleTimeout || 300000;
  const idle = useIdleTimer({
    enabled: Boolean(hasIdle),
    schedule: slideshowConfig.schedule,
    inactivityTimeout: idleTimeout,
    hasContent: playlist.items.length > 0,
    hasContentError: Boolean(playlist.error),
  });

  const { setStatus, setCurrentContent } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'slideshow',
    instanceId: props.instanceId,
  });

  // Listen for content updates
  useContentUpdates({
    onPlaylistUpdated: (playlistId) => {
      if (playlistId === slideshowConfig.playlistId) {
        playlist.refresh();
      }
    },
  });

  // Update heartbeat based on playlist and idle state
  useEffect(() => {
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
  useEffect(() => {
    if (hasIdle && appShell.isIdle) {
      idle.deactivate('command');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appShell.isIdle]);

  // When AppShell says not idle (activate command), activate our timer too
  useEffect(() => {
    if (hasIdle && !appShell.isIdle && idle.isIdle && idle.idleReason === 'command') {
      idle.activate();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appShell.isIdle]);

  // Handle video ended
  const handleVideoEnded = useCallback(() => {
    playlist.onItemComplete();
  }, [playlist.onItemComplete]);

  const handleError = useCallback((error: Error) => {
    setStatus('error');
    appShell.send('error', { type: 'playback', message: error.message });
  }, [setStatus, appShell]);

  // Thumbnail tap → jump to slide
  const handleThumbnailTap = useCallback((index: number) => {
    playlist.goTo(index);
  }, [playlist.goTo]);

  const handlePrev = useCallback(function () {
    playlist.previous();
  }, [playlist.previous]);

  const handleNext = useCallback(function () {
    playlist.next();
  }, [playlist.next]);

  const handleCarouselInteraction = useCallback(() => {
    if (hasIdle) idle.activate();
  }, [hasIdle, idle]);

  // Document viewer activity handler (keeps idle timer alive)
  const handleDocActivity = useCallback(() => {
    if (hasIdle) idle.activate();
  }, [hasIdle, idle]);

  if (playlist.isLoading) return null; // AppShell shows loading

  const fit = slideshowConfig.fit || 'cover';
  const bg = slideshowConfig.backgroundColor || '#000';
  const rawDocumentHomeTimeout = Number(slideshowConfig.documentHomeTimeoutSec ?? 30);
  const documentHomeTimeoutSec = Math.max(
    5,
    Number.isFinite(rawDocumentHomeTimeout) ? rawDocumentHomeTimeout : 30
  );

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
          homeTimeoutSec={documentHomeTimeoutSec}
        />
        {hasIdle && slideshowConfig.idle && (
          <IdleScreen isIdle={idle.isIdle} idle={slideshowConfig.idle} />
        )}
      </div>
    );
  }

  if (!playlist.currentItem) return null;

  const currentItem = playlist.currentItem;
  const currentCaption = captionFromItem(currentItem, playlist.currentIndex);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div
        style={{
          width: isCarouselMode ? `calc(100% - ${carouselRailWidth}px)` : '100%',
          height: '100%',
        }}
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
        {isCarouselMode && currentCaption && (
          <div
            style={{
              position: 'absolute',
              left: 16,
              right: 16,
              bottom: 16,
              zIndex: 90,
              pointerEvents: 'none',
              padding: '10px 12px',
              borderRadius: 8,
              backgroundColor: 'rgba(0, 0, 0, 0.62)',
              color: '#fff',
              fontSize: 17,
              fontWeight: 500,
              lineHeight: 1.3,
              textShadow: '0 1px 2px rgba(0, 0, 0, 0.45)',
            }}
          >
            {currentCaption}
          </div>
        )}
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
          isVisible={true}
          thumbSize={thumbSize}
          onThumbnailTap={handleThumbnailTap}
          onInteraction={handleCarouselInteraction}
        />
      )}
      {!isSlideshowMode && (
        <>
          <button
            type="button"
            onClick={handlePrev}
            style={{
              position: 'fixed',
              left: 16,
              top: '50%',
              transform: 'translateY(-50%)',
              zIndex: 120,
              width: 56,
              height: 56,
              border: 'none',
              borderRadius: 28,
              backgroundColor: 'rgba(128, 128, 128, 0.7)',
              color: '#fff',
              fontSize: 34,
              lineHeight: 1,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 14px rgba(0, 0, 0, 0.35)',
            }}
            aria-label="Previous"
          >
            ‹
          </button>
          <button
            type="button"
            onClick={handleNext}
            style={{
              position: 'fixed',
              right: isCarouselMode ? carouselRailWidth + 16 : 16,
              top: '50%',
              transform: 'translateY(-50%)',
              zIndex: 120,
              width: 56,
              height: 56,
              border: 'none',
              borderRadius: 28,
              backgroundColor: 'rgba(128, 128, 128, 0.7)',
              color: '#fff',
              fontSize: 34,
              lineHeight: 1,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 14px rgba(0, 0, 0, 0.35)',
            }}
            aria-label="Next"
          >
            ›
          </button>
        </>
      )}
    </div>
  );
}

export { TouchCarouselTemplate };
export type { TouchCarouselTemplateProps };
