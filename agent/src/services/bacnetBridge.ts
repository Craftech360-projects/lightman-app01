import BACnetClient, {
  ApplicationTag,
  ObjectType,
  PropertyIdentifier,
  type BACNetAddress,
  type BACNetObjectID,
} from '@bacnet-js/client';
import type { WsClient } from './websocket.js';
import type { Logger } from '../lib/logger.js';

/**
 * BacnetBridge — drives Lutron fixtures over BACnet/IP on behalf of the local
 * display, mirroring the OscBridge / SerialBridge pattern.
 *
 * The browser cannot speak BACnet (it is UDP), so the display sends
 * `lighting:signal` over the local event socket and this bridge performs the
 * WriteProperty. The signal number IS the BACnet object instance — it comes
 * straight off the Lutron points list via the admin panel, so there is no
 * mapping table to keep in sync.
 *
 * Writes land in a priority slot and STAY there until relinquished, which would
 * permanently override Lutron's own occupancy, daylighting and timeclock logic.
 * So every assert is paired with a relinquish (writing NULL at the same
 * priority), and three independent safety nets guarantee one happens:
 *
 *   1. single-slot   — asserting a new signal releases the previous one
 *   2. watchdog      — auto-release after holdTimeoutMs with no refresh
 *   3. disconnect    — release when the browser or the agent goes away
 *
 * Uses `@bacnet-js/client`, which is pure TypeScript — no native dependencies,
 * matching the constraint in serialBridge.ts and presenceSensor.ts.
 */

export interface BacnetBridgeConfig {
  /** Lutron processor IP. Accepts "host" or "host:port"; port defaults to 47808. */
  host: string;
  /** Destination port (default 47808). Ignored if host already carries one. */
  port?: number;
  /** BACnet network number, when fixtures sit behind the processor's router. */
  net?: number;
  /** Routed MAC address bytes, paired with `net`. */
  adr?: number[];
  /** Write priority slot, 1-16. Default 10 (operator-manual range). */
  priority?: number;
  /** Which object type the signal instance refers to. Default binaryValue. */
  objectType?: 'binaryValue' | 'analogValue';
  /** Level written for analogValue asserts, 0-100. Default 100. */
  onLevel?: number;
  /** Auto-release if not refreshed within this window. Default 60s. */
  holdTimeoutMs?: number;
  /** Local UDP bind port for our own BACnet stack. Default 47808. */
  localPort?: number;
  /** Per-request APDU timeout. Default 6000ms. */
  apduTimeoutMs?: number;
}

const DEFAULT_PRIORITY = 10;
const DEFAULT_HOLD_TIMEOUT_MS = 60_000;
const DEFAULT_ON_LEVEL = 100;
const DEFAULT_APDU_TIMEOUT_MS = 6_000;
const BACNET_DEFAULT_PORT = 47808;

/** BinaryPV enumeration — 0 inactive, 1 active. */
const BINARY_ACTIVE = 1;

export class BacnetBridge {
  private wsClient: WsClient;
  private logger: Logger;
  private cfg: BacnetBridgeConfig;
  private client: BACnetClient | null = null;
  private running = false;

  /** The signal currently asserted, or null. At most one at a time. */
  private held: number | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  /** Serialises writes so a rapid assert/release pair cannot interleave. */
  private queue: Promise<void> = Promise.resolve();

  constructor(opts: { wsClient: WsClient; logger: Logger; config: BacnetBridgeConfig }) {
    this.wsClient = opts.wsClient;
    this.logger = opts.logger;
    this.cfg = opts.config;
  }

  start(): void {
    if (this.running) return;
    this.running = true;

    const localPort = this.cfg.localPort || BACNET_DEFAULT_PORT;
    try {
      this.client = new BACnetClient({
        port: localPort,
        apduTimeout: this.cfg.apduTimeoutMs || DEFAULT_APDU_TIMEOUT_MS,
        reuseAddr: true,
      });
    } catch (err) {
      this.running = false;
      this.logger.error('[BACnet] Failed to open BACnet socket:', err);
      return;
    }

    // The stack emits on transport failures; log rather than crash the agent.
    this.client.on('error', (err: Error) => {
      this.logger.error('[BACnet] Client error:', err);
    });

    this.logger.info(
      `[BACnet] Bridge started — target ${this.target()} `
      + `(${this.objectTypeName()}, priority ${this.priority()}, local UDP ${localPort})`,
    );
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.clearHoldTimer();

    // Best-effort release before tearing the socket down — a light left on
    // after the agent stops would stay on until someone notices.
    const pending = this.held;
    this.held = null;
    const closeClient = () => {
      try { this.client?.close(); } catch { /* ignore */ }
      this.client = null;
      this.logger.info('[BACnet] Bridge stopped');
    };

    if (pending === null) {
      closeClient();
      return;
    }
    this.writeRelease(pending)
      .catch((err) => this.logger.warn('[BACnet] Release on stop failed:', err))
      .finally(closeClient);
  }

  isRunning(): boolean {
    return this.running;
  }

  status(): Record<string, unknown> {
    return {
      running: this.running,
      target: this.target(),
      objectType: this.objectTypeName(),
      priority: this.priority(),
      holdTimeoutMs: this.holdTimeoutMs(),
      heldSignal: this.held,
    };
  }

  /**
   * Light the fixture at `signal`. Releases whatever was previously held —
   * only one artifact is ever lit at a time, matching the display's
   * single-open-bubble model.
   */
  assert(signal: number): void {
    if (!this.running || !this.client) return;
    if (!Number.isInteger(signal) || signal < 0) {
      this.logger.warn(`[BACnet] Ignoring invalid signal: ${String(signal)}`);
      return;
    }

    const previous = this.held;
    this.held = signal;
    this.armHoldTimer();

    this.enqueue(async () => {
      if (previous !== null && previous !== signal) {
        await this.writeRelease(previous);
      }
      await this.writeAssert(signal);
    });
  }

  /** Hand the currently held fixture back to Lutron. No-op if nothing is held. */
  release(): void {
    const pending = this.held;
    if (pending === null) return;
    this.held = null;
    this.clearHoldTimer();
    this.enqueue(() => this.writeRelease(pending));
  }

  // ---- internals ----

  private priority(): number {
    const p = this.cfg.priority;
    return typeof p === 'number' && p >= 1 && p <= 16 ? p : DEFAULT_PRIORITY;
  }

  private holdTimeoutMs(): number {
    const t = this.cfg.holdTimeoutMs;
    return typeof t === 'number' && t > 0 ? t : DEFAULT_HOLD_TIMEOUT_MS;
  }

  private objectTypeName(): 'binaryValue' | 'analogValue' {
    return this.cfg.objectType === 'analogValue' ? 'analogValue' : 'binaryValue';
  }

  private target(): string {
    if (this.cfg.host.includes(':')) return this.cfg.host;
    return `${this.cfg.host}:${this.cfg.port || BACNET_DEFAULT_PORT}`;
  }

  private receiver(): BACNetAddress {
    const addr: BACNetAddress = { address: this.target() };
    // Lutron area devices sit behind the processor acting as a BACnet router,
    // so routed writes need the network number and MAC from the points list.
    if (typeof this.cfg.net === 'number') addr.net = this.cfg.net;
    if (Array.isArray(this.cfg.adr) && this.cfg.adr.length > 0) addr.adr = this.cfg.adr;
    return addr;
  }

  private objectId(signal: number): BACNetObjectID {
    return {
      type: this.objectTypeName() === 'analogValue' ? ObjectType.ANALOG_VALUE : ObjectType.BINARY_VALUE,
      instance: signal,
    };
  }

  private armHoldTimer(): void {
    this.clearHoldTimer();
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      if (this.held === null) return;
      this.logger.warn(
        `[BACnet] Hold watchdog fired for signal ${this.held} — releasing. `
        + 'The display stopped refreshing (crashed tab or lost socket).',
      );
      this.release();
    }, this.holdTimeoutMs());
  }

  private clearHoldTimer(): void {
    if (this.holdTimer) {
      clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
  }

  /** Chain work so overlapping asserts/releases apply in order. */
  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue
      .then(task)
      .catch((err) => this.logger.error('[BACnet] Write failed:', err));
  }

  private async writeAssert(signal: number): Promise<void> {
    if (!this.client) return;
    const values = this.objectTypeName() === 'analogValue'
      ? [{ type: ApplicationTag.REAL, value: this.assertLevel() }]
      : [{ type: ApplicationTag.ENUMERATED, value: BINARY_ACTIVE }];

    await this.client.writeProperty(
      this.receiver(),
      this.objectId(signal),
      PropertyIdentifier.PRESENT_VALUE,
      values,
      { priority: this.priority() },
    );
    this.logger.info(`[BACnet] Asserted signal ${signal} at priority ${this.priority()}`);
    this.report('bacnet:assert', signal);
  }

  private async writeRelease(signal: number): Promise<void> {
    if (!this.client) return;
    // Writing NULL at our priority clears that slot, handing the fixture back
    // to Lutron's own logic rather than pinning our value in the array.
    await this.client.writeProperty(
      this.receiver(),
      this.objectId(signal),
      PropertyIdentifier.PRESENT_VALUE,
      [{ type: ApplicationTag.NULL, value: null }],
      { priority: this.priority() },
    );
    this.logger.info(`[BACnet] Released signal ${signal} (priority ${this.priority()} relinquished)`);
    this.report('bacnet:release', signal);
  }

  private assertLevel(): number {
    const l = this.cfg.onLevel;
    if (typeof l !== 'number' || !Number.isFinite(l)) return DEFAULT_ON_LEVEL;
    return Math.max(0, Math.min(100, l));
  }

  /** Fire-and-forget telemetry — an offline server must never block lighting. */
  private report(type: string, signal: number): void {
    try {
      this.wsClient.send({
        type: 'bacnet:event',
        payload: { type, signal, priority: this.priority(), target: this.target() },
        timestamp: Date.now(),
      });
    } catch {
      // Never let telemetry failures affect the fixture.
    }
  }
}
