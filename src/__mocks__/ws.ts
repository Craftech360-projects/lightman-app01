import type { WSEvent, WSEventType } from '@/lib/types';

type WSCallback = (event: WSEvent) => void;

export class MockWebSocket {
  private listeners: Map<string, WSCallback[]> = new Map();
  private _isConnected = false;

  get isConnected(): boolean {
    return this._isConnected;
  }

  connect(): void {
    this._isConnected = true;
    this.emit('open', { type: 'open' as any, payload: null, timestamp: Date.now() });
  }

  disconnect(): void {
    this._isConnected = false;
    this.emit('close', { type: 'close' as any, payload: null, timestamp: Date.now() });
  }

  on(event: string, callback: WSCallback): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event)!.push(callback);
  }

  off(event: string, callback: WSCallback): void {
    const callbacks = this.listeners.get(event);
    if (callbacks) {
      this.listeners.set(
        event,
        callbacks.filter((cb) => cb !== callback)
      );
    }
  }

  emit(event: string, data: WSEvent): void {
    const callbacks = this.listeners.get(event);
    if (callbacks) {
      callbacks.forEach((cb) => cb(data));
    }
  }

  /** Simulate receiving a server event */
  simulateEvent(type: WSEventType, payload: unknown = {}): void {
    this.emit(type, { type, payload, timestamp: Date.now() });
  }
}
