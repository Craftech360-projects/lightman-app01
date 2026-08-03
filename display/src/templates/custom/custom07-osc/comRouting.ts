import type { SignalKind, SignalSource } from '@/hooks/useSignalTrigger';

export type TriggerAction = 'play' | 'stop' | 'ignore';

/**
 * Decides what an incoming hardware signal should do in the single-video
 * trigger app. Pure — no React, no DOM — so it can be tested directly.
 *
 *   hangup ('#')  → stop  (the caller no-ops this when nothing is playing)
 *   pickup ('*')  → play
 *   value         → play when the source matches the configured input and,
 *                   for COM, the digit matches comSignal (any digit if unset)
 */
export function decideAction(opts: {
  signal: string;
  source: SignalSource;
  kind: SignalKind;
  inputSource: 'com' | 'osc';
  comSignal?: string;
}): TriggerAction {
  const { signal, source, kind, inputSource, comSignal } = opts;

  if (kind === 'hangup') return 'stop';
  if (kind === 'pickup') return 'play';

  // kind === 'value' — only accept from the configured medium.
  if (source !== inputSource) return 'ignore';

  if (source === 'osc') return 'play';

  // COM: match the configured digit, or any digit 1-9 when unconfigured.
  const want = String(comSignal ?? '').trim();
  const got = signal.trim();
  if (want !== '') return got === want ? 'play' : 'ignore';
  return /^[1-9]$/.test(got) ? 'play' : 'ignore';
}
