import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { useSignalTrigger, type SignalKind } from '@/hooks/useSignalTrigger';
import { config } from '@/lib/config';
import type { MonophoneAudioConfig, MonophoneAudioClip } from './types';

interface MonophoneAudioTemplateProps {
  config: MonophoneAudioConfig;
  instanceId: string;
}

/**
 * A sensor or latching relay holds its value and re-sends it continuously while
 * a visitor is present, and a serial controller can emit a short burst of
 * characters for one physical press. Identical values arriving inside this
 * window are that same activation still being held — one activation plays its
 * clip once. The same value after a quiet gap is a genuine new trigger and
 * restarts the clip from the beginning, even if that same clip is still
 * playing: pressing a button again means "play it again from the top".
 *
 * The default is short enough that a deliberate second press always gets
 * through — a visitor cannot reach for a button twice inside 400ms — and long
 * enough to swallow a press burst. Hardware that streams its value more slowly
 * than that needs a larger window, so it is configurable per app: raise it
 * until the clip stops restarting at 0:00. See `repeatWindowMs` in types.ts.
 */
const DEFAULT_REPEAT_WINDOW_MS = 400;
const MAX_REPEAT_WINDOW_MS = 10000;

/**
 * Stall recovery. Silence is this app's equivalent of a frozen frame, so
 * playback is watched on a cheap timer and escalated through nudge → micro-seek
 * → reload → silence. Two budgets, because "hasn't started yet" and "stopped
 * mid-clip" need different patience: a cold file over the network can
 * legitimately take a few seconds to buffer, while a clip that stops advancing
 * halfway through is always a fault.
 */
const STALL_TICK_MS = 500;
const STARTUP = { nudge: 2000, reload: 6000, giveUp: 12000 };
const MIDPLAY = { nudge: 1500, seek: 3000, reload: 5000, giveUp: 9000 };

/** Frozen this close to the end = the clip finished; some encodes never fire 'ended'. */
const END_EPSILON_S = 0.35;
const END_FREEZE_MS = 800;

/**
 * Ceiling on the handset-to-ear delay. Raising a handset takes a couple of
 * seconds; anything beyond this is a typo, and a long silence after pickup
 * reads as a broken exhibit.
 */
const MAX_DEFAULT_DELAY_S = 30;

export function MonophoneAudioTemplate(props: MonophoneAudioTemplateProps) {
  const cfg = props.config;

  const audioRef = useRef<HTMLAudioElement>(null);
  const defaultAudioRef = useRef<HTMLAudioElement>(null);
  const mountedRef = useRef(true);

  // Which signal's clip is playing, the URL actually loaded into the element,
  // and a token that invalidates in-flight play() promises.
  const activeSignalRef = useRef<string | null>(null);
  const loadedUrlRef = useRef<string | null>(null);
  const playTokenRef = useRef(0);

  // Last value seen on each channel and when, used to tell a held input's
  // repeats apart from a deliberate re-trigger. Per channel, so master traffic
  // on one source can't break repeat detection on the other. See repeatWindowMs.
  const lastSignalRef = useRef<Partial<Record<'osc' | 'com', { signal: string; at: number }>>>({});

  const [isPlaying, setIsPlaying] = useState(false);

  const volume = useMemo(() => {
    const v = Number(cfg.volume);
    if (!Number.isFinite(v)) return 1;
    return Math.min(1, Math.max(0, v / 100));
  }, [cfg.volume]);

  // Build a signal → audioUrl lookup from the configured list.
  const clips: MonophoneAudioClip[] = useMemo(
    () => (Array.isArray(cfg.audios) ? cfg.audios.filter((a) => a && a.audioUrl) : []),
    [cfg.audios],
  );
  const signalMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of clips) {
      const key = String(a.signal ?? '').trim();
      if (key && a.audioUrl) m.set(key, a.audioUrl);
    }
    return m;
  }, [clips]);

  // How long an identical value on the same channel counts as the same
  // activation still being held rather than a fresh press. See the constant.
  const repeatWindowMs = useMemo(() => {
    const raw = Number(cfg.repeatWindowMs);
    if (!Number.isFinite(raw) || raw < 0) return DEFAULT_REPEAT_WINDOW_MS;
    return Math.min(raw, MAX_REPEAT_WINDOW_MS);
  }, [cfg.repeatWindowMs]);

  // ---- Master start/hang gate ----
  // When gated, the per-clip triggers stay disarmed until a "start" signal
  // arrives; a "hang"/stop signal interrupts playback and disarms again.
  // A missing start value disables gating so the app can't get stuck silent.
  const master = cfg.masterTrigger;
  const startSignal = String(master?.startSignal ?? '').trim();
  const stopSignal = String(master?.stopSignal ?? '').trim();
  const gated = !!master?.enabled && startSignal !== '';

  // Channels: clips come from cfg.inputSource; start/stop can use an
  // independent source. When they differ ("mixed"), route by source instead of
  // by value — e.g. OSC start/stop with COM clip selection.
  const clipSource: 'com' | 'osc' = cfg.inputSource === 'osc' ? 'osc' : 'com';
  const masterSource: 'com' | 'osc' =
    master?.inputSource === 'osc' || master?.inputSource === 'com' ? master.inputSource : clipSource;
  const mixed = gated && masterSource !== clipSource;

  // armedRef drives race-free signal handling; isArmed drives rendering
  // (the looping default audio played after a start signal, before a trigger).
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
  // A visitor lifts the handset and needs a moment to raise it to their ear;
  // without a pause the default audio is already talking into the cradle. Hold
  // it back for this long after the start signal.
  //
  // The wait is per pickup, not per clip: it is armed by the start signal and
  // reset by the hang, so a trigger clip that ends mid-call lets the default
  // resume immediately instead of making the visitor wait again. Triggered
  // clips themselves are never delayed — a visitor pressing a button expects
  // sound now, and by then the handset is already at their ear.
  const defaultDelayMs = useMemo(() => {
    const raw = Number(cfg.defaultAudioDelaySec);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.min(raw, MAX_DEFAULT_DELAY_S) * 1000;
  }, [cfg.defaultAudioDelaySec]);

  const [earDelayDone, setEarDelayDone] = useState(false);
  useEffect(() => {
    // Disarmed (on the hook) — reset so the next pickup waits afresh.
    if (!gated || !isArmed) { setEarDelayDone(false); return; }
    if (defaultDelayMs === 0) { setEarDelayDone(true); return; }
    setEarDelayDone(false);
    const id = setTimeout(() => {
      if (mountedRef.current) setEarDelayDone(true);
    }, defaultDelayMs);
    return () => clearTimeout(id);
  }, [gated, isArmed, defaultDelayMs]);

  const { setStatus } = useHeartbeat({
    deviceId: config().deviceId,
    templateType: 'app01-monophone-audio',
    instanceId: props.instanceId,
  });

  // ---- Autoplay unlock ----
  // Muting is custom09's autoplay fallback; here it would be identical to
  // playing nothing, so instead the first user gesture re-runs whatever was
  // refused. Kiosk Chrome launches with autoplay allowed and never reaches
  // this, but a plain browser (the :3403 dev server) otherwise stays silent
  // with no clue as to why.
  const pendingUnlockRef = useRef<(() => void) | null>(null);
  const armUnlock = useCallback((retry: () => void) => {
    pendingUnlockRef.current = retry;
    const fire = () => {
      window.removeEventListener('pointerdown', fire);
      window.removeEventListener('keydown', fire);
      const fn = pendingUnlockRef.current;
      pendingUnlockRef.current = null;
      if (fn && mountedRef.current) fn();
    };
    window.addEventListener('pointerdown', fire, { once: true });
    window.addEventListener('keydown', fire, { once: true });
  }, []);

  // ---- Play a specific clip (interrupt & switch) ----
  const playUrl = useCallback((url: string, signal: string) => {
    const audio = audioRef.current;
    if (!audio) return;

    // Whether a repeated signal should restart or be ignored is decided in
    // handleSignal, which is the only place that knows how long ago the same
    // value last arrived. By the time we get here the answer is always "play
    // it" — including re-playing the clip that is already sounding, which the
    // same-URL branch below turns into a seek to 0.
    activeSignalRef.current = signal;
    setIsPlaying(true);
    setStatus('playing');

    // Each play() gets a token. load() aborts the previous play() promise with
    // an AbortError; without the token that stale rejection would flip us back
    // to idle and cut the clip that just started.
    const token = ++playTokenRef.current;

    audio.volume = volume;

    if (loadedUrlRef.current !== url) {
      // Compare against the URL we set, not audio.src: the DOM resolves src to
      // an absolute URL, so a relative "/storage/..." never compares equal and
      // every trigger would force a full reload.
      loadedUrlRef.current = url;
      audio.src = url;
      audio.load();       // load() rewinds to 0 — seeking here would race it
    } else if (audio.currentTime > 0) {
      try { audio.currentTime = 0; } catch { /* seek before metadata — ignore */ }
    }

    audio.play().catch((err: unknown) => {
      if (!mountedRef.current || token !== playTokenRef.current) return;

      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        console.warn('[app01-audio] autoplay blocked — will start on first interaction');
        armUnlock(() => { playUrl(url, signal); });
        return;
      }

      console.warn('[app01-audio] play() failed:', err);
      activeSignalRef.current = null;
      setIsPlaying(false);
      setStatus('idle');
    });
  }, [setStatus, volume, armUnlock]);

  // ---- Clip finished (or was abandoned) → back to silence ----
  const finishToIdle = useCallback(() => {
    if (!mountedRef.current) return;
    playTokenRef.current++;          // a late play() rejection must not re-trigger
    activeSignalRef.current = null;
    setIsPlaying(false);
    setStatus('idle');
  }, [setStatus]);

  // ---- Stop playback and return to silence ----
  const stopPlayback = useCallback(() => {
    const audio = audioRef.current;
    playTokenRef.current++;          // invalidate any in-flight play()
    pendingUnlockRef.current = null; // a queued gesture retry must not resurrect it
    activeSignalRef.current = null;
    if (audio) {
      audio.pause();
      try { audio.currentTime = 0; } catch { /* not seekable yet — ignore */ }
    }
    setIsPlaying(false);
    setStatus('idle');
  }, [setStatus]);

  // ---- Stop signals ----
  // The configured hang value, plus "0" as a universal stop: controllers and
  // sensors drop to 0 to mean "released / nothing selected". "0" only stops
  // when no clip claims it, so a clip mapped to signal "0" still wins.
  const isConfiguredStop = useCallback(
    (s: string) => stopSignal !== '' && s === stopSignal,
    [stopSignal],
  );
  const isZeroStop = useCallback(
    (s: string) => s === '0' && !signalMap.has('0'),
    [signalMap],
  );

  // ---- Signal handler ----
  // Master start arms the triggers; a stop signal returns to silence (and
  // disarms when gated); otherwise map signal → clip.
  const handleSignal = useCallback((raw: string, source: 'osc' | 'com', kind: SignalKind) => {
    // Handset pickup/hangup are not signal values — this template maps values
    // to clips and would otherwise match '*' or '#' against a configured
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
    // when a trigger misbehaves: it shows exactly what the hardware sent. With
    // a black screen there is nothing else to diagnose from.
    if (!isHeldRepeat) console.log(`[app01-audio] signal ${source}:${signal}`);

    if (mixed) {
      // Master and clips on different sources — route by source.
      if (source === masterSource) {
        if (signal === startSignal) setArmed(true);
        else if (isConfiguredStop(signal) || isZeroStop(signal)) { setArmed(false); stopPlayback(); }
        return;                        // master channel never plays clips
      }
      // Clip channel. Only the "0" release stops here — the configured hang
      // value belongs to the master channel and may double as a clip signal.
      if (isZeroStop(signal)) { stopPlayback(); return; }
      if (!armedRef.current) return;   // wait for start
    } else {
      // Same source — disambiguate start/stop by value (don't reuse as clips).
      if (gated && signal === startSignal) { setArmed(true); return; }
      if (isConfiguredStop(signal) || isZeroStop(signal)) {
        if (gated) setArmed(false);
        stopPlayback();
        return;
      }
      if (gated && !armedRef.current) return;   // not started yet — wait for start signal
    }

    const url = signalMap.get(signal);
    if (!url) return;            // no clip mapped to this signal — ignore

    // Still the same activation being held — neither restart a running clip nor
    // replay one that already finished, or the exhibit would loop for as long
    // as the visitor stands there. Anything else is a fresh press and plays,
    // which includes pressing the currently-playing button again.
    if (isHeldRepeat) return;

    playUrl(url, signal);
  }, [mixed, gated, masterSource, startSignal, isConfiguredStop, isZeroStop, setArmed, signalMap, playUrl, stopPlayback, repeatWindowMs]);

  useSignalTrigger({
    enabled: cfg.inputSource === 'osc' || cfg.inputSource === 'com',
    onSignal: handleSignal,
  });

  // ---- Clip ended (or failed) → back to silence ----
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onError = () => {
      // A decode/network failure leaves the element wedged; drop the cached URL
      // so the next trigger reloads from scratch instead of reusing it.
      loadedUrlRef.current = null;
      finishToIdle();
    };
    audio.addEventListener('ended', finishToIdle);
    audio.addEventListener('error', onError);
    return () => {
      audio.removeEventListener('ended', finishToIdle);
      audio.removeEventListener('error', onError);
    };
  }, [finishToIdle]);

  // ---- Volume ----
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
    if (defaultAudioRef.current) defaultAudioRef.current.volume = volume;
  }, [volume]);

  // ---- Stall watchdog ----
  // Every way this template can go dead shows up as one symptom: currentTime
  // stops advancing while a clip is supposed to be playing. That covers a
  // buffer underrun, a decoder hiccup, an encode whose bad duration means
  // 'ended' never fires, and anything that pauses the element behind our back.
  // So watch that one number and escalate until it moves.
  useEffect(() => {
    if (!isPlaying) return;
    const audio = audioRef.current;
    if (!audio) return;

    let watchedUrl = loadedUrlRef.current;
    let lastTime = -1;
    let progressAt = performance.now();
    let started = false;    // currentTime has advanced at least once
    let stage = 0;          // highest recovery step tried since the last progress
    let reloads = 0;        // hard reloads used on this clip (budget: 1)
    let pendingReload: (() => void) | null = null;

    const tick = () => {
      if (!mountedRef.current) return;

      // Waiting on a user gesture to lift the autoplay block — currentTime is
      // legitimately frozen at 0 and escalating would just burn the budget.
      if (pendingUnlockRef.current) {
        progressAt = performance.now();
        return;
      }

      // playUrl switched to a different clip — restart the watch from scratch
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

      if (audio.ended) return;        // the 'ended' listener owns this

      const t = audio.currentTime;
      if (t !== lastTime) {           // progress — including the jump after a seek
        if (lastTime >= 0) started = true;
        lastTime = t;
        progressAt = performance.now();
        stage = 0;
        return;
      }

      const frozen = performance.now() - progressAt;
      const budget = started ? MIDPLAY : STARTUP;
      const dur = audio.duration;

      // Frozen on the last frame: the clip is over even though 'ended' never
      // fired. Return to silence instead of holding the element forever.
      if (started && Number.isFinite(dur) && dur > 0 && t >= dur - END_EPSILON_S && frozen > END_FREEZE_MS) {
        finishToIdle();
        return;
      }

      if (frozen > budget.giveUp) {
        console.warn(`[app01-audio] playback dead at ${t.toFixed(2)}s — returning to idle`);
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
        console.warn(`[app01-audio] stalled ${Math.round(frozen)}ms at ${t.toFixed(2)}s — reloading`);
        const onReady = () => {
          audio.removeEventListener('loadeddata', onReady);
          pendingReload = null;
          if (!mountedRef.current || token !== playTokenRef.current) return;
          if (resumeAt > 0.1) {
            try { audio.currentTime = resumeAt; } catch { /* not seekable — start over */ }
          }
          audio.play().catch(() => { /* the ladder keeps running */ });
        };
        pendingReload = onReady;
        audio.addEventListener('loadeddata', onReady);
        if (url) audio.src = url;
        audio.load();
        // If 'loadeddata' never arrives, currentTime sits at 0 and the give-up
        // branch above still fires — the reload can't wedge the watchdog.
        return;
      }

      // 2 — nudge the decoder past a bad frame. Only once there is decoded data
      // to seek from; seeking a still-loading clip achieves nothing.
      if (started && frozen > MIDPLAY.seek && stage < 2 && audio.readyState >= 2) {
        stage = 2;
        console.warn(`[app01-audio] stalled ${Math.round(frozen)}ms at ${t.toFixed(2)}s — seeking past frame`);
        try { audio.currentTime = t + 0.05; } catch { /* ignore */ }
        audio.play().catch(() => { /* the ladder keeps running */ });
        return;
      }

      // 1 — cheapest fix: ask it to play again. Covers anything that paused the
      // element behind our back, and costs nothing if it was already playing.
      if (frozen > budget.nudge && stage < 1) {
        stage = 1;
        audio.play().catch(() => { /* the ladder keeps running */ });
      }
    };

    const id = setInterval(tick, STALL_TICK_MS);
    return () => {
      clearInterval(id);
      if (pendingReload) audio.removeEventListener('loadeddata', pendingReload);
    };
  }, [isPlaying, stopPlayback, finishToIdle]);

  // ---- Cleanup ----
  useEffect(() => {
    mountedRef.current = true;
    setStatus('idle');
    return () => {
      mountedRef.current = false;
      pendingUnlockRef.current = null;
    };
  }, [setStatus]);

  // ---- Render ----
  // Default audio — loops after a start signal ("pick"), until a clip triggers.
  // earDelayDone holds it back until the handset has had time to reach an ear.
  const defaultAudioUrl = String(cfg.defaultAudioUrl ?? '').trim();
  const showDefault = gated && isArmed && earDelayDone && !isPlaying && defaultAudioUrl !== '';

  return (
    <div style={{
      width: '100vw',
      height: '100vh',
      background: '#000',
      overflow: 'hidden',
      cursor: 'none',
    }}>
      {/* Default audio — keyed so each start signal restarts it from the top.
          Unmounted the moment a clip triggers, which is what cuts it off. */}
      {showDefault && (
        <audio
          key={defaultAudioUrl}
          ref={defaultAudioRef}
          src={defaultAudioUrl}
          autoPlay
          loop
          preload="auto"
          onCanPlay={(e) => { e.currentTarget.volume = volume; }}
          onError={() => console.warn('[app01-audio] default audio failed to load')}
        />
      )}

      {/* Triggered clip. Kept mounted for the life of the app so switching
          clips never tears down a loading element mid-flight. */}
      <audio ref={audioRef} preload="auto" />
    </div>
  );
}
