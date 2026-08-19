import net from 'net';
import type { Logger } from '../../lib/logger.js';
import {
  FrameType,
  DEFAULT_STREAM_SETTINGS,
  type FrameHeader,
  type HilightInput,
  type StreamSettings,
} from '../../lib/hilightProtocol.js';
import type { CaptureSource, ScreenDescriptor, SourceInfo } from './types.js';

/**
 * Screen source backed by the Session-1 PowerShell helper.
 *
 * This is the mode that sees the *machine* — the taskbar, a crashed dialog, a
 * Windows Update prompt, the desktop behind Chrome — rather than the page.
 * Everything that touches the screen or the input queue happens in the helper;
 * this class is the pipe client, the framing, and the coordinate contract.
 *
 * Coordinates stay fractional all the way down: the helper owns monitor
 * geometry and maps 0..1 onto virtual-desktop pixels itself, so neither the
 * server nor this process has to know anything about the topology.
 */

/** Helper defaults: modest, because a kiosk is streaming while it works. */
const DESKTOP_DEFAULTS: StreamSettings = {
  fps: 8,
  quality: 55,
  maxWidth: 1280,
  maxHeight: 800,
};

const CONNECT_TIMEOUT_MS = 10_000;
const START_TIMEOUT_MS = 15_000;
/** No frame and no event for this long means the helper has wedged. */
const STALL_TIMEOUT_MS = 20_000;
const PING_INTERVAL_MS = 5_000;

// agent -> helper
const MSG = {
  HELLO: 0x01,
  START: 0x02,
  STOP: 0x03,
  INPUT: 0x04,
  SETTINGS: 0x05,
  KEYFRAME: 0x06,
  SCREENS: 0x07,
  CLIP_GET: 0x08,
  CLIP_SET: 0x09,
  PING: 0x0a,
} as const;

// helper -> agent
const OUT = {
  HELLO_OK: 0x81,
  FRAME: 0x82,
  EVENT: 0x83,
  PONG: 0x84,
} as const;

const HEADER_BYTES = 5;
const FRAME_PREFIX_BYTES = 9;
const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;

export interface DesktopSourceOptions {
  pipePath: string;
  token: string;
  screenIndex?: number;
  logger: Logger;
  settings?: Partial<StreamSettings>;
  onFrame: (header: FrameHeader, jpeg: Buffer) => void;
  onError: (message: string) => void;
  /** Clipboard arrives asynchronously, not as a reply to a request. */
  onClipboard?: (text: string) => void;
}

export class DesktopSource implements CaptureSource {
  readonly mode = 'desktop' as const;

  private opts: DesktopSourceOptions;
  private logger: Logger;
  private settings: StreamSettings;
  private screenIndex: number;

  private socket: net.Socket | null = null;
  private buffer: Buffer = Buffer.alloc(0);
  private running = false;
  private seq = 0;
  private width = 0;
  private height = 0;
  private monitors: ScreenDescriptor[] = [];
  private helperInfo: Record<string, unknown> = {};
  private lastMessageAt = 0;
  private pingTimer: NodeJS.Timeout | null = null;
  private stallTimer: NodeJS.Timeout | null = null;
  private secureDesktopReported = false;

  private startWaiter: {
    resolve: (info: SourceInfo) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  } | null = null;

  constructor(opts: DesktopSourceOptions) {
    this.opts = opts;
    this.logger = opts.logger;
    this.settings = { ...DESKTOP_DEFAULTS, ...(opts.settings || {}) };
    this.screenIndex = opts.screenIndex ?? 0;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get geometry(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  get screens(): ScreenDescriptor[] {
    return this.monitors;
  }

  get info(): Record<string, unknown> {
    return this.helperInfo;
  }

  // --- Lifecycle ---

  async start(): Promise<SourceInfo> {
    if (this.running) throw new Error('Desktop source already running');
    await this.openPipe();
    this.running = true;

    const ready = new Promise<SourceInfo>((resolve, reject) => {
      this.startWaiter = {
        resolve,
        reject,
        timer: setTimeout(
          () => this.rejectStart(new Error('The desktop helper did not start capture in time')),
          START_TIMEOUT_MS
        ),
      };
    });

    this.send(MSG.START, {
      screenIndex: this.screenIndex,
      fps: this.settings.fps,
      quality: this.settings.quality,
      maxWidth: this.settings.maxWidth,
      maxHeight: this.settings.maxHeight,
    });

    return ready;
  }

  async stop(): Promise<void> {
    this.running = false;
    this.clearTimers();
    if (this.socket) {
      try {
        this.send(MSG.STOP, null);
      } catch {
        /* the socket is going away anyway */
      }
      const socket = this.socket;
      this.socket = null;
      socket.removeAllListeners();
      socket.destroy();
    }
    this.rejectStart(new Error('Desktop capture stopped'));
    this.buffer = Buffer.alloc(0);
  }

  async applySettings(patch: Partial<StreamSettings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    if (!this.running) return;
    this.send(MSG.SETTINGS, {
      fps: this.settings.fps,
      quality: this.settings.quality,
      ...(patch.maxWidth !== undefined ? { maxWidth: this.settings.maxWidth } : {}),
      ...(patch.maxHeight !== undefined ? { maxHeight: this.settings.maxHeight } : {}),
    });
  }

  async requestKeyframe(): Promise<void> {
    if (!this.running) return;
    this.send(MSG.KEYFRAME, null);
  }

  async listScreens(): Promise<ScreenDescriptor[]> {
    if (!this.running) return this.monitors;
    this.send(MSG.SCREENS, null);
    return this.monitors;
  }

  async setScreen(index: number): Promise<SourceInfo> {
    this.screenIndex = index;
    const ready = new Promise<SourceInfo>((resolve, reject) => {
      this.rejectStart(new Error('Superseded by another screen change'));
      this.startWaiter = {
        resolve,
        reject,
        timer: setTimeout(
          () => this.rejectStart(new Error('The desktop helper did not switch monitor in time')),
          START_TIMEOUT_MS
        ),
      };
    });
    this.send(MSG.START, {
      screenIndex: index,
      fps: this.settings.fps,
      quality: this.settings.quality,
      maxWidth: this.settings.maxWidth,
      maxHeight: this.settings.maxHeight,
    });
    return ready;
  }

  // --- Input ---

  async dispatchInput(input: HilightInput): Promise<void> {
    if (!this.running) return;
    // Passed through as-is: coordinates are already fractions of the frame, and
    // only the helper knows which monitor those fractions belong to.
    this.send(MSG.INPUT, input as unknown as Record<string, unknown>);
  }

  async getClipboard(): Promise<void> {
    if (!this.running) return;
    this.send(MSG.CLIP_GET, null);
  }

  async setClipboard(text: string): Promise<void> {
    if (!this.running) return;
    this.send(MSG.CLIP_SET, { text });
  }

  // --- Pipe plumbing ---

  private openPipe(): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const socket = net.connect({ path: this.opts.pipePath });
      this.socket = socket;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(new Error('Timed out connecting to the desktop helper'));
      }, CONNECT_TIMEOUT_MS);

      socket.on('connect', () => {
        clearTimeout(timer);
        // HELLO carries the shared secret; the helper answers HELLO_OK or hangs
        // up. Nothing else is accepted before it.
        this.send(MSG.HELLO, { token: this.opts.token });
      });

      socket.on('data', (chunk) => {
        this.lastMessageAt = Date.now();
        this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
        if (this.buffer.length > MAX_MESSAGE_BYTES + HEADER_BYTES) {
          this.fail('The desktop helper sent an oversized message');
          return;
        }
        try {
          this.drain(() => {
            if (settled) return;
            settled = true;
            resolve();
          });
        } catch (err) {
          this.fail(err instanceof Error ? err.message : String(err));
        }
      });

      socket.on('error', (err) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error(`Desktop helper pipe error: ${err.message}`));
          return;
        }
        this.fail(err.message);
      });

      socket.on('close', () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error('The desktop helper closed the pipe during the handshake'));
          return;
        }
        if (this.running) this.fail('The desktop helper disconnected');
      });
    });
  }

  /** Parse every complete message currently buffered. */
  private drain(onHello: () => void): void {
    for (;;) {
      if (this.buffer.length < HEADER_BYTES) return;
      const length = this.buffer.readUInt32LE(0);
      if (length > MAX_MESSAGE_BYTES) throw new Error('Desktop helper message length out of range');
      if (this.buffer.length < HEADER_BYTES + length) return;

      const type = this.buffer.readUInt8(4);
      const payload = this.buffer.subarray(HEADER_BYTES, HEADER_BYTES + length);
      // subarray aliases the backing buffer, so copy anything kept past this
      // iteration — the next concat would otherwise rewrite it underneath us.
      this.handleMessage(type, payload, onHello);
      this.buffer = this.buffer.subarray(HEADER_BYTES + length);
    }
  }

  private handleMessage(type: number, payload: Buffer, onHello: () => void): void {
    switch (type) {
      case OUT.HELLO_OK: {
        const info = this.parseJson(payload);
        this.helperInfo = info;
        this.monitors = this.parseMonitors(info.monitors);
        this.logger.info(
          `[HiLight] Desktop helper v${info.version} ready ` +
            `(DPI ${info.dpiMode}, ${this.monitors.length} monitor(s), desktop '${info.desktop}')`
        );
        this.armWatchdogs();
        onHello();
        return;
      }

      case OUT.FRAME: {
        if (payload.length <= FRAME_PREFIX_BYTES) return;
        const keyframe = payload.readUInt8(0) === 1;
        this.width = payload.readUInt16LE(1);
        this.height = payload.readUInt16LE(3);
        const captureTs = payload.readUInt32LE(5);
        // Copy out of the shared receive buffer: the frame outlives this tick.
        const jpeg = Buffer.from(payload.subarray(FRAME_PREFIX_BYTES));
        this.seq = (this.seq + 1) >>> 0;
        this.secureDesktopReported = false;
        this.opts.onFrame(
          {
            type: keyframe ? FrameType.KEYFRAME : FrameType.FRAME,
            screenIndex: this.screenIndex,
            seq: this.seq,
            captureTs,
            width: this.width,
            height: this.height,
          },
          jpeg
        );
        return;
      }

      case OUT.EVENT:
        this.handleEvent(this.parseJson(payload));
        return;

      case OUT.PONG:
      default:
        return;
    }
  }

  private handleEvent(message: Record<string, unknown>): void {
    const event = String(message.event || '');
    const payload = (message.payload || {}) as Record<string, unknown>;

    switch (event) {
      case 'started': {
        this.width = Number(payload.width) || 0;
        this.height = Number(payload.height) || 0;
        this.screenIndex = Number(payload.screenIndex) || 0;
        this.resolveStart({
          width: this.width,
          height: this.height,
          screenIndex: this.screenIndex,
          title: String(payload.monitor || ''),
        });
        return;
      }

      case 'screens':
        this.monitors = this.parseMonitors(payload.screens);
        return;

      case 'clipboard':
        this.opts.onClipboard?.(String(payload.text ?? ''));
        return;

      case 'clipboard-set':
        return;

      case 'secure-desktop': {
        if (this.secureDesktopReported) return;
        this.secureDesktopReported = true;
        this.opts.onError(
          `Windows has switched to the secure desktop ('${payload.desktop}') — a UAC prompt or the ` +
            'lock screen. Nothing can be captured or clicked until it is dismissed at the machine.'
        );
        return;
      }

      case 'input-error':
      case 'error':
      default: {
        const text = String(payload.message || 'The desktop helper reported an error');
        this.logger.warn(`[HiLight] Helper ${event}: ${text}`);
        this.opts.onError(text);
        // A failure during start must not leave the caller waiting for a frame
        // that will never come.
        this.rejectStart(new Error(text));
      }
    }
  }

  // --- Framing ---

  private send(type: number, payload: Record<string, unknown> | null): void {
    const socket = this.socket;
    if (!socket || socket.destroyed) return;
    const body = payload === null ? Buffer.alloc(0) : Buffer.from(JSON.stringify(payload), 'utf8');
    const framed = Buffer.allocUnsafe(HEADER_BYTES + body.length);
    framed.writeUInt32LE(body.length, 0);
    framed.writeUInt8(type, 4);
    body.copy(framed, HEADER_BYTES);
    socket.write(framed);
  }

  private parseJson(payload: Buffer): Record<string, unknown> {
    if (payload.length === 0) return {};
    try {
      return JSON.parse(payload.toString('utf8')) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  private parseMonitors(raw: unknown): ScreenDescriptor[] {
    if (!Array.isArray(raw)) return this.monitors;
    return raw.map((entry, index) => {
      const m = (entry || {}) as Record<string, unknown>;
      return {
        index: Number(m.index ?? index),
        available: true,
        title: String(m.name ?? `Screen ${index + 1}`),
        width: Number(m.width) || 0,
        height: Number(m.height) || 0,
        primary: Boolean(m.primary),
      };
    });
  }

  // --- Health ---

  private armWatchdogs(): void {
    this.clearTimers();
    this.lastMessageAt = Date.now();

    this.pingTimer = setInterval(() => {
      if (!this.running) return;
      this.send(MSG.PING, null);
    }, PING_INTERVAL_MS);

    this.stallTimer = setInterval(() => {
      if (!this.running) return;
      if (Date.now() - this.lastMessageAt < STALL_TIMEOUT_MS) return;
      this.fail('The desktop helper stopped responding');
    }, STALL_TIMEOUT_MS / 2);
  }

  private clearTimers(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.stallTimer) {
      clearInterval(this.stallTimer);
      this.stallTimer = null;
    }
  }

  private fail(message: string): void {
    if (!this.running) return;
    this.running = false;
    this.clearTimers();
    this.rejectStart(new Error(message));
    this.opts.onError(message);
  }

  private resolveStart(info: SourceInfo): void {
    const waiter = this.startWaiter;
    if (!waiter) return;
    this.startWaiter = null;
    clearTimeout(waiter.timer);
    waiter.resolve(info);
  }

  private rejectStart(err: Error): void {
    const waiter = this.startWaiter;
    if (!waiter) return;
    this.startWaiter = null;
    clearTimeout(waiter.timer);
    waiter.reject(err);
  }
}
