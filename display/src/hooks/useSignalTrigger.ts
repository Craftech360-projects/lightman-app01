import { useEffect, useRef } from 'react';

/**
 * Listens for hardware signals from the local agent bridge (ws://127.0.0.1:3402)
 * and reports a normalized signal string for each trigger.
 *
 *   OSC  → payload { type: 'osc:message', value }      → signal = String(value)
 *   COM  → payload { type: 'button:press', buttonId }  → signal = String(buttonId)
 *
 * Mirrors the reconnect behaviour of useOscTrigger, but forwards the signal
 * identity so callers can route to a specific video.
 */
export function useSignalTrigger(opts: {
  enabled: boolean;
  onSignal: (signal: string) => void;
}) {
  const onSignalRef = useRef(opts.onSignal);
  onSignalRef.current = opts.onSignal;

  useEffect(() => {
    if (!opts.enabled) return;

    let ws: WebSocket | null = null;
    let closed = false;

    function connect() {
      try {
        ws = new WebSocket('ws://127.0.0.1:3402');
        ws.onmessage = (e) => {
          try {
            const msg = JSON.parse(e.data) as {
              type?: string;
              payload?: { type?: string; value?: unknown; buttonId?: number };
            };
            if (msg.type !== 'hardware:event' || !msg.payload) return;
            const p = msg.payload;
            if (p.type === 'osc:message' && p.value !== undefined && p.value !== null) {
              onSignalRef.current(String(p.value));
            } else if (p.type === 'button:press' && p.buttonId !== undefined && p.buttonId !== null) {
              onSignalRef.current(String(p.buttonId));
            }
          } catch { /* ignore */ }
        };
        ws.onclose = () => {
          if (!closed) setTimeout(connect, 2000);
        };
      } catch { /* ignore */ }
    }

    connect();
    return () => {
      closed = true;
      ws?.close();
    };
  }, [opts.enabled]);
}
