import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import type { Logger } from '../lib/logger.js';

/**
 * Messages the display is allowed to send UP to the agent.
 *
 * This socket is unauthenticated (localhost-only, but any JS running in the
 * kiosk Chrome can reach it), so the inbound surface is deliberately a strict
 * allowlist of one message type rather than a generic command channel.
 */
const inboundMessageSchema = z.object({
  type: z.literal('lighting:signal'),
  // Full-state sync: every signal that should be lit right now. Idempotent, so
  // a dropped message self-heals on the next one. An empty array releases all.
  payload: z.object({
    action: z.literal('sync'),
    signals: z.array(z.number().int().min(0)).max(64),
  }),
});

export type LocalInboundMessage = z.infer<typeof inboundMessageSchema>;

/**
 * Local hardware event broadcaster.
 * Runs a WebSocket server on localhost only so the local Chrome display
 * can receive hardware events directly from the agent — no server round-trip.
 *
 * Also accepts a narrow set of messages back FROM the display (see
 * `inboundMessageSchema`), used to drive Lutron lighting on bubble open/close.
 */
export class LocalEventServer {
  private wss: WebSocketServer | null = null;
  private clients: Set<WebSocket> = new Set();
  private port: number;
  private logger: Logger;
  private onMessage?: (msg: LocalInboundMessage) => void;
  private onLastClientGone?: () => void;

  constructor(
    port: number,
    logger: Logger,
    handlers?: {
      /** Called for each validated inbound message from the display. */
      onMessage?: (msg: LocalInboundMessage) => void;
      /** Called when the last display disconnects — the failsafe for a dead tab. */
      onLastClientGone?: () => void;
    },
  ) {
    this.port = port;
    this.logger = logger;
    this.onMessage = handlers?.onMessage;
    this.onLastClientGone = handlers?.onLastClientGone;
  }

  start(): void {
    this.wss = new WebSocketServer({ host: '127.0.0.1', port: this.port });

    this.wss.on('connection', (ws) => {
      this.clients.add(ws);
      this.logger.debug(`[LocalEvents] Display connected (total: ${this.clients.size})`);

      ws.on('message', (data) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(data.toString());
        } catch {
          return; // Malformed frame — ignore silently.
        }
        const result = inboundMessageSchema.safeParse(parsed);
        if (!result.success) {
          this.logger.debug('[LocalEvents] Rejected inbound message from display');
          return;
        }
        try {
          this.onMessage?.(result.data);
        } catch (err) {
          this.logger.error('[LocalEvents] Inbound handler threw:', err);
        }
      });

      ws.on('close', () => {
        this.clients.delete(ws);
        this.logger.debug(`[LocalEvents] Display disconnected (total: ${this.clients.size})`);
        this.notifyIfEmpty();
      });

      ws.on('error', () => {
        this.clients.delete(ws);
        this.notifyIfEmpty();
      });
    });

    this.wss.on('error', (err) => {
      this.logger.error('[LocalEvents] Server error:', err);
    });

    this.logger.info(`[LocalEvents] Hardware event server listening on ws://127.0.0.1:${this.port}`);
  }

  broadcast(event: Record<string, unknown>): void {
    if (this.clients.size === 0) return;
    const msg = JSON.stringify(event);
    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(msg);
      }
    }
    this.logger.debug(`[LocalEvents] Broadcast to ${this.clients.size} client(s): ${event.type}`);
  }

  stop(): void {
    this.wss?.close();
    this.wss = null;
    this.clients.clear();
  }

  /**
   * When no display is left connected, anything the display asserted must be
   * dropped — this is the failsafe against a crashed tab holding a light on.
   */
  private notifyIfEmpty(): void {
    if (this.clients.size > 0) return;
    try {
      this.onLastClientGone?.();
    } catch (err) {
      this.logger.error('[LocalEvents] Disconnect handler threw:', err);
    }
  }
}
