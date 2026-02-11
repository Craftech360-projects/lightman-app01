'use client';

import { useEffect, useCallback } from 'react';
import { AppShell, useAppShell } from '@/components/core/AppShell';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import { ImageSlide } from '@/components/core/ImageSlide';
import { TransitionLayer } from '@/components/core/TransitionLayer';
import { IdleScreen } from '@/components/core/IdleScreen';
import { usePlaylist } from '@/hooks/usePlaylist';
import { useProximity } from '@/hooks/useMqtt';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { config } from '@/lib/config';
import type { ProximityConfig } from '@/lib/types';

// ==========================================
// ProximityContent - Inner component
// ==========================================

function ProximityContent() {
  var appShell = useAppShell();
  var cfg = appShell.config as ProximityConfig;

  var proximity = useProximity({
    controllerId: cfg.controllerId,
    activationDistance: cfg.activationDistance,
    deactivationDelay: cfg.deactivationDelay,
  });

  var playlist = usePlaylist({
    playlistId: cfg.playlistId || '',
    defaultDuration: 5,
    shuffle: false,
    loop: true,
    enabled: cfg.contentType === 'slideshow',
  });

  var { setStatus, setCurrentContent } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'proximity',
    instanceId: appShell.instanceId,
  });

  // Listen for playlist updates via WebSocket
  useContentUpdates({
    onPlaylistUpdated: function (playlistId) {
      if (cfg.contentType === 'slideshow' && playlistId === cfg.playlistId) {
        playlist.refresh();
      }
    },
  });

  // ---- Update heartbeat based on presence ----
  useEffect(function () {
    if (proximity.isPresent) {
      setStatus('playing');
      if (cfg.contentType === 'video' && cfg.videoUrl) {
        setCurrentContent(cfg.videoUrl);
      } else if (cfg.contentType === 'image' && cfg.imageUrl) {
        setCurrentContent(cfg.imageUrl);
      } else if (cfg.contentType === 'slideshow' && playlist.currentItem) {
        setCurrentContent(playlist.currentItem.id);
      } else {
        setCurrentContent(undefined);
      }
    } else {
      setStatus('idle');
      setCurrentContent(undefined);
    }
  }, [
    proximity.isPresent,
    cfg.contentType,
    cfg.videoUrl,
    cfg.imageUrl,
    playlist.currentItem,
    setStatus,
    setCurrentContent,
  ]);

  // ---- Callbacks ----

  var handleVideoEnded = useCallback(function () {
    // Video is set to loop, so this rarely fires
  }, []);

  var handleVideoError = useCallback(function (error: Error) {
    setStatus('error');
    appShell.send('error', { type: 'playback', message: error.message });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setStatus]);

  var handleItemComplete = useCallback(function () {
    playlist.onItemComplete();
  }, [playlist.onItemComplete]);

  // ---- Styles ----

  var containerStyle: React.CSSProperties = {
    position: 'relative',
    width: '100%',
    height: '100%',
    backgroundColor: cfg.backgroundColor || '#000',
    overflow: 'hidden',
    transform: 'translateZ(0)',
  };

  var contentLayerStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    opacity: proximity.isPresent ? 1 : 0,
    transition: 'opacity 600ms ease-in-out',
    pointerEvents: proximity.isPresent ? 'auto' : 'none',
    zIndex: proximity.isPresent ? 5 : 1,
    transform: 'translateZ(0)',
  };

  // ---- Render active content based on contentType ----

  var renderActiveContent = function () {
    if (cfg.contentType === 'video' && cfg.videoUrl) {
      return (
        <VideoPlayer
          src={cfg.videoUrl}
          muted={true}
          fit={cfg.fit || 'cover'}
          backgroundColor={cfg.backgroundColor || '#000'}
          loop={true}
          autoPlay={true}
          onEnded={handleVideoEnded}
          onError={handleVideoError}
        />
      );
    }

    if (cfg.contentType === 'image' && cfg.imageUrl) {
      return (
        <ImageSlide
          src={cfg.imageUrl}
          fit={cfg.fit || 'cover'}
          backgroundColor={cfg.backgroundColor || '#000'}
        />
      );
    }

    if (cfg.contentType === 'slideshow' && playlist.currentItem) {
      var currentItem = playlist.currentItem;
      return (
        <TransitionLayer
          contentKey={currentItem.id + '-' + playlist.currentIndex}
          transition="fade"
          transitionDuration={500}
        >
          {currentItem.type === 'video' ? (
            <VideoPlayer
              src={currentItem.url}
              muted={true}
              fit={cfg.fit || 'cover'}
              backgroundColor={cfg.backgroundColor || '#000'}
              loop={false}
              autoPlay={true}
              onEnded={handleItemComplete}
              onError={handleVideoError}
            />
          ) : (
            <ImageSlide
              src={currentItem.url}
              fit={cfg.fit || 'cover'}
              backgroundColor={cfg.backgroundColor || '#000'}
            />
          )}
        </TransitionLayer>
      );
    }

    return null;
  };

  // ---- Render ----

  return (
    <div style={containerStyle}>
      {/* Active content layer - fades in/out based on presence */}
      <div style={contentLayerStyle}>
        {renderActiveContent()}
      </div>

      {/* Idle screen overlay */}
      {cfg.idle && (
        <IdleScreen
          isIdle={!proximity.isPresent}
          idle={cfg.idle}
        />
      )}
    </div>
  );
}

// ==========================================
// ProximityApp - Exported client component
// ==========================================

interface ProximityAppProps {
  instanceId: string;
}

export function ProximityApp(props: ProximityAppProps) {
  return (
    <AppShell
      instanceId={props.instanceId}
      templateType="proximity"
    >
      <ProximityContent />
    </AppShell>
  );
}
