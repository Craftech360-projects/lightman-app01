import { describe, it, expect } from 'vitest';
import {
  encodeFrameHeader,
  decodeFrameHeader,
  FrameType,
  FRAME_HEADER_BYTES,
  FRAME_MAGIC,
  adminMessageSchema,
  hilightInputSchema,
} from '../../lib/hilightProtocol.js';

describe('hilight frame header', () => {
  it('round-trips every field', () => {
    const header = {
      type: FrameType.KEYFRAME,
      screenIndex: 2,
      seq: 4_000_000_000,
      captureTs: 1_700_000_000,
      width: 3840,
      height: 2160,
    } as const;

    const buf = encodeFrameHeader(header);
    expect(buf.length).toBe(FRAME_HEADER_BYTES);
    expect(decodeFrameHeader(buf)).toEqual(header);
  });

  it('survives a full-size u32 sequence number', () => {
    const buf = encodeFrameHeader({
      type: FrameType.FRAME,
      screenIndex: 0,
      seq: 0xffffffff,
      captureTs: 0xffffffff,
      width: 0xffff,
      height: 0xffff,
    });
    const decoded = decodeFrameHeader(buf)!;
    expect(decoded.seq).toBe(0xffffffff);
    expect(decoded.width).toBe(0xffff);
  });

  it('rejects a truncated header rather than reading past the end', () => {
    const buf = encodeFrameHeader({
      type: FrameType.FRAME,
      screenIndex: 0,
      seq: 1,
      captureTs: 1,
      width: 100,
      height: 100,
    });
    expect(decodeFrameHeader(buf.subarray(0, FRAME_HEADER_BYTES - 1))).toBeNull();
    expect(decodeFrameHeader(Buffer.alloc(0))).toBeNull();
  });

  it('rejects a wrong magic byte', () => {
    const buf = encodeFrameHeader({
      type: FrameType.FRAME,
      screenIndex: 0,
      seq: 1,
      captureTs: 1,
      width: 100,
      height: 100,
    });
    buf.writeUInt8(FRAME_MAGIC ^ 0xff, 0);
    expect(decodeFrameHeader(buf)).toBeNull();
  });

  it('rejects an unknown frame type', () => {
    const buf = encodeFrameHeader({
      type: FrameType.FRAME,
      screenIndex: 0,
      seq: 1,
      captureTs: 1,
      width: 100,
      height: 100,
    });
    buf.writeUInt8(0x7f, 2);
    expect(decodeFrameHeader(buf)).toBeNull();
  });

  it('rejects a future protocol version instead of misreading it', () => {
    const buf = encodeFrameHeader({
      type: FrameType.FRAME,
      screenIndex: 0,
      seq: 1,
      captureTs: 1,
      width: 100,
      height: 100,
    });
    buf.writeUInt8(99, 1);
    expect(decodeFrameHeader(buf)).toBeNull();
  });
});

describe('hilight input validation', () => {
  it('accepts a normalized mouse click', () => {
    const result = hilightInputSchema.safeParse({
      kind: 'mouse',
      action: 'down',
      x: 0.5,
      y: 0.25,
      button: 'left',
      clickCount: 1,
      modifiers: 2,
    });
    expect(result.success).toBe(true);
  });

  it('rejects coordinates outside the frame', () => {
    for (const bad of [-0.01, 1.01, 42]) {
      const result = hilightInputSchema.safeParse({
        kind: 'mouse',
        action: 'move',
        x: bad,
        y: 0.5,
      });
      expect(result.success).toBe(false);
    }
  });

  it('rejects a virtual key code outside a byte', () => {
    const result = hilightInputSchema.safeParse({
      kind: 'key',
      action: 'down',
      key: 'a',
      windowsVirtualKeyCode: 9999,
    });
    expect(result.success).toBe(false);
  });

  it('caps pasted text so a giant blob cannot be typed into a kiosk', () => {
    expect(
      hilightInputSchema.safeParse({ kind: 'text', text: 'x'.repeat(4096) }).success
    ).toBe(true);
    expect(
      hilightInputSchema.safeParse({ kind: 'text', text: 'x'.repeat(4097) }).success
    ).toBe(false);
  });

  it('caps simultaneous touch points', () => {
    const points = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: i % 32, x: 0.1, y: 0.1 }));
    expect(hilightInputSchema.safeParse({ kind: 'touch', action: 'start', points: points(10) }).success).toBe(true);
    expect(hilightInputSchema.safeParse({ kind: 'touch', action: 'start', points: points(11) }).success).toBe(false);
  });

  it('only allows named combos, never an arbitrary key string', () => {
    expect(hilightInputSchema.safeParse({ kind: 'combo', combo: 'ctrl-alt-del' }).success).toBe(true);
    expect(hilightInputSchema.safeParse({ kind: 'combo', combo: 'format-c' }).success).toBe(false);
  });

  it('rejects an unknown input kind outright', () => {
    expect(hilightInputSchema.safeParse({ kind: 'exec', cmd: 'calc.exe' }).success).toBe(false);
  });
});

describe('admin control messages', () => {
  it('accepts the control surface', () => {
    const messages = [
      { type: 'hilight:heartbeat' },
      { type: 'hilight:end' },
      { type: 'hilight:set-mode', payload: { mode: 'desktop' } },
      { type: 'hilight:set-screen', payload: { screenIndex: 1 } },
      { type: 'hilight:set-quality', payload: { fps: 10, quality: 45 } },
      { type: 'hilight:clipboard-pull' },
      { type: 'hilight:request-keyframe' },
      { type: 'hilight:input', payload: { kind: 'wheel', x: 0.5, y: 0.5, deltaX: 0, deltaY: -120 } },
    ];
    for (const msg of messages) {
      expect(adminMessageSchema.safeParse(msg).success, JSON.stringify(msg)).toBe(true);
    }
  });

  it('rejects an unknown message type', () => {
    expect(adminMessageSchema.safeParse({ type: 'hilight:exec' }).success).toBe(false);
  });

  it('rejects an out-of-range screen index', () => {
    expect(
      adminMessageSchema.safeParse({ type: 'hilight:set-screen', payload: { screenIndex: 99 } })
        .success
    ).toBe(false);
  });

  it('bounds clipboard pushes', () => {
    expect(
      adminMessageSchema.safeParse({
        type: 'hilight:clipboard-push',
        payload: { text: 'x'.repeat(100_001) },
      }).success
    ).toBe(false);
  });
});
