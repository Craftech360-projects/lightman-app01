import type { Logger } from '../../lib/logger.js';
import { probeCdpPorts, DEFAULT_CDP_PORT } from '../../lib/cdp.js';
import { CdpSource } from './cdpSource.js';
import { DesktopSource } from './desktopSource.js';
import { FrameChannel } from './frameChannel.js';
import { HelperLauncher } from './helperLauncher.js';
import { FileTransfer } from './fileTransfer.js';
import {
  DEFAULT_STREAM_SETTINGS,
  type HilightInput,
  type StreamSettings,
} from '../../lib/hilightProtocol.js';
import type { CaptureSource, HilightMode, ScreenDescriptor, SourceInfo } from './types.js';

/**
 * HiLight orchestrator — owns at most one remote session at a time, mirroring
 * the server's guarantee. Follows the oscBridge lifecycle convention: a
 * `running` flag, idempotent start/stop, and no throwing out of the event path.
 *
 * Two capture modes sit behind one CaptureSource interface. `cdp` streams the
 * Chrome page and always works; `desktop` streams the real Windows screen and
 * needs the Session-1 helper. Falling back from desktop to cdp with a stated
 * reason beats showing a black canvas.
 */

export type { HilightMode } from './types.js';

export interface HilightStartArgs {
  sessionId: string;
  token: string;
  mode?: HilightMode;
  screenIndex?: number;
}

export interface HilightServiceOptions {
  serverUrl: string;
  logger: Logger;
  /** Device API key, used to authenticate file-transfer downloads. */
  apiKey?: string;
  /** Detected screen count, used to work out which CDP ports to probe. */
  getScreenCount: () => number;
  /** Told when a session starts/stops so the watchdog can raise its memory
   *  ceiling and updates can be deferred. */
  onSessionChange?: (active: boolean) => void;
  /** Broadcast to Chrome over the local event server, so a template can
   *  suppress its inactivity reset while an admin is driving. */
  broadcastLocal?: (event: Record<string, unknown>) => void;
}

export class HilightService {
  private opts: HilightServiceOptions;
  private logger: Logger;
  private helper: HelperLauncher;
  private files: FileTransfer;

  private running = false;
  private sessionId: string | null = null;
  private mode: HilightMode = 'cdp';
  private screenIndex = 0;
  private settings: StreamSettings = { ...DEFAULT_STREAM_SETTINGS };
  private paused = false;

  private channel: FrameChannel | null = null;
  private source: CaptureSource | null = null;

  constructor(opts: HilightServiceOptions) {
    this.opts = opts;
    this.logger = opts.logger;
    this.helper = new HelperLauncher(opts.logger);
    this.files = new FileTransfer(opts.logger, {
      serverUrl: opts.serverUrl,
      apiKey: opts.apiKey,
      // Reported in hilight:status, not used to pick the transfer directory —
      // that is the drive root. Who is actually signed in beats what auto-login
      // was configured with: DefaultUserName is written once by the setup
      // script and goes stale the moment someone logs in as anyone else.
      getInteractiveUser: () => this.helper.consoleUser() || this.helper.interactiveUser(),
    });
  }

  get isActive(): boolean {
    return this.running;
  }

  get currentSessionId(): string | null {
    return this.sessionId;
  }

  get helperLauncher(): HelperLauncher {
    return this.helper;
  }

  /**
   * Bring the Session-1 helper up at agent start.
   *
   * Deliberately fire-and-forget: a kiosk with no interactive session (a
   * power-only box, or one sitting at the lock screen) must still start
   * normally, with desktop mode simply reported unavailable.
   */
  async ensureHelper(force = false): Promise<Record<string, unknown>> {
    if (!this.helper.isWindows) return { supported: false, reason: 'windows-only' };
    try {
      const status = await this.helper.ensureRunning(force);
      return status as unknown as Record<string, unknown>;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`[HiLight] Helper start-up failed: ${message}`);
      return { supported: true, error: message };
    }
  }

  // --- Commands from the server ---

  async start(args: HilightStartArgs): Promise<Record<string, unknown>> {
    if (this.running) {
      // The server holds the only lock, so this means our previous session
      // never got torn down. Trust the server and take the new one.
      this.logger.warn('[HiLight] Start requested while a session was running — replacing it');
      await this.stop('replaced');
    }

    this.sessionId = args.sessionId;
    this.mode = args.mode || 'cdp';
    this.screenIndex = args.screenIndex ?? 0;
    this.settings = { ...DEFAULT_STREAM_SETTINGS };
    this.paused = false;
    this.running = true;
    this.opts.onSessionChange?.(true);
    this.opts.broadcastLocal?.({
      type: 'hilight:session-start',
      payload: { sessionId: args.sessionId, mode: this.mode },
    });

    try {
      const channel = new FrameChannel({
        serverUrl: this.opts.serverUrl,
        sessionId: args.sessionId,
        token: args.token,
        logger: this.logger,
        onMessage: (msg) => void this.handleServerMessage(msg),
        onClose: (code, reason) => {
          this.logger.warn(`[HiLight] Media channel closed: ${code} ${reason}`);
          void this.stop('channel-closed');
        },
      });
      this.channel = channel;
      await channel.connect();

      const info = await this.openSource(this.mode);

      channel.sendJson({
        type: 'hilight:ready',
        payload: this.readyPayload(info),
      });
      void this.reportScreens();

      return { started: true, mode: this.mode, screenIndex: this.screenIndex };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error('[HiLight] Failed to start session:', message);
      this.channel?.sendJson({
        type: 'hilight:error',
        payload: { code: 'START_FAILED', message, recoverable: false },
      });
      await this.stop('start-failed');
      throw err instanceof Error ? err : new Error(message);
    }
  }

  async stop(reason = 'stopped'): Promise<Record<string, unknown>> {
    if (!this.running && !this.channel && !this.source) {
      return { stopped: false };
    }

    const sessionId = this.sessionId;
    this.running = false;
    this.sessionId = null;
    this.paused = false;

    this.files.abortAll();

    const source = this.source;
    this.source = null;
    if (source) {
      await source.stop().catch(() => undefined);
    }

    const channel = this.channel;
    this.channel = null;
    channel?.close(1000, reason.slice(0, 100));

    this.opts.onSessionChange?.(false);
    this.opts.broadcastLocal?.({
      type: 'hilight:session-end',
      payload: { sessionId, reason },
    });

    this.logger.info(`[HiLight] Session ${sessionId?.slice(0, 8) ?? '?'} stopped (${reason})`);
    return { stopped: true, reason };
  }

  /** The admin's socket dropped; stop encoding but keep the session alive
   *  through the server's grace window. */
  async pause(): Promise<Record<string, unknown>> {
    if (!this.running || this.paused) return { paused: this.paused };
    this.paused = true;
    const source = this.source;
    this.source = null;
    await source?.stop().catch(() => undefined);
    this.logger.info('[HiLight] Paused — admin disconnected');
    return { paused: true };
  }

  /** The admin's socket came back inside the grace window. */
  async resume(): Promise<Record<string, unknown>> {
    if (!this.running) return { resumed: false, reason: 'no-session' };
    if (!this.paused && this.source) return { resumed: false, reason: 'not-paused' };

    try {
      const info = await this.openSource(this.mode);
      this.channel?.sendJson({ type: 'hilight:ready', payload: this.readyPayload(info) });
      this.logger.info('[HiLight] Resumed — admin reconnected');
      return { resumed: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error('[HiLight] Resume failed:', message);
      this.channel?.sendJson({
        type: 'hilight:error',
        payload: { code: 'RESUME_FAILED', message, recoverable: false },
      });
      await this.stop('resume-failed');
      return { resumed: false, error: message };
    }
  }

  /** What HiLight can actually do here, right now. */
  async status(): Promise<Record<string, unknown>> {
    const ports = this.candidatePorts();
    const probes = await probeCdpPorts(ports);
    const helper = await this.helper.status();
    return {
      active: this.running,
      sessionId: this.sessionId,
      mode: this.mode,
      screenIndex: this.screenIndex,
      paused: this.paused,
      settings: this.settings,
      cdp: probes,
      cdpAvailable: probes.some((p) => p.ok),
      desktopAvailable: helper.pipeReady,
      helper,
      channel: this.channel?.stats ?? null,
      transfers: this.files.status(),
    };
  }

  async screens(): Promise<Record<string, unknown>> {
    return { screens: await this.listScreens() };
  }

  /** Emergency stop from the kiosk side, for when the server's lock and this
   *  device's reality have diverged. */
  async abort(): Promise<Record<string, unknown>> {
    await this.stop('aborted');
    return { aborted: true };
  }

  // --- Server messages over the media channel ---

  private async handleServerMessage(msg: {
    type: string;
    payload?: Record<string, unknown>;
  }): Promise<void> {
    if (!this.running) return;

    try {
      switch (msg.type) {
        case 'hilight:input':
          await this.source?.dispatchInput(msg.payload as unknown as HilightInput);
          break;

        case 'hilight:throttle':
        case 'hilight:set-quality': {
          const patch: Partial<StreamSettings> = {};
          const p = msg.payload || {};
          if (typeof p.fps === 'number') patch.fps = p.fps;
          if (typeof p.quality === 'number') patch.quality = p.quality;
          if (typeof p.maxWidth === 'number') patch.maxWidth = p.maxWidth;
          this.settings = { ...this.settings, ...patch };
          await this.source?.applySettings(patch);
          break;
        }

        case 'hilight:request-keyframe':
          await this.source?.requestKeyframe();
          break;

        case 'hilight:set-screen': {
          const index = (msg.payload?.screenIndex as number) ?? 0;
          if (index === this.screenIndex) break;
          await this.switchScreen(index);
          break;
        }

        case 'hilight:set-mode': {
          const mode = msg.payload?.mode as HilightMode;
          if (mode !== 'cdp' && mode !== 'desktop') break;
          if (mode === this.mode) break;
          await this.switchMode(mode);
          break;
        }

        case 'hilight:clipboard-pull':
          await this.pullClipboard();
          break;

        case 'hilight:clipboard-push':
          await this.pushClipboard(String(msg.payload?.text ?? ''));
          break;

        case 'hilight:file-list':
          this.channel?.sendJson({
            type: 'hilight:files',
            payload: await this.files.list(),
          });
          break;

        case 'hilight:file-fetch':
          await this.sendFile(String(msg.payload?.path ?? ''));
          break;

        case 'hilight:file-push': {
          // Only the pointer travels on the relay; the bytes come over HTTP so
          // a 100 MB push can't stall the frame path behind it.
          const p = msg.payload || {};
          await this.throttleForTransfer(async () => {
            const written = await this.files.fetchFromServer({
              url: this.transferUrl(p),
              name: String(p.name ?? ''),
              size: typeof p.size === 'number' ? p.size : undefined,
              sha256: typeof p.sha256 === 'string' ? p.sha256 : undefined,
            });
            this.channel?.sendJson({ type: 'hilight:file-received', payload: written });
            this.channel?.sendJson({ type: 'hilight:files', payload: await this.files.list() });
          });
          break;
        }

        case 'hilight:file-delete':
          this.channel?.sendJson({
            type: 'hilight:files',
            payload: await this.files.remove(String(msg.payload?.path ?? '')),
          });
          break;

        case 'hilight:end':
          await this.stop('ended-by-admin');
          break;

        default:
          break;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.debug(`[HiLight] Failed to handle ${msg.type}: ${message}`);
      this.channel?.sendJson({
        type: 'hilight:error',
        payload: { code: 'COMMAND_FAILED', message, recoverable: true },
      });
    }
  }

  // --- Mode and screen switching ---

  private async switchMode(mode: HilightMode): Promise<void> {
    const previous = this.mode;
    this.logger.info(`[HiLight] Switching capture mode ${previous} -> ${mode}`);

    const old = this.source;
    this.source = null;
    await old?.stop().catch(() => undefined);

    try {
      const info = await this.openSource(mode);
      this.channel?.sendJson({ type: 'hilight:mode-changed', payload: { mode: this.mode } });
      this.channel?.sendJson({ type: 'hilight:ready', payload: this.readyPayload(info) });
      void this.reportScreens();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`[HiLight] Mode switch to ${mode} failed: ${message}`);
      // Never leave the admin with no picture: go back to what was working.
      const info = await this.openSource(previous);
      this.channel?.sendJson({
        type: 'hilight:error',
        payload: { code: 'MODE_SWITCH_FAILED', message, recoverable: true },
      });
      this.channel?.sendJson({ type: 'hilight:mode-changed', payload: { mode: this.mode } });
      this.channel?.sendJson({ type: 'hilight:ready', payload: this.readyPayload(info) });
    }
  }

  private async switchScreen(index: number): Promise<void> {
    const source = this.source;
    this.screenIndex = index;

    // The desktop helper can re-aim at another monitor over the open pipe;
    // CDP needs a different Chrome instance, so it restarts.
    if (source?.setScreen) {
      const info = await source.setScreen(index);
      this.channel?.sendJson({ type: 'hilight:screen-changed', payload: { screenIndex: index } });
      this.channel?.sendJson({ type: 'hilight:ready', payload: this.readyPayload(info) });
      return;
    }

    this.source = null;
    await source?.stop().catch(() => undefined);
    const info = await this.openSource(this.mode);
    this.channel?.sendJson({ type: 'hilight:screen-changed', payload: { screenIndex: index } });
    this.channel?.sendJson({ type: 'hilight:ready', payload: this.readyPayload(info) });
  }

  // --- Clipboard ---

  private async pullClipboard(): Promise<void> {
    const source = this.source;
    if (!source?.getClipboard) {
      this.channel?.sendJson({
        type: 'hilight:error',
        payload: {
          code: 'CLIPBOARD_UNAVAILABLE',
          message: 'The Windows clipboard is only reachable in desktop mode',
          recoverable: true,
        },
      });
      return;
    }
    await source.getClipboard();
  }

  private async pushClipboard(text: string): Promise<void> {
    const source = this.source;
    if (!source?.setClipboard) {
      this.channel?.sendJson({
        type: 'hilight:error',
        payload: {
          code: 'CLIPBOARD_UNAVAILABLE',
          message: 'The Windows clipboard is only reachable in desktop mode',
          recoverable: true,
        },
      });
      return;
    }
    await source.setClipboard(text);
  }

  // --- File transfer ---

  private async sendFile(path: string): Promise<void> {
    const channel = this.channel;
    if (!channel) return;
    await this.throttleForTransfer(() =>
      this.files.stream(path, {
        onMeta: (meta) => channel.sendJson({ type: 'hilight:file-begin', payload: meta }),
        onChunk: (header, chunk) => channel.sendFrame(header, chunk),
        onDone: (summary) => channel.sendJson({ type: 'hilight:file-end', payload: summary }),
      })
    );
  }

  /**
   * Drop to 5 fps for the duration of a transfer.
   *
   * File chunks are exempt from the relay's drop-don't-queue rule, so a
   * transfer competing with a full-rate stream would push the admin's socket
   * buffer up until the session was killed for being slow. Yielding frame rate
   * to the transfer is the correct priority: the picture recovers, the file
   * would not.
   */
  private async throttleForTransfer<T>(work: () => Promise<T>): Promise<T> {
    const before = { ...this.settings };
    try {
      await this.source?.applySettings({ fps: 5 });
      return await work();
    } finally {
      this.settings = before;
      await this.source?.applySettings({ fps: before.fps }).catch(() => undefined);
    }
  }

  /** Accept an upload that arrived over HTTP and land it in the sandbox. */
  async receiveFile(name: string, data: Buffer): Promise<Record<string, unknown>> {
    const result = await this.files.write(name, data);
    this.channel?.sendJson({ type: 'hilight:files', payload: await this.files.list() });
    return result;
  }

  get fileTransfer(): FileTransfer {
    return this.files;
  }

  // --- Internal ---

  private readyPayload(info: SourceInfo): Record<string, unknown> {
    return {
      sessionId: this.sessionId,
      mode: this.mode,
      screenIndex: info.screenIndex ?? this.screenIndex,
      width: info.width,
      height: info.height,
      url: info.url,
      title: info.title,
      settings: this.settings,
      clipboard: Boolean(this.source?.setClipboard),
      fileTransfer: this.files.isSupported,
    };
  }

  /**
   * Open the requested mode, falling back to CDP with an explicit reason when
   * the helper isn't there. A stated fallback is honest; a black canvas is not.
   */
  private async openSource(mode: HilightMode): Promise<SourceInfo> {
    if (mode === 'desktop') {
      const probe = await this.helper.probe();
      if (!probe.available) {
        // One attempt to bring it up — a kiosk that has never had a session
        // may simply not have started the helper yet.
        const status = await this.helper.ensureRunning().catch(() => null);
        if (!status?.pipeReady) {
          this.mode = 'cdp';
          this.channel?.sendJson({
            type: 'hilight:error',
            payload: {
              code: 'DESKTOP_UNAVAILABLE',
              message: describeHelperReason(status?.reason || probe.reason),
              recoverable: true,
            },
          });
          this.channel?.sendJson({ type: 'hilight:mode-changed', payload: { mode: 'cdp' } });
          return this.startCdpSource();
        }
      }
      this.mode = 'desktop';
      return this.startDesktopSource();
    }

    this.mode = 'cdp';
    return this.startCdpSource();
  }

  private async startCdpSource(): Promise<SourceInfo> {
    const port = DEFAULT_CDP_PORT + this.screenIndex;
    const source = new CdpSource({
      port,
      screenIndex: this.screenIndex,
      logger: this.logger,
      settings: this.settings,
      onFrame: (header, jpeg) => {
        this.channel?.sendFrame(header, jpeg);
      },
      onError: (message) => {
        this.channel?.sendJson({
          type: 'hilight:error',
          payload: { code: 'SOURCE_ERROR', message, recoverable: true },
        });
      },
    });
    this.source = source;
    this.paused = false;
    return source.start();
  }

  private async startDesktopSource(): Promise<SourceInfo> {
    // A fresh secret per source start; the helper re-reads the file on every
    // connection, so rotation costs nothing and limits a leaked token's life.
    const token = this.helper.rotateToken();
    const source = new DesktopSource({
      pipePath: this.helper.pipePath,
      token,
      screenIndex: this.screenIndex,
      logger: this.logger,
      settings: this.settings,
      onFrame: (header, jpeg) => {
        this.channel?.sendFrame(header, jpeg);
      },
      onError: (message) => {
        this.channel?.sendJson({
          type: 'hilight:error',
          payload: { code: 'SOURCE_ERROR', message, recoverable: true },
        });
      },
      onClipboard: (text) => {
        this.channel?.sendJson({ type: 'hilight:clipboard', payload: { text } });
      },
    });
    this.source = source;
    this.paused = false;
    return source.start();
  }

  private async listScreens(): Promise<ScreenDescriptor[]> {
    if (this.mode === 'desktop' && this.source instanceof DesktopSource) {
      const screens = this.source.screens;
      if (screens.length > 0) return screens;
    }
    const probes = await probeCdpPorts(this.candidatePorts());
    return probes.map((p, index) => ({
      index,
      port: p.port,
      available: p.ok,
      title: p.title,
      url: p.url,
      error: p.error,
    }));
  }

  private async reportScreens(): Promise<void> {
    try {
      this.channel?.sendJson({
        type: 'hilight:screens',
        payload: { screens: await this.listScreens() },
      });
    } catch {
      /* advisory only */
    }
  }

  /**
   * Where to collect a pushed file from.
   *
   * The server sends a path, because the only absolute URL it can build is the
   * one the admin's browser happened to use — "localhost:3401" on a dev
   * machine, which sends the kiosk to fetch from itself. This agent's own
   * serverUrl is by definition an address this machine can reach: it is
   * already connected to it.
   */
  private transferUrl(p: Record<string, unknown>): string {
    const relative = typeof p.path === 'string' ? p.path : '';
    if (relative) {
      try {
        return new URL(relative, this.opts.serverUrl).toString();
      } catch {
        /* fall through to whatever absolute URL the server sent */
      }
    }
    return String(p.url ?? '');
  }

  /** One Chrome per screen on 9222+i (launch-multi-kiosk.ps1 does this). */
  private candidatePorts(): number[] {
    const count = Math.max(1, Math.min(this.opts.getScreenCount() || 1, 8));
    return Array.from({ length: count }, (_, i) => DEFAULT_CDP_PORT + i);
  }
}

/** Turn a launcher reason code into something an admin can act on. */
function describeHelperReason(reason?: string): string {
  switch (reason) {
    case 'windows-only':
      return 'Desktop capture is a Windows feature — showing the Chrome view instead';
    case 'helper-script-missing':
      return 'The desktop helper is missing from this agent build — it arrives on the next update';
    case 'no-interactive-session':
      return 'Nobody is logged in at the machine, so there is no desktop to capture — showing the Chrome view instead';
    case 'task-registration-failed':
      return 'The desktop helper task could not be registered on this device — showing the Chrome view instead';
    case 'helper-did-not-start':
    case 'helper-not-running':
      return 'The desktop helper did not start — showing the Chrome view instead';
    default:
      return 'Desktop capture is not available on this device — showing the Chrome view instead';
  }
}
