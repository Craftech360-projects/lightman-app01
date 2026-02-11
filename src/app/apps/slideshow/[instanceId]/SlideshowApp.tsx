'use client';

import { useEffect, useCallback } from 'react';
import { AppShell, useAppShell } from '@/components/core/AppShell';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import { ImageSlide } from '@/components/core/ImageSlide';
import { TransitionLayer } from '@/components/core/TransitionLayer';
import { usePlaylist } from '@/hooks/usePlaylist';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { config } from '@/lib/config';
import type { SlideshowConfig } from '@/lib/types';

// ==========================================
// SlideshowContent - Inner component
// ==========================================

function SlideshowContent() {
  var appShell = useAppShell();
  var slideshowConfig = appShell.config as SlideshowConfig;

  var playlist = usePlaylist({
    playlistId: slideshowConfig.playlistId,
    defaultDuration: slideshowConfig.defaultDuration || 8,
    shuffle: slideshowConfig.shuffle || false,
    loop: slideshowConfig.loop !== undefined ? slideshowConfig.loop : true,
  });

  var { setStatus, setCurrentContent } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'slideshow',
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

  // Update heartbeat based on playlist state
  useEffect(function () {
    if (playlist.currentItem) {
      setStatus('playing');
      setCurrentContent(playlist.currentItem.id);
    } else if (playlist.isLoading) {
      setStatus('loading');
    } else {
      setStatus('idle');
    }
  }, [playlist.currentItem, playlist.isLoading, setStatus, setCurrentContent]);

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
  );
}

// ==========================================
// SlideshowApp - Exported client component
// ==========================================

interface SlideshowAppProps {
  instanceId: string;
}

export function SlideshowApp(props: SlideshowAppProps) {
  return (
    <AppShell
      instanceId={props.instanceId}
      templateType="slideshow"
      enableIdle={false}
    >
      <SlideshowContent />
    </AppShell>
  );
}
