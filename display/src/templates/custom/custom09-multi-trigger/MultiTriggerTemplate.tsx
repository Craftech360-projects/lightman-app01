import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { IdleScreen } from '@/components/core/IdleScreen';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useSignalTrigger, type SignalKind } from '@/hooks/useSignalTrigger';
import { config } from '@/lib/config';
import type { IdleConfig } from '@/lib/types';
import type { MultiTriggerConfig, MultiTriggerVideo } from './types';

interface MultiTriggerTemplateProps {
  config: MultiTriggerConfig;
  instanceId: string;
}

export function MultiTriggerTemplate(props: MultiTriggerTemplateProps) {
  const cfg = props.config;

  const videoRef = useRef<HTMLVideoElement>(null);
  const mountedRef = useRef(true);

  const [isPlaying, setIsPlaying] = useState(false);

  const fit = cfg.fit === 'contain' ? 'contain' : 'cover';

  // Build a signal → videoUrl lookup from the configured list.
  const videos: MultiTriggerVideo[] = useMemo(
    () => (Array.isArray(cfg.videos) ? cfg.videos.filter((v) => v && v.videoUrl) : []),
    [cfg.videos],
  );
  const signalMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const v of videos) {
      const key = String(v.signal ?? '').trim();
      if (key && v.videoUrl) m.set(key, v.videoUrl);
    }
    return m;
  }, [videos]);

  // ---- Master start/hang gate ----
  // When gated, the per-video triggers stay disarmed until a "start" signal
  // arrives; a "hang"/stop signal interrupts playback and disarms again.
  // A missing start value disables gating so the screen can't get stuck idle.
  const master = cfg.masterTrigger;
  const startSignal = String(master?.startSignal ?? '').trim();
  const stopSignal = String(master?.stopSignal ?? '').trim();
  const gated = !!master?.enabled && startSignal !== '';

  // Channels: videos come from cfg.inputSource; start/stop can use an
  // independent source. When they differ ("mixed"), route by source instead of
  // by value — e.g. OSC start/stop with COM video selection.
  const videoSource: 'com' | 'osc' = cfg.inputSource === 'osc' ? 'osc' : 'com';
  const masterSource: 'com' | 'osc' =
    master?.inputSource === 'osc' || master?.inputSource === 'com' ? master.inputSource : videoSource;
  const mixed = gated && masterSource !== videoSource;

  // armedRef drives race-free signal handling; isArmed drives rendering
  // (the "ready" default media shown after a start signal, before a trigger).
  const [isArmed, setIsArmed] = useState(!gated);
  const armedRef = useRef(!gated);
  const setArmed = useCallback((v: boolean) => {
    armedRef.current = v;
    setIsArmed(v);
  }, []);
  useEffect(() => {
    setArmed(!gated);
  }, [gated, setArmed]);

  const { setStatus } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'custom09-multi-trigger',
    instanceId: props.instanceId,
  });

  // ---- Play a specific video (interrupt & switch) ----
  const playUrl = useCallback((url: string) => {
    const video = videoRef.current;
    if (!video) return;

    setIsPlaying(true);
    setStatus('playing');

    if (video.src !== url) {
      video.src = url;
      video.load();
    }
    video.currentTime = 0;
    video.play().catch(() => {
      if (!mountedRef.current) return;
      setIsPlaying(false);
      setStatus('idle');
    });
  }, [setStatus]);

  // ---- Stop playback and return to idle ----
  const stopPlayback = useCallback(() => {
    const video = videoRef.current;
    if (video) video.pause();
    setIsPlaying(false);
    setStatus('idle');
  }, [setStatus]);

  // ---- Signal handler ----
  // Master start arms the triggers; master hang stops & disarms; otherwise
  // map signal → video (only while armed).
  const handleSignal = useCallback((raw: string, source: 'osc' | 'com', kind: SignalKind) => {
    // Handset pickup/hangup are not signal values — this template maps values
    // to videos and would otherwise match '*' or '#' against a configured
    // startSignal or signalMap entry. TypeScript won't catch a missing guard
    // here (fewer-arg callbacks are assignable), so it must be explicit.
    if (kind !== 'value') return;

    const signal = String(raw).trim();

    if (mixed) {
      // Master and videos on different sources — route by source.
      if (source === masterSource) {
        if (signal === startSignal) setArmed(true);
        else if (stopSignal && signal === stopSignal) { setArmed(false); stopPlayback(); }
        return;                        // master channel never plays videos
      }
      if (!armedRef.current) return;   // video channel — wait for start
    } else if (gated) {
      // Same source — disambiguate start/hang by value (don't reuse as videos).
      if (signal === startSignal) { setArmed(true); return; }
      if (stopSignal && signal === stopSignal) {
        setArmed(false);
        stopPlayback();
        return;
      }
      if (!armedRef.current) return;   // not started yet — wait for start signal
    }

    const url = signalMap.get(signal);
    if (!url) return;            // no video mapped to this signal — ignore
    playUrl(url);
  }, [mixed, gated, masterSource, startSignal, stopSignal, setArmed, signalMap, playUrl, stopPlayback]);

  useSignalTrigger({
    enabled: cfg.inputSource === 'osc' || cfg.inputSource === 'com',
    onSignal: handleSignal,
  });

  // ---- Video ended → back to idle ----
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onEnded = () => {
      if (!mountedRef.current) return;
      setIsPlaying(false);
      setStatus('idle');
    };
    video.addEventListener('ended', onEnded);
    return () => video.removeEventListener('ended', onEnded);
  }, [setStatus]);

  // ---- Cleanup ----
  useEffect(() => {
    mountedRef.current = true;
    setStatus('idle');
    return () => {
      mountedRef.current = false;
    };
  }, [setStatus]);

  // ---- Render ----
  const idleImage = cfg.idleImageUrl || cfg.idle?.imageUrl;
  const idleFallback: IdleConfig | undefined = cfg.idle?.enabled
    ? (cfg.idle.videoUrl
      ? { type: 'video', url: cfg.idle.videoUrl, transitionDuration: 800 }
      : cfg.idle.imageUrl
        ? { type: 'image', url: cfg.idle.imageUrl, transitionDuration: 800 }
        : undefined)
    : undefined;

  // "Ready" default media — shown after a start signal ("pick"), before any
  // video triggers. Falls back to the idle screen if not configured.
  const readyMediaUrl = String(cfg.readyMediaUrl ?? '').trim();
  const readyIsVideo = /\.(mp4|webm|mov|m4v)$/i.test(readyMediaUrl);
  const showReady = gated && isArmed && !isPlaying && readyMediaUrl !== '';
  const showIdle = !isPlaying && !showReady;

  return (
    <div style={{
      width: '100vw',
      height: '100vh',
      background: '#000',
      overflow: 'hidden',
      cursor: 'none',
      position: 'relative',
    }}>
      {/* Ready default media — shown after start ("pick"), until a trigger */}
      {showReady && (
        readyIsVideo ? (
          <video
            key={readyMediaUrl}
            src={readyMediaUrl}
            autoPlay
            loop
            muted
            playsInline
            style={{
              width: '100%',
              height: '100%',
              objectFit: fit,
              position: 'absolute',
              top: 0,
              left: 0,
            }}
          />
        ) : (
          <img
            src={readyMediaUrl}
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
        )
      )}

      {/* Idle image — shown when idle (disarmed / not gated) */}
      {idleImage && showIdle && (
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
      {!idleImage && showIdle && idleFallback && (
        <IdleScreen isIdle={true} idle={idleFallback} />
      )}

      {/* Video — shown when triggered */}
      <video
        ref={videoRef}
        playsInline
        style={{
          width: '100%',
          height: '100%',
          objectFit: fit,
          position: 'absolute',
          top: 0,
          left: 0,
          display: isPlaying ? 'block' : 'none',
        }}
      />
    </div>
  );
}
