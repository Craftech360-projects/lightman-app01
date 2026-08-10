import { useEffect, useRef } from 'react';
import { localEventManager } from '@/lib/localEvents';

/** Message type understood by the agent's BACnet bridge. */
const LIGHTING_SIGNAL = 'lighting:signal';

/**
 * How often to re-send the current set while anything is lit.
 *
 * The agent releases everything if it hears nothing for its configured hold
 * timeout (default 60s). That watchdog exists for a page that is still
 * connected but wedged — a killed tab is already covered by the agent's
 * disconnect handler. Re-sending well inside that window keeps a legitimately
 * long-lived bubble alive.
 */
const RESYNC_INTERVAL_MS = 15_000;

function sameSet(a: Set<number>, b: Set<number>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

/**
 * Keeps the Lutron fixtures in step with whatever the display is showing.
 *
 * The browser cannot speak BACnet — it is UDP — so the desired set of lit
 * fixtures is handed to the local agent over ws://127.0.0.1:3402 and the agent
 * performs the writes.
 *
 * The protocol is a full-state sync rather than assert/release deltas: each
 * message names every signal that should be lit right now. That makes it
 * idempotent, so a dropped message self-heals on the next one instead of
 * leaving a fixture stranded on. Pass an empty set to release everything.
 *
 * @param signals BACnet object instances that should currently be lit.
 */
export function useLightingSignals(signals: Set<number>) {
  // What we last told the agent, so we only transmit on real changes.
  const sentRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    localEventManager.connect();
  }, []);

  useEffect(() => {
    if (sameSet(signals, sentRef.current)) return;
    sentRef.current = new Set(signals);
    // queue: false — a stale set replayed after a reconnect would drive
    // fixtures for bubbles the visitor closed long ago.
    localEventManager.send(
      LIGHTING_SIGNAL,
      { action: 'sync', signals: [...signals] },
      { queue: false },
    );
  }, [signals]);

  // Feed the agent's watchdog while anything is lit.
  useEffect(() => {
    if (signals.size === 0) return;
    const id = setInterval(() => {
      localEventManager.send(
        LIGHTING_SIGNAL,
        { action: 'sync', signals: [...sentRef.current] },
        { queue: false },
      );
    }, RESYNC_INTERVAL_MS);
    return () => clearInterval(id);
  }, [signals]);

  // Release everything on unmount. The agent also releases when this browser
  // disconnects, but an in-app navigation keeps the socket open.
  useEffect(() => () => {
    if (sentRef.current.size === 0) return;
    sentRef.current = new Set();
    localEventManager.send(LIGHTING_SIGNAL, { action: 'sync', signals: [] }, { queue: false });
  }, []);
}
