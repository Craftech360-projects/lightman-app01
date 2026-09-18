import { useEffect, useRef, useState, useCallback } from 'react';
import { IdleScreen } from '@/components/core/IdleScreen';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useSignalTrigger, type SignalKind, type SignalSource } from '@/hooks/useSignalTrigger';
import { decideAction } from './comRouting';
import { config } from '@/lib/config';
import type { IdleConfig } from '@/lib/types';
import { IdleSlideshow, IDLE_SLIDESHOW_DEFAULTS } from '@/components/core/IdleSlideshow';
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
  // How long the video takes to fade out, kept in a ref so the stop/ended
  // callbacks can read it without depending on values computed during render.
  const fadeOutMsRef = useRef(0);
  // Pending deferred rewind (see scheduleRewind), so a re-trigger can cancel it.
  const rewindRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);

  const { setStatus } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'custom07-osc',
    instanceId: props.instanceId,
  });

  // ---- Trigger handler ----
  const triggerVideo = useCallback(() => {
    console.log('[OSC] triggerVideo() called');
    const video = videoRef.current;
    if (!video) {
      console.warn('[OSC] triggerVideo aborted — video element not ready (videoRef is null)');
      return;
    }
    if (blockedRef.current) {
      console.log('[OSC] triggerVideo ignored — already playing (blockedRef=true)');
      return;
    }
    if (!video.src) {
      console.warn('[OSC] triggerVideo — video has no src set (check cfg.videoUrl)');
    }

    blockedRef.current = true;
    setIsPlaying(true);
    setStatus('playing');
    // Beat any rewind still pending from the previous fade-out, then start clean.
    if (rewindRef.current !== null) {
      window.clearTimeout(rewindRef.current);
      rewindRef.current = null;
    }
    video.currentTime = 0;
    console.log('[OSC] Calling video.play() on', video.src);
    video.play()
      .then(() => {
        console.log('[OSC] video.play() succeeded — content is playing');
      })
      .catch((err) => {
        console.error('[OSC] video.play() FAILED (likely autoplay blocked or no src):', err);
        blockedRef.current = false;
        setIsPlaying(false);
        setStatus('idle');
      });
  }, [setStatus]);

  // Rewinding to frame 0 is deferred until the fade to idle has finished: the
  // video stays visible while it fades, so an immediate rewind would show the
  // first frame flash up under the outgoing fade.
  const scheduleRewind = useCallback((video: HTMLVideoElement, delayMs: number) => {
    if (rewindRef.current !== null) window.clearTimeout(rewindRef.current);
    if (delayMs <= 0) {
      video.currentTime = 0;
      return;
    }
    rewindRef.current = window.setTimeout(() => {
      rewindRef.current = null;
      video.currentTime = 0;
    }, delayMs);
  }, []);

  // ---- Stop handler (handset hangup) ----
  // No-op when nothing is playing: a stray or out-of-order '#' must not leave
  // the app in a state that needs another signal to recover.
  const stopVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video || !blockedRef.current) return;

    video.pause();
    blockedRef.current = false;
    setIsPlaying(false);
    setStatus('idle');
    scheduleRewind(video, fadeOutMsRef.current);
  }, [setStatus, scheduleRewind]);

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
      blockedRef.current = false;
      scheduleRewind(video, fadeOutMsRef.current);
    };

    video.addEventListener('ended', onEnded);
    return () => video.removeEventListener('ended', onEnded);
  }, [setStatus]);

  // ---- Stall watchdog ----
  // Playback must never freeze on screen. If the playhead hasn't moved for
  // STALL_MS while we think we're playing (network stalled, decoder wedged,
  // play() promise never settled), reload the source and resume from the same
  // spot; if that doesn't get it moving, give up and return to idle so the
  // next trigger starts clean. A decode/network error goes straight to idle.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isPlaying) return;

    const STALL_MS = 6000;
    const MAX_RECOVERIES = 2;
    let lastTime = video.currentTime;
    let lastMoved = Date.now();
    let recoveries = 0;

    const tick = window.setInterval(() => {
      if (!blockedRef.current) return;
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        lastMoved = Date.now();
        return;
      }
      if (Date.now() - lastMoved < STALL_MS) return;

      if (recoveries >= MAX_RECOVERIES) {
        console.warn(`[OSC] Playback still stalled at ${lastTime.toFixed(1)}s after ${recoveries} recoveries — returning to idle`);
        stopVideo();
        return;
      }
      recoveries++;
      console.warn(`[OSC] Playback stalled at ${lastTime.toFixed(1)}s (readyState=${video.readyState}, networkState=${video.networkState}) — reloading, attempt ${recoveries}`);
      const resumeAt = lastTime;
      lastMoved = Date.now();
      video.load();
      video.addEventListener('loadedmetadata', () => {
        if (!blockedRef.current) return;
        video.currentTime = resumeAt;
        video.play().catch((err) => console.error('[OSC] play() after stall recovery failed:', err));
      }, { once: true });
    }, 1000);

    const onError = () => {
      console.error('[OSC] Video error during playback — returning to idle:', video.error);
      stopVideo();
    };
    video.addEventListener('error', onError);

    return () => {
      window.clearInterval(tick);
      video.removeEventListener('error', onError);
    };
  }, [isPlaying, stopVideo]);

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
      if (rewindRef.current !== null) {
        window.clearTimeout(rewindRef.current);
        rewindRef.current = null;
      }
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
  // 'video-loop' is the new dedicated mode; 'gif' with idleGifUrl ending in a
  // video extension covers pre-split configs that never got migrated (see
  // types.ts comment on idleMode).
  const idleVideoLoop = cfg.idleMode === 'video-loop' ? cfg.idleVideoLoopUrl : undefined;
  const idleGifIsVideo = cfg.idleMode === 'gif' && /\.(mp4|webm|mov|m4v)$/i.test(cfg.idleGifUrl || '');
  const idleGifVideo = idleGifIsVideo ? cfg.idleGifUrl : undefined;
  const idleGifImage = cfg.idleMode === 'gif' && !idleGifIsVideo ? cfg.idleGifUrl : undefined;
  const idleLoopingVideo = idleVideoLoop || idleGifVideo;

  // Idle↔video swap uses the same transition the slideshow is configured with,
  // so the trigger reads as part of the same piece rather than a hard cut.
  // Only the opacity transitions apply here — a slide would fight the video's
  // own framing — so slide-* and cut both fall through to an instant swap.
  const swapTrans = cfg.idleSlideshow?.transition ?? IDLE_SLIDESHOW_DEFAULTS.transition;
  const swapMs = Math.max(0, cfg.idleSlideshow?.transitionMs ?? IDLE_SLIDESHOW_DEFAULTS.transitionMs);
  const swapAnimates = swapTrans === 'fade' || swapTrans === 'dissolve';
  // Read by stopVideo/onEnded to time the deferred rewind. 0 when the swap is a
  // hard cut, so the rewind stays synchronous exactly as it was before.
  fadeOutMsRef.current = swapAnimates ? swapMs : 0;
  // 'dissolve' clears one side fully before the other arrives; 'fade' overlaps.
  const swapDelay = swapTrans === 'dissolve' ? swapMs : 0;

  const videoStyle: React.CSSProperties = swapAnimates
    ? {
      opacity: isPlaying ? 1 : 0,
      transition: `opacity ${swapMs}ms ease-in-out ${isPlaying ? swapDelay : 0}ms`,
      // Kept mounted so it can fade; pulled out of hit-testing while hidden.
      pointerEvents: 'none',
    }
    : { display: isPlaying ? 'block' : 'none' };

  const idleLayerStyle: React.CSSProperties = swapAnimates
    ? {
      opacity: isPlaying ? 0 : 1,
      transition: `opacity ${swapMs}ms ease-in-out ${isPlaying ? 0 : swapDelay}ms`,
      pointerEvents: 'none',
    }
    : {};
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
      {/* Idle layers stay mounted through the swap so they can fade out; the
          slideshow's own timer is parked via `active` the moment playback starts,
          so nothing advances behind the video. When the swap isn't animated the
          wrapper is simply hidden, matching the previous hard cut. */}
      {(useSlideshow || idleImage || idleLoopingVideo || idleGifImage || idleFallback) && (!isPlaying || swapAnimates) && (
        <div style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          ...idleLayerStyle,
        }}>
          {/* Idle slideshow — cycles while idle, parks on the first image while playing */}
          {useSlideshow && (
            <IdleSlideshow
              images={slideshowImages}
              durationSec={cfg.idleSlideshow?.durationSec}
              transition={cfg.idleSlideshow?.transition}
              transitionMs={cfg.idleSlideshow?.transitionMs}
              active={!isPlaying}
            />
          )}

          {/* Idle video loop — plays muted on repeat while idle */}
          {idleLoopingVideo && (
            <video
              src={idleLoopingVideo}
              autoPlay
              loop
              muted
              playsInline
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

          {/* Idle GIF — animates natively in <img>, no autoplay/loop wiring needed */}
          {idleGifImage && (
            <img
              src={idleGifImage}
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

          {/* Idle image */}
          {idleImage && (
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
          {!idleImage && !useSlideshow && !idleLoopingVideo && !idleGifImage && idleFallback && (
            <IdleScreen isIdle={true} idle={idleFallback} />
          )}
        </div>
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
          zIndex: 1,
          ...videoStyle,
        }}
      />
    </div>
  );
}
