import { useState, useEffect, useRef, useCallback } from 'react';
import { categoriesById } from '../data/categories';
import type { ViewScreen, CategoryId } from '../types';

/* ─── Gallery center positions (% of SVG viewBox) ─── */
var GALLERY_CENTERS: Record<string, { x: number; y: number }> = {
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
var IDLE_DELAY = 3000;
var MOVE_DURATION = 800;
var DWELL_DURATION = 300;
var TAP_DOWN_DURATION = 1000;
var TAP_RELEASE_DURATION = 300;
var PAUSE_DURATION = 400;

export interface HandHintState {
  active: boolean;
  positionX: number;
  positionY: number;
  isTapping: boolean;
  flashGalleryId: string | null;
}

var INITIAL_STATE: HandHintState = {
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
  var screen = params.screen;
  var activeCategoryId = params.activeCategoryId;
  var handHintEnabled = params.handHintEnabled;

  var [state, setState] = useState<HandHintState>(INITIAL_STATE);
  var timersRef = useRef<number[]>([]);
  var dismissedRef = useRef(false);

  var clearAllTimers = useCallback(function clearTimers() {
    var timers = timersRef.current;
    for (var i = 0; i < timers.length; i++) {
      window.clearTimeout(timers[i]);
    }
    timersRef.current = [];
  }, []);

  var dismiss = useCallback(function dismissHint() {
    clearAllTimers();
    dismissedRef.current = true;
    setState(INITIAL_STATE);
  }, [clearAllTimers]);

  // Determine if hand hint should be active for this category
  var isEnabled = screen === 'category-view'
    && activeCategoryId != null
    && (handHintEnabled == null || handHintEnabled[activeCategoryId] !== false);

  // Get target galleries for animation
  var targetGalleries: string[] = [];
  if (isEnabled && activeCategoryId) {
    var cat = categoriesById[activeCategoryId];
    if (cat) {
      targetGalleries = cat.galleryIds.slice(0, 2) as unknown as string[];
    }
  }

  // Main effect: idle timer -> animation loop
  useEffect(function handHintEffect() {
    // Reset dismissed flag on category change
    dismissedRef.current = false;

    if (!isEnabled || targetGalleries.length < 2) {
      setState(INITIAL_STATE);
      return;
    }

    var galleries = targetGalleries;
    var pos0 = GALLERY_CENTERS[galleries[0]];
    var pos1 = GALLERY_CENTERS[galleries[1]];
    if (!pos0 || !pos1) return;

    var cancelled = false;

    function addTimer(fn: () => void, delay: number) {
      if (cancelled || dismissedRef.current) return;
      var id = window.setTimeout(function() {
        // Remove fired timer from array
        var idx = timersRef.current.indexOf(id);
        if (idx !== -1) timersRef.current.splice(idx, 1);
        if (cancelled || dismissedRef.current) return;
        fn();
      }, delay);
      timersRef.current.push(id);
    }

    var safePos0 = pos0;
    var safePos1 = pos1;

    function animateCycle() {
      if (cancelled || dismissedRef.current) return;

      var positions = [safePos0, safePos1];
      var galleryIds = galleries;
      var offset = 0;

      for (var g = 0; g < 2; g++) {
        (function(idx, timeOffset) {
          // Move to gallery
          addTimer(function() {
            setState(function() {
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
          var dwellTime = timeOffset + MOVE_DURATION + DWELL_DURATION;

          // Tap down
          addTimer(function() {
            setState(function() {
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
          addTimer(function() {
            setState(function() {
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
      addTimer(function() {
        animateCycle();
      }, offset);
    }

    // Start idle timer
    var idleTimer = window.setTimeout(function() {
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
      addTimer(function() {
        animateCycle();
      }, 400);
    }, IDLE_DELAY);
    timersRef.current.push(idleTimer);

    return function cleanup() {
      cancelled = true;
      clearAllTimers();
      setState(INITIAL_STATE);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEnabled, activeCategoryId]);

  // Dismiss on any pointer/touch interaction
  useEffect(function pointerDismiss() {
    if (!state.active) return;

    function handlePointer() {
      dismiss();
    }

    window.addEventListener('touchstart', handlePointer, true);
    window.addEventListener('mousedown', handlePointer, true);
    window.addEventListener('pointerdown', handlePointer, true);
    return function() {
      window.removeEventListener('touchstart', handlePointer, true);
      window.removeEventListener('mousedown', handlePointer, true);
      window.removeEventListener('pointerdown', handlePointer, true);
    };
  }, [state.active, dismiss]);

  return state;
}
