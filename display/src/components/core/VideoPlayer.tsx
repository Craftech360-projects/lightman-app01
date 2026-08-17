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
  /**
   * Called when the video has frozen and in-place recovery (reloading the
   * <video> element) has failed to restore frame presentation. The parent
   * should escalate — typically a rate-limited full page reload.
   */
  onUnrecoverable?: () => void;
  className?: string;
}

const MAX_RETRIES = 3;
const CROSSFADE_MS = 500;
const STALL_RECOVERY_MS = 8_000;        // strike 1: reload the <video> element in place
const STALL_UNRECOVERABLE_MS = 25_000;  // strike 2: escalate to a page reload
const RECOVERY_COOLDOWN_MS = 10_000;
const MAX_TRANSITION_MS = 20_000;       // force-end a crossfade that never completes
const DEADLINE_MIN_MS = 1_000;          // floor for the self-rescheduling freeze timer
const HAVE_CURRENT_DATA = 2;
// Earliest-playable signals, in the order they normally fire. Playback starts on
// the first one that arrives instead of waiting for full-file buffering.
const READY_EVENTS = ['loadeddata', 'canplay', 'canplaythrough'] as const;

// requestVideoFrameCallback (Chrome 83+, Baseline 2024) fires only when a new
// frame is presented to the compositor, so it stops the instant a video freezes
// visually — a more precise freeze signal than currentTime (which can keep
// advancing from the audio clock while the picture is frozen). Accessed through
// an unknown cast so we don't depend on a particular TS lib.dom version.
interface VideoFrameCapability {
  requestVideoFrameCallback(cb: (now: number, metadata: { mediaTime: number }) => void): number;
  cancelVideoFrameCallback(handle: number): void;
}

function getVideoFrameCapability(video: HTMLVideoElement): VideoFrameCapability | null {
  const v = video as unknown as Partial<VideoFrameCapability>;
  if (typeof v.requestVideoFrameCallback === 'function' && typeof v.cancelVideoFrameCallback === 'function') {
    return v as VideoFrameCapability;
  }
  return null;
}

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
  onUnrecoverable,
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
  const lastRecoveryAtRef = useRef(0);

  // Freeze detector (event-driven via requestVideoFrameCallback)
  const lastFrameAtRef = useRef(0);
  const lastMediaTimeRef = useRef(0);
  const deadlineTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rvfcHandleRef = useRef<number | null>(null);
  const transitionSafetyRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

      let playResult;
      try {
        playResult = video.play();
      } catch (_e) {
        // Synchronous throw on very old browsers - ignore
        return;
      }

      if (playResult && typeof playResult.then === 'function') {
        playResult.then(() => {
          // Playing successfully
        }).catch(() => {
          // Autoplay was blocked - try muted
          if (!video.muted) {
            video.muted = true;
            let retryResult;
            try {
              retryResult = video.play();
            } catch (_e2) {
              return;
            }
            if (retryResult && typeof retryResult.then === 'function') {
              retryResult.then(() => {
                // Re-apply requested audio state (for non-muted playback paths)
                applyAudioSettings(video);
              }).catch(() => {
                // Still blocked - nothing more we can do
              });
            }
          }
        });
      }
    },
    [applyAudioSettings],
  );

  const recoverActiveVideo = useCallback(
    (reason: string): void => {
      const now = Date.now();
      if (now - lastRecoveryAtRef.current < RECOVERY_COOLDOWN_MS) return;

      const video = getActiveVideoEl();
      const videoSrc = activeSrcRef.current || src;
      if (!video || !videoSrc || isTransitioningRef.current) return;

      lastRecoveryAtRef.current = now;

      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const resumeTime = duration > 1
        ? Math.min(Math.max(0, currentTime + 0.25), Math.max(0, duration - 0.5))
        : 0;

      let handleReady: (() => void) | null = null;
      let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (handleReady) {
          video.removeEventListener('canplay', handleReady);
          video.removeEventListener('loadedmetadata', handleReady);
        }
        if (fallbackTimer !== null) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
      };

      handleReady = () => {
        cleanup();
        if (!mountedRef.current) return;

        if (resumeTime > 0) {
          try {
            video.currentTime = resumeTime;
          } catch {
            // If the seek is rejected during recovery, replaying from the start is still better than a frozen frame.
          }
        }

        lastFrameAtRef.current = Date.now();
        lastMediaTimeRef.current = video.currentTime;
        safePlay(video);
      };

      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
        video.addEventListener('loadedmetadata', handleReady, { once: true });
        video.addEventListener('canplay', handleReady, { once: true });
        video.preload = 'auto';
        video.src = videoSrc;
        video.load();

        fallbackTimer = setTimeout(() => {
          handleReady?.();
        }, 3_000);
      } catch (err) {
        cleanup();
        onError?.(err instanceof Error ? err : new Error(`Video recovery failed after ${reason}`));
      }
    },
    [getActiveVideoEl, onError, safePlay, src],
  );

  // ─── Load video with retry logic ─────────────────────────

  const loadVideoWithRetry = useCallback(
    (video: HTMLVideoElement, videoSrc: string, attempt: number): void => {
      if (!mountedRef.current) return;

      clearRetryTimer();

      let handleCanPlay: (() => void) | null = null;
      let handleError: (() => void) | null = null;

      const cleanup = () => {
        if (handleCanPlay) {
          for (const evt of READY_EVENTS) video.removeEventListener(evt, handleCanPlay);
        }
        if (handleError) {
          video.removeEventListener('error', handleError);
        }
      };

      handleCanPlay = () => {
        cleanup();
        if (!mountedRef.current) return;
        retryCountRef.current = 0;

        if (autoPlay) {
          safePlay(video);
        }
      };

      handleError = () => {
        cleanup();
        if (!mountedRef.current) return;

        if (attempt < MAX_RETRIES) {
          const delay = getBackoffDelay(attempt);
          retryTimerRef.current = setTimeout(() => {
            if (!mountedRef.current) return;
            loadVideoWithRetry(video, videoSrc, attempt + 1);
          }, delay);
        } else {
          // All retries exhausted
          if (onError) {
            onError(new Error(`Video failed to load after ${MAX_RETRIES} attempts: ${videoSrc}`));
          }
        }
      };

      // Whichever readiness event lands first wins (cleanup removes the rest).
      // Waiting on canplaythrough alone stalls the first frame: Chrome only
      // fires it once it predicts the WHOLE file can play through without
      // rebuffering, which on a large loop video is seconds of black screen
      // even though the opening frames are already decodable.
      for (const evt of READY_EVENTS) video.addEventListener(evt, handleCanPlay!, { once: true });
      video.addEventListener('error', handleError, { once: true });

      // Let the browser start on its own the moment it has data, without
      // waiting for our event handler to be scheduled.
      video.autoplay = autoPlay;
      video.preload = 'auto';
      video.src = videoSrc;
      video.load();

      // A cached/already-buffered source can reach a playable readyState before
      // the listeners above are attached — no event would ever fire for it.
      if (autoPlay && video.readyState >= HAVE_CURRENT_DATA) handleCanPlay();
    },
    [autoPlay, clearRetryTimer, onError, safePlay],
  );

  // ─── Crossfade transition ────────────────────────────────

  const crossfadeTo = useCallback(
    (newSrc: string): void => {
      if (isTransitioningRef.current) return;
      isTransitioningRef.current = true;
      setIsTransitioning(true);

      // Safety net: if the standby never fires canplaythrough/error (e.g. a
      // network stall), force-end the transition so the freeze detector — which
      // is disabled while transitioning — is not deadlocked forever.
      if (transitionSafetyRef.current) clearTimeout(transitionSafetyRef.current);
      transitionSafetyRef.current = setTimeout(() => {
        transitionSafetyRef.current = null;
        if (isTransitioningRef.current) {
          isTransitioningRef.current = false;
          setIsTransitioning(false);
        }
      }, MAX_TRANSITION_MS);

      const standby = getStandbyVideoEl();
      if (!standby) {
        if (transitionSafetyRef.current) { clearTimeout(transitionSafetyRef.current); transitionSafetyRef.current = null; }
        isTransitioningRef.current = false;
        setIsTransitioning(false);
        return;
      }

      let handleStandbyReady: (() => void) | null = null;
      let handleStandbyError: (() => void) | null = null;

      const cleanupStandby = () => {
        if (handleStandbyReady) {
          standby!.removeEventListener('canplaythrough', handleStandbyReady);
        }
        if (handleStandbyError) {
          standby!.removeEventListener('error', handleStandbyError);
        }
      };

      const attemptLoadStandby = (attemptNum: number) => {
        if (!mountedRef.current || !standby) return;

        cleanupStandby();

        handleStandbyReady = () => {
          cleanupStandby();
          if (!mountedRef.current || !standby) return;

          // Start playing standby before showing it (avoid black flash)
          safePlay(standby);

          // Perform the crossfade
          const nextActive: 'a' | 'b' = activeVideo === 'a' ? 'b' : 'a';

          if (nextActive === 'a') {
            setOpacityA(1);
            setOpacityB(0);
          } else {
            setOpacityA(0);
            setOpacityB(1);
          }

          // After transition completes, clean up old video
          setTimeout(() => {
            if (!mountedRef.current) return;

            const oldVideo = getActiveVideoEl();
            if (oldVideo) {
              oldVideo.pause();
              oldVideo.removeAttribute('src');
              oldVideo.load();
            }

            setActiveVideo(nextActive);
            activeSrcRef.current = newSrc;
            if (transitionSafetyRef.current) { clearTimeout(transitionSafetyRef.current); transitionSafetyRef.current = null; }
            isTransitioningRef.current = false;
            setIsTransitioning(false);
          }, CROSSFADE_MS + 50);
        };

        handleStandbyError = () => {
          cleanupStandby();
          if (!mountedRef.current) return;

          if (attemptNum < MAX_RETRIES) {
            const delay = getBackoffDelay(attemptNum);
            retryTimerRef.current = setTimeout(() => {
              if (!mountedRef.current) return;
              attemptLoadStandby(attemptNum + 1);
            }, delay);
          } else {
            if (transitionSafetyRef.current) { clearTimeout(transitionSafetyRef.current); transitionSafetyRef.current = null; }
            isTransitioningRef.current = false;
            setIsTransitioning(false);
            if (onError) {
              onError(new Error(`Video crossfade failed after ${MAX_RETRIES} attempts: ${newSrc}`));
            }
          }
        };

        standby!.addEventListener('canplaythrough', handleStandbyReady, { once: true });
        standby!.addEventListener('error', handleStandbyError, { once: true });

        // The standby must stay dark until the crossfade begins, so it never
        // inherits the autoplay flag set on the initial-load path above.
        standby!.autoplay = false;
        standby!.preload = 'auto';
        standby!.src = newSrc;
        standby!.load();
      };

      attemptLoadStandby(0);
    },
    [activeVideo, getActiveVideoEl, getStandbyVideoEl, onError, safePlay],
  );

  // ─── Initial mount: load the first video ─────────────────

  useEffect(() => {
    mountedRef.current = true;

    const video = videoARef.current;
    if (video && src) {
      loadVideoWithRetry(video, src, 0);
      activeSrcRef.current = src;
    }

    return () => {
      mountedRef.current = false;
    };
    // Only run on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Handle src changes (crossfade) ──────────────────────

  useEffect(() => {
    // Skip if it's the same src or we're already transitioning
    if (src === activeSrcRef.current) return;
    if (!src) return;

    crossfadeTo(src);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // ─── Muted / volume sync ─────────────────────────────────

  useEffect(
    () => {
      const active = getActiveVideoEl();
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
    () => {
      const videoA = videoARef.current;
      const videoB = videoBRef.current;

      const handleEndedA = () => {
        if (!mountedRef.current) return;
        if (loop) {
          if (videoA) {
            videoA.currentTime = 0;
            safePlay(videoA);
          }
        } else {
          onEnded?.();
        }
      };

      const handleEndedB = () => {
        if (!mountedRef.current) return;
        if (loop) {
          if (videoB) {
            videoB.currentTime = 0;
            safePlay(videoB);
          }
        } else {
          onEnded?.();
        }
      };

      if (videoA) {
        videoA.addEventListener('ended', handleEndedA);
      }
      if (videoB) {
        videoB.addEventListener('ended', handleEndedB);
      }

      return () => {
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

  // ─── Freeze detector (event-driven) ─────────────────────
  // Kiosk Chrome can leave a video mounted but visually frozen (wedged renderer,
  // stalled decoder, throttled background window). requestVideoFrameCallback
  // fires only when a NEW frame reaches the compositor, so it stops the instant
  // the picture freezes. No setInterval: a single deadline timer reschedules
  // itself and only wakes near a real stall — lower idle cost than polling.

  useEffect(() => {
    if (!autoPlay || !src) return;

    const initial = getActiveVideoEl();
    if (!initial) return;

    lastFrameAtRef.current = Date.now();
    lastMediaTimeRef.current = Number.isFinite(initial.currentTime) ? initial.currentTime : 0;

    const cap = getVideoFrameCapability(initial);

    const clearDeadline = () => {
      if (deadlineTimerRef.current !== null) {
        clearTimeout(deadlineTimerRef.current);
        deadlineTimerRef.current = null;
      }
    };

    const scheduleDeadline = (ms: number) => {
      clearDeadline();
      deadlineTimerRef.current = setTimeout(runDeadline, Math.max(DEADLINE_MIN_MS, ms));
    };

    // Hoisted so scheduleDeadline (a const above) can reference it.
    function runDeadline(): void {
      deadlineTimerRef.current = null;
      if (!mountedRef.current) return;

      const video = getActiveVideoEl();
      const shouldBePlaying =
        !!video &&
        !video.ended &&
        !isTransitioningRef.current &&
        (typeof document === 'undefined' || document.visibilityState === 'visible');

      if (!shouldBePlaying) {
        scheduleDeadline(STALL_RECOVERY_MS);
        return;
      }

      // Unexpectedly paused while it should be playing — nudge it back.
      if (video!.paused) {
        if (video!.readyState >= HAVE_CURRENT_DATA) safePlay(video!);
        scheduleDeadline(STALL_RECOVERY_MS);
        return;
      }

      const sinceFrame = Date.now() - lastFrameAtRef.current;

      if (sinceFrame >= STALL_UNRECOVERABLE_MS) {
        // Frames never came back despite in-place recovery — escalate.
        onUnrecoverable?.();
        scheduleDeadline(STALL_RECOVERY_MS);
        return;
      }

      if (sinceFrame >= STALL_RECOVERY_MS) {
        recoverActiveVideo('no presented frames');
        scheduleDeadline(STALL_RECOVERY_MS);
        return;
      }

      scheduleDeadline(STALL_RECOVERY_MS - sinceFrame);
    }

    // Primary signal: a frame was presented to the compositor.
    let frameCb: ((now: number, metadata: { mediaTime: number }) => void) | null = null;
    // Fallback signal when rVFC is unavailable: media clock advanced.
    const onTimeUpdate = () => {
      const t = Number.isFinite(initial.currentTime) ? initial.currentTime : 0;
      if (t > lastMediaTimeRef.current + 0.01) {
        lastMediaTimeRef.current = t;
        lastFrameAtRef.current = Date.now();
      }
    };

    if (cap) {
      // Re-register on the SAME element we captured (cap), not the live active
      // element: the effect re-subscribes when activeVideo changes, and keeping
      // the handle tied to one element means cleanup cancels the right callback
      // instead of leaking a chain across crossfades.
      frameCb = () => {
        lastFrameAtRef.current = Date.now();
        if (!mountedRef.current) return;
        rvfcHandleRef.current = cap.requestVideoFrameCallback(frameCb!);
      };
      rvfcHandleRef.current = cap.requestVideoFrameCallback(frameCb);
    } else {
      initial.addEventListener('timeupdate', onTimeUpdate);
    }

    // Don't count a hidden/backgrounded gap as a freeze; resume on return.
    const onVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      lastFrameAtRef.current = Date.now();
      const el = getActiveVideoEl();
      if (el && el.paused && autoPlay) safePlay(el);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onVisible);

    scheduleDeadline(STALL_RECOVERY_MS);

    return () => {
      clearDeadline();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onVisible);
      if (cap && rvfcHandleRef.current !== null) {
        try { cap.cancelVideoFrameCallback(rvfcHandleRef.current); } catch { /* ignore */ }
      } else {
        initial.removeEventListener('timeupdate', onTimeUpdate);
      }
      rvfcHandleRef.current = null;
    };
  }, [autoPlay, activeVideo, getActiveVideoEl, recoverActiveVideo, safePlay, src, onUnrecoverable]);

  // ─── Clean unmount ───────────────────────────────────────

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      clearRetryTimer();

      if (deadlineTimerRef.current !== null) {
        clearTimeout(deadlineTimerRef.current);
        deadlineTimerRef.current = null;
      }
      if (transitionSafetyRef.current !== null) {
        clearTimeout(transitionSafetyRef.current);
        transitionSafetyRef.current = null;
      }

      const videoA = videoARef.current;
      const videoB = videoBRef.current;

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

  const baseVideoStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    objectFit: fit,
    display: 'block',
    transform: 'translateZ(0)',
    transition: `opacity ${CROSSFADE_MS}ms ease-in-out`,
  };

  const videoAStyle: React.CSSProperties = {
    ...baseVideoStyle,
    opacity: opacityA,
    zIndex: activeVideo === 'a' ? 1 : 0,
  };

  const videoBStyle: React.CSSProperties = {
    ...baseVideoStyle,
    opacity: opacityB,
    zIndex: activeVideo === 'b' ? 1 : 0,
  };

  const containerStyle: React.CSSProperties = {
    position: 'relative',
    width: '100%',
    height: '100%',
    backgroundColor,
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
        data-lightman-active={activeVideo === 'a' ? 'true' : undefined}
      />
      <video
        ref={videoBRef}
        style={videoBStyle}
        muted={muted}
        loop={loop}
        playsInline
        preload="auto"
        data-lightman-active={activeVideo === 'b' ? 'true' : undefined}
      />
    </div>
  );
}
