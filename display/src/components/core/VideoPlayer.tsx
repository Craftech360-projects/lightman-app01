import { useCallback, useEffect, useRef, useState } from 'react';

interface VideoPlayerProps {
  src: string;
  muted?: boolean;
  volume?: number;
  fit?: 'cover' | 'contain';
  backgroundColor?: string;
  loop?: boolean;
  autoPlay?: boolean;
  onError?: (error: Error) => void;
  onEnded?: () => void;
  className?: string;
}

const MAX_RETRIES = 3;
const CROSSFADE_MS = 500;

function getBackoffDelay(attempt: number): number {
  // 1s, 2s, 4s
  return Math.pow(2, attempt) * 1000;
}

export function VideoPlayer({
  src,
  muted = false,
  volume = 100,
  fit = 'cover',
  backgroundColor = '#000',
  loop = true,
  autoPlay = true,
  onError,
  onEnded,
  className,
}: VideoPlayerProps) {
  const videoARef = useRef<HTMLVideoElement>(null);
  const videoBRef = useRef<HTMLVideoElement>(null);

  // Track which video element is currently active ('a' or 'b')
  const [activeVideo, setActiveVideo] = useState<'a' | 'b'>('a');
  const [, setIsTransitioning] = useState(false);

  // Opacity states for crossfade - controlled via state for inline styles
  const [opacityA, setOpacityA] = useState(1);
  const [opacityB, setOpacityB] = useState(0);

  // Track the src that is currently loaded on the active video
  const activeSrcRef = useRef<string>(src);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTransitioningRef = useRef(false);
  const mountedRef = useRef(true);

  // ─── Helpers ─────────────────────────────────────────────

  const getActiveVideoEl = useCallback((): HTMLVideoElement | null => {
    if (activeVideo === 'a') {
      return videoARef.current;
    }
    return videoBRef.current;
  }, [activeVideo]);

  const getStandbyVideoEl = useCallback((): HTMLVideoElement | null => {
    if (activeVideo === 'a') {
      return videoBRef.current;
    }
    return videoARef.current;
  }, [activeVideo]);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const applyAudioSettings = useCallback(
    (video: HTMLVideoElement): void => {
      video.muted = muted;
      if (!muted) {
        video.volume = Math.max(0, Math.min(1, volume / 100));
      }
    },
    [muted, volume],
  );

  // ─── Safe play wrapper ───────────────────────────────────
  // Handles autoplay policy: try with current muted state,
  // if rejected try again muted.

  const safePlay = useCallback(
    (video: HTMLVideoElement): void => {
      if (!video) return;
      applyAudioSettings(video);

      var playResult;
      try {
        playResult = video.play();
      } catch (_e) {
        // Synchronous throw on very old browsers - ignore
        return;
      }

      if (playResult && typeof playResult.then === 'function') {
        playResult.then(function () {
          // Playing successfully
        }).catch(function () {
          // Autoplay was blocked - try muted
          if (!video.muted) {
            video.muted = true;
            var retryResult;
            try {
              retryResult = video.play();
            } catch (_e2) {
              return;
            }
            if (retryResult && typeof retryResult.then === 'function') {
              retryResult.then(function () {
                // Re-apply requested audio state (for non-muted playback paths)
                applyAudioSettings(video);
              }).catch(function () {
                // Still blocked - nothing more we can do
              });
            }
          }
        });
      }
    },
    [applyAudioSettings],
  );

  // ─── Load video with retry logic ─────────────────────────

  const loadVideoWithRetry = useCallback(
    (video: HTMLVideoElement, videoSrc: string, attempt: number): void => {
      if (!mountedRef.current) return;

      clearRetryTimer();

      var handleCanPlay: (() => void) | null = null;
      var handleError: (() => void) | null = null;

      var cleanup = function () {
        if (handleCanPlay) {
          video.removeEventListener('canplaythrough', handleCanPlay);
        }
        if (handleError) {
          video.removeEventListener('error', handleError);
        }
      };

      handleCanPlay = function () {
        cleanup();
        if (!mountedRef.current) return;
        retryCountRef.current = 0;

        if (autoPlay) {
          safePlay(video);
        }
      };

      handleError = function () {
        cleanup();
        if (!mountedRef.current) return;

        if (attempt < MAX_RETRIES) {
          var delay = getBackoffDelay(attempt);
          retryTimerRef.current = setTimeout(function () {
            if (!mountedRef.current) return;
            loadVideoWithRetry(video, videoSrc, attempt + 1);
          }, delay);
        } else {
          // All retries exhausted
          if (onError) {
            onError(new Error('Video failed to load after ' + MAX_RETRIES + ' attempts: ' + videoSrc));
          }
        }
      };

      video.addEventListener('canplaythrough', handleCanPlay, { once: true });
      video.addEventListener('error', handleError, { once: true });

      video.preload = 'auto';
      video.src = videoSrc;
      video.load();
    },
    [autoPlay, clearRetryTimer, onError, safePlay],
  );

  // ─── Crossfade transition ────────────────────────────────

  const crossfadeTo = useCallback(
    (newSrc: string): void => {
      if (isTransitioningRef.current) return;
      isTransitioningRef.current = true;
      setIsTransitioning(true);

      var standby = getStandbyVideoEl();
      if (!standby) {
        isTransitioningRef.current = false;
        setIsTransitioning(false);
        return;
      }

      var handleStandbyReady: (() => void) | null = null;
      var handleStandbyError: (() => void) | null = null;

      var cleanupStandby = function () {
        if (handleStandbyReady) {
          standby!.removeEventListener('canplaythrough', handleStandbyReady);
        }
        if (handleStandbyError) {
          standby!.removeEventListener('error', handleStandbyError);
        }
      };

      var attemptLoadStandby = function (attemptNum: number) {
        if (!mountedRef.current || !standby) return;

        cleanupStandby();

        handleStandbyReady = function () {
          cleanupStandby();
          if (!mountedRef.current || !standby) return;

          // Start playing standby before showing it (avoid black flash)
          safePlay(standby);

          // Perform the crossfade
          var nextActive: 'a' | 'b' = activeVideo === 'a' ? 'b' : 'a';

          if (nextActive === 'a') {
            setOpacityA(1);
            setOpacityB(0);
          } else {
            setOpacityA(0);
            setOpacityB(1);
          }

          // After transition completes, clean up old video
          setTimeout(function () {
            if (!mountedRef.current) return;

            var oldVideo = getActiveVideoEl();
            if (oldVideo) {
              oldVideo.pause();
              oldVideo.removeAttribute('src');
              oldVideo.load();
            }

            setActiveVideo(nextActive);
            activeSrcRef.current = newSrc;
            isTransitioningRef.current = false;
            setIsTransitioning(false);
          }, CROSSFADE_MS + 50);
        };

        handleStandbyError = function () {
          cleanupStandby();
          if (!mountedRef.current) return;

          if (attemptNum < MAX_RETRIES) {
            var delay = getBackoffDelay(attemptNum);
            retryTimerRef.current = setTimeout(function () {
              if (!mountedRef.current) return;
              attemptLoadStandby(attemptNum + 1);
            }, delay);
          } else {
            isTransitioningRef.current = false;
            setIsTransitioning(false);
            if (onError) {
              onError(new Error('Video crossfade failed after ' + MAX_RETRIES + ' attempts: ' + newSrc));
            }
          }
        };

        standby!.addEventListener('canplaythrough', handleStandbyReady, { once: true });
        standby!.addEventListener('error', handleStandbyError, { once: true });

        standby!.preload = 'auto';
        standby!.src = newSrc;
        standby!.load();
      };

      attemptLoadStandby(0);
    },
    [activeVideo, getActiveVideoEl, getStandbyVideoEl, onError, safePlay],
  );

  // ─── Initial mount: load the first video ─────────────────

  useEffect(function () {
    mountedRef.current = true;

    var video = videoARef.current;
    if (video && src) {
      loadVideoWithRetry(video, src, 0);
      activeSrcRef.current = src;
    }

    return function () {
      mountedRef.current = false;
    };
    // Only run on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Handle src changes (crossfade) ──────────────────────

  useEffect(function () {
    // Skip if it's the same src or we're already transitioning
    if (src === activeSrcRef.current) return;
    if (!src) return;

    crossfadeTo(src);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // ─── Muted / volume sync ─────────────────────────────────

  useEffect(
    function () {
      var active = getActiveVideoEl();
      if (active) {
        active.muted = muted;
        if (!muted) {
          active.volume = Math.max(0, Math.min(1, volume / 100));
        }
      }
    },
    [muted, volume, activeVideo, getActiveVideoEl],
  );

  // ─── Loop / ended handling ───────────────────────────────

  useEffect(
    function () {
      var videoA = videoARef.current;
      var videoB = videoBRef.current;

      var handleEndedA = function () {
        if (!mountedRef.current) return;
        if (loop) {
          if (videoA) {
            videoA.currentTime = 0;
            safePlay(videoA);
          }
        } else {
          if (onEnded) {
            onEnded();
          }
        }
      };

      var handleEndedB = function () {
        if (!mountedRef.current) return;
        if (loop) {
          if (videoB) {
            videoB.currentTime = 0;
            safePlay(videoB);
          }
        } else {
          if (onEnded) {
            onEnded();
          }
        }
      };

      if (videoA) {
        videoA.addEventListener('ended', handleEndedA);
      }
      if (videoB) {
        videoB.addEventListener('ended', handleEndedB);
      }

      return function () {
        if (videoA) {
          videoA.removeEventListener('ended', handleEndedA);
        }
        if (videoB) {
          videoB.removeEventListener('ended', handleEndedB);
        }
      };
    },
    [loop, onEnded, safePlay],
  );

  // ─── Clean unmount ───────────────────────────────────────

  useEffect(function () {
    return function () {
      mountedRef.current = false;
      clearRetryTimer();

      var videoA = videoARef.current;
      var videoB = videoBRef.current;

      if (videoA) {
        videoA.pause();
        videoA.removeAttribute('src');
        videoA.load();
      }
      if (videoB) {
        videoB.pause();
        videoB.removeAttribute('src');
        videoB.load();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Shared video element styles ─────────────────────────

  var baseVideoStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    objectFit: fit,
    display: 'block',
    transform: 'translateZ(0)',
    transition: 'opacity ' + CROSSFADE_MS + 'ms ease-in-out',
  };

  var videoAStyle: React.CSSProperties = {
    ...baseVideoStyle,
    opacity: opacityA,
    zIndex: activeVideo === 'a' ? 1 : 0,
  };

  var videoBStyle: React.CSSProperties = {
    ...baseVideoStyle,
    opacity: opacityB,
    zIndex: activeVideo === 'b' ? 1 : 0,
  };

  var containerStyle: React.CSSProperties = {
    position: 'relative',
    width: '100%',
    height: '100%',
    backgroundColor: backgroundColor,
    overflow: 'hidden',
  };

  return (
    <div style={containerStyle} className={className}>
      <video
        ref={videoARef}
        style={videoAStyle}
        muted={muted}
        loop={loop}
        playsInline
        preload="auto"
      />
      <video
        ref={videoBRef}
        style={videoBStyle}
        muted={muted}
        loop={loop}
        playsInline
        preload="auto"
      />
    </div>
  );
}
