import { useEffect, useRef, useState } from 'react';
import type { PlaylistItem } from '@/lib/types';

interface CarouselStripProps {
  items: PlaylistItem[];
  currentIndex: number;
  isVisible: boolean;
  thumbSize?: number; // px, default 80
  onThumbnailTap: (index: number) => void;
  onInteraction: () => void;
  onTouchActiveChange?: (active: boolean) => void;
}

function CarouselStrip(props: CarouselStripProps) {
  const items = props.items;
  const currentIndex = props.currentIndex;
  const isVisible = props.isVisible;
  const thumbSize = props.thumbSize || 80;
  const onThumbnailTap = props.onThumbnailTap;
  const onInteraction = props.onInteraction;
  const onTouchActiveChange = props.onTouchActiveChange;

  const scrollRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const thumbnailRefs = useRef<(HTMLDivElement | null)[]>([]);
  const isOverflowTuple = useState(false);
  const isOverflowing = isOverflowTuple[0];
  const setIsOverflowing = isOverflowTuple[1];

  // Center thumbnails when there are only a few items and strip does not overflow.
  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    function updateOverflowState() {
      const el = scrollRef.current;
      if (!el) return;
      const overflow = el.scrollWidth > el.clientWidth + 1;
      setIsOverflowing(overflow);
    }

    updateOverflowState();
    window.addEventListener('resize', updateOverflowState);
    return () => {
      window.removeEventListener('resize', updateOverflowState);
    };
  }, [items.length, thumbSize, isVisible]);

  // Auto-scroll active thumbnail into view
  useEffect(() => {
    const el = thumbnailRefs.current[currentIndex];
    if (el && isVisible) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [currentIndex, isVisible]);

  const progress = items.length > 0 ? ((currentIndex + 1) / items.length) * 100 : 0;

  const containerStyle: React.CSSProperties = {
    position: 'fixed',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    transform: isVisible ? 'translateY(0)' : 'translateY(100%)',
    transition: 'transform 300ms ease-in-out',
    willChange: 'transform',
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    touchAction: 'pan-x',
  };

  const progressBarContainerStyle: React.CSSProperties = {
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    width: '100%',
  };

  const progressBarStyle: React.CSSProperties = {
    height: '100%',
    width: progress + '%',
    backgroundColor: '#fff',
    transition: 'width 300ms ease',
  };

  const scrollContainerStyle: React.CSSProperties = {
    display: 'flex',
    overflowX: 'auto',
    overflowY: 'hidden',
    padding: '10px 8px',
    gap: 8,
    justifyContent: isOverflowing ? 'flex-start' : 'center',
    scrollSnapType: 'x mandatory',
    WebkitOverflowScrolling: 'touch',
    msOverflowStyle: 'none',
    scrollbarWidth: 'none',
  };

  function handleTouchStart(e: React.TouchEvent) {
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    if (onTouchActiveChange) onTouchActiveChange(true);
    onInteraction();
  }

  function handleTouchMove() {
    // Keep resetting the timer while user is scrolling
    onInteraction();
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (onTouchActiveChange) onTouchActiveChange(false);

    if (!touchStartRef.current) return;
    const touch = e.changedTouches[0];
    const dx = Math.abs(touch.clientX - touchStartRef.current.x);
    const dy = Math.abs(touch.clientY - touchStartRef.current.y);
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance < 10) {
      // It was a tap — find which thumbnail was tapped
      const target = e.target as HTMLElement;
      const thumbEl = target.closest('[data-thumb-index]') as HTMLElement | null;
      if (thumbEl) {
        const index = parseInt(thumbEl.getAttribute('data-thumb-index') || '0', 10);
        onThumbnailTap(index);
      }
    }
    touchStartRef.current = null;
  }

  function handleTouchCancel() {
    if (onTouchActiveChange) onTouchActiveChange(false);
    touchStartRef.current = null;
  }

  function handleScroll() {
    // Momentum/inertia scrolling after finger lifts — keep resetting timer
    onInteraction();
  }

  function handleMouseDown(e: React.MouseEvent) {
    // Desktop fallback — treat click as tap
    const target = e.target as HTMLElement;
    const thumbEl = target.closest('[data-thumb-index]') as HTMLElement | null;
    if (thumbEl) {
      const index = parseInt(thumbEl.getAttribute('data-thumb-index') || '0', 10);
      onThumbnailTap(index);
    }
    onInteraction();
  }

  return (
    <div style={containerStyle}>
      <div style={progressBarContainerStyle}>
        <div style={progressBarStyle} />
      </div>
      <div
        ref={scrollRef}
        style={scrollContainerStyle}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onScroll={handleScroll}
        onMouseDown={handleMouseDown}
      >
        {items.map((item, i) => {
          const isActive = i === currentIndex;

          const thumbStyle: React.CSSProperties = {
            flexShrink: 0,
            width: thumbSize,
            height: thumbSize,
            borderRadius: 4,
            overflow: 'hidden',
            border: isActive ? '2px solid #fff' : '2px solid transparent',
            scrollSnapAlign: 'center',
            cursor: 'pointer',
            opacity: isActive ? 1 : 0.6,
            transition: 'border-color 200ms, opacity 200ms',
            position: 'relative',
            transform: 'translateZ(0)',
          };

          return (
            <div
              key={item.id + '-' + i}
              data-thumb-index={i}
              ref={(el) => { thumbnailRefs.current[i] = el; }}
              style={thumbStyle}
            >
              {item.type === 'video' ? (
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    backgroundColor: '#222',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <svg
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    style={{ opacity: 0.8 }}
                  >
                    <path d="M8 5v14l11-7z" fill="#fff" />
                  </svg>
                </div>
              ) : (
                <img
                  src={item.url}
                  loading="lazy"
                  draggable={false}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    display: 'block',
                    pointerEvents: 'none',
                  }}
                  alt=""
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export { CarouselStrip };
export type { CarouselStripProps };
