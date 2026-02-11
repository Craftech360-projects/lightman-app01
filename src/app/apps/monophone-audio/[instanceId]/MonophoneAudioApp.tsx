'use client';

import { useEffect, useRef, useCallback } from 'react';
import { AppShell, useAppShell } from '@/components/core/AppShell';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import { IdleScreen } from '@/components/core/IdleScreen';
import { useMonophone } from '@/hooks/useMqtt';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { config } from '@/lib/config';
import type { MonophoneAudioConfig } from '@/lib/types';

// ==========================================
// Constants
// ==========================================

var FADE_INTERVAL_MS = 16; // ~60fps for volume fade

// ==========================================
// MonophoneAudioContent - Inner component
// ==========================================

function MonophoneAudioContent() {
  var appShell = useAppShell();
  var cfg = appShell.config as MonophoneAudioConfig;

  var monophone = useMonophone({ controllerId: cfg.controllerId });

  var { setStatus, setCurrentContent } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'monophone-audio',
    instanceId: appShell.instanceId,
  });

  // ---- Refs ----
  var audioRef = useRef<HTMLAudioElement>(null);
  var fadeFrameRef = useRef<number>(0);
  var isPlayingRef = useRef(false);
  var mountedRef = useRef(true);

  // ---- Cleanup on unmount ----
  useEffect(function () {
    mountedRef.current = true;
    return function () {
      mountedRef.current = false;
      if (fadeFrameRef.current) {
        cancelAnimationFrame(fadeFrameRef.current);
        fadeFrameRef.current = 0;
      }
      var audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
    };
  }, []);

  // ---- Fade out audio using requestAnimationFrame ----
  var fadeOutAudio = useCallback(function () {
    var audio = audioRef.current;
    if (!audio) return;

    var fadeOutDuration = cfg.fadeOutDuration || 1000;
    var startVolume = audio.volume;
    var startTime = -1;

    // Cancel any existing fade
    if (fadeFrameRef.current) {
      cancelAnimationFrame(fadeFrameRef.current);
      fadeFrameRef.current = 0;
    }

    function step(timestamp: number) {
      if (!mountedRef.current) return;

      if (startTime < 0) {
        startTime = timestamp;
      }

      var elapsed = timestamp - startTime;
      var progress = elapsed / fadeOutDuration;

      if (progress >= 1) {
        // Fade complete
        if (audio) {
          audio.volume = 0;
          audio.pause();
          audio.currentTime = 0;
          audio.volume = 1; // Reset for next play
        }
        fadeFrameRef.current = 0;
        isPlayingRef.current = false;
        return;
      }

      // Linear fade
      var newVolume = startVolume * (1 - progress);
      if (audio) {
        audio.volume = Math.max(0, newVolume);
      }

      fadeFrameRef.current = requestAnimationFrame(step);
    }

    fadeFrameRef.current = requestAnimationFrame(step);
  }, [cfg.fadeOutDuration]);

  // ---- Start audio playback ----
  var startAudio = useCallback(function () {
    var audio = audioRef.current;
    if (!audio) return;

    // Cancel any ongoing fade
    if (fadeFrameRef.current) {
      cancelAnimationFrame(fadeFrameRef.current);
      fadeFrameRef.current = 0;
    }

    audio.volume = 1;
    audio.currentTime = 0;

    var playResult;
    try {
      playResult = audio.play();
    } catch (_e) {
      // Synchronous throw on very old browsers - ignore
      return;
    }

    if (playResult && typeof playResult.then === 'function') {
      playResult.then(function () {
        isPlayingRef.current = true;
      }).catch(function (err) {
        console.error('[MonophoneAudio] Audio play failed:', err);
      });
    } else {
      isPlayingRef.current = true;
    }
  }, []);

  // ---- React to monophone pickup/hangup ----
  useEffect(function () {
    if (monophone.isPickedUp) {
      startAudio();
    } else {
      // Only fade out if we were playing
      if (isPlayingRef.current) {
        fadeOutAudio();
      }
    }
  }, [monophone.isPickedUp, startAudio, fadeOutAudio]);

  // ---- Update heartbeat status ----
  useEffect(function () {
    if (monophone.isPickedUp) {
      setStatus('playing');
      setCurrentContent(cfg.audioUrl);
    } else {
      setStatus('idle');
      setCurrentContent(undefined);
    }
  }, [monophone.isPickedUp, cfg.audioUrl, setStatus, setCurrentContent]);

  // ---- Handle audio error ----
  var handleAudioError = useCallback(function () {
    setStatus('error');
    appShell.send('error', { type: 'playback', message: 'Audio failed to load: ' + cfg.audioUrl });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.audioUrl, setStatus]);

  // ---- Handle audio ended (monophone still up) ----
  var handleAudioEnded = useCallback(function () {
    isPlayingRef.current = false;
  }, []);

  // ---- Styles ----

  var containerStyle: React.CSSProperties = {
    position: 'relative',
    width: '100%',
    height: '100%',
    backgroundColor: '#000',
    overflow: 'hidden',
  };

  var backgroundImageStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    backgroundImage: cfg.idleImageUrl ? 'url(' + cfg.idleImageUrl + ')' : 'none',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
    transform: 'translateZ(0)',
  };

  var nowPlayingOverlayStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    opacity: monophone.isPickedUp ? 1 : 0,
    transition: 'opacity 400ms ease-in-out',
    pointerEvents: 'none',
    transform: 'translateZ(0)',
  };

  var iconContainerStyle: React.CSSProperties = {
    width: '120px',
    height: '120px',
    borderRadius: '50%',
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: '24px',
    transform: 'translateZ(0)',
  };

  var waveformContainerStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '4px',
    height: '48px',
  };

  var nowPlayingTextStyle: React.CSSProperties = {
    color: '#ffffff',
    fontSize: '18px',
    fontWeight: '500',
    letterSpacing: '2px',
    textTransform: 'uppercase' as 'uppercase',
    marginTop: '16px',
    opacity: 0.8,
  };

  // ---- Render ----

  return (
    <div style={containerStyle}>
      {/* Background: video or image */}
      {cfg.idleVideoUrl ? (
        <VideoPlayer
          src={cfg.idleVideoUrl}
          muted={true}
          fit="cover"
          backgroundColor="#000"
          loop={true}
          autoPlay={true}
        />
      ) : cfg.idleImageUrl ? (
        <div style={backgroundImageStyle} />
      ) : null}

      {/* Hidden audio element */}
      <audio
        ref={audioRef}
        src={cfg.audioUrl}
        preload="auto"
        onError={handleAudioError}
        onEnded={handleAudioEnded}
      />

      {/* Now Playing overlay */}
      <div style={nowPlayingOverlayStyle}>
        <div style={iconContainerStyle}>
          <SpeakerIcon />
        </div>
        <WaveformBars isPlaying={monophone.isPickedUp} />
        <div style={nowPlayingTextStyle}>Now Playing</div>
      </div>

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
// SpeakerIcon - SVG speaker/audio icon
// ==========================================

function SpeakerIcon() {
  var svgStyle: React.CSSProperties = {
    width: '56px',
    height: '56px',
    fill: '#ffffff',
    opacity: 0.9,
  };

  return (
    <svg style={svgStyle} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
    </svg>
  );
}

// ==========================================
// WaveformBars - Animated audio waveform
// ==========================================

function WaveformBars(props: { isPlaying: boolean }) {
  var isPlaying = props.isPlaying;

  var containerStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '3px',
    height: '40px',
  };

  // 5 bars with staggered animations
  var barHeights = [12, 20, 32, 20, 12];
  var barDelays = [0, 150, 300, 450, 600];

  var bars = [];
  for (var i = 0; i < barHeights.length; i++) {
    var barStyle: React.CSSProperties = {
      width: '4px',
      height: isPlaying ? barHeights[i] + 'px' : '4px',
      backgroundColor: '#ffffff',
      borderRadius: '2px',
      transition: 'height 300ms ease-in-out',
      transitionDelay: barDelays[i] + 'ms',
      opacity: 0.8,
      transform: 'translateZ(0)',
    };
    bars.push(<div key={i} style={barStyle} />);
  }

  return <div style={containerStyle}>{bars}</div>;
}

// ==========================================
// MonophoneAudioApp - Exported client component
// ==========================================

interface MonophoneAudioAppProps {
  instanceId: string;
}

export function MonophoneAudioApp(props: MonophoneAudioAppProps) {
  return (
    <AppShell
      instanceId={props.instanceId}
      templateType="monophone-audio"
    >
      <MonophoneAudioContent />
    </AppShell>
  );
}
