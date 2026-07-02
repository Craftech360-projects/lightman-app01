import { useCallback, useRef } from 'react';

/**
 * Press-and-hold interaction for map markers.
 *
 * `pointerdown` on a marker activates it; releasing / leaving / cancelling the
 * pointer deactivates it. Works for both touch and mouse via Pointer Events.
 * A tiny hold delay is NOT used — the callout appears immediately on press and
 * disappears the moment the finger lifts, matching the "click/hold" brief.
 */
export function usePressHold(
  onActivate: (id: string) => void,
  onRelease: () => void,
) {
  // Track which pointer is holding which marker so a second finger can't clear
  // an active hold prematurely.
  const activePointerRef = useRef<number | null>(null);

  const handlePointerDown = useCallback(
    (id: string) => (e: React.PointerEvent) => {
      e.preventDefault();
      activePointerRef.current = e.pointerId;
      // Keep receiving pointerup even if the finger slides off the target.
      try {
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
      } catch {
        /* setPointerCapture can throw on some engines — safe to ignore */
      }
      onActivate(id);
    },
    [onActivate],
  );

  const handleRelease = useCallback(
    (e: React.PointerEvent) => {
      if (
        activePointerRef.current !== null &&
        e.pointerId !== activePointerRef.current
      ) {
        return;
      }
      activePointerRef.current = null;
      onRelease();
    },
    [onRelease],
  );

  return { handlePointerDown, handleRelease };
}
