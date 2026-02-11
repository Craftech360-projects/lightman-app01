'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { AppShell, useAppShell } from '@/components/core/AppShell';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import { IdleScreen } from '@/components/core/IdleScreen';
import { useButtonPanel } from '@/hooks/useMqtt';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { config } from '@/lib/config';
import type { ButtonAudioConfig, ButtonItem } from '@/lib/types';

// ==========================================
// Constants
// ==========================================

var MAX_BUTTONS = 8;
var COLUMN_THRESHOLD = 4; // Use 2 columns when button count >= this

// ==========================================
// ButtonAudioContent - Inner component
// ==========================================

function ButtonAudioContent() {
  var appShell = useAppShell();
  var cfg = appShell.config as ButtonAudioConfig;

  var buttons = useButtonPanel({ controllerId: cfg.controllerId });

  var { setStatus, setCurrentContent } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'button-audio',
    instanceId: appShell.instanceId,
  });

  // ---- State ----
  var [activeButton, setActiveButton] = useState<ButtonItem | null>(null);
  var [isPlaying, setIsPlaying] = useState(false);

  // ---- Refs ----
  var audioRef = useRef<HTMLAudioElement>(null);
  var mountedRef = useRef(true);
  var isPlayingRef = useRef(false);

  // ---- Cleanup on unmount ----
  useEffect(function () {
    mountedRef.current = true;
    return function () {
      mountedRef.current = false;
      var audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
    };
  }, []);

  // ---- Stop current audio ----
  var stopAudio = useCallback(function () {
    var audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    isPlayingRef.current = false;
    setIsPlaying(false);
  }, []);

  // ---- Play audio for a button ----
  var playAudio = useCallback(function (button: ButtonItem) {
    var audio = audioRef.current;
    if (!audio) return;

    // Stop any current playback
    audio.pause();
    audio.currentTime = 0;

    // Set new source and play
    audio.src = button.audioUrl;
    audio.volume = 1;

    var playResult;
    try {
      playResult = audio.play();
    } catch (_e) {
      // Synchronous throw on very old browsers - ignore
      return;
    }

    if (playResult && typeof playResult.then === 'function') {
      playResult.then(function () {
        if (!mountedRef.current) return;
        isPlayingRef.current = true;
        setIsPlaying(true);
      }).catch(function (err) {
        console.error('[ButtonAudio] Audio play failed:', err);
      });
    } else {
      isPlayingRef.current = true;
      setIsPlaying(true);
    }
  }, []);

  // ---- React to button press events ----
  useEffect(function () {
    if (buttons.lastButtonId === null) return;

    var visibleButtons = cfg.buttons.slice(0, MAX_BUTTONS);
    var match: ButtonItem | undefined;
    for (var i = 0; i < visibleButtons.length; i++) {
      if (visibleButtons[i].buttonId === buttons.lastButtonId) {
        match = visibleButtons[i];
        break;
      }
    }

    if (match) {
      setActiveButton(match);
      playAudio(match);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buttons.lastButtonId, buttons.lastPressTime]);

  // ---- Handle audio ended ----
  var handleAudioEnded = useCallback(function () {
    if (!mountedRef.current) return;
    isPlayingRef.current = false;
    setIsPlaying(false);
    setActiveButton(null);
  }, []);

  // ---- Handle audio error ----
  var handleAudioError = useCallback(function () {
    if (!mountedRef.current) return;
    isPlayingRef.current = false;
    setIsPlaying(false);
    setStatus('error');

    var currentSrc = audioRef.current ? audioRef.current.src : 'unknown';
    appShell.send('error', {
      type: 'playback',
      message: 'Audio failed to load: ' + currentSrc,
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setStatus]);

  // ---- Update heartbeat status ----
  useEffect(function () {
    if (activeButton && isPlaying) {
      setStatus('playing');
      setCurrentContent(activeButton.audioUrl);
    } else {
      setStatus('idle');
      setCurrentContent(undefined);
    }
  }, [activeButton, isPlaying, setStatus, setCurrentContent]);

  // ---- Prepare buttons list (capped at MAX_BUTTONS) ----
  var visibleButtons = cfg.buttons.slice(0, MAX_BUTTONS);
  var useDoubleColumn = visibleButtons.length >= COLUMN_THRESHOLD;

  // ---- Styles ----

  var containerStyle: React.CSSProperties = {
    position: 'relative',
    width: '100%',
    height: '100%',
    backgroundColor: '#000',
    overflow: 'hidden',
  };

  var selectionViewStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '40px',
    boxSizing: 'border-box',
    opacity: activeButton ? 0 : 1,
    transition: 'opacity 400ms ease-in-out',
    pointerEvents: activeButton ? 'none' : 'auto',
    zIndex: activeButton ? 1 : 5,
    transform: 'translateZ(0)',
  };

  var titleStyle: React.CSSProperties = {
    color: '#ffffff',
    fontSize: '28px',
    fontWeight: '600',
    letterSpacing: '3px',
    textTransform: 'uppercase' as 'uppercase',
    marginBottom: '40px',
    opacity: 0.7,
    textAlign: 'center',
  };

  var gridStyle: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: useDoubleColumn ? '1fr 1fr' : '1fr',
    gap: '20px',
    width: '100%',
    maxWidth: useDoubleColumn ? '700px' : '400px',
    transform: 'translateZ(0)',
  };

  var activeViewStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    opacity: activeButton ? 1 : 0,
    transition: 'opacity 400ms ease-in-out',
    pointerEvents: activeButton ? 'auto' : 'none',
    zIndex: activeButton ? 5 : 1,
    transform: 'translateZ(0)',
  };

  var activeMediaStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    transform: 'translateZ(0)',
  };

  var activeImageStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
    transform: 'translateZ(0)',
  };

  var nowPlayingOverlayStyle: React.CSSProperties = {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: '100%',
    padding: '32px',
    boxSizing: 'border-box',
    background: 'linear-gradient(transparent, rgba(0,0,0,0.8))',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    zIndex: 10,
    transform: 'translateZ(0)',
  };

  var nowPlayingLabelStyle: React.CSSProperties = {
    color: '#ffffff',
    fontSize: '14px',
    fontWeight: '500',
    letterSpacing: '2px',
    textTransform: 'uppercase' as 'uppercase',
    opacity: 0.6,
    marginBottom: '8px',
  };

  var nowPlayingTitleStyle: React.CSSProperties = {
    color: '#ffffff',
    fontSize: '24px',
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: '16px',
  };

  // ---- Render ----

  return (
    <div style={containerStyle}>
      {/* Selection Grid View */}
      <div style={selectionViewStyle}>
        <div style={titleStyle}>Select a Track</div>
        <div style={gridStyle}>
          {visibleButtons.map(function (btn) {
            return (
              <ButtonCard
                key={btn.buttonId}
                button={btn}
                isActive={false}
              />
            );
          })}
        </div>
      </div>

      {/* Active Content View */}
      <div style={activeViewStyle}>
        {/* Media background */}
        {activeButton && activeButton.videoUrl ? (
          <div style={activeMediaStyle}>
            <VideoPlayer
              src={activeButton.videoUrl}
              muted={true}
              fit="cover"
              backgroundColor="#000"
              loop={true}
              autoPlay={true}
            />
          </div>
        ) : activeButton && activeButton.imageUrl ? (
          <div
            style={{
              ...activeImageStyle,
              backgroundImage: 'url(' + activeButton.imageUrl + ')',
            }}
          />
        ) : (
          <AudioVisualization isPlaying={isPlaying} />
        )}

        {/* Now playing info overlay */}
        {activeButton && (
          <div style={nowPlayingOverlayStyle}>
            <div style={nowPlayingLabelStyle}>Now Playing</div>
            <div style={nowPlayingTitleStyle}>{activeButton.label}</div>
            <WaveformBars isPlaying={isPlaying} />
          </div>
        )}
      </div>

      {/* Hidden audio element */}
      <audio
        ref={audioRef}
        preload="auto"
        onEnded={handleAudioEnded}
        onError={handleAudioError}
      />

      {/* Idle screen overlay */}
      {cfg.idle && (
        <IdleScreen
          isIdle={!activeButton && !isPlaying}
          idle={cfg.idle}
        />
      )}
    </div>
  );
}

// ==========================================
// ButtonCard - Visual representation of a button
// ==========================================

interface ButtonCardProps {
  button: ButtonItem;
  isActive: boolean;
}

function ButtonCard(props: ButtonCardProps) {
  var button = props.button;
  var isActive = props.isActive;

  var cardStyle: React.CSSProperties = {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px 16px',
    borderRadius: '16px',
    backgroundColor: isActive ? 'rgba(255, 255, 255, 0.15)' : 'rgba(255, 255, 255, 0.06)',
    border: isActive ? '2px solid rgba(255, 255, 255, 0.6)' : '2px solid rgba(255, 255, 255, 0.12)',
    boxShadow: isActive ? '0 0 24px rgba(255, 255, 255, 0.2)' : 'none',
    transition: 'all 300ms ease-in-out',
    overflow: 'hidden',
    transform: 'translateZ(0)',
    minHeight: '100px',
  };

  var buttonNumberStyle: React.CSSProperties = {
    width: '48px',
    height: '48px',
    borderRadius: '50%',
    backgroundColor: isActive ? 'rgba(255, 255, 255, 0.25)' : 'rgba(255, 255, 255, 0.1)',
    border: isActive ? '2px solid rgba(255, 255, 255, 0.5)' : '2px solid rgba(255, 255, 255, 0.2)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: '12px',
    transition: 'all 300ms ease-in-out',
    transform: 'translateZ(0)',
  };

  var numberTextStyle: React.CSSProperties = {
    color: '#ffffff',
    fontSize: '20px',
    fontWeight: '700',
    opacity: isActive ? 1 : 0.7,
  };

  var labelStyle: React.CSSProperties = {
    color: '#ffffff',
    fontSize: '16px',
    fontWeight: '500',
    textAlign: 'center',
    opacity: isActive ? 1 : 0.8,
    lineHeight: '1.3',
    transition: 'opacity 300ms ease-in-out',
  };

  // If button has a thumbnail image, show it as background
  var thumbnailOverlayStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
    opacity: 0.2,
    transform: 'translateZ(0)',
  };

  return (
    <div style={cardStyle}>
      {button.imageUrl && (
        <div
          style={{
            ...thumbnailOverlayStyle,
            backgroundImage: 'url(' + button.imageUrl + ')',
          }}
        />
      )}
      <div style={buttonNumberStyle}>
        <span style={numberTextStyle}>{button.buttonId}</span>
      </div>
      <div style={labelStyle}>{button.label}</div>
    </div>
  );
}

// ==========================================
// AudioVisualization - Fallback when no image/video
// ==========================================

function AudioVisualization(props: { isPlaying: boolean }) {
  var isPlaying = props.isPlaying;

  var containerStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0a0a0a',
    transform: 'translateZ(0)',
  };

  var circleStyle: React.CSSProperties = {
    width: isPlaying ? '200px' : '120px',
    height: isPlaying ? '200px' : '120px',
    borderRadius: '50%',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    border: '2px solid rgba(255, 255, 255, 0.15)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'all 600ms ease-in-out',
    transform: 'translateZ(0)',
  };

  var innerCircleStyle: React.CSSProperties = {
    width: isPlaying ? '120px' : '80px',
    height: isPlaying ? '120px' : '80px',
    borderRadius: '50%',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    border: '2px solid rgba(255, 255, 255, 0.1)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'all 600ms ease-in-out',
    transform: 'translateZ(0)',
  };

  return (
    <div style={containerStyle}>
      <div style={circleStyle}>
        <div style={innerCircleStyle}>
          <SpeakerIcon size={isPlaying ? 48 : 32} />
        </div>
      </div>
    </div>
  );
}

// ==========================================
// SpeakerIcon - SVG speaker/audio icon
// ==========================================

function SpeakerIcon(props: { size?: number }) {
  var size = props.size || 56;

  var svgStyle: React.CSSProperties = {
    width: size + 'px',
    height: size + 'px',
    fill: '#ffffff',
    opacity: 0.7,
    transition: 'all 400ms ease-in-out',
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
// ButtonAudioApp - Exported client component
// ==========================================

interface ButtonAudioAppProps {
  instanceId: string;
}

export function ButtonAudioApp(props: ButtonAudioAppProps) {
  return (
    <AppShell
      instanceId={props.instanceId}
      templateType="button-audio"
    >
      <ButtonAudioContent />
    </AppShell>
  );
}
