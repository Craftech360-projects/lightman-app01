import { useCallback, useEffect, useRef } from 'react';
import { localEventManager } from '@/lib/localEvents';

/** Message type understood by the agent's BACnet bridge. */
const LIGHTING_SIGNAL = 'lighting:signal';

/**
 * Drives a Lutron fixture from the display while a piece of content is open.
 *
 * The browser cannot speak BACnet — it is UDP — so the signal is handed to the
 * local agent over ws://127.0.0.1:3402, and the agent performs the write.
 *
 * `assert(signal)` lights the fixture at that BACnet object instance;
 * `release()` hands it back to Lutron. Only one signal is ever held at a time,
 * matching the template's single-open-bubble model — asserting a new signal
 * implicitly releases the previous one on the agent side.
 *
 * The agent also releases on its own when this browser disconnects or when the
 * hold watchdog expires, so a crashed tab can never leave a light stuck on.
 */
export function useLightingSignal(enabled = true) {
  // Tracks what we believe is lit, so unmount can release without the caller
  // having to remember the signal number.
  const heldRef = useRef<number | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => {
    if (!enabled) return;
    localEventManager.connect();
  }, [enabled]);

  const release = useCallback(() => {
    if (heldRef.current === null) return;
    heldRef.current = null;
    // queue: false — a release replayed after a reconnect is meaningless, and
    // the agent has already released on disconnect anyway.
    localEventManager.send(LIGHTING_SIGNAL, { action: 'release' }, { queue: false });
  }, []);

  const assert = useCallback((signal: number | undefined) => {
    if (!enabledRef.current) return;
    if (typeof signal !== 'number' || !Number.isInteger(signal) || signal < 0) {
      // This computer has no fixture — drop whatever was lit and stop.
      release();
      return;
    }
    heldRef.current = signal;
    localEventManager.send(LIGHTING_SIGNAL, { action: 'assert', signal }, { queue: false });
  }, [release]);

  // Belt and braces: release on unmount. The agent's disconnect handler covers
  // a killed tab, but an in-app navigation keeps the socket open.
  useEffect(() => () => {
    if (heldRef.current === null) return;
    heldRef.current = null;
    localEventManager.send(LIGHTING_SIGNAL, { action: 'release' }, { queue: false });
  }, []);

  return { assert, release };
}
