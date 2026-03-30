import { useEffect, useState } from 'react';
import { useAppShell } from '@/components/core/AppShell';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import { ImageSlide } from '@/components/core/ImageSlide';
import { TransitionLayer } from '@/components/core/TransitionLayer';
import { usePlaylist } from '@/hooks/usePlaylist';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useContentUpdates } from '@/hooks/useContentUpdates';
import { useExhibitSync } from '@/hooks/useExhibitSync';
import type { MultiScreenConfig } from '@/lib/types';

// ==========================================
// Types
// ==========================================

interface MultiScreenTemplateProps {
  config: MultiScreenConfig;
  instanceId: string;
}

// ==========================================
// MultiScreenTemplate
// ==========================================

export function MultiScreenTemplate(props: MultiScreenTemplateProps) {
  useAppShell();
  var cfg = props.config;
  var exhibitId = cfg.exhibitId;
  var screenIndex = cfg.screenIndex;
  var totalScreens = cfg.totalScreens;
  var contentType = cfg.contentType;
  var videoUrl = cfg.videoUrl || '';
  var imageUrl = cfg.imageUrl || '';
  var playlistId = cfg.playlistId || '';
  var fit = cfg.fit || 'cover';
  var backgroundColor = cfg.backgroundColor || '#000';

  var sync = useExhibitSync({ exhibitId, screenIndex, totalScreens, enabled: true });
  var isLeader = sync.isLeader;
  var sendSync = sync.sendSync;
  var lastSync = sync.lastSync;

  var debugTuple = useState(false);
  var debugMode = debugTuple[0];
  var setDebugMode = debugTuple[1];

  useEffect(function () {
    var params = new URLSearchParams(window.location.search);
    if (params.get('debug') === '1') setDebugMode(true);
  }, []);

  var lastSyncTimeTuple = useState(0);
  var lastSyncTime = lastSyncTimeTuple[0];
  var setLastSyncTime = lastSyncTimeTuple[1];

  var playlist = usePlaylist({
    playlistId,
    defaultDuration: 5,
    shuffle: false,
    loop: true,
    enabled: contentType === 'slideshow',
  });
  var currentIndex = playlist.currentIndex;
  var currentItem = playlist.currentItem;
  var goTo = playlist.goTo;
  var onItemComplete = playlist.onItemComplete;

  useContentUpdates({
    onPlaylistUpdated: function (updatedPlaylistId) {
      if (contentType === 'slideshow' && updatedPlaylistId === playlistId) {
        playlist.refresh();
      }
    },
  });

  var heartbeat = useHeartbeat({
    deviceId: cfg.deviceId,
    templateType: 'multi-screen',
    instanceId: props.instanceId,
  });

  // ---- Update heartbeat status ----
  useEffect(function () {
    heartbeat.setStatus('playing');
    heartbeat.setCurrentContent(
      contentType === 'video'
        ? videoUrl
        : contentType === 'image'
          ? imageUrl
          : playlistId
    );
  }, [contentType, videoUrl, imageUrl, playlistId, heartbeat]);

  // ---- Leader: periodic state sync ----
  useEffect(function () {
    if (!isLeader) return;
    var interval = setInterval(function () {
      if (contentType === 'video') {
        var videoEl = document.querySelector('video');
        if (videoEl) {
          sendSync('state-update', {
            isPlaying: !videoEl.paused,
            currentTime: videoEl.currentTime,
          });
        }
      } else if (contentType === 'slideshow') {
        sendSync('state-update', { currentIndex });
      }
    }, 5000);
    return function () { clearInterval(interval); };
  }, [isLeader, contentType, sendSync, currentIndex]);

  // ---- Leader: broadcast slide transitions ----
  useEffect(function () {
    if (!isLeader || contentType !== 'slideshow') return;
    sendSync('transition', { currentIndex });
  }, [isLeader, contentType, sendSync, currentIndex]);

  // ---- Follower: apply sync commands ----
  useEffect(function () {
    if (isLeader || !lastSync) return;
    var action = lastSync.action;
    var data = lastSync.data;

    if (contentType === 'video') {
      var videoEl = document.querySelector('video');
      if (!videoEl) return;

      if (action === 'play') {
        try { videoEl.play(); } catch (e) { /* ignore */ }
      } else if (action === 'pause') {
        videoEl.pause();
      } else if (action === 'seek' && typeof data.currentTime === 'number') {
        videoEl.currentTime = data.currentTime;
      } else if (action === 'state-update') {
        if (
          typeof data.currentTime === 'number' &&
          Math.abs(videoEl.currentTime - data.currentTime) > 0.5
        ) {
          videoEl.currentTime = data.currentTime;
        }
        if (typeof data.isPlaying === 'boolean') {
          if (data.isPlaying && videoEl.paused) {
            try { videoEl.play(); } catch (e) { /* ignore */ }
          } else if (!data.isPlaying && !videoEl.paused) {
            videoEl.pause();
          }
        }
      }
      setLastSyncTime(Date.now());
    } else if (contentType === 'slideshow') {
      if (
        (action === 'transition' || action === 'state-update') &&
        typeof data.currentIndex === 'number' &&
        data.currentIndex !== currentIndex
      ) {
        goTo(data.currentIndex);
      }
      setLastSyncTime(Date.now());
    }
  }, [isLeader, lastSync, contentType, currentIndex, goTo]);

  // ---- Styles ----

  var containerStyle: React.CSSProperties = {
    position: 'fixed',
    top: 0,
    left: 0,
    width: '100vw',
    height: '100vh',
    backgroundColor,
    overflow: 'hidden',
  };

  var debugOverlayStyle: React.CSSProperties = {
    position: 'fixed',
    bottom: '20px',
    right: '20px',
    padding: '12px 16px',
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    color: '#fff',
    fontSize: '14px',
    fontFamily: 'monospace',
    borderRadius: '4px',
    zIndex: 9999,
    pointerEvents: 'none',
  };

  var syncStatus = 'Not synced';
  if (lastSyncTime > 0) {
    var elapsed = Math.floor((Date.now() - lastSyncTime) / 1000);
    syncStatus = 'Synced ' + elapsed + 's ago';
  }

  // ---- Render ----

  return (
    <div style={containerStyle}>
      {contentType === 'video' && videoUrl && (
        <VideoPlayer
          src={videoUrl}
          muted={false}
          fit={fit}
          backgroundColor={backgroundColor}
          loop
          autoPlay
        />
      )}

      {contentType === 'image' && imageUrl && (
        <ImageSlide
          src={imageUrl}
          fit={fit}
          backgroundColor={backgroundColor}
        />
      )}

      {contentType === 'slideshow' && currentItem && (
        currentItem.type === 'image' ? (
          <TransitionLayer
            contentKey={currentItem.id}
            transition="fade"
            transitionDuration={500}
          >
            <ImageSlide
              src={currentItem.url}
              fit={fit}
              backgroundColor={backgroundColor}
            />
          </TransitionLayer>
        ) : (
          <VideoPlayer
            key={currentItem.id}
            src={currentItem.url}
            muted={false}
            fit={fit}
            backgroundColor={backgroundColor}
            loop={false}
            autoPlay
            onEnded={onItemComplete}
          />
        )
      )}

      {!contentType && (
        <div style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#666',
        }}>
          No content configured
        </div>
      )}

      {debugMode && (
        <div style={debugOverlayStyle}>
          <div>Screen: {screenIndex + 1} / {totalScreens}</div>
          <div>Role: {isLeader ? 'Leader' : 'Follower'}</div>
          <div>Exhibit: {exhibitId}</div>
          <div>Content: {contentType}</div>
          {!isLeader && <div>Sync: {syncStatus}</div>}
        </div>
      )}
    </div>
  );
}
