/**
 * Browser half of the HiLight wire format — mirror of
 * server/src/lib/hilightProtocol.ts. Kept in step by hand; the header layout is
 * asserted by tests on the server side.
 */

export const FRAME_MAGIC = 0x4c; // 'L'
export const FRAME_VERSION = 1;
export const FRAME_HEADER_BYTES = 16;

export const FrameType = {
  FRAME: 0x01,
  KEYFRAME: 0x02,
  FILE_CHUNK: 0x03,
} as const;

export interface FrameHeader {
  type: number;
  screenIndex: number;
  seq: number;
  captureTs: number;
  width: number;
  height: number;
}

export function decodeFrameHeader(buf: ArrayBuffer): FrameHeader | null {
  if (buf.byteLength < FRAME_HEADER_BYTES) return null;
  const view = new DataView(buf);
  if (view.getUint8(0) !== FRAME_MAGIC) return null;
  if (view.getUint8(1) !== FRAME_VERSION) return null;

  return {
    type: view.getUint8(2),
    screenIndex: view.getUint8(3),
    seq: view.getUint32(4, true),
    captureTs: view.getUint32(8, true),
    width: view.getUint16(12, true),
    height: view.getUint16(14, true),
  };
}

// --- Input helpers ---

/** CDP's modifier bitmask: Alt=1, Ctrl=2, Meta=4, Shift=8. */
export function modifierMask(e: {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): number {
  return (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
}

const BUTTON_NAMES = ['left', 'middle', 'right', 'back', 'forward'] as const;

export function buttonName(index: number): string {
  return BUTTON_NAMES[index] ?? 'left';
}

/**
 * Windows virtual key code for a KeyboardEvent.
 *
 * The kiosk-side helper feeds this straight to SendInput, and CDP wants it too
 * for non-printable keys. `KeyboardEvent.keyCode` is deprecated but is still
 * the only thing in the browser that reports a VK, and every engine we ship to
 * populates it.
 */
export function windowsVirtualKeyCode(e: KeyboardEvent): number {
  if (e.keyCode) return e.keyCode;

  const named: Record<string, number> = {
    Backspace: 8, Tab: 9, Enter: 13, Shift: 16, Control: 17, Alt: 18,
    Pause: 19, CapsLock: 20, Escape: 27, ' ': 32, PageUp: 33, PageDown: 34,
    End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
    Insert: 45, Delete: 46, Meta: 91, ContextMenu: 93,
  };
  if (named[e.key] !== undefined) return named[e.key];

  if (/^F\d{1,2}$/.test(e.key)) return 111 + parseInt(e.key.slice(1), 10);
  if (e.key.length === 1) return e.key.toUpperCase().charCodeAt(0);
  return 0;
}

/** Keys the browser hands us that we should NOT also send as text. */
export function isPrintableKey(key: string): boolean {
  return key.length === 1;
}

/**
 * Map a pointer position onto 0..1 of the *source frame*.
 *
 * The canvas is sized to the source resolution and scaled with CSS
 * `object-fit: contain`, so the drawn image is letterboxed inside its box.
 * Working in fractions is what lets the same coordinate survive a resolution
 * change, a devicePixelRatio difference, and a mid-session monitor switch
 * without the server or the agent knowing anything about geometry.
 *
 * Returns null when the pointer is over the letterbox rather than the image.
 */
export function toFrameFraction(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  sourceWidth: number,
  sourceHeight: number
): { x: number; y: number } | null {
  if (!sourceWidth || !sourceHeight || !rect.width || !rect.height) return null;

  const scale = Math.min(rect.width / sourceWidth, rect.height / sourceHeight);
  const drawnWidth = sourceWidth * scale;
  const drawnHeight = sourceHeight * scale;
  const offsetX = (rect.width - drawnWidth) / 2;
  const offsetY = (rect.height - drawnHeight) / 2;

  const x = (clientX - rect.left - offsetX) / drawnWidth;
  const y = (clientY - rect.top - offsetY) / drawnHeight;

  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x, y };
}
