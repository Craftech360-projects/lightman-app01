import { useMemo } from 'react';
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
  void props.onTouchActiveChange;

  const progress = items.length > 0 ? ((currentIndex + 1) / items.length) * 100 : 0;
  const railInsetX = 16;
  const thumbGap = 12;
  const mediaInset = 10;
  const visibleThumbSize = Math.max(24, thumbSize - mediaInset * 2);
  const listHeight = useMemo(() => {
    if (items.length === 0) return 0;
    return items.length * thumbSize + (items.length - 1) * thumbGap;
  }, [items.length, thumbSize]);

  const railWidth = thumbSize + railInsetX * 2 + 18;
  const containerStyle: React.CSSProperties = {
    position: 'fixed',
    top: 0,
    right: 0,
    bottom: 0,
    width: railWidth,
    zIndex: 100,
    transform: isVisible ? 'translateX(0)' : 'translateX(100%)',
    transition: 'transform 300ms ease-in-out',
    willChange: 'transform',
    backgroundColor: 'rgba(0, 0, 0, 0.76)',
    touchAction: 'none',
  };

  const contentWrapStyle: React.CSSProperties = {
    position: 'absolute',
    top: '50%',
    left: 0,
    right: 0,
    transform: 'translateY(-50%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: railInsetX,
    paddingRight: railInsetX,
    gap: 10,
  };

  const progressBarContainerStyle: React.CSSProperties = {
    width: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    height: listHeight,
    borderRadius: 999,
    overflow: 'hidden',
  };

  const progressBarStyle: React.CSSProperties = {
    width: '100%',
    height: progress + '%',
    backgroundColor: '#fff',
    transition: 'height 300ms ease',
  };

  const scrollContainerStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: thumbGap,
    alignItems: 'center',
    justifyContent: 'center',
  };

  return (
    <div style={containerStyle}>
      <div style={contentWrapStyle}>
        <div style={progressBarContainerStyle}>
          <div style={progressBarStyle} />
        </div>
        <div style={scrollContainerStyle}>
        {items.map((item, i) => {
          const isActive = i === currentIndex;

          const thumbStyle: React.CSSProperties = {
            flexShrink: 0,
            width: thumbSize,
            height: thumbSize,
            borderRadius: 8,
            overflow: 'hidden',
            border: isActive ? '2px solid #fff' : '2px solid transparent',
            cursor: 'pointer',
            opacity: isActive ? 1 : 0.6,
            transition: 'border-color 200ms, opacity 200ms',
            position: 'relative',
            transform: 'translateZ(0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          };

          const mediaFrameStyle: React.CSSProperties = {
            width: visibleThumbSize,
            height: visibleThumbSize,
            borderRadius: 6,
            overflow: 'hidden',
            backgroundColor: '#222',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          };

          return (
            <div
              key={item.id + '-' + i}
              style={thumbStyle}
              onPointerDown={() => {
                onThumbnailTap(i);
                onInteraction();
              }}
            >
              <div style={mediaFrameStyle}>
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
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
}

export { CarouselStrip };
export type { CarouselStripProps };
