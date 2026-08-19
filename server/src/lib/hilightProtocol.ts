import { z } from 'zod';

/**
 * Wire format shared by the admin browser, this server, and the kiosk agent.
 *
 * Frames travel as binary WebSocket messages: a fixed 16-byte little-endian
 * header followed by the raw JPEG. The server reads only the header and
 * forwards the same Buffer untouched — it never decodes an image, so relaying
 * is O(1) per frame regardless of resolution.
 *
 * Everything else (input, control, clipboard, status) travels as JSON text on
 * the same sockets. Binary vs text is the discriminator; there is no envelope.
 */

export const FRAME_MAGIC = 0x4c; // 'L'
export const FRAME_VERSION = 1;
export const FRAME_HEADER_BYTES = 16;

export const FrameType = {
  /** Ordinary delta-ish frame — safe to drop under backpressure. */
  FRAME: 0x01,
  /** Full refresh. Dropping one leaves the canvas stale, so these get priority. */
  KEYFRAME: 0x02,
  /** A slice of a file transfer, not an image. */
  FILE_CHUNK: 0x03,
} as const;

export type FrameTypeValue = (typeof FrameType)[keyof typeof FrameType];

export interface FrameHeader {
  type: FrameTypeValue;
  screenIndex: number;
  seq: number;
  /** Agent-side capture time, ms since its epoch, truncated to u32 (wraps ~49 days). */
  captureTs: number;
  width: number;
  height: number;
}

export function encodeFrameHeader(header: FrameHeader): Buffer {
  const buf = Buffer.allocUnsafe(FRAME_HEADER_BYTES);
  buf.writeUInt8(FRAME_MAGIC, 0);
  buf.writeUInt8(FRAME_VERSION, 1);
  buf.writeUInt8(header.type, 2);
  buf.writeUInt8(header.screenIndex & 0xff, 3);
  buf.writeUInt32LE(header.seq >>> 0, 4);
  buf.writeUInt32LE(header.captureTs >>> 0, 8);
  buf.writeUInt16LE(header.width & 0xffff, 12);
  buf.writeUInt16LE(header.height & 0xffff, 14);
  return buf;
}

/** Returns null for anything that isn't a well-formed header — a malformed
 *  binary message is dropped, never relayed on. */
export function decodeFrameHeader(buf: Buffer): FrameHeader | null {
  if (buf.length < FRAME_HEADER_BYTES) return null;
  if (buf.readUInt8(0) !== FRAME_MAGIC) return null;
  if (buf.readUInt8(1) !== FRAME_VERSION) return null;

  const type = buf.readUInt8(2) as FrameTypeValue;
  if (type !== FrameType.FRAME && type !== FrameType.KEYFRAME && type !== FrameType.FILE_CHUNK) {
    return null;
  }

  return {
    type,
    screenIndex: buf.readUInt8(3),
    seq: buf.readUInt32LE(4),
    captureTs: buf.readUInt32LE(8),
    width: buf.readUInt16LE(12),
    height: buf.readUInt16LE(14),
  };
}

// --- Input schemas ---
//
// Everything here ends up at SendInput on a Windows kiosk or Input.dispatch*
// in Chrome, so it is validated on the server before relay. An unvalidated
// blob reaching either is a bad idea.

/** CDP's modifier bitmask: Alt=1, Ctrl=2, Meta=4, Shift=8. */
const modifiers = z.number().int().min(0).max(15).optional();
/** Fractional position within the source frame — survives scaling, DPR,
 *  letterboxing, and a mid-session monitor change. */
const fraction = z.number().min(0).max(1);

const mouseInput = z.object({
  kind: z.literal('mouse'),
  action: z.enum(['move', 'down', 'up']),
  x: fraction,
  y: fraction,
  button: z.enum(['none', 'left', 'middle', 'right', 'back', 'forward']).optional(),
  buttons: z.number().int().min(0).max(31).optional(),
  clickCount: z.number().int().min(0).max(3).optional(),
  modifiers,
});

const wheelInput = z.object({
  kind: z.literal('wheel'),
  x: fraction,
  y: fraction,
  deltaX: z.number().min(-10_000).max(10_000),
  deltaY: z.number().min(-10_000).max(10_000),
  modifiers,
});

const keyInput = z.object({
  kind: z.literal('key'),
  action: z.enum(['down', 'up']),
  key: z.string().max(32),
  code: z.string().max(32).optional(),
  /** Needed by SendInput; CDP wants it too for non-printable keys. */
  windowsVirtualKeyCode: z.number().int().min(0).max(255).optional(),
  location: z.number().int().min(0).max(3).optional(),
  autoRepeat: z.boolean().optional(),
  modifiers,
});

const textInput = z.object({
  kind: z.literal('text'),
  text: z.string().max(4096),
});

const touchInput = z.object({
  kind: z.literal('touch'),
  action: z.enum(['start', 'move', 'end', 'cancel']),
  points: z
    .array(z.object({ id: z.number().int().min(0).max(31), x: fraction, y: fraction }))
    .max(10),
  modifiers,
});

/** Chords the browser can't hand us (Ctrl+Alt+Del, Win, Alt+Tab) come through
 *  the on-screen key bar as a named combo instead of raw key events. */
const comboInput = z.object({
  kind: z.literal('combo'),
  combo: z.enum([
    'ctrl-alt-del',
    'alt-tab',
    'win',
    'win-d',
    'win-r',
    'ctrl-shift-esc',
    'alt-f4',
    'esc',
  ]),
});

export const hilightInputSchema = z.discriminatedUnion('kind', [
  mouseInput,
  wheelInput,
  keyInput,
  textInput,
  touchInput,
  comboInput,
]);

export type HilightInput = z.infer<typeof hilightInputSchema>;

// --- Admin → server control messages ---

export const adminMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hilight:input'), payload: hilightInputSchema }),
  z.object({ type: z.literal('hilight:heartbeat') }),
  z.object({ type: z.literal('hilight:end') }),
  z.object({
    type: z.literal('hilight:set-mode'),
    payload: z.object({ mode: z.enum(['cdp', 'desktop']) }),
  }),
  z.object({
    type: z.literal('hilight:set-screen'),
    payload: z.object({ screenIndex: z.number().int().min(0).max(15) }),
  }),
  z.object({
    type: z.literal('hilight:set-quality'),
    payload: z.object({
      fps: z.number().int().min(1).max(30).optional(),
      quality: z.number().int().min(20).max(90).optional(),
      maxWidth: z.number().int().min(320).max(3840).optional(),
    }),
  }),
  z.object({
    type: z.literal('hilight:clipboard-push'),
    payload: z.object({ text: z.string().max(100_000) }),
  }),
  z.object({ type: z.literal('hilight:clipboard-pull') }),
  z.object({ type: z.literal('hilight:request-keyframe') }),
  // File transfer. `path` is a *name* inside the device's sandbox directory,
  // never a filesystem path — the agent resolves it and rejects anything that
  // escapes. The 255 cap matches NTFS's own component limit.
  z.object({ type: z.literal('hilight:file-list') }),
  z.object({
    type: z.literal('hilight:file-fetch'),
    payload: z.object({ path: z.string().min(1).max(255) }),
  }),
  z.object({
    type: z.literal('hilight:file-delete'),
    payload: z.object({ path: z.string().min(1).max(255) }),
  }),
]);

export type AdminMessage = z.infer<typeof adminMessageSchema>;

/** Message types the agent may send up as JSON. Anything else is dropped. */
export const AGENT_MESSAGE_TYPES = new Set([
  'hilight:ready',
  'hilight:error',
  'hilight:screens',
  'hilight:clipboard',
  'hilight:stats',
  'hilight:mode-changed',
  'hilight:screen-changed',
  'hilight:files',
  'hilight:file-begin',
  'hilight:file-end',
  'hilight:file-received',
]);
