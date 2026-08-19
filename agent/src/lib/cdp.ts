import WebSocket from 'ws';

/**
 * Minimal Chrome DevTools Protocol client.
 *
 * Extracted from commands/screenshot.ts so screenshots and HiLight streaming
 * share one implementation of target discovery, the SSRF guard, and request
 * multiplexing.
 *
 * Deliberately does not touch `ws.readyState` or the `WebSocket.OPEN` constant:
 * the agent test-suite mocks `ws` as a bare EventEmitter subclass with neither.
 * Open state is tracked here instead.
 */

export const DEFAULT_CDP_PORT = 9222;
export const CDP_TIMEOUT_MS = 10_000;
const CONNECT_TIMEOUT_MS = 10_000;
const TARGETS_TIMEOUT_MS = 5_000;

export interface CdpTarget {
  id?: string;
  type: string;
  title?: string;
  url?: string;
  webSocketDebuggerUrl: string;
}

export type CdpEventHandler = (params: Record<string, unknown>) => void;

interface PendingRequest {
  resolve: (result: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Validate that the CDP WebSocket URL points to localhost on the expected port.
 * Chrome hands us this URL from an HTTP response, so without this check a
 * poisoned /json response could aim our socket at an arbitrary host.
 */
export function validateCdpWsUrl(url: string, expectedPort: number): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Invalid CDP WebSocket URL');
  }
  if (parsed.protocol !== 'ws:') {
    throw new Error(`Unexpected CDP WebSocket protocol: ${parsed.protocol}`);
  }
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error(`CDP WebSocket URL points to non-local host: ${parsed.hostname}`);
  }
  const port = parsed.port ? parseInt(parsed.port, 10) : 80;
  if (port !== expectedPort) {
    throw new Error(`CDP WebSocket URL port mismatch: ${port} vs ${expectedPort}`);
  }
}

/** Fetch the list of CDP targets (pages, workers, etc.) from Chrome. */
export async function fetchCdpTargets(port: number): Promise<CdpTarget[]> {
  const url = `http://127.0.0.1:${port}/json`;
  const response = await fetch(url, { signal: AbortSignal.timeout(TARGETS_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`CDP targets request failed: HTTP ${response.status}`);
  }
  return response.json() as Promise<CdpTarget[]>;
}

/** The visible page, preferring a real http(s) document over devtools/about pages. */
export function pickPageTarget(targets: CdpTarget[]): CdpTarget | undefined {
  const pages = targets.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  return (
    pages.find((t) => t.url && /^https?:/i.test(t.url)) ??
    pages[0]
  );
}

/**
 * Which of the given ports actually have Chrome listening. Multi-screen kiosks
 * run one Chrome per screen on 9222+i, but per-device agent.config.json is
 * preserved across updates, so this reports what is really there rather than
 * assuming the layout.
 */
export async function probeCdpPorts(
  ports: number[]
): Promise<Array<{ port: number; ok: boolean; title?: string; url?: string; error?: string }>> {
  return Promise.all(
    ports.map(async (port) => {
      try {
        const targets = await fetchCdpTargets(port);
        const page = pickPageTarget(targets);
        if (!page) return { port, ok: false, error: 'no page target' };
        return { port, ok: true, title: page.title, url: page.url };
      } catch (err) {
        return { port, ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    })
  );
}

/**
 * One connection to one CDP page target, multiplexing requests by id and
 * fanning out protocol events to listeners.
 */
export class CdpSession {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private listeners = new Map<string, Set<CdpEventHandler>>();
  private closeHandlers = new Set<(reason: string) => void>();
  private open = false;
  private closed = false;

  private constructor(ws: WebSocket) {
    this.ws = ws;
  }

  /**
   * Connect to a page target. Validates the URL against `expectedPort` first —
   * callers must not skip this even when the URL came from Chrome itself.
   */
  static connect(wsUrl: string, expectedPort: number): Promise<CdpSession> {
    return new Promise((resolve, reject) => {
      // Inside the executor deliberately: a method typed as returning a Promise
      // must reject rather than throw synchronously, or `connect(x).catch(...)`
      // blows up instead of handling the failure.
      validateCdpWsUrl(wsUrl, expectedPort);

      const ws = new WebSocket(wsUrl);
      const session = new CdpSession(ws);
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        reject(new Error('CDP connection timed out'));
      }, CONNECT_TIMEOUT_MS);

      ws.on('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        session.open = true;
        resolve(session);
      });

      ws.on('error', (err: Error) => {
        session.failAll(`CDP WebSocket error: ${err.message}`);
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`CDP WebSocket error: ${err.message}`));
      });

      ws.on('close', () => {
        session.open = false;
        session.failAll('CDP connection closed');
        for (const fn of session.closeHandlers) {
          try {
            fn('closed');
          } catch {
            /* ignore */
          }
        }
      });

      ws.on('message', (data: Buffer | string) => {
        session.handleMessage(data);
      });
    });
  }

  get isOpen(): boolean {
    return this.open && !this.closed;
  }

  /** Issue a CDP command and await its result. */
  send(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = CDP_TIMEOUT_MS
  ): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        reject(new Error('CDP session is closed'));
        return;
      }

      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });

      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  /**
   * Fire-and-forget command. Used for the screencast frame ack, where waiting
   * for a reply on every frame would add a round-trip to the hot path.
   */
  notify(method: string, params: Record<string, unknown> = {}): void {
    if (this.closed) return;
    try {
      this.ws.send(JSON.stringify({ id: this.nextId++, method, params }));
    } catch {
      /* the close handler will surface this */
    }
  }

  /** Subscribe to a CDP event, e.g. 'Page.screencastFrame'. */
  on(event: string, handler: CdpEventHandler): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler);
    return () => {
      this.listeners.get(event)?.delete(handler);
    };
  }

  onClose(handler: (reason: string) => void): () => void {
    this.closeHandlers.add(handler);
    return () => this.closeHandlers.delete(handler);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    this.failAll('CDP session closed by agent');
    this.listeners.clear();
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }

  // --- Internal ---

  private handleMessage(data: Buffer | string): void {
    let msg: {
      id?: number;
      method?: string;
      params?: Record<string, unknown>;
      result?: Record<string, unknown>;
      error?: { message?: string };
    };
    try {
      msg = JSON.parse(typeof data === 'string' ? data : data.toString('utf-8'));
    } catch {
      return; // a malformed CDP frame is not worth tearing the session down for
    }

    if (typeof msg.id === 'number') {
      const pending = this.pending.get(msg.id);
      if (!pending) return; // a notify() reply, or a request that already timed out
      this.pending.delete(msg.id);
      clearTimeout(pending.timer);
      if (msg.error) {
        pending.reject(new Error(`CDP error: ${msg.error.message || 'unknown'}`));
      } else {
        pending.resolve(msg.result || {});
      }
      return;
    }

    if (msg.method) {
      const set = this.listeners.get(msg.method);
      if (!set) return;
      for (const handler of set) {
        try {
          handler(msg.params || {});
        } catch {
          /* one bad listener must not break the others */
        }
      }
    }
  }

  private failAll(reason: string): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      this.pending.delete(id);
      pending.reject(new Error(reason));
    }
  }
}

/**
 * Open a session against whichever page Chrome is showing on `port`.
 * Throws the exact 'No Chrome page found' message the screenshot command has
 * always used — it is asserted by the test-suite and surfaced in the admin UI.
 */
export async function connectToPage(port: number): Promise<CdpSession> {
  const targets = await fetchCdpTargets(port);
  const page = pickPageTarget(targets);
  if (!page) {
    throw new Error('No Chrome page found via CDP. Is Chrome running with --remote-debugging-port?');
  }
  return CdpSession.connect(page.webSocketDebuggerUrl, port);
}
