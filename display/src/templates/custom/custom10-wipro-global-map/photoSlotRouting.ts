import type { SignalKind, SignalSource } from '@/hooks/useSignalTrigger';
import { decideAction } from '../custom07-osc/comRouting';

export type SlotAction = 'play' | 'stop' | 'ignore';

/** Debounce window applied to trigger signals when the config leaves it unset. */
export const DEFAULT_REPEAT_WINDOW_MS = 400;

/**
 * Decides what an incoming hardware signal does to the photo-slot video.
 * Pure — no React, no DOM, no clock — so it can be reasoned about and exercised
 * directly. The caller supplies elapsed time rather than the function reading a
 * clock.
 *
 * Routing (which digit / address counts at all) is delegated to custom07's
 * `decideAction`, so COM and OSC behave identically to the single-video trigger
 * app. What differs here is the response to a signal that arrives *during*
 * playback:
 *
 *   custom07 — ignores it, the clip always runs to its end
 *   here     — toggles, a second press sends the slot back to idle
 *
 * The debounce exists because that toggle makes a bouncing button destructive:
 * one physical press emitting two `button:press` frames would start the video
 * and stop it again a few milliseconds later. Latching hardware that streams its
 * value continuously has the same effect, which is why the window is
 * configurable rather than a fixed constant.
 */
export function decideSlotAction(opts: {
  signal: string;
  source: SignalSource;
  kind: SignalKind;
  inputSource: 'com' | 'osc';
  comSignal?: string;
  /** True while the trigger video is on screen. */
  isPlaying: boolean;
  /** Elapsed ms since the last accepted trigger; Infinity when there was none. */
  msSinceLastTrigger: number;
  repeatWindowMs?: number;
}): SlotAction {
  const routed = decideAction({
    signal: opts.signal,
    source: opts.source,
    kind: opts.kind,
    inputSource: opts.inputSource,
    comSignal: opts.comSignal,
  });

  if (routed === 'ignore') return 'ignore';

  // An explicit hangup is never debounced and never toggles — it only ever
  // stops, and is inert when nothing is playing, so a stray or out-of-order '#'
  // can't leave the slot needing another signal to recover.
  if (routed === 'stop') return opts.isPlaying ? 'stop' : 'ignore';

  const window = normalizeRepeatWindow(opts.repeatWindowMs);
  if (opts.msSinceLastTrigger < window) return 'ignore';

  return opts.isPlaying ? 'stop' : 'play';
}

/** Clamps the configured window into a sane range, falling back to the default. */
export function normalizeRepeatWindow(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_REPEAT_WINDOW_MS;
  return Math.min(n, 10000);
}
