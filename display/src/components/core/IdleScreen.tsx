import { useState, useEffect, useRef } from 'react';
import type { IdleConfig } from '@/lib/types';
import { VideoPlayer } from './VideoPlayer';

// ==========================================
// Types
// ==========================================

interface IdleScreenProps {
  /** Whether the idle screen should be visible */
  isIdle: boolean;
  /** Idle content configuration (if undefined, renders nothing) */
  idle?: IdleConfig;
  /** Additional CSS class */
  className?: string;
}

// ==========================================
// Component
// ==========================================

export function IdleScreen({ isIdle, idle, className }: IdleScreenProps) {
  var isVisibleTuple = useState(false);
  var isVisible = isVisibleTuple[0];
  var setIsVisible = isVisibleTuple[1];

  var shouldRenderTuple = useState(false);
  var shouldRender = shouldRenderTuple[0];
  var setShouldRender = shouldRenderTuple[1];

  var rafIdRef = useRef<number | null>(null);
  var transitionDuration = (idle && idle.transitionDuration) ? idle.transitionDuration : 1000;

  useEffect(function () {
    if (isIdle) {
      setShouldRender(true);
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
      setIsVisible(false);
      var timer = setTimeout(function () {
        setShouldRender(false);
      }, transitionDuration);
      return function () {
        clearTimeout(timer);
      };
    }
  }, [isIdle, transitionDuration]);

  // Don't render if no idle config or not in render state
  if (!idle || !shouldRender) return null;

  var overlayStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    zIndex: 50,
    opacity: isVisible ? 1 : 0,
    pointerEvents: isVisible ? 'auto' : 'none',
    transition: 'opacity ' + transitionDuration + 'ms ease-in-out',
    transform: 'translateZ(0)',
  };

  var imageStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    backgroundImage: 'url(' + idle.url + ')',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
  };

  var scrimStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    background: 'linear-gradient(to bottom, rgba(0,0,0,0.3) 0%, rgba(0,0,0,0.5) 50%, rgba(0,0,0,0.7) 100%)',
    zIndex: 1,
  };

  var contentStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  };

  var titleStyle: React.CSSProperties = {
    fontSize: '48px',
    fontWeight: 700,
    color: '#fff',
    letterSpacing: '-0.02em',
    marginBottom: '16px',
    textShadow: '0 2px 20px rgba(0,0,0,0.5)',
  };

  var subtitleStyle: React.CSSProperties = {
    fontSize: '20px',
    fontWeight: 400,
    color: 'rgba(255,255,255,0.8)',
    letterSpacing: '0.15em',
    textTransform: 'uppercase' as const,
  };

  var pulseKeyframes = '@keyframes idle-pulse { 0%, 100% { opacity: 0.6; } 50% { opacity: 1; } }';

  var hintStyle: React.CSSProperties = {
    position: 'absolute',
    bottom: '60px',
    left: 0,
    width: '100%',
    textAlign: 'center',
    fontSize: '16px',
    color: 'rgba(255,255,255,0.6)',
    letterSpacing: '0.2em',
    textTransform: 'uppercase' as const,
    animation: 'idle-pulse 2s ease-in-out infinite',
  };

  return (
    <div style={overlayStyle} className={className}>
      <style>{pulseKeyframes}</style>
      {idle.type === 'video' ? (
        <VideoPlayer
          src={idle.url}
          muted={false}
          fit="cover"
          loop={true}
          autoPlay={true}
        />
      ) : (
        <div style={imageStyle} />
      )}
      <div style={scrimStyle} />
      <div style={contentStyle}>
        <div style={titleStyle}>LIGHTMAN</div>
        <div style={subtitleStyle}>Museum Experience</div>
      </div>
      <div style={hintStyle}>Touch to explore</div>
    </div>
  );
}
