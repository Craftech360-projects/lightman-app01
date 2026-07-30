import { useEffect, useRef } from 'react';

/**
 * Hook that listens for OSC trigger events from the local agent.
 * The agent receives OSC over UDP and broadcasts via ws://127.0.0.1:3402.
 *
 * Follows the same pattern as the local WebSocket path in useMonophone.
 */
export function useOscTrigger(opts: {
  enabled: boolean;
  onTrigger: () => void;
}) {
  const onTriggerRef = useRef(opts.onTrigger);
  onTriggerRef.current = opts.onTrigger;

  useEffect(() => {
    if (!opts.enabled) {
      console.log('[OSC] useOscTrigger disabled (inputSource !== "osc") — not connecting');
      return;
    }

    let ws: WebSocket | null = null;
    let closed = false;

    function connect() {
      try {
        console.log('[OSC] Connecting to agent WebSocket ws://127.0.0.1:3402 ...');
        ws = new WebSocket('ws://127.0.0.1:3402');
        ws.onopen = () => {
          console.log('[OSC] WebSocket connected to agent — waiting for triggers');
        };
        ws.onmessage = (e) => {
          try {
            const msg = JSON.parse(e.data) as {
              type?: string;
              payload?: { type?: string };
            };
            console.log('[OSC] WS message received:', e.data);
            if (msg.type !== 'hardware:event' || !msg.payload) {
              console.log(`[OSC] Ignored message (type=${msg.type}, has payload=${!!msg.payload})`);
              return;
            }
            if (msg.payload.type === 'osc:trigger') {
              console.log('[OSC] osc:trigger received → invoking onTrigger()');
              onTriggerRef.current();
            } else {
              console.log(`[OSC] hardware:event with payload.type=${msg.payload.type} (not osc:trigger)`);
            }
          } catch (err) {
            console.warn('[OSC] Failed to parse WS message:', e.data, err);
          }
        };
        ws.onerror = (err) => {
          console.warn('[OSC] WebSocket error (is the agent running and OSC bridge enabled?):', err);
        };
        ws.onclose = () => {
          console.log('[OSC] WebSocket closed' + (closed ? '' : ' — reconnecting in 2s'));
          if (!closed) setTimeout(connect, 2000);
        };
      } catch (err) {
        console.warn('[OSC] Failed to open WebSocket:', err);
      }
    }

    connect();
    return () => {
      closed = true;
      ws?.close();
    };
  }, [opts.enabled]);
}
