import { useState, useEffect, useRef, useCallback } from 'react';
import { categoriesById } from '../data/categories';
import type { ViewScreen, CategoryId } from '../types';

/* ─── Gallery center positions (% of SVG viewBox) ─── */
const GALLERY_CENTERS: Record<string, { x: number; y: number }> = {
  'wipro-experience': { x: 40.0, y: 55.2 },
  'prologue':         { x: 29.3, y: 63.2 },
  'people-garden':    { x: 47.0, y: 52.0 },
  'it-story':         { x: 24.0, y: 40.0 },
  'consumer-care':    { x: 10.5, y: 50.0 },
  'factory-experience': { x: 9.1, y: 52.2 },
  'wintrol':          { x: 22.6, y: 26.6 },
  'spirit-of-wipro':  { x: 33.8, y: 29.0 },
  'foundation':       { x: 43.9, y: 30.6 },
};

/* ─── Timing constants (ms) ─── */
const IDLE_DELAY = 3000;
const MOVE_DURATION = 800;
const DWELL_DURATION = 300;
const TAP_DOWN_DURATION = 1000;
const TAP_RELEASE_DURATION = 300;
const PAUSE_DURATION = 400;

export interface HandHintState {
  active: boolean;
  positionX: number;
  positionY: number;
  isTapping: boolean;
  flashGalleryId: string | null;
}

const INITIAL_STATE: HandHintState = {
  active: false,
  positionX: 0,
  positionY: 0,
  isTapping: false,
  flashGalleryId: null,
};

export function useHandHint(params: {
  screen: ViewScreen;
  activeCategoryId: CategoryId | null;
  handHintEnabled: Record<string, boolean> | undefined;
}): HandHintState {
  const screen = params.screen;
  const activeCategoryId = params.activeCategoryId;
  const handHintEnabled = params.handHintEnabled;

  const [state, setState] = useState<HandHintState>(INITIAL_STATE);
  const timersRef = useRef<number[]>([]);
  const dismissedRef = useRef(false);

  const clearAllTimers = useCallback(() => {
    const timers = timersRef.current;
    for (let i = 0; i < timers.length; i++) {
      window.clearTimeout(timers[i]);
    }
    timersRef.current = [];
  }, []);

  const dismiss = useCallback(() => {
    clearAllTimers();
    dismissedRef.current = true;
    setState(INITIAL_STATE);
  }, [clearAllTimers]);

  // Determine if hand hint should be active for this category
  const isEnabled = screen === 'category-view'
    && activeCategoryId != null
    && (handHintEnabled == null || handHintEnabled[activeCategoryId] !== false);

  // Get target galleries for animation
  let targetGalleries: string[] = [];
  if (isEnabled && activeCategoryId) {
    const cat = categoriesById[activeCategoryId];
    if (cat) {
      targetGalleries = cat.galleryIds.slice(0, 2) as unknown as string[];
    }
  }

  // Main effect: idle timer -> animation loop
  useEffect(() => {
    // Reset dismissed flag on category change
    dismissedRef.current = false;

    if (!isEnabled || targetGalleries.length < 2) {
      setState(INITIAL_STATE);
      return;
    }

    const galleries = targetGalleries;
    const pos0 = GALLERY_CENTERS[galleries[0]];
    const pos1 = GALLERY_CENTERS[galleries[1]];
    if (!pos0 || !pos1) return;

    let cancelled = false;

    function addTimer(fn: () => void, delay: number) {
      if (cancelled || dismissedRef.current) return;
      const id = window.setTimeout(() => {
        // Remove fired timer from array
        const idx = timersRef.current.indexOf(id);
        if (idx !== -1) timersRef.current.splice(idx, 1);
        if (cancelled || dismissedRef.current) return;
        fn();
      }, delay);
      timersRef.current.push(id);
    }

    const safePos0 = pos0;
    const safePos1 = pos1;

    function animateCycle() {
      if (cancelled || dismissedRef.current) return;

      const positions = [safePos0, safePos1];
      const galleryIds = galleries;
      let offset = 0;

      for (let g = 0; g < 2; g++) {
        (function(idx, timeOffset) {
          // Move to gallery
          addTimer(() => {
            setState(() => {
              if (dismissedRef.current) return INITIAL_STATE;
              return {
                active: true,
                positionX: positions[idx].x,
                positionY: positions[idx].y,
                isTapping: false,
                flashGalleryId: null,
              };
            });
          }, timeOffset);

          // Dwell after move
          const dwellTime = timeOffset + MOVE_DURATION + DWELL_DURATION;

          // Tap down
          addTimer(() => {
            setState(() => {
              if (dismissedRef.current) return INITIAL_STATE;
              return {
                active: true,
                positionX: positions[idx].x,
                positionY: positions[idx].y,
                isTapping: true,
                flashGalleryId: galleryIds[idx],
              };
            });
          }, dwellTime);

          // Tap release
          addTimer(() => {
            setState(() => {
              if (dismissedRef.current) return INITIAL_STATE;
              return {
                active: true,
                positionX: positions[idx].x,
                positionY: positions[idx].y,
                isTapping: false,
                flashGalleryId: null,
              };
            });
          }, dwellTime + TAP_DOWN_DURATION);

        })(g, offset);

        offset += MOVE_DURATION + DWELL_DURATION + TAP_DOWN_DURATION + TAP_RELEASE_DURATION + PAUSE_DURATION;
      }

      // Loop: schedule next cycle
      addTimer(() => {
        animateCycle();
      }, offset);
    }

    // Start idle timer
    const idleTimer = window.setTimeout(() => {
      if (cancelled || dismissedRef.current) return;
      // Set initial position at first gallery (no transition on first appearance)
      setState({
        active: true,
        positionX: pos0!.x,
        positionY: pos0!.y,
        isTapping: false,
        flashGalleryId: null,
      });
      // Start animation after a brief moment for fade-in
      addTimer(() => {
        animateCycle();
      }, 400);
    }, IDLE_DELAY);
    timersRef.current.push(idleTimer);

    return () => {
      cancelled = true;
      clearAllTimers();
      setState(INITIAL_STATE);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEnabled, activeCategoryId]);

  // Dismiss on any pointer/touch interaction
  useEffect(() => {
    if (!state.active) return;

    function handlePointer() {
      dismiss();
    }

    window.addEventListener('touchstart', handlePointer, true);
    window.addEventListener('mousedown', handlePointer, true);
    window.addEventListener('pointerdown', handlePointer, true);
    return () => {
      window.removeEventListener('touchstart', handlePointer, true);
      window.removeEventListener('mousedown', handlePointer, true);
      window.removeEventListener('pointerdown', handlePointer, true);
    };
  }, [state.active, dismiss]);

  return state;
}
