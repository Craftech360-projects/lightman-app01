import type { Logger } from '../../lib/logger.js';
import { CdpSession, fetchCdpTargets, pickPageTarget, DEFAULT_CDP_PORT } from '../../lib/cdp.js';
import {
  FrameType,
  DEFAULT_STREAM_SETTINGS,
  type FrameHeader,
  type HilightInput,
  type StreamSettings,
} from '../../lib/hilightProtocol.js';
import type { CaptureSource, SourceInfo } from './types.js';

/**
 * Screen source backed by Chrome DevTools Protocol.
 *
 * This is the fallback that always works: it needs no helper process, no
 * scheduled task and no installer change, because Chrome is already running
 * with --remote-debugging-port on every kiosk. It sees the page, not the
 * desktop — which is usually exactly what you want when diagnosing an exhibit.
 */

/** If Chrome stops producing screencast frames, fall back to one-shot captures. */
const STALL_TIMEOUT_MS = 2_000;
/** A full refresh at least this often, so a dropped frame can't leave the
 *  canvas permanently stale. */
const KEYFRAME_INTERVAL_MS = 5_000;

interface ScreencastMetadata {
  offsetTop?: number;
  pageScaleFactor?: number;
  deviceWidth?: number;
  deviceHeight?: number;
  scrollOffsetX?: number;
  scrollOffsetY?: number;
  timestamp?: number;
}

export interface CdpSourceOptions {
  port?: number;
  screenIndex?: number;
  logger: Logger;
  settings?: Partial<StreamSettings>;
  onFrame: (header: FrameHeader, jpeg: Buffer) => void;
  onError: (message: string) => void;
}

export class CdpSource implements CaptureSource {
  readonly mode = 'cdp' as const;

  private session: CdpSession | null = null;
  private logger: Logger;
  private port: number;
  private screenIndex: number;
  private settings: StreamSettings;
  private onFrame: CdpSourceOptions['onFrame'];
  private onError: CdpSourceOptions['onError'];

  private running = false;
  private seq = 0;
  /** Screencast frames are delivered one at a time; Chrome waits for an ack
   *  before sending the next. Delaying the ack IS the frame-rate control —
   *  `everyNthFrame` only counts compositor frames, which idles at 0 on a
   *  static exhibit and then bursts. */
  private lastAckAt = 0;
  private ackTimer: NodeJS.Timeout | null = null;
  private stallTimer: NodeJS.Timeout | null = null;
  private lastFrameAt = 0;
  private lastKeyframeAt = 0;
  private touchEmulationOn = false;
  /** Last frame geometry in CSS pixels — what input coordinates map onto. */
  private deviceWidth = 0;
  private deviceHeight = 0;

  constructor(opts: CdpSourceOptions) {
    this.logger = opts.logger;
    this.port = opts.port ?? DEFAULT_CDP_PORT;
    this.screenIndex = opts.screenIndex ?? 0;
    this.settings = { ...DEFAULT_STREAM_SETTINGS, ...(opts.settings || {}) };
    this.onFrame = opts.onFrame;
    this.onError = opts.onError;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get geometry(): { width: number; height: number } {
    return { width: this.deviceWidth, height: this.deviceHeight };
  }

  async start(): Promise<SourceInfo> {
    if (this.running) throw new Error('CDP source already running');

    const targets = await fetchCdpTargets(this.port);
    const page = pickPageTarget(targets);
    if (!page) {
      throw new Error(
        'No Chrome page found via CDP. Is Chrome running with --remote-debugging-port?'
      );
    }

    const session = await CdpSession.connect(page.webSocketDebuggerUrl, this.port);
    this.session = session;
    this.running = true;

    session.onClose(() => {
      if (!this.running) return;
      this.running = false;
      this.onError('Chrome closed the debugging connection');
    });

    await session.send('Page.enable');
    // Best-effort: some Chrome builds reject this on a non-emulated target.
    await session.send('Runtime.enable').catch(() => undefined);

    session.on('Page.screencastFrame', (params) => this.handleScreencastFrame(params));

    await session.send('Page.startScreencast', {
      format: 'jpeg',
      quality: this.settings.quality,
      maxWidth: this.settings.maxWidth,
      maxHeight: this.settings.maxHeight,
      everyNthFrame: 1,
    });

    // Prime the geometry so input works before the first screencast frame.
    const metrics = await session
      .send('Page.getLayoutMetrics')
      .catch(() => ({} as Record<string, unknown>));
    const viewport = (metrics.cssLayoutViewport || metrics.layoutViewport) as
      | { clientWidth?: number; clientHeight?: number }
      | undefined;
    this.deviceWidth = viewport?.clientWidth || 0;
    this.deviceHeight = viewport?.clientHeight || 0;

    this.armStallWatchdog();
    this.logger.info(
      `[HiLight] CDP source started on port ${this.port} ` +
        `(${this.settings.fps}fps q${this.settings.quality} ${this.settings.maxWidth}px)`
    );

    return {
      width: this.deviceWidth,
      height: this.deviceHeight,
      url: page.url,
      title: page.title,
    };
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.ackTimer) {
      clearTimeout(this.ackTimer);
      this.ackTimer = null;
    }
    if (this.stallTimer) {
      clearTimeout(this.stallTimer);
      this.stallTimer = null;
    }
    const session = this.session;
    this.session = null;
    if (!session) return;
    await session.send('Page.stopScreencast').catch(() => undefined);
    session.close();
  }

  /** Apply a throttle instruction from the relay without restarting capture. */
  async applySettings(patch: Partial<StreamSettings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    if (!this.session || !this.running) return;

    // Chrome only reads quality/size at startScreencast time, so a quality
    // change means a restart of the cast — cheap, and it doubles as a keyframe.
    if (patch.quality !== undefined || patch.maxWidth !== undefined || patch.maxHeight !== undefined) {
      await this.session.send('Page.stopScreencast').catch(() => undefined);
      await this.session
        .send('Page.startScreencast', {
          format: 'jpeg',
          quality: this.settings.quality,
          maxWidth: this.settings.maxWidth,
          maxHeight: this.settings.maxHeight,
          everyNthFrame: 1,
        })
        .catch((err) => this.logger.warn('[HiLight] Failed to restart screencast:', err));
    }
  }

  /** Force a fresh full frame — used when the admin reattaches. */
  async requestKeyframe(): Promise<void> {
    if (!this.session || !this.running) return;
    try {
      const result = await this.session.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: this.settings.quality,
      });
      const data = result.data as string | undefined;
      if (!data) return;
      const jpeg = Buffer.from(data, 'base64');
      this.lastKeyframeAt = Date.now();
      this.emit(jpeg, FrameType.KEYFRAME);
    } catch (err) {
      this.logger.debug('[HiLight] Keyframe capture failed:', err);
    }
  }

  // --- Input ---

  async dispatchInput(input: HilightInput): Promise<void> {
    const session = this.session;
    if (!session || !this.running) return;

    switch (input.kind) {
      case 'mouse':
        await session.send('Input.dispatchMouseEvent', {
          type:
            input.action === 'move'
              ? 'mouseMoved'
              : input.action === 'down'
                ? 'mousePressed'
                : 'mouseReleased',
          x: this.toDeviceX(input.x),
          y: this.toDeviceY(input.y),
          button: input.button ?? (input.action === 'move' ? 'none' : 'left'),
          buttons: input.buttons ?? 0,
          clickCount: input.clickCount ?? (input.action === 'move' ? 0 : 1),
          modifiers: input.modifiers ?? 0,
        });
        return;

      case 'wheel':
        await session.send('Input.dispatchMouseEvent', {
          type: 'mouseWheel',
          x: this.toDeviceX(input.x),
          y: this.toDeviceY(input.y),
          deltaX: input.deltaX,
          deltaY: input.deltaY,
          modifiers: input.modifiers ?? 0,
        });
        return;

      case 'key':
        await session.send('Input.dispatchKeyEvent', {
          type: input.action === 'down' ? 'keyDown' : 'keyUp',
          key: input.key,
          code: input.code,
          windowsVirtualKeyCode: input.windowsVirtualKeyCode,
          nativeVirtualKeyCode: input.windowsVirtualKeyCode,
          location: input.location ?? 0,
          autoRepeat: input.autoRepeat ?? false,
          modifiers: input.modifiers ?? 0,
          // A printable keyDown needs `text`, or the page sees the key but no
          // character is inserted.
          ...(input.action === 'down' && input.key.length === 1 ? { text: input.key } : {}),
        });
        return;

      case 'text':
        await session.send('Input.insertText', { text: input.text });
        return;

      case 'touch': {
        // These are touch panels, and app03/05/06 plus touch-scroll are
        // gesture-driven — a synthetic mouse event does not reproduce what a
        // visitor's finger does.
        await this.ensureTouchEmulation();
        await session.send('Input.dispatchTouchEvent', {
          type:
            input.action === 'start'
              ? 'touchStart'
              : input.action === 'move'
                ? 'touchMove'
                : input.action === 'end'
                  ? 'touchEnd'
                  : 'touchCancel',
          touchPoints:
            input.action === 'end' || input.action === 'cancel'
              ? []
              : input.points.map((p) => ({
                  id: p.id,
                  x: this.toDeviceX(p.x),
                  y: this.toDeviceY(p.y),
                  radiusX: 6,
                  radiusY: 6,
                  force: 1,
                })),
          modifiers: input.modifiers ?? 0,
        });
        return;
      }

      case 'combo':
        // Windows shell combos have no meaning inside a page. Escape is the
        // one that does; the rest need desktop mode.
        if (input.combo === 'esc') {
          await this.dispatchInput({
            kind: 'key',
            action: 'down',
            key: 'Escape',
            code: 'Escape',
            windowsVirtualKeyCode: 27,
          });
          await this.dispatchInput({
            kind: 'key',
            action: 'up',
            key: 'Escape',
            code: 'Escape',
            windowsVirtualKeyCode: 27,
          });
          return;
        }
        this.onError(`"${input.combo}" needs desktop mode — it is a Windows shell shortcut`);
        return;
    }
  }

  // --- Internal ---

  private handleScreencastFrame(params: Record<string, unknown>): void {
    if (!this.running) return;

    const data = params.data as string | undefined;
    const metadata = (params.metadata || {}) as ScreencastMetadata;
    const ackSessionId = params.sessionId as number | undefined;

    this.lastFrameAt = Date.now();
    this.armStallWatchdog();

    // Chrome reports geometry in CSS pixels; the JPEG may be scaled down by
    // maxWidth. Input must map through the CSS geometry, not the image size,
    // or every click lands short on a high-DPI panel.
    if (metadata.deviceWidth) this.deviceWidth = metadata.deviceWidth;
    if (metadata.deviceHeight) this.deviceHeight = metadata.deviceHeight;

    if (data) {
      const jpeg = Buffer.from(data, 'base64');
      const now = Date.now();
      const isKeyframe = now - this.lastKeyframeAt >= KEYFRAME_INTERVAL_MS;
      if (isKeyframe) this.lastKeyframeAt = now;
      this.emit(jpeg, isKeyframe ? FrameType.KEYFRAME : FrameType.FRAME);
    }

    if (ackSessionId === undefined) return;
    this.scheduleAck(ackSessionId);
  }

  /**
   * Ack the frame no sooner than the frame interval, which is what actually
   * caps the rate: Chrome will not send another frame until we ack this one.
   */
  private scheduleAck(sessionId: number): void {
    const interval = Math.max(1, Math.round(1000 / Math.max(1, this.settings.fps)));
    const elapsed = Date.now() - this.lastAckAt;
    const wait = Math.max(0, interval - elapsed);

    const ack = () => {
      this.ackTimer = null;
      this.lastAckAt = Date.now();
      this.session?.notify('Page.screencastFrameAck', { sessionId });
    };

    if (this.ackTimer) clearTimeout(this.ackTimer);
    if (wait === 0) {
      ack();
    } else {
      this.ackTimer = setTimeout(ack, wait);
    }
  }

  /**
   * Chrome stops emitting screencast frames when nothing on the page changes.
   * On a static exhibit that is correct and desirable — but it also means a
   * newly attached admin would stare at nothing, so fall back to a one-shot
   * capture and keep the picture alive.
   */
  private armStallWatchdog(): void {
    if (this.stallTimer) clearTimeout(this.stallTimer);
    this.stallTimer = setTimeout(() => {
      if (!this.running) return;
      void this.requestKeyframe().finally(() => this.armStallWatchdog());
    }, STALL_TIMEOUT_MS);
  }

  private emit(jpeg: Buffer, type: FrameHeader['type']): void {
    this.seq = (this.seq + 1) >>> 0;
    this.onFrame(
      {
        type,
        screenIndex: this.screenIndex,
        seq: this.seq,
        captureTs: Date.now() >>> 0,
        width: this.deviceWidth,
        height: this.deviceHeight,
      },
      jpeg
    );
  }

  private async ensureTouchEmulation(): Promise<void> {
    if (this.touchEmulationOn || !this.session) return;
    this.touchEmulationOn = true;
    await this.session
      .send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 10 })
      .catch(() => {
        // Non-fatal: dispatchTouchEvent still reaches pages that listen for
        // touch directly; only the synthesized click compatibility is lost.
        this.logger.debug('[HiLight] Touch emulation unavailable on this target');
      });
  }

  private toDeviceX(fraction: number): number {
    return Math.round(fraction * (this.deviceWidth || 1));
  }

  private toDeviceY(fraction: number): number {
    return Math.round(fraction * (this.deviceHeight || 1));
  }
}
