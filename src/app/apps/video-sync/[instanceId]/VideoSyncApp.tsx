'use client';

import { useEffect, useRef, useCallback } from 'react';
import { AppShell, useAppShell } from '@/components/core/AppShell';
import { IdleScreen } from '@/components/core/IdleScreen';
import { useMonophone } from '@/hooks/useMqtt';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { config } from '@/lib/config';
import type { VideoSyncConfig } from '@/lib/types';

// ==========================================
// VideoSyncContent - Inner component
// ==========================================

function VideoSyncContent() {
  var appShell = useAppShell();
  var cfg = appShell.config as VideoSyncConfig;

  var monophone = useMonophone({ controllerId: cfg.controllerId });

  var { setStatus, setCurrentContent } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'video-sync',
    instanceId: appShell.instanceId,
  });

  // ---- Refs ----
  var videoRef = useRef<HTMLVideoElement>(null);
  var isPlayingRef = useRef(false);
  var mountedRef = useRef(true);

  // ---- Cleanup on unmount ----
  useEffect(function () {
    mountedRef.current = true;
    return function () {
      mountedRef.current = false;
      var video = videoRef.current;
      if (video) {
        video.pause();
        video.currentTime = 0;
      }
    };
  }, []);

  // ---- Start video playback ----
  var startVideo = useCallback(function () {
    var video = videoRef.current;
    if (!video) return;

    video.currentTime = 0;

    var playResult;
    try {
      playResult = video.play();
    } catch (_e) {
      // Synchronous throw on very old browsers - ignore
      return;
    }

    if (playResult && typeof playResult.then === 'function') {
      playResult.then(function () {
        if (mountedRef.current) {
          isPlayingRef.current = true;
        }
      }).catch(function (err) {
        console.error('[VideoSync] Video play failed:', err);
      });
    } else {
      isPlayingRef.current = true;
    }
  }, []);

  // ---- Pause video ----
  var pauseVideo = useCallback(function () {
    var video = videoRef.current;
    if (!video) return;

    video.pause();
    isPlayingRef.current = false;
  }, []);

  // ---- React to monophone pickup/hangup ----
  useEffect(function () {
    if (monophone.isPickedUp) {
      startVideo();
    } else {
      if (isPlayingRef.current) {
        pauseVideo();
      }
    }
  }, [monophone.isPickedUp, startVideo, pauseVideo]);

  // ---- Update heartbeat status ----
  useEffect(function () {
    if (monophone.isPickedUp) {
      setStatus('playing');
      setCurrentContent(cfg.videoUrl);
    } else {
      setStatus('idle');
      setCurrentContent(undefined);
    }
  }, [monophone.isPickedUp, cfg.videoUrl, setStatus, setCurrentContent]);

  // ---- Handle video error ----
  var handleVideoError = useCallback(function () {
    setStatus('error');
    appShell.send('error', {
      type: 'playback',
      message: 'Video failed to load: ' + cfg.videoUrl,
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.videoUrl, setStatus]);

  // ---- Handle video ended (monophone still up) ----
  // Keep on last frame; re-pickup will restart
  var handleVideoEnded = useCallback(function () {
    isPlayingRef.current = false;
  }, []);

  // ---- Styles ----

  var containerStyle: React.CSSProperties = {
    position: 'relative',
    width: '100%',
    height: '100%',
    backgroundColor: cfg.backgroundColor,
    overflow: 'hidden',
  };

  var videoStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    objectFit: cfg.fit,
    backgroundColor: cfg.backgroundColor,
    transform: 'translateZ(0)',
  };

  // ---- Render ----

  return (
    <div style={containerStyle}>
      {/* Video element - unmuted for audio through headphone jack */}
      <video
        ref={videoRef}
        src={cfg.videoUrl}
        style={videoStyle}
        playsInline
        preload="auto"
        onError={handleVideoError}
        onEnded={handleVideoEnded}
      />

      {/* Idle screen overlay */}
      {cfg.idle && (
        <IdleScreen
          isIdle={!monophone.isPickedUp}
          idle={cfg.idle}
        />
      )}
    </div>
  );
}

// ==========================================
// VideoSyncApp - Exported client component
// ==========================================

interface VideoSyncAppProps {
  instanceId: string;
}

export function VideoSyncApp(props: VideoSyncAppProps) {
  return (
    <AppShell
      instanceId={props.instanceId}
      templateType="video-sync"
    >
      <VideoSyncContent />
    </AppShell>
  );
}
