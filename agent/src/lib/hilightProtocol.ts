/**
 * HiLight wire format — the agent's half of server/src/lib/hilightProtocol.ts.
 *
 * Duplicated rather than shared because agent/ and server/ are separate
 * packages with separate builds and separate tarballs. Keep the two in step:
 * the header layout is asserted by tests on both sides.
 */

export const FRAME_MAGIC = 0x4c; // 'L'
export const FRAME_VERSION = 1;
export const FRAME_HEADER_BYTES = 16;

export const FrameType = {
  FRAME: 0x01,
  KEYFRAME: 0x02,
  FILE_CHUNK: 0x03,
} as const;

export type FrameTypeValue = (typeof FrameType)[keyof typeof FrameType];

export interface FrameHeader {
  type: FrameTypeValue;
  screenIndex: number;
  seq: number;
  captureTs: number;
  width: number;
  height: number;
}

/** Header + payload in one Buffer, so the socket write is a single syscall. */
export function packFrame(header: FrameHeader, payload: Buffer): Buffer {
  const out = Buffer.allocUnsafe(FRAME_HEADER_BYTES + payload.length);
  out.writeUInt8(FRAME_MAGIC, 0);
  out.writeUInt8(FRAME_VERSION, 1);
  out.writeUInt8(header.type, 2);
  out.writeUInt8(header.screenIndex & 0xff, 3);
  out.writeUInt32LE(header.seq >>> 0, 4);
  out.writeUInt32LE(header.captureTs >>> 0, 8);
  out.writeUInt16LE(header.width & 0xffff, 12);
  out.writeUInt16LE(header.height & 0xffff, 14);
  payload.copy(out, FRAME_HEADER_BYTES);
  return out;
}

// --- Input shapes, already validated server-side before they reach us ---

export interface MouseInput {
  kind: 'mouse';
  action: 'move' | 'down' | 'up';
  x: number;
  y: number;
  button?: 'none' | 'left' | 'middle' | 'right' | 'back' | 'forward';
  buttons?: number;
  clickCount?: number;
  modifiers?: number;
}

export interface WheelInput {
  kind: 'wheel';
  x: number;
  y: number;
  deltaX: number;
  deltaY: number;
  modifiers?: number;
}

export interface KeyInput {
  kind: 'key';
  action: 'down' | 'up';
  key: string;
  code?: string;
  windowsVirtualKeyCode?: number;
  location?: number;
  autoRepeat?: boolean;
  modifiers?: number;
}

export interface TextInput {
  kind: 'text';
  text: string;
}

export interface TouchInput {
  kind: 'touch';
  action: 'start' | 'move' | 'end' | 'cancel';
  points: Array<{ id: number; x: number; y: number }>;
  modifiers?: number;
}

export interface ComboInput {
  kind: 'combo';
  combo:
    | 'ctrl-alt-del'
    | 'alt-tab'
    | 'win'
    | 'win-d'
    | 'win-r'
    | 'ctrl-shift-esc'
    | 'alt-f4'
    | 'esc';
}

export type HilightInput =
  | MouseInput
  | WheelInput
  | KeyInput
  | TextInput
  | TouchInput
  | ComboInput;

export interface StreamSettings {
  fps: number;
  quality: number;
  maxWidth: number;
  maxHeight: number;
}

/** Conservative defaults; the relay walks these down under backpressure. */
export const DEFAULT_STREAM_SETTINGS: StreamSettings = {
  fps: 12,
  quality: 60,
  maxWidth: 1600,
  maxHeight: 900,
};
