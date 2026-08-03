import { useEffect, useRef, useState, useCallback } from 'react';
import { IdleScreen } from '@/components/core/IdleScreen';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useSignalTrigger, type SignalKind, type SignalSource } from '@/hooks/useSignalTrigger';
import { decideAction } from './comRouting';
import { config } from '@/lib/config';
import type { IdleConfig } from '@/lib/types';
import { IdleSlideshow } from './IdleSlideshow';
import type { OscTriggerConfig } from './types';

interface OscTriggerTemplateProps {
  config: OscTriggerConfig;
  instanceId: string;
}

export function OscTriggerTemplate(props: OscTriggerTemplateProps) {
  const cfg = props.config;

  const videoRef = useRef<HTMLVideoElement>(null);
  const blockedRef = useRef(false);
  const mountedRef = useRef(true);

  const [isPlaying, setIsPlaying] = useState(false);

  const { setStatus } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'custom07-osc',
    instanceId: props.instanceId,
  });

  // ---- Trigger handler ----
  const triggerVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video || blockedRef.current) return;

    blockedRef.current = true;
    setIsPlaying(true);
    setStatus('playing');
    video.currentTime = 0;
    video.play().catch(() => {
      blockedRef.current = false;
      setIsPlaying(false);
      setStatus('idle');
    });
  }, [setStatus]);

  // ---- Stop handler (handset hangup) ----
  // No-op when nothing is playing: a stray or out-of-order '#' must not leave
  // the app in a state that needs another signal to recover.
  const stopVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video || !blockedRef.current) return;

    video.pause();
    video.currentTime = 0;
    blockedRef.current = false;
    setIsPlaying(false);
    setStatus('idle');
  }, [setStatus]);

  // ---- Listen for OSC or COM triggers from agent (via local WS on port 3402) ----
  const handleSignal = useCallback((signal: string, source: SignalSource, kind: SignalKind) => {
    const action = decideAction({
      signal,
      source,
      kind,
      inputSource: cfg.inputSource,
      comSignal: cfg.comSignal,
    });
    if (action === 'play') triggerVideo();
    else if (action === 'stop') stopVideo();
  }, [cfg.inputSource, cfg.comSignal, triggerVideo, stopVideo]);

  useSignalTrigger({
    enabled: cfg.inputSource === 'osc' || cfg.inputSource === 'com',
    onSignal: handleSignal,
  });

  // ---- Keyboard fallback ----
  // Space plays, Escape stops — same handlers the hardware signals use, so this
  // exercises the real play/stop path without an agent or serial port.
  // Kiosks have no keyboard attached, so this is inert in production.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();   // stop the page scrolling on space
        triggerVideo();
      } else if (e.code === 'Escape') {
        stopVideo();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerVideo, stopVideo]);

  // ---- Video ended → back to idle ----
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onEnded = () => {
      if (!mountedRef.current) return;
      setIsPlaying(false);
      setStatus('idle');
      video.currentTime = 0;
      blockedRef.current = false;
    };

    video.addEventListener('ended', onEnded);
    return () => video.removeEventListener('ended', onEnded);
  }, [setStatus]);

  // ---- Preload video ----
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !cfg.videoUrl) return;
    video.preload = 'auto';
    video.src = cfg.videoUrl;
    video.load();
  }, [cfg.videoUrl]);

  // ---- Cleanup ----
  useEffect(() => {
    mountedRef.current = true;
    setStatus('idle');
    return () => {
      mountedRef.current = false;
    };
  }, [setStatus]);

  // ---- Render ----
  // Idle content precedence. `idleMode` absent means the legacy single-image
  // behaviour, so existing devices render exactly as before.
  // A slideshow set to fewer than 2 images falls through rather than showing black.
  const slideshowImages = (cfg.idleSlideshow?.images || []).filter((img) => img?.url);
  const useSlideshow = cfg.idleMode === 'slideshow' && slideshowImages.length >= 2;
  const singleSlide = cfg.idleMode === 'slideshow' && slideshowImages.length === 1
    ? slideshowImages[0].url
    : undefined;

  const idleImage = singleSlide || (!useSlideshow ? (cfg.idleImageUrl || cfg.idle?.imageUrl) : undefined);
  const idleFallback: IdleConfig | undefined = cfg.idle?.enabled
    ? (cfg.idle.videoUrl
      ? { type: 'video', url: cfg.idle.videoUrl, transitionDuration: 800 }
      : cfg.idle.imageUrl
        ? { type: 'image', url: cfg.idle.imageUrl, transitionDuration: 800 }
        : undefined)
    : undefined;

  return (
    <div style={{
      width: '100vw',
      height: '100vh',
      background: '#000',
      overflow: 'hidden',
      cursor: 'none',
      position: 'relative',
    }}>
      {/* Idle slideshow — cycles while idle, parks on the first image while playing */}
      {useSlideshow && !isPlaying && (
        <IdleSlideshow
          images={slideshowImages}
          durationSec={cfg.idleSlideshow?.durationSec}
          transition={cfg.idleSlideshow?.transition}
          transitionMs={cfg.idleSlideshow?.transitionMs}
          active={!isPlaying}
        />
      )}

      {/* Idle image — shown when not playing */}
      {idleImage && !isPlaying && (
        <img
          src={idleImage}
          alt=""
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            position: 'absolute',
            top: 0,
            left: 0,
          }}
        />
      )}

      {/* Idle screen fallback */}
      {!idleImage && !useSlideshow && !isPlaying && idleFallback && (
        <IdleScreen isIdle={true} idle={idleFallback} />
      )}

      {/* Video — shown when triggered */}
      <video
        ref={videoRef}
        playsInline
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          position: 'absolute',
          top: 0,
          left: 0,
          display: isPlaying ? 'block' : 'none',
        }}
      />
    </div>
  );
}
