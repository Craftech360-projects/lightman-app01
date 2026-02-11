import type { MqttEvent, MqttEventType } from '@/lib/types';

type MqttCallback = (event: MqttEvent) => void;

export class MockMqttClient {
  private listeners: Map<string, MqttCallback[]> = new Map();
  private _isConnected = false;

  get isConnected(): boolean {
    return this._isConnected;
  }

  connect(): void {
    this._isConnected = true;
  }

  disconnect(): void {
    this._isConnected = false;
  }

  subscribe(topic: string, callback: MqttCallback): void {
    if (!this.listeners.has(topic)) {
      this.listeners.set(topic, []);
    }
    this.listeners.get(topic)!.push(callback);
  }

  unsubscribe(topic: string, callback: MqttCallback): void {
    const callbacks = this.listeners.get(topic);
    if (callbacks) {
      this.listeners.set(
        topic,
        callbacks.filter((cb) => cb !== callback)
      );
    }
  }

  /** Simulate an MQTT event from an ESP32 controller */
  simulateEvent(controllerId: string, type: MqttEventType, extra: Record<string, unknown> = {}): void {
    const topic = `lightman/devices/${controllerId}/events`;
    const event: MqttEvent = {
      type,
      controllerId,
      timestamp: Date.now(),
      ...extra,
    };
    const callbacks = this.listeners.get(topic);
    if (callbacks) {
      callbacks.forEach((cb) => cb(event));
    }
  }
}
