import BACnetClientModule, {
  ApplicationTag,
  ObjectType,
  PropertyIdentifier,
  type BACNetAddress,
  type BACNetObjectID,
} from '@bacnet-js/client';
import type { WsClient } from './websocket.js';
import type { Logger } from '../lib/logger.js';

/**
 * `@bacnet-js/client` is CommonJS with an `__esModule` default export. Node's
 * ESM interop does not honour that marker — a default import of a CJS module
 * always yields `module.exports` — so the class arrives as `.default` instead
 * of as the default binding, and neither tsc (module: ESNext) nor tsx inserts
 * an interop helper on an ESM->ESM emit.
 *
 * Without this unwrap `new BACnetClient(...)` throws "is not a constructor",
 * start() catches it, and the bridge logs one line and silently never runs —
 * every fixture stays dark with no other symptom. The named enum imports above
 * are unaffected: cjs-module-lexer resolves those correctly.
 */
const BACnetClient = (BACnetClientModule as unknown as { default?: typeof BACnetClientModule }).default
  ?? BACnetClientModule;
type BACnetClient = InstanceType<typeof BACnetClientModule>;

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
 * The display sends a FULL SET of signals that should be lit, not deltas — the
 * banner can be split into two zones with a bubble open in each, so more than
 * one fixture may be lit at a time. Reconciling against a set also makes the
 * protocol idempotent: a dropped message self-heals on the next sync instead of
 * stranding a fixture on.
 *
 * Writes land in a priority slot and STAY there until relinquished, which would
 * permanently override Lutron's own occupancy, daylighting and timeclock logic.
 * So everything asserted is eventually relinquished (writing NULL at the same
 * priority), and three independent safety nets guarantee it:
 *
 *   1. reconcile   — a signal absent from the latest sync is released
 *   2. watchdog    — release everything if no sync arrives within holdTimeoutMs
 *   3. disconnect  — release when the browser or the agent goes away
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

  /** Signals currently asserted. More than one when both zones are in use. */
  private held = new Set<number>();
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
    const pending = [...this.held];
    this.held = new Set();
    const closeClient = () => {
      try { this.client?.close(); } catch { /* ignore */ }
      this.client = null;
      this.logger.info('[BACnet] Bridge stopped');
    };

    if (pending.length === 0) {
      closeClient();
      return;
    }

    // Released THROUGH the queue, not around it. A sync() task already in
    // flight would otherwise race these writes, and an assert landing after
    // its release strands that fixture lit with nothing left running to
    // relinquish the slot — the exact outcome this path exists to prevent.
    // Closing the socket is chained after the queue for the same reason.
    this.queue = this.queue
      .then(async () => { await Promise.all(pending.map((s) => this.writeRelease(s))); })
      .catch((err) => this.logger.warn('[BACnet] Release on stop failed:', err));
    void this.queue.finally(closeClient);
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
      heldSignals: [...this.held],
    };
  }

  /**
   * Reconcile the lit fixtures to exactly `signals`.
   *
   * Anything newly present is asserted, anything no longer present is released,
   * and unchanged entries are left alone so a re-sync never blinks a light.
   */
  sync(signals: number[]): void {
    if (!this.running || !this.client) return;

    const desired = new Set<number>();
    for (const s of signals) {
      if (Number.isInteger(s) && s >= 0) desired.add(s);
      else this.logger.warn(`[BACnet] Ignoring invalid signal: ${String(s)}`);
    }

    const toAssert = [...desired].filter((s) => !this.held.has(s));
    const toRelease = [...this.held].filter((s) => !desired.has(s));

    this.held = desired;
    if (desired.size > 0) this.armHoldTimer();
    else this.clearHoldTimer();

    if (toAssert.length === 0 && toRelease.length === 0) return;

    this.enqueue(async () => {
      // Release first, so a fixture moving between zones never has both
      // writes outstanding at once.
      for (const s of toRelease) await this.writeRelease(s);
      for (const s of toAssert) await this.writeAssert(s);
    });
  }

  /** Hand every held fixture back to Lutron. No-op if nothing is held. */
  releaseAll(): void {
    if (this.held.size === 0) return;
    const pending = [...this.held];
    this.held = new Set();
    this.clearHoldTimer();
    this.enqueue(async () => {
      for (const s of pending) await this.writeRelease(s);
    });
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
      if (this.held.size === 0) return;
      this.logger.warn(
        `[BACnet] Hold watchdog fired for signal(s) ${[...this.held].join(', ')} — releasing. `
        + 'The display stopped syncing (crashed tab or lost socket).',
      );
      this.releaseAll();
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
