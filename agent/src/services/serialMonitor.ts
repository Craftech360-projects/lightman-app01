import { platform } from 'os';
import { listComPorts, type ComPortInfo } from '../commands/serial.js';
import type { WsClient } from './websocket.js';
import type { Logger } from '../lib/logger.js';

/**
 * SerialMonitor — periodically polls for COM port changes and notifies the server.
 *
 * Why polling instead of OS events?
 * - No native dependency needed (no `usb`, `udev`, or `serialport` npm packages)
 * - Works on both Windows and Linux
 * - 5-second interval is fast enough to catch USB plug/unplug within seconds
 * - Minimal CPU cost (single WMI/sysfs query)
 */
export class SerialMonitor {
  private wsClient: WsClient;
  private logger: Logger;
  private timer: NodeJS.Timeout | null = null;
  private pollIntervalMs: number;
  private knownPorts = new Map<string, ComPortInfo>(); // path -> info

  constructor(wsClient: WsClient, logger: Logger, pollIntervalMs = 5_000) {
    this.wsClient = wsClient;
    this.logger = logger;
    this.pollIntervalMs = pollIntervalMs;
  }

  async start(): Promise<void> {
    this.logger.info(`Serial monitor started (poll every ${this.pollIntervalMs}ms)`);

    // Initial scan
    await this.poll(true);

    this.timer = setInterval(() => {
      this.poll(false);
    }, this.pollIntervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.logger.info('Serial monitor stopped');
  }

  /** Get currently known ports */
  getKnownPorts(): ComPortInfo[] {
    return Array.from(this.knownPorts.values());
  }

  private async poll(initial: boolean): Promise<void> {
    try {
      const currentPorts = await listComPorts();
      const currentMap = new Map(currentPorts.map(p => [p.path, p]));

      // Detect newly connected ports
      const connected: ComPortInfo[] = [];
      for (const [path, port] of currentMap) {
        if (!this.knownPorts.has(path)) {
          connected.push(port);
        }
      }

      // Detect disconnected ports
      const disconnected: ComPortInfo[] = [];
      for (const [path, port] of this.knownPorts) {
        if (!currentMap.has(path)) {
          disconnected.push(port);
        }
      }

      // Update known state
      this.knownPorts = currentMap;

      // On initial scan, just report what's there (no connect/disconnect events)
      if (initial) {
        if (currentPorts.length > 0) {
          this.logger.info(
            `Serial ports detected: ${currentPorts.map(p => `${p.path}${p.hardwareId ? ` [${p.hardwareId}]` : ''}`).join(', ')}`
          );
          this.notify('serial:ports-detected', { ports: currentPorts });
        }
        return;
      }

      // Emit events for changes
      if (connected.length > 0) {
        for (const port of connected) {
          this.logger.info(
            `USB device connected: ${port.path}${port.friendlyName ? ` (${port.friendlyName})` : ''}${port.hardwareId ? ` [${port.hardwareId}]` : ''}`
          );
        }
        this.notify('serial:connected', { ports: connected });
      }

      if (disconnected.length > 0) {
        for (const port of disconnected) {
          this.logger.info(
            `USB device disconnected: ${port.path}${port.friendlyName ? ` (${port.friendlyName})` : ''}`
          );
        }
        this.notify('serial:disconnected', { ports: disconnected });
      }
    } catch (err) {
      this.logger.error('Serial monitor poll error:', err);
    }
  }

  private notify(type: string, payload: Record<string, unknown>): void {
    this.wsClient.send({
      type,
      payload,
      timestamp: Date.now(),
    });
  }
}
