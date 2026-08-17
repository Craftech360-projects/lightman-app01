import { createSocket, type Socket } from 'dgram';
import { execFile } from 'child_process';
import type { WsClient } from './websocket.js';
import type { Logger } from '../lib/logger.js';

/**
 * OscBridge — listens for OSC messages over UDP and converts them to
 * hardware events, mirroring the SerialBridge pattern.
 *
 * When the configured OSC address is received with arg === 1, it emits
 * an `osc:trigger` event via the local event broadcaster and the server WS.
 *
 * Uses Node.js built-in `dgram` — no external dependencies.
 *
 * OSC wire format (minimal parser):
 *   - Address: null-terminated string padded to 4-byte boundary
 *   - Type tag: "," + type chars, null-terminated padded to 4-byte boundary
 *   - Arguments: int32 (big-endian) for 'i', float32 for 'f'
 */
export class OscBridge {
  private wsClient: WsClient;
  private logger: Logger;
  private port: number;
  private host: string;
  private address: string;
  private running = false;
  private socket: Socket | null = null;
  private onEvent?: (event: Record<string, unknown>) => void;

  constructor(opts: {
    wsClient: WsClient;
    logger: Logger;
    port: number;
    host?: string;
    address: string;
    onEvent?: (event: Record<string, unknown>) => void;
  }) {
    this.wsClient = opts.wsClient;
    this.logger = opts.logger;
    this.port = opts.port;
    this.host = opts.host || '0.0.0.0';
    this.address = opts.address;
    this.onEvent = opts.onEvent;
  }

  start(): void {
    if (this.running) return;
    this.running = true;

    this.logger.info(`[OSC] Starting bridge — listening on UDP ${this.host}:${this.port} for address "${this.address}"`);

    // On Windows the agent runs as a service (session 0), so binding the UDP
    // socket does NOT raise the interactive "allow on the network" prompt —
    // inbound packets are silently dropped by Windows Firewall unless an
    // explicit rule exists. Ensure one so OSC triggers can actually arrive.
    this.ensureWindowsFirewallRule();

    this.socket = createSocket('udp4');

    this.socket.on('message', (msg: Buffer) => {
      try {
        const parsed = parseOscMessage(msg);
        if (!parsed) return;

        this.logger.info(`[OSC] Received packet: ${parsed.address} args=${JSON.stringify(parsed.args)} (expecting address "${this.address}" with arg 1)`);

        // Match address
        if (parsed.address === this.address) {
          const firstArg = parsed.args[0];
          // Forward the full message (address + value) so multi-video apps can
          // route by value (value 1 → video "1", value 2 → video "2", …).
          // Backward compatible: single-video apps ignore osc:message and use
          // the osc:trigger event below.
          if (firstArg !== undefined) {
            this.emitMessage(firstArg);
          }
          // Trigger on arg === 1 (int or float)
          if (firstArg === 1 || firstArg === 1.0) {
            this.emitTrigger();
          } else {
            this.logger.info(`[OSC] Address matched but arg is ${JSON.stringify(firstArg)} (not 1) — not triggering`);
          }
        } else {
          this.logger.info(`[OSC] Address "${parsed.address}" does not match configured "${this.address}" — not triggering`);
        }
      } catch (err) {
        this.logger.debug('[OSC] Failed to parse message:', err);
      }
    });

    this.socket.on('error', (err) => {
      this.logger.error('[OSC] Socket error:', err);
      if (this.running) {
        this.socket?.close();
        this.socket = null;
        this.logger.info('[OSC] Restarting in 3s...');
        setTimeout(() => {
          if (this.running) this.start();
        }, 3000);
      }
    });

    this.socket.bind(this.port, this.host, () => {
      this.logger.info(`[OSC] Bridge listening on UDP ${this.host}:${this.port}`);
    });
  }

  stop(): void {
    this.running = false;
    if (this.socket) {
      try { this.socket.close(); } catch { /* ignore */ }
      this.socket = null;
    }
    this.logger.info('[OSC] Bridge stopped');
  }

  isRunning(): boolean {
    return this.running;
  }

  /**
   * Ensure a Windows Defender Firewall inbound rule exists for the OSC UDP
   * port. Idempotent: the old rule (matched by name) is deleted first, then
   * re-added, so changing the port leaves exactly one rule behind.
   *
   * No-op on non-Windows platforms. Fire-and-forget — binding does not depend
   * on the rule, the rule only governs whether inbound packets are delivered.
   */
  private ensureWindowsFirewallRule(): void {
    if (process.platform !== 'win32') return;

    const ruleName = `LIGHTMAN OSC UDP ${this.port}`;
    // Delete any stale rule first (harmless if it does not exist), then add.
    execFile('netsh', ['advfirewall', 'firewall', 'delete', 'rule', `name=${ruleName}`], () => {
      execFile(
        'netsh',
        ['advfirewall', 'firewall', 'add', 'rule', `name=${ruleName}`, 'dir=in', 'action=allow', 'protocol=UDP', `localport=${this.port}`],
        (err) => {
          if (err) {
            this.logger.warn(`[OSC] Failed to add firewall rule for UDP ${this.port} (inbound triggers may be blocked):`, err.message);
          } else {
            this.logger.info(`[OSC] Firewall rule ensured: allow inbound UDP ${this.port} ("${ruleName}")`);
          }
        }
      );
    });
  }

  private emitTrigger(): void {
    const event: Record<string, unknown> = {
      type: 'osc:trigger',
      address: this.address,
      timestamp: Date.now(),
    };

    this.logger.info(`[OSC] Trigger event: ${this.address}`);

    // Send to server
    this.wsClient.send({
      type: 'osc-bridge:event',
      payload: event,
      timestamp: Date.now(),
    });

    // Broadcast locally to Chrome display
    this.onEvent?.(event);
  }

  /**
   * Forward an OSC message carrying its argument value. Used by multi-video
   * apps to select which video to play based on the integer value.
   */
  private emitMessage(value: number | string): void {
    const event: Record<string, unknown> = {
      type: 'osc:message',
      address: this.address,
      value,
      timestamp: Date.now(),
    };

    this.logger.debug(`[OSC] Message event: ${this.address} value=${JSON.stringify(value)}`);

    // Send to server
    this.wsClient.send({
      type: 'osc-bridge:event',
      payload: event,
      timestamp: Date.now(),
    });

    // Broadcast locally to Chrome display
    this.onEvent?.(event);
  }
}

// ==========================================
// Minimal OSC message parser
// ==========================================

interface OscMessage {
  address: string;
  args: (number | string)[];
}

function parseOscMessage(buf: Buffer): OscMessage | null {
  let offset = 0;

  // Read address string
  const address = readOscString(buf, offset);
  if (!address.value || address.value[0] !== '/') return null;
  offset = address.next;

  // Read type tag string
  const typeTags = readOscString(buf, offset);
  offset = typeTags.next;

  const tags = typeTags.value || '';
  // Type tag starts with ','
  const types = tags.startsWith(',') ? tags.slice(1) : tags;

  // Read arguments
  const args: (number | string)[] = [];
  for (const t of types) {
    if (offset >= buf.length) break;

    switch (t) {
      case 'i': // int32
        args.push(buf.readInt32BE(offset));
        offset += 4;
        break;
      case 'f': // float32
        args.push(buf.readFloatBE(offset));
        offset += 4;
        break;
      case 's': { // string
        const s = readOscString(buf, offset);
        args.push(s.value);
        offset = s.next;
        break;
      }
      default:
        // Unknown type, stop parsing
        return { address: address.value, args };
    }
  }

  return { address: address.value, args };
}

function readOscString(buf: Buffer, offset: number): { value: string; next: number } {
  let end = offset;
  while (end < buf.length && buf[end] !== 0) end++;
  const value = buf.toString('utf-8', offset, end);
  // OSC strings are padded to 4-byte boundary (including null terminator)
  const padded = end + 1;
  const next = padded + ((4 - (padded % 4)) % 4);
  return { value, next };
}
