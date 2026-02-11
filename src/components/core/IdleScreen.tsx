'use client';

import { useState, useEffect, useRef } from 'react';
import type { IdleConfig } from '@/lib/types';
import { VideoPlayer } from './VideoPlayer';

// ==========================================
// Types
// ==========================================

interface IdleScreenProps {
  /** Whether the idle screen should be visible */
  isIdle: boolean;
  /** Idle content configuration */
  idle: IdleConfig;
  /** Additional CSS class */
  className?: string;
}

// ==========================================
// Component
// ==========================================

export function IdleScreen({ isIdle, idle, className }: IdleScreenProps) {
  var [isVisible, setIsVisible] = useState(false);
  var [shouldRender, setShouldRender] = useState(false);
  var rafIdRef = useRef<number | null>(null);
  var transitionDuration = idle.transitionDuration || 1000;

  // ─── Handle fade in / out ──────────────────────────────────────
  // On idle: mount element first, then fade in on next frame.
  // On active: fade out first, then unmount after transition completes.

  useEffect(function () {
    if (isIdle) {
      // Start rendering, then fade in on next frame
      setShouldRender(true);
      // Double-rAF ensures the element is in the DOM and painted
      // before the opacity transition begins
      rafIdRef.current = requestAnimationFrame(function () {
        rafIdRef.current = requestAnimationFrame(function () {
          rafIdRef.current = null;
          setIsVisible(true);
        });
      });
      return function () {
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
      };
    } else {
      // Fade out, then stop rendering after transition
      setIsVisible(false);
      var timer = setTimeout(function () {
        setShouldRender(false);
      }, transitionDuration);
      return function () {
        clearTimeout(timer);
      };
    }
  }, [isIdle, transitionDuration]);

  if (!shouldRender) return null;

  // ─── Overlay style ─────────────────────────────────────────────

  var overlayStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    zIndex: 50,
    opacity: isVisible ? 1 : 0,
    transition: 'opacity ' + transitionDuration + 'ms ease-in-out',
    // GPU acceleration for smooth transition on low-end signage hardware
    transform: 'translateZ(0)',
  };

  // ─── Image background style ────────────────────────────────────

  var imageStyle: React.CSSProperties = {
    width: '100%',
    height: '100%',
    backgroundImage: 'url(' + idle.url + ')',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
  };

  // ─── Render ────────────────────────────────────────────────────

  return (
    <div style={overlayStyle} className={className}>
      {idle.type === 'video' ? (
        <VideoPlayer
          src={idle.url}
          muted={true}
          fit="cover"
          loop={true}
          autoPlay={true}
        />
      ) : (
        <div style={imageStyle} />
      )}
    </div>
  );
}
