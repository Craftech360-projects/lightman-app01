'use client';

import { useState, useEffect, useRef } from 'react';
import type { TransitionType } from '@/lib/types';

interface TransitionLayerProps {
  /** Unique key for the current content (triggers transition when changed) */
  contentKey: string;
  /** The content to display */
  children: React.ReactNode;
  /** Transition type */
  transition: TransitionType;
  /** Transition duration in ms */
  transitionDuration: number;
  /** Called when transition completes */
  onTransitionComplete?: () => void;
}

export function TransitionLayer({
  contentKey,
  children,
  transition,
  transitionDuration,
  onTransitionComplete,
}: TransitionLayerProps) {
  // Track two layers: front (visible) and back (incoming)
  var [layers, setLayers] = useState<{
    front: { key: string; content: React.ReactNode };
    back: { key: string; content: React.ReactNode } | null;
  }>({
    front: { key: contentKey, content: children },
    back: null,
  });
  var [isTransitioning, setIsTransitioning] = useState(false);
  var transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  var rafIdRef = useRef<number | null>(null);
  var prevKeyRef = useRef(contentKey);

  // When contentKey changes, start transition
  useEffect(function () {
    if (contentKey === prevKeyRef.current) {
      // Just update the front content without transition
      setLayers(function (prev) {
        return { ...prev, front: { key: contentKey, content: children } };
      });
      return;
    }

    prevKeyRef.current = contentKey;

    if (transition === 'none') {
      // Instant switch
      setLayers({ front: { key: contentKey, content: children }, back: null });
      if (onTransitionComplete) onTransitionComplete();
      return;
    }

    // Start transition: put new content in back layer
    setLayers(function (prev) {
      return {
        front: prev.front,
        back: { key: contentKey, content: children },
      };
    });

    // Trigger animation on next frame
    rafIdRef.current = requestAnimationFrame(function () {
      rafIdRef.current = requestAnimationFrame(function () {
        rafIdRef.current = null;
        setIsTransitioning(true);
      });
    });

    // After transition duration, swap layers
    if (transitionTimerRef.current) {
      clearTimeout(transitionTimerRef.current);
    }
    transitionTimerRef.current = setTimeout(function () {
      setIsTransitioning(false);
      setLayers({ front: { key: contentKey, content: children }, back: null });
      if (onTransitionComplete) onTransitionComplete();
    }, transitionDuration);

    return function () {
      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
        transitionTimerRef.current = null;
      }
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
    // Only trigger on key change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentKey]);

  // Build styles based on transition type
  function getFrontStyle(): React.CSSProperties {
    var base: React.CSSProperties = {
      position: 'absolute',
      top: 0,
      left: 0,
      width: '100%',
      height: '100%',
      transform: 'translateZ(0)', // GPU acceleration
    };

    if (!isTransitioning || !layers.back) return base;

    var dur = transitionDuration + 'ms';

    switch (transition) {
      case 'fade':
        return { ...base, opacity: 0, transition: 'opacity ' + dur + ' ease-in-out' };
      case 'slide-left':
        return { ...base, transform: 'translateX(-100%) translateZ(0)', transition: 'transform ' + dur + ' ease-in-out' };
      case 'slide-right':
        return { ...base, transform: 'translateX(100%) translateZ(0)', transition: 'transform ' + dur + ' ease-in-out' };
      case 'dissolve':
        return { ...base, opacity: 0, transition: 'opacity ' + dur + ' steps(8)' };
      default:
        return base;
    }
  }

  function getBackStyle(): React.CSSProperties {
    var base: React.CSSProperties = {
      position: 'absolute',
      top: 0,
      left: 0,
      width: '100%',
      height: '100%',
      transform: 'translateZ(0)',
    };

    if (!isTransitioning) {
      switch (transition) {
        case 'fade':
        case 'dissolve':
          return { ...base, opacity: 0 };
        case 'slide-left':
          return { ...base, transform: 'translateX(100%) translateZ(0)' };
        case 'slide-right':
          return { ...base, transform: 'translateX(-100%) translateZ(0)' };
        default:
          return { ...base, opacity: 0 };
      }
    }

    var dur = transitionDuration + 'ms';

    switch (transition) {
      case 'fade':
        return { ...base, opacity: 1, transition: 'opacity ' + dur + ' ease-in-out' };
      case 'slide-left':
        return { ...base, transform: 'translateX(0) translateZ(0)', transition: 'transform ' + dur + ' ease-in-out' };
      case 'slide-right':
        return { ...base, transform: 'translateX(0) translateZ(0)', transition: 'transform ' + dur + ' ease-in-out' };
      case 'dissolve':
        return { ...base, opacity: 1, transition: 'opacity ' + dur + ' steps(8)' };
      default:
        return base;
    }
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      {/* Front layer (current content) */}
      <div style={getFrontStyle()}>
        {layers.front.content}
      </div>

      {/* Back layer (incoming content during transition) */}
      {layers.back && (
        <div style={getBackStyle()}>
          {layers.back.content}
        </div>
      )}
    </div>
  );
}
