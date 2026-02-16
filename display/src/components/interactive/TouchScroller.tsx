import { useRef, useEffect, useCallback } from 'react';
import type { CSSProperties } from 'react';
import { VideoPlayer } from '@/components/core/VideoPlayer';

interface ScrollSection {
  id: string;
  type: 'text' | 'image' | 'video' | 'heading';
  content: string;
  caption?: string;
  style?: Record<string, string>;
}

interface TouchScrollerProps {
  content: ScrollSection[];
  autoScroll: boolean;
  autoScrollSpeed: number;
  inactivityTimeout: number;
  onInteraction?: () => void;
}

interface TouchPoint {
  y: number;
  time: number;
}

export function TouchScroller({
  content,
  autoScroll,
  autoScrollSpeed,
  inactivityTimeout,
  onInteraction,
}: TouchScrollerProps) {
  var containerRef = useRef<HTMLDivElement>(null);
  var contentRef = useRef<HTMLDivElement>(null);
  var scrollYRef = useRef(0);
  var touchStartYRef = useRef(0);
  var lastTouchYRef = useRef(0);
  var touchPointsRef = useRef<TouchPoint[]>([]);
  var momentumAnimationRef = useRef<number | null>(null);
  var autoScrollAnimationRef = useRef<number | null>(null);
  var velocityRef = useRef(0);
  var lastInteractionRef = useRef(Date.now());
  var maxScrollYRef = useRef(0);

  var cancelMomentum = useCallback(function () {
    if (momentumAnimationRef.current !== null) {
      cancelAnimationFrame(momentumAnimationRef.current);
      momentumAnimationRef.current = null;
    }
    velocityRef.current = 0;
  }, []);

  var cancelAutoScroll = useCallback(function () {
    if (autoScrollAnimationRef.current !== null) {
      cancelAnimationFrame(autoScrollAnimationRef.current);
      autoScrollAnimationRef.current = null;
    }
  }, []);

  var updateScroll = useCallback(function (newScrollY: number) {
    var maxScroll = maxScrollYRef.current;
    var clampedScrollY = Math.max(0, Math.min(newScrollY, maxScroll));
    scrollYRef.current = clampedScrollY;

    if (contentRef.current) {
      var transform = 'translateY(' + -clampedScrollY + 'px) translateZ(0)';
      contentRef.current.style.transform = transform;
    }
  }, []);

  var startMomentum = useCallback(
    function (initialVelocity: number) {
      cancelMomentum();

      var friction = 0.95;
      var minVelocity = 0.5;
      var velocity = initialVelocity;

      var animate = function () {
        velocity *= friction;

        if (Math.abs(velocity) < minVelocity) {
          momentumAnimationRef.current = null;
          return;
        }

        var newScrollY = scrollYRef.current + velocity;
        updateScroll(newScrollY);

        momentumAnimationRef.current = requestAnimationFrame(animate);
      };

      momentumAnimationRef.current = requestAnimationFrame(animate);
    },
    [cancelMomentum, updateScroll]
  );

  var calculateMaxScroll = useCallback(function () {
    if (containerRef.current && contentRef.current) {
      var containerHeight = containerRef.current.clientHeight;
      var contentHeight = contentRef.current.scrollHeight;
      maxScrollYRef.current = Math.max(0, contentHeight - containerHeight);
    }
  }, []);

  var handleTouchStart = useCallback(
    function (e: React.TouchEvent) {
      if (e.touches.length !== 1) return;

      cancelMomentum();
      cancelAutoScroll();
      lastInteractionRef.current = Date.now();

      if (onInteraction) {
        onInteraction();
      }

      var touch = e.touches[0];
      touchStartYRef.current = touch.clientY;
      lastTouchYRef.current = touch.clientY;
      touchPointsRef.current = [{ y: touch.clientY, time: Date.now() }];
    },
    [cancelMomentum, cancelAutoScroll, onInteraction]
  );

  var handleTouchMove = useCallback(
    function (e: React.TouchEvent) {
      if (e.touches.length !== 1) return;

      e.preventDefault();

      var touch = e.touches[0];
      var currentY = touch.clientY;
      var deltaY = lastTouchYRef.current - currentY;
      lastTouchYRef.current = currentY;

      var newScrollY = scrollYRef.current + deltaY;
      updateScroll(newScrollY);

      var now = Date.now();
      touchPointsRef.current.push({ y: currentY, time: now });

      touchPointsRef.current = touchPointsRef.current.filter(function (point) {
        return now - point.time < 100;
      });
    },
    [updateScroll]
  );

  var handleTouchEnd = useCallback(
    function () {
      var points = touchPointsRef.current;
      if (points.length < 2) {
        touchPointsRef.current = [];
        return;
      }

      var firstPoint = points[0];
      var lastPoint = points[points.length - 1];
      var timeDiff = lastPoint.time - firstPoint.time;

      if (timeDiff > 0) {
        var distance = lastPoint.y - firstPoint.y;
        var velocity = -(distance / timeDiff) * 16;
        startMomentum(velocity);
      }

      touchPointsRef.current = [];
    },
    [startMomentum]
  );

  var startAutoScroll = useCallback(
    function () {
      if (!autoScroll) return;

      cancelAutoScroll();

      var speedPerFrame = autoScrollSpeed / 60;

      var animate = function () {
        var timeSinceInteraction = Date.now() - lastInteractionRef.current;

        if (timeSinceInteraction >= inactivityTimeout) {
          var newScrollY = scrollYRef.current + speedPerFrame;

          if (newScrollY >= maxScrollYRef.current) {
            newScrollY = 0;
          }

          updateScroll(newScrollY);
        }

        autoScrollAnimationRef.current = requestAnimationFrame(animate);
      };

      autoScrollAnimationRef.current = requestAnimationFrame(animate);
    },
    [autoScroll, autoScrollSpeed, inactivityTimeout, cancelAutoScroll, updateScroll]
  );

  useEffect(
    function () {
      calculateMaxScroll();

      var resizeHandler = function () {
        calculateMaxScroll();
        updateScroll(scrollYRef.current);
      };

      window.addEventListener('resize', resizeHandler);

      return function () {
        window.removeEventListener('resize', resizeHandler);
      };
    },
    [calculateMaxScroll, updateScroll, content]
  );

  useEffect(
    function () {
      startAutoScroll();

      return function () {
        cancelMomentum();
        cancelAutoScroll();
      };
    },
    [startAutoScroll, cancelMomentum, cancelAutoScroll]
  );

  var getScrollProgress = useCallback(function () {
    var maxScroll = maxScrollYRef.current;
    if (maxScroll === 0) return 0;
    return scrollYRef.current / maxScroll;
  }, []);

  useEffect(
    function () {
      var updateProgress = function () {
        if (containerRef.current) {
          var progress = getScrollProgress();
          var progressBar = containerRef.current.querySelector(
            '[data-progress-bar]'
          ) as HTMLDivElement;
          if (progressBar) {
            var containerHeight = containerRef.current.clientHeight;
            var barHeight = containerHeight * 0.3;
            var maxTop = containerHeight - barHeight - 20;
            var top = 10 + progress * maxTop;
            progressBar.style.top = top + 'px';
          }
        }
        requestAnimationFrame(updateProgress);
      };

      var animId = requestAnimationFrame(updateProgress);

      return function () {
        cancelAnimationFrame(animId);
      };
    },
    [getScrollProgress]
  );

  var renderSection = function (section: ScrollSection) {
    var baseStyle: CSSProperties = section.style || {};

    switch (section.type) {
      case 'heading':
        return (
          <div
            key={section.id}
            style={{
              backgroundColor: '#000',
              color: '#fff',
              fontSize: '3rem',
              fontWeight: 'bold',
              textAlign: 'center',
              padding: '4rem 2rem',
              fontFamily: 'system-ui',
              ...baseStyle,
            }}
          >
            {section.content}
          </div>
        );

      case 'text':
        return (
          <div
            key={section.id}
            style={{
              backgroundColor: '#000',
              color: '#fff',
              fontSize: '1.25rem',
              lineHeight: '1.8',
              padding: '2rem',
              fontFamily: 'system-ui',
              ...baseStyle,
            }}
          >
            {section.content}
          </div>
        );

      case 'image':
        return (
          <div
            key={section.id}
            style={{
              backgroundColor: '#000',
              ...baseStyle,
            }}
          >
            <img
              src={section.content}
              alt={section.caption || ''}
              style={{
                width: '100%',
                height: 'auto',
                display: 'block',
              }}
            />
            {section.caption && (
              <div
                style={{
                  color: '#aaa',
                  fontSize: '1rem',
                  padding: '1rem 2rem',
                  fontFamily: 'system-ui',
                  fontStyle: 'italic',
                }}
              >
                {section.caption}
              </div>
            )}
          </div>
        );

      case 'video':
        return (
          <div
            key={section.id}
            style={{
              backgroundColor: '#000',
              width: '100%',
              height: '100vh',
              position: 'relative',
              ...baseStyle,
            }}
          >
            <VideoPlayer
              src={section.content}
              loop={true}
              autoPlay={true}
              muted={true}
            />
            {section.caption && (
              <div
                style={{
                  position: 'absolute',
                  bottom: '2rem',
                  left: '2rem',
                  right: '2rem',
                  color: '#fff',
                  fontSize: '1.25rem',
                  padding: '1rem',
                  backgroundColor: 'rgba(0, 0, 0, 0.7)',
                  fontFamily: 'system-ui',
                }}
              >
                {section.caption}
              </div>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  var containerStyle: CSSProperties = {
    width: '100%',
    height: '100%',
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#000',
    touchAction: 'none',
  };

  var contentStyle: CSSProperties = {
    width: '100%',
    transform: 'translateY(0) translateZ(0)',
    transformOrigin: 'top left',
  };

  var progressBarStyle: CSSProperties = {
    position: 'absolute',
    right: '10px',
    top: '10px',
    width: '4px',
    height: '30%',
    backgroundColor: 'rgba(255, 255, 255, 0.4)',
    borderRadius: '2px',
    zIndex: 1000,
    transition: 'top 0.1s linear',
  };

  return (
    <div
      ref={containerRef}
      style={containerStyle}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <div ref={contentRef} style={contentStyle}>
        {content.map(renderSection)}
      </div>
      <div data-progress-bar style={progressBarStyle} />
    </div>
  );
}
