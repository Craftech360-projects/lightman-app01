import type { HilightInput, StreamSettings } from '../../lib/hilightProtocol.js';

/**
 * The contract both capture modes satisfy, so `hilightService` can swap between
 * them mid-session without knowing which one it holds.
 *
 * CDP sees the page and always works; the desktop helper sees the machine and
 * needs a Session-1 process. Everything below is what they genuinely have in
 * common — the optional members are the honest part of the interface, because
 * CDP cannot reach the Windows clipboard and has no monitor list of its own.
 */

export type HilightMode = 'cdp' | 'desktop';

export interface SourceInfo {
  width: number;
  height: number;
  screenIndex?: number;
  url?: string;
  title?: string;
}

export interface ScreenDescriptor {
  index: number;
  available: boolean;
  title?: string;
  url?: string;
  width?: number;
  height?: number;
  primary?: boolean;
  port?: number;
  error?: string;
}

export interface CaptureSource {
  readonly mode: HilightMode;
  readonly isRunning: boolean;
  readonly geometry: { width: number; height: number };

  start(): Promise<SourceInfo>;
  stop(): Promise<void>;
  applySettings(patch: Partial<StreamSettings>): Promise<void>;
  requestKeyframe(): Promise<void>;
  dispatchInput(input: HilightInput): Promise<void>;

  /** Desktop mode only: the real Windows clipboard. */
  getClipboard?(): Promise<void>;
  setClipboard?(text: string): Promise<void>;
  /** Desktop mode only: switching monitor without tearing the pipe down. */
  setScreen?(index: number): Promise<SourceInfo>;
  listScreens?(): Promise<ScreenDescriptor[]>;
}
