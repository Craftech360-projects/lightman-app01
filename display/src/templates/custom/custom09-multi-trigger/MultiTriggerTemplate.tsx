import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { IdleScreen } from '@/components/core/IdleScreen';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useSignalTrigger } from '@/hooks/useSignalTrigger';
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

  // ---- Signal handler — map signal → video, interrupt current playback ----
  const handleSignal = useCallback((signal: string) => {
    const url = signalMap.get(String(signal).trim());
    if (!url) return;            // no video mapped to this signal — ignore
    playUrl(url);
  }, [signalMap, playUrl]);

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

  return (
    <div style={{
      width: '100vw',
      height: '100vh',
      background: '#000',
      overflow: 'hidden',
      cursor: 'none',
      position: 'relative',
    }}>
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
      {!idleImage && !isPlaying && idleFallback && (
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
