import { useCallback, useEffect, useRef } from 'react';
import {
  buttonName,
  modifierMask,
  toFrameFraction,
  windowsVirtualKeyCode,
} from '../../lib/hilightProtocol';

/**
 * The remote screen, plus every input surface.
 *
 * Input is always sent as mouse events. Synthesising touch instead was an
 * option the operator had to choose correctly, and choosing wrong left the
 * kiosk unresponsive: the desktop helper has no touch injection at all, and a
 * touch-built page still handles pointer/mouse events. One code path is both
 * simpler and the one that always works.
 *
 * The canvas is sized to the incoming frame and scaled with CSS
 * `object-fit: contain`, so all coordinate maths happens in fractions of the
 * source image — the only scheme that survives a resolution change, a
 * devicePixelRatio difference, letterboxing, and a mid-session monitor switch
 * without either end knowing the other's geometry.
 */

interface Props {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  sourceSize: React.RefObject<{ width: number; height: number }>;
  sendInput: (payload: Record<string, unknown>) => void;
  /** False while connecting or after the session ends. */
  interactive: boolean;
  keyboardCaptured: boolean;
}

export function HilightCanvas({
  canvasRef,
  sourceSize,
  sendInput,
  interactive,
  keyboardCaptured,
}: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const activeButtonRef = useRef(0);
  // Pointer moves arrive far faster than frames; coalesce to one per animation
  // frame so a fast drag can't flood the socket.
  const pendingMoveRef = useRef<{ x: number; y: number; modifiers: number } | null>(null);
  const rafRef = useRef<number | null>(null);

  const positionOf = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const { width, height } = sourceSize.current;
      return toFrameFraction(clientX, clientY, canvas.getBoundingClientRect(), width, height);
    },
    [canvasRef, sourceSize]
  );

  const flushMove = useCallback(() => {
    rafRef.current = null;
    const move = pendingMoveRef.current;
    if (!move) return;
    pendingMoveRef.current = null;

    sendInput({
      kind: 'mouse',
      action: 'move',
      x: move.x,
      y: move.y,
      button: draggingRef.current ? buttonName(activeButtonRef.current) : 'none',
      buttons: draggingRef.current ? 1 : 0,
      modifiers: move.modifiers,
    });
  }, [sendInput]);

  const queueMove = useCallback(
    (x: number, y: number, modifiers: number) => {
      pendingMoveRef.current = { x, y, modifiers };
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(flushMove);
      }
    },
    [flushMove]
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // --- Pointer ---

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!interactive) return;
      const pos = positionOf(e.clientX, e.clientY);
      if (!pos) return;

      // Keystrokes are bound to the wrapper, not window, so typing in the
      // clipboard box isn't mirrored to the kiosk. Focus it explicitly rather
      // than relying on implicit ancestor focusing.
      wrapRef.current?.focus({ preventScroll: true });

      // Capture so a drag that leaves the canvas still reports moves and the
      // matching up — otherwise the kiosk is left with a button held down.
      e.currentTarget.setPointerCapture(e.pointerId);
      draggingRef.current = true;
      activeButtonRef.current = e.button;

      sendInput({
        kind: 'mouse',
        action: 'down',
        ...pos,
        button: buttonName(e.button),
        buttons: 1,
        clickCount: e.detail || 1,
        modifiers: modifierMask(e),
      });
    },
    [interactive, positionOf, sendInput]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!interactive) return;
      const pos = positionOf(e.clientX, e.clientY);
      if (!pos) return;
      queueMove(pos.x, pos.y, modifierMask(e));
    },
    [interactive, positionOf, queueMove]
  );

  const endPointer = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
      if (!interactive || !draggingRef.current) return;
      draggingRef.current = false;

      // Send the queued move first, or a fast click-drag-release lands the
      // "up" at the position of the "down".
      if (pendingMoveRef.current) flushMove();

      const pos = positionOf(e.clientX, e.clientY);

      // A cancelled pointer still has to release the button, or the kiosk is
      // left with it held down.
      if (pos) {
        sendInput({
          kind: 'mouse',
          action: 'up',
          ...pos,
          button: buttonName(activeButtonRef.current),
          buttons: 0,
          clickCount: cancelled ? 0 : e.detail || 1,
          modifiers: modifierMask(e),
        });
      }

      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* already released */
      }
    },
    [interactive, positionOf, sendInput, flushMove]
  );

  const onWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      if (!interactive) return;
      const pos = positionOf(e.clientX, e.clientY);
      if (!pos) return;
      sendInput({
        kind: 'wheel',
        ...pos,
        deltaX: Math.max(-10_000, Math.min(10_000, e.deltaX)),
        deltaY: Math.max(-10_000, Math.min(10_000, e.deltaY)),
        modifiers: modifierMask(e),
      });
    },
    [interactive, positionOf, sendInput]
  );

  // --- Keyboard ---
  //
  // Bound to the wrapper (which is focusable) rather than window, so typing in
  // the clipboard box or a toolbar field doesn't get mirrored to the kiosk.

  const onKey = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>, action: 'down' | 'up') => {
      if (!interactive) return;
      // Escape must reach the kiosk, not close something here.
      e.preventDefault();
      e.stopPropagation();

      sendInput({
        kind: 'key',
        action,
        key: e.key,
        code: e.code,
        windowsVirtualKeyCode: windowsVirtualKeyCode(e.nativeEvent),
        location: e.location,
        autoRepeat: e.repeat,
        modifiers: modifierMask(e),
      });
    },
    [interactive, sendInput]
  );

  const onPaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      if (!interactive) return;
      const text = e.clipboardData.getData('text/plain');
      if (!text) return;
      e.preventDefault();
      // insertText in one shot, rather than synthesising N keystrokes.
      sendInput({ kind: 'text', text: text.slice(0, 4096) });
    },
    [interactive, sendInput]
  );

  return (
    <div
      ref={wrapRef}
      tabIndex={0}
      onKeyDown={(e) => onKey(e, 'down')}
      onKeyUp={(e) => onKey(e, 'up')}
      onPaste={onPaste}
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#000',
        outline: keyboardCaptured ? '2px solid var(--accent, #4c8bf5)' : 'none',
        outlineOffset: -2,
      }}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endPointer(e, false)}
        onPointerCancel={(e) => endPointer(e, true)}
        onWheel={onWheel}
        // Without this the browser eats right-click and the kiosk never sees it.
        onContextMenu={(e) => e.preventDefault()}
        style={{
          maxWidth: '100%',
          maxHeight: '100%',
          width: 'auto',
          height: 'auto',
          objectFit: 'contain',
          display: 'block',
          cursor: 'default',
          touchAction: 'none',
        }}
      />
    </div>
  );
}
