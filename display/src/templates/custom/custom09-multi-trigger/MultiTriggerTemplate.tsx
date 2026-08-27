import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { IdleScreen } from '@/components/core/IdleScreen';
import { IdleSlideshow } from '@/components/core/IdleSlideshow';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useSignalTrigger, type SignalKind } from '@/hooks/useSignalTrigger';
import { config } from '@/lib/config';
import type { IdleConfig } from '@/lib/types';
import type { MultiTriggerConfig, MultiTriggerVideo } from './types';

interface MultiTriggerTemplateProps {
  config: MultiTriggerConfig;
  instanceId: string;
}

/**
 * A sensor or latching relay holds its value and re-sends it continuously while
 * a visitor is present, and a serial controller can emit a short burst of
 * characters for one physical press. Identical values arriving inside this
 * window are that same activation still being held — one activation plays its
 * video once. The same value after a quiet gap is a genuine new trigger and
 * restarts the video from the beginning, even if that same video is still
 * playing: pressing a button again means "play it again from the top".
 *
 * The default is short enough that a deliberate second press always gets
 * through — a visitor cannot reach for a button twice inside 400ms — and long
 * enough to swallow a press burst. Hardware that streams its value more slowly
 * than that needs a larger window, so it is configurable per app: raise it
 * until the video stops sticking at 0:00. See `repeatWindowMs` in types.ts.
 */
const DEFAULT_REPEAT_WINDOW_MS = 400;
const MAX_REPEAT_WINDOW_MS = 10000;

/**
 * Stall recovery. A museum wall must never sit on a dead frame, so playback is
 * watched on a cheap timer (no per-frame work) and escalated through nudge →
 * micro-seek → reload → idle. Two budgets, because "hasn't started yet" and
 * "froze mid-video" need different patience: a cold 4K file can legitimately
 * take a few seconds to buffer, while a frozen frame halfway through is always
 * a fault.
 */
const STALL_TICK_MS = 500;
const STARTUP = { nudge: 2000, reload: 6000, giveUp: 12000 };
const MIDPLAY = { nudge: 1500, seek: 3000, reload: 5000, giveUp: 9000 };

/** Frozen this close to the end = the video finished; some encodes never fire 'ended'. */
const END_EPSILON_S = 0.35;
const END_FREEZE_MS = 800;

/**
 * Ceiling on the handset-to-ear delay before the default media starts. Raising a
 * handset takes a couple of seconds; anything beyond this is a typo, and a long
 * hold after pickup reads as a broken exhibit.
 */
const MAX_READY_DELAY_S = 30;

export function MultiTriggerTemplate(props: MultiTriggerTemplateProps) {
  const cfg = props.config;

  const videoRef = useRef<HTMLVideoElement>(null);
  const idleLoopRef = useRef<HTMLVideoElement>(null);
  const readyVideoRef = useRef<HTMLVideoElement>(null);
  const mountedRef = useRef(true);

  // Which signal's video is on screen, the URL actually loaded into the
  // element, and a token that invalidates in-flight play() promises.
  const activeSignalRef = useRef<string | null>(null);
  const loadedUrlRef = useRef<string | null>(null);
  const playTokenRef = useRef(0);

  // Last value seen on each channel and when, used to tell a held input's
  // repeats apart from a deliberate re-trigger. Per channel, so master traffic
  // on one source can't break repeat detection on the other. See repeatWindowMs.
  const lastSignalRef = useRef<Partial<Record<'osc' | 'com', { signal: string; at: number }>>>({});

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

  // How long an identical value on the same channel counts as the same
  // activation still being held rather than a fresh press. See the constant.
  const repeatWindowMs = useMemo(() => {
    const raw = Number(cfg.repeatWindowMs);
    if (!Number.isFinite(raw) || raw < 0) return DEFAULT_REPEAT_WINDOW_MS;
    return Math.min(raw, MAX_REPEAT_WINDOW_MS);
  }, [cfg.repeatWindowMs]);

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

  // ---- Handset-to-ear delay ----
  // The default ("ready") media is content the visitor is meant to watch and
  // hear, so it should not begin while the handset is still travelling from the
  // cradle to an ear. Hold it back for this long after the start signal; the
  // idle content stays on screen for the gap.
  //
  // The wait is per pickup, not per clip: armed by the start signal and reset by
  // the hang, so a trigger video that ends mid-call lets the default media
  // resume immediately rather than making the visitor wait again. Trigger videos
  // are never delayed — by the time one is selected the handset is already up.
  const readyDelayMs = useMemo(() => {
    const raw = Number(cfg.readyMediaDelaySec);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.min(raw, MAX_READY_DELAY_S) * 1000;
  }, [cfg.readyMediaDelaySec]);

  const [readyDelayDone, setReadyDelayDone] = useState(false);
  useEffect(() => {
    // Disarmed (back on the hook) — reset so the next pickup waits afresh.
    if (!gated || !isArmed) { setReadyDelayDone(false); return; }
    if (readyDelayMs === 0) { setReadyDelayDone(true); return; }
    setReadyDelayDone(false);
    const id = setTimeout(() => {
      if (mountedRef.current) setReadyDelayDone(true);
    }, readyDelayMs);
    return () => clearTimeout(id);
  }, [gated, isArmed, readyDelayMs]);

  const { setStatus } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'custom09-multi-trigger',
    instanceId: props.instanceId,
  });

  // ---- Play a specific video (interrupt & switch) ----
  const playUrl = useCallback((url: string, signal: string) => {
    const video = videoRef.current;
    if (!video) return;

    // Whether a repeated signal should restart or be ignored is decided in
    // handleSignal, which is the only place that knows how long ago the same
    // value last arrived. By the time we get here the answer is always "play
    // it" — including re-playing the video that is already on screen, which
    // the same-URL branch below turns into a seek to 0.
    activeSignalRef.current = signal;
    setIsPlaying(true);
    setStatus('playing');

    // Each play() gets a token. load() aborts the previous play() promise with
    // an AbortError; without the token that stale rejection would flip us back
    // to idle and hide the video that just started — the "stuck mid-video"
    // black screen.
    const token = ++playTokenRef.current;

    // Every activation starts with sound. The muted fallback below is a
    // last-resort rescue for one refused play(), not a permanent state: the
    // element is reused for every trigger, so leaving muted set here is what
    // silenced the whole session after a single early refusal.
    video.muted = false;

    if (loadedUrlRef.current !== url) {
      // Compare against the URL we set, not video.src: the DOM resolves src to
      // an absolute URL, so a relative "/storage/..." never compares equal and
      // every trigger used to force a full reload.
      loadedUrlRef.current = url;
      video.src = url;
      video.load();       // load() rewinds to 0 — seeking here would race it
    } else if (video.currentTime > 0) {
      try { video.currentTime = 0; } catch { /* seek before metadata — ignore */ }
    }

    video.play().catch((err: unknown) => {
      if (!mountedRef.current || token !== playTokenRef.current) return;

      // Autoplay refused (kiosk Chrome launched without --autoplay-policy).
      // A muted video beats a black screen on the wall, so drop the audio and
      // retry rather than sending the visitor back to idle. playUrl clears
      // `muted` on the next trigger, so this never outlives one activation.
      if (err instanceof DOMException && err.name === 'NotAllowedError' && !video.muted) {
        console.warn('[custom09] autoplay blocked — retrying muted (audio will be retried on the next trigger)');
        video.muted = true;
        video.play().catch(() => {
          if (!mountedRef.current || token !== playTokenRef.current) return;
          activeSignalRef.current = null;
          setIsPlaying(false);
          setStatus('idle');
        });
        return;
      }

      console.warn('[custom09] play() failed:', err);
      activeSignalRef.current = null;
      setIsPlaying(false);
      setStatus('idle');
    });
  }, [setStatus]);

  // ---- Video finished (or was abandoned) → back to idle ----
  // Leaves the element alone: the frame it holds is faded out, not torn down.
  const finishToIdle = useCallback(() => {
    if (!mountedRef.current) return;
    playTokenRef.current++;          // a late play() rejection must not re-hide
    activeSignalRef.current = null;
    setIsPlaying(false);
    setStatus('idle');
  }, [setStatus]);

  // ---- Stop playback and return to idle ----
  const stopPlayback = useCallback(() => {
    const video = videoRef.current;
    playTokenRef.current++;          // invalidate any in-flight play()
    activeSignalRef.current = null;
    if (video) {
      video.pause();
      try { video.currentTime = 0; } catch { /* not seekable yet — ignore */ }
    }
    setIsPlaying(false);
    setStatus('idle');
  }, [setStatus]);

  // ---- Stop signals ----
  // The configured hang value, plus "0" as a universal stop: controllers and
  // sensors drop to 0 to mean "released / nothing selected". "0" only stops
  // when no video claims it, so a video mapped to signal "0" still wins.
  const isConfiguredStop = useCallback(
    (s: string) => stopSignal !== '' && s === stopSignal,
    [stopSignal],
  );
  const isZeroStop = useCallback(
    (s: string) => s === '0' && !signalMap.has('0'),
    [signalMap],
  );

  // ---- Signal handler ----
  // Master start arms the triggers; a stop signal returns to idle (and disarms
  // when gated); otherwise map signal → video.
  const handleSignal = useCallback((raw: string, source: 'osc' | 'com', kind: SignalKind) => {
    // Handset pickup/hangup are not signal values — this template maps values
    // to videos and would otherwise match '*' or '#' against a configured
    // startSignal or signalMap entry. TypeScript won't catch a missing guard
    // here (fewer-arg callbacks are assignable), so it must be explicit.
    if (kind !== 'value') return;

    const signal = String(raw).trim();

    // Held-input detection — same value on this channel, no quiet gap since the last one.
    const now = Date.now();
    const prev = lastSignalRef.current[source];
    const isHeldRepeat = !!prev && prev.signal === signal && now - prev.at <= repeatWindowMs;
    lastSignalRef.current[source] = { signal, at: now };

    // Only value *changes* are logged — a held sensor repeating itself would
    // flood the console. This is what to read over remote debugging (port 9222)
    // when a trigger misbehaves: it shows exactly what the hardware sent.
    if (!isHeldRepeat) console.log(`[custom09] signal ${source}:${signal}`);

    if (mixed) {
      // Master and videos on different sources — route by source.
      if (source === masterSource) {
        if (signal === startSignal) setArmed(true);
        else if (isConfiguredStop(signal) || isZeroStop(signal)) { setArmed(false); stopPlayback(); }
        return;                        // master channel never plays videos
      }
      // Video channel. Only the "0" release stops here — the configured hang
      // value belongs to the master channel and may double as a video signal.
      if (isZeroStop(signal)) { stopPlayback(); return; }
      if (!armedRef.current) return;   // wait for start
    } else {
      // Same source — disambiguate start/stop by value (don't reuse as videos).
      if (gated && signal === startSignal) { setArmed(true); return; }
      if (isConfiguredStop(signal) || isZeroStop(signal)) {
        if (gated) setArmed(false);
        stopPlayback();
        return;
      }
      if (gated && !armedRef.current) return;   // not started yet — wait for start signal
    }

    const url = signalMap.get(signal);
    if (!url) return;            // no video mapped to this signal — ignore

    // Still the same activation being held — neither restart a running video
    // nor replay one that already finished, or the exhibit would loop for as
    // long as the visitor stands there. Anything else is a fresh press and
    // plays, which includes pressing the currently-playing button again.
    if (isHeldRepeat) return;

    playUrl(url, signal);
  }, [mixed, gated, masterSource, startSignal, isConfiguredStop, isZeroStop, setArmed, signalMap, playUrl, stopPlayback, repeatWindowMs]);

  useSignalTrigger({
    enabled: cfg.inputSource === 'osc' || cfg.inputSource === 'com',
    onSignal: handleSignal,
  });

  // ---- Video ended (or failed) → back to idle ----
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onError = () => {
      // A decode/network failure leaves a frozen frame; drop the cached URL so
      // the next trigger reloads from scratch instead of reusing it.
      loadedUrlRef.current = null;
      finishToIdle();
    };
    video.addEventListener('ended', finishToIdle);
    video.addEventListener('error', onError);
    return () => {
      video.removeEventListener('ended', finishToIdle);
      video.removeEventListener('error', onError);
    };
  }, [finishToIdle]);

  // ---- Stall watchdog ----
  // Every way this template can freeze shows up as one symptom: currentTime
  // stops advancing while the video is on screen. That covers a buffer
  // underrun, a decoder hiccup on the integrated GPU, an encode whose bad
  // duration means 'ended' never fires, and anything that pauses the element
  // behind our back. So watch that one number and escalate until it moves —
  // the wall never keeps a dead frame for more than a beat.
  useEffect(() => {
    if (!isPlaying) return;
    const video = videoRef.current;
    if (!video) return;

    let watchedUrl = loadedUrlRef.current;
    let lastTime = -1;
    let progressAt = performance.now();
    let started = false;    // currentTime has advanced at least once
    let stage = 0;          // highest recovery step tried since the last progress
    let reloads = 0;        // hard reloads used on this video (budget: 1)
    let pendingReload: (() => void) | null = null;

    const tick = () => {
      if (!mountedRef.current) return;

      // playUrl switched to a different video — restart the watch from scratch
      // so the new file gets the full startup budget, not the tail of the old one.
      if (loadedUrlRef.current !== watchedUrl) {
        watchedUrl = loadedUrlRef.current;
        lastTime = -1;
        progressAt = performance.now();
        started = false;
        stage = 0;
        reloads = 0;
        return;
      }

      if (video.ended) return;        // the 'ended' listener owns this

      const t = video.currentTime;
      if (t !== lastTime) {           // progress — including the jump after a seek
        if (lastTime >= 0) started = true;
        lastTime = t;
        progressAt = performance.now();
        stage = 0;
        return;
      }

      const frozen = performance.now() - progressAt;
      const budget = started ? MIDPLAY : STARTUP;
      const dur = video.duration;

      // Frozen on the last frame: the video is over even though 'ended' never
      // fired. Return to idle instead of holding the final frame forever.
      if (started && Number.isFinite(dur) && dur > 0 && t >= dur - END_EPSILON_S && frozen > END_FREEZE_MS) {
        finishToIdle();
        return;
      }

      if (frozen > budget.giveUp) {
        console.warn(`[custom09] playback dead at ${t.toFixed(2)}s — returning to idle`);
        stopPlayback();
        return;
      }

      // 3 — reload and resume where it froze. Cures a broken buffer or a wedged
      // decoder; capped at one attempt so a bad file can't reload on a loop.
      if (frozen > budget.reload && reloads < 1) {
        reloads = 1;
        stage = 3;
        const resumeAt = t;
        const url = loadedUrlRef.current;
        const token = ++playTokenRef.current;   // load() aborts the pending play()
        console.warn(`[custom09] stalled ${Math.round(frozen)}ms at ${t.toFixed(2)}s — reloading`);
        const onReady = () => {
          video.removeEventListener('loadeddata', onReady);
          pendingReload = null;
          if (!mountedRef.current || token !== playTokenRef.current) return;
          if (resumeAt > 0.1) {
            try { video.currentTime = resumeAt; } catch { /* not seekable — start over */ }
          }
          video.play().catch(() => { /* the ladder keeps running */ });
        };
        pendingReload = onReady;
        video.addEventListener('loadeddata', onReady);
        if (url) video.src = url;
        video.load();
        // If 'loadeddata' never arrives, currentTime sits at 0 and the give-up
        // branch above still fires — the reload can't wedge the watchdog.
        return;
      }

      // 2 — nudge the decoder past a bad frame. Only once there is a decoded
      // frame to seek from; seeking a still-loading video achieves nothing.
      if (started && frozen > MIDPLAY.seek && stage < 2 && video.readyState >= 2) {
        stage = 2;
        console.warn(`[custom09] stalled ${Math.round(frozen)}ms at ${t.toFixed(2)}s — seeking past frame`);
        try { video.currentTime = t + 0.05; } catch { /* ignore */ }
        video.play().catch(() => { /* the ladder keeps running */ });
        return;
      }

      // 1 — cheapest fix: ask it to play again. Covers anything that paused the
      // element behind our back, and costs nothing if it was already playing.
      if (frozen > budget.nudge && stage < 1) {
        stage = 1;
        video.play().catch(() => { /* the ladder keeps running */ });
      }
    };

    const id = setInterval(tick, STALL_TICK_MS);
    return () => {
      clearInterval(id);
      if (pendingReload) video.removeEventListener('loadeddata', pendingReload);
    };
  }, [isPlaying, stopPlayback, finishToIdle]);

  // ---- Cleanup ----
  useEffect(() => {
    mountedRef.current = true;
    setStatus('idle');
    return () => {
      mountedRef.current = false;
    };
  }, [setStatus]);

  // ---- Render ----
  // Idle content precedence, matching custom07-osc. `idleMode` absent means the
  // legacy single-image behaviour, so existing devices render exactly as before.
  // A slideshow set to fewer than 2 images falls through rather than showing black.
  const idleMode = cfg.idleMode || 'image';
  const slideshowImages = (cfg.idleSlideshow?.images || []).filter((img) => img?.url);
  const useSlideshow = idleMode === 'slideshow' && slideshowImages.length >= 2;
  const singleSlide = idleMode === 'slideshow' && slideshowImages.length === 1
    ? slideshowImages[0].url
    : undefined;

  // 'video-loop' is the dedicated looping-video mode; 'gif' whose URL ends in a
  // video extension covers pre-split configs that never got migrated (see the
  // idleMode comment in types.ts).
  const idleGifIsVideo = idleMode === 'gif' && /\.(mp4|webm|mov|m4v)$/i.test(cfg.idleGifUrl || '');
  const idleLoopingVideo = idleMode === 'video-loop'
    ? cfg.idleVideoLoopUrl
    : (idleGifIsVideo ? cfg.idleGifUrl : undefined);
  const idleGifImage = idleMode === 'gif' && !idleGifIsVideo ? cfg.idleGifUrl : undefined;

  // The single image is the base for 'image' mode, and the fallback whenever the
  // selected mode has nothing usable configured yet — otherwise a half-filled
  // slideshow or an unset video loop would leave the wall black.
  const hasModeContent = useSlideshow || !!idleLoopingVideo || !!idleGifImage;
  const idleImage = singleSlide || (hasModeContent ? undefined : (cfg.idleImageUrl || cfg.idle?.imageUrl));

  const idleFallback: IdleConfig | undefined = cfg.idle?.enabled
    ? (cfg.idle.videoUrl
      ? { type: 'video', url: cfg.idle.videoUrl, transitionDuration: 800 }
      : cfg.idle.imageUrl
        ? { type: 'image', url: cfg.idle.imageUrl, transitionDuration: 800 }
        : undefined)
    : undefined;

  // "Ready" default media — shown after a start signal ("pick"), before any
  // video triggers. Falls back to the idle screen if not configured.
  // readyDelayDone holds it back until the handset has had time to reach an ear.
  const readyMediaUrl = String(cfg.readyMediaUrl ?? '').trim();
  const readyIsVideo = /\.(mp4|webm|mov|m4v)$/i.test(readyMediaUrl);
  const showReady = gated && isArmed && readyDelayDone && !isPlaying && readyMediaUrl !== '';
  const showIdle = !isPlaying && !showReady;

  // The idle loop stays mounted under the trigger video so the 200ms fade never
  // exposes a black frame — but decoding it behind a playing 4K video costs real
  // frames on the Intel UHD 770 kiosks, so it is paused whenever it isn't visible.
  useEffect(() => {
    const v = idleLoopRef.current;
    if (!v) return;
    if (showIdle) void v.play().catch(() => { /* not ready yet — autoplay retries */ });
    else v.pause();
  }, [showIdle, idleLoopingVideo]);

  // The default ("ready") media plays with its audio — it is a piece of content
  // the visitor is meant to hear, not an attract loop. It can't use the plain
  // `autoPlay` attribute for that: an unmuted autoplay Chrome refuses leaves a
  // frozen first frame, so play() is driven here with a muted fallback so the
  // picture survives even where the audio can't.
  useEffect(() => {
    const v = readyVideoRef.current;
    if (!showReady || !readyIsVideo || !v) return;

    v.muted = false;
    void v.play().catch((err: unknown) => {
      if (!mountedRef.current || v !== readyVideoRef.current) return;
      if (err instanceof DOMException && err.name === 'NotAllowedError' && !v.muted) {
        console.warn('[custom09] default media autoplay blocked — retrying muted');
        v.muted = true;
        void v.play().catch(() => { /* nothing left to try */ });
        return;
      }
      console.warn('[custom09] default media play() failed:', err);
    });
  }, [showReady, readyIsVideo, readyMediaUrl]);

  return (
    <div style={{
      width: '100vw',
      height: '100vh',
      background: '#000',
      overflow: 'hidden',
      cursor: 'none',
      position: 'relative',
    }}>
      {/* Idle content — the base layer. Stays mounted under the video so the
          200ms fade in/out never exposes a black frame. Exactly one of these
          renders; the slideshow's timer is parked whenever it isn't visible, so
          nothing advances behind the video or the ready media. */}
      {useSlideshow && (
        <IdleSlideshow
          images={slideshowImages}
          durationSec={cfg.idleSlideshow?.durationSec}
          transition={cfg.idleSlideshow?.transition}
          transitionMs={cfg.idleSlideshow?.transitionMs}
          active={showIdle}
        />
      )}

      {/* Idle video loop — plays muted on repeat while idle */}
      {idleLoopingVideo && (
        <video
          ref={idleLoopRef}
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

      {/* Ready default media — shown after start ("pick"), until a trigger.
          Playback is driven from the effect above rather than `autoPlay`: it
          plays with sound, and only falls back to muted if Chrome refuses. */}
      {showReady && (
        readyIsVideo ? (
          <video
            key={readyMediaUrl}
            ref={readyVideoRef}
            src={readyMediaUrl}
            loop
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

      {/* Idle screen fallback */}
      {!idleImage && !hasModeContent && showIdle && idleFallback && (
        <IdleScreen isIdle={true} idle={idleFallback} />
      )}

      {/* Video — shown when triggered. Kept in the layout and faded rather
          than display:none'd, so switching videos can't flash the compositor
          or leave a hidden element mid-load. */}
      <video
        ref={videoRef}
        playsInline
        preload="auto"
        style={{
          width: '100%',
          height: '100%',
          objectFit: fit,
          position: 'absolute',
          top: 0,
          left: 0,
          opacity: isPlaying ? 1 : 0,
          transition: 'opacity 200ms ease',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}
