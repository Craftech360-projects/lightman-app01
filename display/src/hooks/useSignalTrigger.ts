import { useEffect, useRef } from 'react';

export type SignalSource = 'osc' | 'com';
export type SignalKind = 'value' | 'pickup' | 'hangup';

/**
 * Listens for hardware signals from the local agent bridge (ws://127.0.0.1:3402)
 * and reports a normalized signal string, its source, and its kind.
 *
 *   OSC  → { type: 'osc:message', value }      → (String(value),    'osc', 'value')
 *   COM  → { type: 'button:press', buttonId }  → (String(buttonId), 'com', 'value')
 *          buttonId is a digit 0–9; 0 is the released/idle state most sensors
 *          and relay controllers send, not an absent signal.
 *   COM  → { type: 'monophone:pickup' }        → ('*',              'com', 'pickup')
 *   COM  → { type: 'monophone:hangup' }        → ('#',              'com', 'hangup')
 *
 * The source lets callers route signals from different mediums independently
 * (e.g. OSC start/stop with COM video selection).
 *
 * `kind` separates handset events from signal values so consumers can't
 * confuse a literal '*' or '#' with a configured signal value.
 */
export function useSignalTrigger(opts: {
  enabled: boolean;
  onSignal: (signal: string, source: SignalSource, kind: SignalKind) => void;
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
              onSignalRef.current(String(p.value), 'osc', 'value');
            } else if (p.type === 'button:press' && p.buttonId !== undefined && p.buttonId !== null) {
              onSignalRef.current(String(p.buttonId), 'com', 'value');
            } else if (p.type === 'monophone:pickup') {
              onSignalRef.current('*', 'com', 'pickup');
            } else if (p.type === 'monophone:hangup') {
              onSignalRef.current('#', 'com', 'hangup');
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
