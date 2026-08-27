import { useCallback, useEffect, useRef, useState } from 'react';
import { IdleSlideshow, IDLE_SLIDESHOW_DEFAULTS } from '@/components/core/IdleSlideshow';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useSignalTrigger, type SignalKind, type SignalSource } from '@/hooks/useSignalTrigger';
import { config as appConfig } from '@/lib/config';
import { decideSlotAction } from '../../photoSlotRouting';
import type { GlobalMapConfig } from '../../types';
import './PhotoSlot.css';

/** Shipped artwork, shown when the app has no idle content configured. */
const DEFAULT_PHOTO = '/display/map_photo.svg';

interface PhotoSlotProps {
  config: GlobalMapConfig;
  instanceId: string;
}

/**
 * The photo frame at the top of the portrait, upgraded from a static image into
 * a signal-triggered media surface.
 *
 * Behaviour is custom07-osc's, scoped to this box instead of the whole screen:
 * idle content shows here, a COM digit (or OSC value) swaps it for the trigger
 * video, and the video's end returns it to idle. A second signal during playback
 * returns to idle early — see `photoSlotRouting.ts` for why that toggle needs a
 * debounce that custom07 does not.
 *
 * The slot never takes pointer events, so the map's press-and-hold pins stay
 * live underneath while a clip plays.
 */
export function PhotoSlot({ config: cfg, instanceId }: PhotoSlotProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  // Mirrors isPlaying for the signal handler, which must read the current value
  // without re-subscribing the WebSocket every time playback flips.
  const playingRef = useRef(false);
  const mountedRef = useRef(true);
  // Fade-out duration, read by the stop/ended callbacks without making them
  // depend on values computed during render.
  const fadeOutMsRef = useRef(0);
  // Pending deferred rewind (see scheduleRewind), so a re-trigger can cancel it.
  const rewindRef = useRef<number | null>(null);
  // Timestamp of the last accepted trigger, for the repeat-window debounce.
  const lastTriggerRef = useRef(0);

  const [isPlaying, setIsPlaying] = useState(false);

  // Gated on a real device id so the `?preview=global-map` harness, which has no
  // device or API key, does not post heartbeats into the void.
  const deviceId = appConfig().deviceId;
  const { setStatus } = useHeartbeat({
    deviceId,
    templateType: 'custom10-wipro-global-map',
    instanceId,
    enabled: !!deviceId,
  });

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

  const playVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!video.src) {
      console.warn('[GlobalMap] trigger fired but no video is configured (check videoUrl)');
      return;
    }

    playingRef.current = true;
    setIsPlaying(true);
    setStatus('playing');
    // Beat any rewind still pending from the previous fade-out, then start clean.
    if (rewindRef.current !== null) {
      window.clearTimeout(rewindRef.current);
      rewindRef.current = null;
    }
    video.currentTime = 0;
    video.play().catch((err) => {
      console.error('[GlobalMap] video.play() failed (autoplay blocked or bad src):', err);
      playingRef.current = false;
      setIsPlaying(false);
      setStatus('idle');
    });
  }, [setStatus]);

  const stopVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video || !playingRef.current) return;

    video.pause();
    playingRef.current = false;
    setIsPlaying(false);
    setStatus('idle');
    scheduleRewind(video, fadeOutMsRef.current);
  }, [setStatus, scheduleRewind]);

  // ---- Hardware signals, via the agent's local bridge on 127.0.0.1:3402 ----
  const inputSource = cfg.inputSource === 'osc' ? 'osc' : 'com';

  const handleSignal = useCallback((signal: string, source: SignalSource, kind: SignalKind) => {
    const now = Date.now();
    const action = decideSlotAction({
      signal,
      source,
      kind,
      inputSource,
      comSignal: cfg.comSignal,
      isPlaying: playingRef.current,
      msSinceLastTrigger: lastTriggerRef.current === 0 ? Infinity : now - lastTriggerRef.current,
      repeatWindowMs: cfg.repeatWindowMs,
    });

    if (action === 'ignore') return;
    // Only a routed trigger re-arms the debounce; a hangup is not a press and
    // must not shorten the window for a press that may follow it.
    if (kind === 'value' || kind === 'pickup') lastTriggerRef.current = now;

    if (action === 'play') playVideo();
    else stopVideo();
  }, [inputSource, cfg.comSignal, cfg.repeatWindowMs, playVideo, stopVideo]);

  useSignalTrigger({ enabled: true, onSignal: handleSignal });

  // ---- Keyboard fallback ----
  // Space toggles, Escape stops — the same handlers the hardware drives, so the
  // real play/stop path can be exercised without an agent or a serial port.
  // Kiosks have no keyboard attached, so this is inert in production.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();   // stop the page scrolling on space
        if (playingRef.current) stopVideo();
        else playVideo();
      } else if (e.code === 'Escape') {
        stopVideo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playVideo, stopVideo]);

  // ---- Video ended -> back to idle ----
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onEnded = () => {
      if (!mountedRef.current) return;
      playingRef.current = false;
      setIsPlaying(false);
      setStatus('idle');
      scheduleRewind(video, fadeOutMsRef.current);
    };
    video.addEventListener('ended', onEnded);
    return () => video.removeEventListener('ended', onEnded);
  }, [setStatus, scheduleRewind]);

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
    return () => {
      mountedRef.current = false;
      if (rewindRef.current !== null) {
        window.clearTimeout(rewindRef.current);
        rewindRef.current = null;
      }
    };
  }, []);

  // ---- Idle content precedence ----
  // Matches custom07-osc: `idleMode` absent means the legacy single-image
  // behaviour. A slideshow set to fewer than 2 images falls through to that
  // single image rather than showing black.
  const slideshowImages = (cfg.idleSlideshow?.images || []).filter((img) => img?.url);
  const useSlideshow = cfg.idleMode === 'slideshow' && slideshowImages.length >= 2;
  const singleSlide = cfg.idleMode === 'slideshow' && slideshowImages.length === 1
    ? slideshowImages[0].url
    : undefined;

  // 'video-loop' is the dedicated mode; 'gif' pointing at a video extension
  // covers pre-split configs that were never migrated.
  const idleVideoLoop = cfg.idleMode === 'video-loop' ? cfg.idleVideoLoopUrl : undefined;
  const idleGifIsVideo = cfg.idleMode === 'gif' && /\.(mp4|webm|mov|m4v)$/i.test(cfg.idleGifUrl || '');
  const idleLoopingVideo = idleVideoLoop || (idleGifIsVideo ? cfg.idleGifUrl : undefined);
  const idleGifImage = cfg.idleMode === 'gif' && !idleGifIsVideo ? cfg.idleGifUrl : undefined;

  // The shipped artwork is the last resort, so a device with nothing configured
  // looks exactly as it did before this slot could play anything.
  const configuredImage = singleSlide || (!useSlideshow ? cfg.idleImageUrl : undefined);
  const hasIdleContent = useSlideshow || !!configuredImage || !!idleLoopingVideo || !!idleGifImage;
  const idleImage = hasIdleContent ? configuredImage : DEFAULT_PHOTO;

  // ---- Idle <-> video swap ----
  // Reuses the slideshow's configured transition so the trigger reads as part of
  // the same piece rather than a hard cut. Only the opacity transitions apply —
  // a slide would fight the video's framing — so slide-* and cut fall through to
  // an instant swap.
  const swapTrans = cfg.idleSlideshow?.transition ?? IDLE_SLIDESHOW_DEFAULTS.transition;
  const swapMs = Math.max(0, cfg.idleSlideshow?.transitionMs ?? IDLE_SLIDESHOW_DEFAULTS.transitionMs);
  const swapAnimates = swapTrans === 'fade' || swapTrans === 'dissolve';
  // Read by stopVideo/onEnded to time the deferred rewind. 0 on a hard cut, so
  // the rewind stays synchronous.
  fadeOutMsRef.current = swapAnimates ? swapMs : 0;
  // 'dissolve' clears one side fully before the other arrives; 'fade' overlaps.
  const swapDelay = swapTrans === 'dissolve' ? swapMs : 0;

  const videoStyle: React.CSSProperties = swapAnimates
    ? {
      opacity: isPlaying ? 1 : 0,
      transition: `opacity ${swapMs}ms ease-in-out ${isPlaying ? swapDelay : 0}ms`,
    }
    : { display: isPlaying ? 'block' : 'none' };

  const idleLayerStyle: React.CSSProperties = swapAnimates
    ? {
      opacity: isPlaying ? 0 : 1,
      transition: `opacity ${swapMs}ms ease-in-out ${isPlaying ? 0 : swapDelay}ms`,
    }
    : { display: isPlaying ? 'none' : 'block' };

  return (
    <div className="gm-slot">
      {/* Idle layers stay mounted through the swap so they can fade out. The
          slideshow's timer is parked via `active` the moment playback starts, so
          nothing advances behind the video. */}
      <div className="gm-slot__layer" style={idleLayerStyle}>
        {useSlideshow && (
          <IdleSlideshow
            images={slideshowImages}
            durationSec={cfg.idleSlideshow?.durationSec}
            transition={cfg.idleSlideshow?.transition}
            transitionMs={cfg.idleSlideshow?.transitionMs}
            active={!isPlaying}
          />
        )}

        {idleLoopingVideo && (
          <video className="gm-slot__media" src={idleLoopingVideo} autoPlay loop muted playsInline />
        )}

        {/* A GIF animates natively in an img element — no autoplay wiring needed. */}
        {idleGifImage && <img className="gm-slot__media" src={idleGifImage} alt="" />}

        {idleImage && <img className="gm-slot__media" src={idleImage} alt="" />}
      </div>

      <video ref={videoRef} className="gm-slot__media gm-slot__video" playsInline style={videoStyle} />
    </div>
  );
}
