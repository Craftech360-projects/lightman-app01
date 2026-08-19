import WebSocket from 'ws';
import type { Logger } from '../../lib/logger.js';
import { packFrame, type FrameHeader } from '../../lib/hilightProtocol.js';

/**
 * The agent's media socket to the server, separate from the control socket.
 *
 * The control socket (services/websocket.ts) is JSON-text behind a bounded
 * 100-message queue that drops the *oldest* entry — exactly wrong for frames,
 * and it would starve real commands. This one is binary, unqueued, and dies
 * with the session.
 */

/** Above this the local socket is already behind; drop rather than queue. */
const HIGH_WATER_BYTES = 512 * 1024;
const CONNECT_TIMEOUT_MS = 15_000;

export interface FrameChannelOptions {
  serverUrl: string;
  sessionId: string;
  token: string;
  logger: Logger;
  onMessage: (msg: { type: string; payload?: Record<string, unknown> }) => void;
  onClose: (code: number, reason: string) => void;
}

export class FrameChannel {
  private ws: WebSocket | null = null;
  private opts: FrameChannelOptions;
  private open = false;
  private closed = false;
  private droppedFrames = 0;
  private sentFrames = 0;
  private sentBytes = 0;

  constructor(opts: FrameChannelOptions) {
    this.opts = opts;
  }

  connect(): Promise<void> {
    const { serverUrl, sessionId, token, logger } = this.opts;
    const url =
      serverUrl.replace(/^http/, 'ws') +
      `/ws/hilight/agent?session=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(token)}`;

    logger.info(`[HiLight] Opening media channel for session ${sessionId.slice(0, 8)}`);

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url, { perMessageDeflate: false });
      this.ws = ws;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        reject(new Error('HiLight media channel connect timed out'));
      }, CONNECT_TIMEOUT_MS);

      ws.on('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.open = true;
        logger.info('[HiLight] Media channel open');
        resolve();
      });

      ws.on('message', (data: Buffer, isBinary: boolean) => {
        if (isBinary) return; // the server never sends us binary
        try {
          this.opts.onMessage(JSON.parse(data.toString()));
        } catch {
          logger.debug('[HiLight] Ignored malformed server message');
        }
      });

      ws.on('close', (code: number, reason: Buffer) => {
        this.open = false;
        const text = reason?.toString() || '';
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`HiLight media channel closed during connect: ${code} ${text}`));
          return;
        }
        if (!this.closed) {
          this.opts.onClose(code, text);
        }
      });

      ws.on('error', (err: Error) => {
        logger.error('[HiLight] Media channel error:', err.message);
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  get isOpen(): boolean {
    return this.open && !this.closed;
  }

  get stats(): { sentFrames: number; droppedFrames: number; sentBytes: number } {
    return {
      sentFrames: this.sentFrames,
      droppedFrames: this.droppedFrames,
      sentBytes: this.sentBytes,
    };
  }

  /**
   * Send a frame, or drop it if the socket is already behind.
   *
   * Returns false when dropped, so the capture loop can skip the *next*
   * encode too instead of burning CPU producing frames nobody will see.
   */
  sendFrame(header: FrameHeader, payload: Buffer): boolean {
    if (!this.isOpen || !this.ws) return false;

    const buffered = this.ws.bufferedAmount ?? 0;
    if (buffered > HIGH_WATER_BYTES) {
      this.droppedFrames += 1;
      return false;
    }

    const packed = packFrame(header, payload);
    this.ws.send(packed, { binary: true });
    this.sentFrames += 1;
    this.sentBytes += packed.length;
    return true;
  }

  sendJson(message: Record<string, unknown>): void {
    if (!this.isOpen || !this.ws) return;
    try {
      this.ws.send(JSON.stringify(message));
    } catch {
      /* the close handler will surface this */
    }
  }

  close(code = 1000, reason = 'Session ended'): void {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    try {
      ws.close(code, reason);
    } catch {
      /* ignore */
    }
  }
}
