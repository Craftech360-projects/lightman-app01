'use client';

export interface LocalDisplayEvent<T = unknown> {
  type: string;
  payload: T;
  timestamp: number;
}

type EventCallback = (event: LocalDisplayEvent) => void;

const LOCAL_WS_URL = 'ws://127.0.0.1:3402';

const MAX_QUEUE_SIZE = 100;

export class LocalEventManager {
  private ws: WebSocket | null = null;
  private listeners: Map<string, Set<EventCallback>> = new Map();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = 1000;
  private closed = false;
  private sendQueue: string[] = [];

  connect(): void {
    this.closed = false;
    if (typeof window === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      this.ws = new WebSocket(LOCAL_WS_URL);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.onopen = () => {
      this.reconnectDelay = 1000;
      this.flushQueue();
    };

    this.ws.onmessage = (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(event.data) as LocalDisplayEvent;
        this.dispatch(parsed);
      } catch {
        // Ignore malformed local messages
      }
    };

    this.ws.onclose = () => {
      this.ws = null;
      this.scheduleReconnect();
    };

    this.ws.onerror = () => {
      try {
        this.ws?.close();
      } catch {
        // Ignore cleanup errors
      }
    };
  }

  disconnect(): void {
    this.closed = true;
    this.sendQueue = [];
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore cleanup errors
      }
      this.ws = null;
    }
  }

  /**
   * Send a message up to the local agent.
   *
   * `queue` defaults to true (buffer while disconnected, flush on reconnect).
   * Pass `queue: false` for state that is only meaningful right now — a
   * lighting command replayed after a 30s reconnect would drive a fixture for a
   * bubble the visitor closed long ago.
   */
  send(type: string, payload: unknown, opts?: { queue?: boolean }): void {
    const message = JSON.stringify({ type, payload, timestamp: Date.now() });
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(message);
      } catch {
        // Socket died mid-send; onclose will schedule a reconnect.
      }
      return;
    }
    if (opts?.queue === false) return;
    this.sendQueue.push(message);
    if (this.sendQueue.length > MAX_QUEUE_SIZE) {
      this.sendQueue.shift();
    }
  }

  private flushQueue(): void {
    if (this.sendQueue.length === 0) return;
    const pending = this.sendQueue;
    this.sendQueue = [];
    for (const message of pending) {
      if (this.ws?.readyState !== WebSocket.OPEN) {
        this.sendQueue.push(message);
        continue;
      }
      try {
        this.ws.send(message);
      } catch {
        this.sendQueue.push(message);
      }
    }
  }

  isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  on(eventType: string, callback: EventCallback): void {
    let set = this.listeners.get(eventType);
    if (!set) {
      set = new Set();
      this.listeners.set(eventType, set);
    }
    set.add(callback);
  }

  off(eventType: string, callback: EventCallback): void {
    const set = this.listeners.get(eventType);
    if (!set) return;
    set.delete(callback);
    if (set.size === 0) {
      this.listeners.delete(eventType);
    }
  }

  private dispatch(event: LocalDisplayEvent): void {
    const exact = this.listeners.get(event.type);
    if (exact) {
      exact.forEach((callback) => {
        callback(event);
      });
    }

    const wildcard = this.listeners.get('*');
    if (wildcard) {
      wildcard.forEach((callback) => {
        callback(event);
      });
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return;

    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}

export const localEventManager = new LocalEventManager();
