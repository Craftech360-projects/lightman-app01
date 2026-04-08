import { useRef, useMemo, useEffect } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import SectorTimeline from './SectorTimeline';
import type { SectorConfig } from '../../types';

/** Minimum horizontal distance (px) for a swipe to register */
const SWIPE_THRESHOLD = 50;
/** Minimum distance for velocity-based swipe detection */
const SWIPE_MIN_DISTANCE = 30;
/** Minimum velocity (px/ms) for a fast flick to register */
const SWIPE_VELOCITY_THRESHOLD = 0.3;

interface SectorDetailViewProps {
  sector: SectorConfig;
  dandelionSize: number;
  onBack: () => void;
  /** Optional decade year range for filtering milestones */
  decadeRange?: { startYear: number; endYear: number } | null;
  /** Called with -1 (prev) or 1 (next) when user swipes horizontally */
  onSwipeSector?: (direction: -1 | 1) => void;
  /** Called during horizontal drag to sync dandelion movement */
  onDragUpdate?: (dx: number, phase: 'move' | 'end') => void;
  /** Decade to start at when switching sectors (e.g. "1945") */
  initialDecade?: string | null;
  /** Called when visible decade changes */
  onDecadeChange?: (decade: string) => void;
}

export default function SectorDetailView({
  sector,
  dandelionSize,
  onBack: _onBack,
  decadeRange = null,
  onSwipeSector,
  onDragUpdate,
  initialDecade = null,
  onDecadeChange,
}: SectorDetailViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    const el = containerRef.current;
    if (!el) return;

    gsap.fromTo(el,
      { opacity: 0 },
      { opacity: 1, duration: 0.8, delay: 0.5, ease: 'power2.out' },
    );
  }, { scope: containerRef });

  // ── Horizontal swipe: content follows finger, then snaps ──
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let dragging = false;
    let locked: 'horizontal' | 'vertical' | null = null;

    const onTouchStart = (e: TouchEvent) => {
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchStartTime = Date.now();
      dragging = true;
      locked = null;
      el.style.transition = 'none';
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!dragging) return;
      const dx = e.touches[0].clientX - touchStartX;
      const dy = e.touches[0].clientY - touchStartY;

      // Lock direction after 10px of movement
      if (!locked && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
        locked = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
      }

      if (locked === 'horizontal') {
        // Dampen the drag slightly for a weighted feel
        el.style.transform = `translateX(${dx * 0.6}px)`;
        el.style.opacity = String(Math.max(0.3, 1 - Math.abs(dx) / 800));
        // Sync the dandelion movement
        onDragUpdate?.(dx, 'move');
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!dragging) return;
      dragging = false;

      const dx = e.changedTouches[0].clientX - touchStartX;
      const elapsed = Date.now() - touchStartTime;
      const velocity = elapsed > 0 ? Math.abs(dx) / elapsed : 0;

      const shouldSwipe =
        locked === 'horizontal' &&
        (Math.abs(dx) > SWIPE_THRESHOLD || (velocity > SWIPE_VELOCITY_THRESHOLD && Math.abs(dx) > SWIPE_MIN_DISTANCE));

      if (shouldSwipe) {
        // Animate off-screen in swipe direction, then trigger sector change
        const dir = dx > 0 ? -1 : 1;
        el.style.transition = 'transform 0.2s ease-out, opacity 0.2s ease-out';
        el.style.transform = `translateX(${dx > 0 ? 300 : -300}px)`;
        el.style.opacity = '0';
        // Dandelion animates out too (the sector switch will reset it)
        onDragUpdate?.(dx > 0 ? 500 : -500, 'move');
        setTimeout(() => onSwipeSector?.(dir), 200);
      } else {
        // Snap back
        el.style.transition = 'transform 0.25s cubic-bezier(0.25, 0.46, 0.45, 0.94), opacity 0.25s ease';
        el.style.transform = 'translateX(0)';
        el.style.opacity = '1';
        onDragUpdate?.(0, 'end');
      }
    };

    // Mouse drag for desktop testing
    let mouseStartX = 0;
    let mouseDown = false;

    const onMouseDown = (e: MouseEvent) => {
      mouseStartX = e.clientX;
      mouseDown = true;
    };

    const onMouseUp = (e: MouseEvent) => {
      if (!mouseDown) return;
      mouseDown = false;
      const dx = e.clientX - mouseStartX;
      if (Math.abs(dx) > SWIPE_THRESHOLD) {
        onSwipeSector?.(dx > 0 ? -1 : 1);
      }
    };

    // Keyboard left/right arrows
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') onSwipeSector?.(-1);
      if (e.key === 'ArrowRight') onSwipeSector?.(1);
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('mousedown', onMouseDown);
    el.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onSwipeSector, onDragUpdate]);

  const timelineProps = useMemo(() => ({ dandelionSize }), [dandelionSize]);

  return (
    <div
      ref={containerRef}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 20,
        opacity: 0,
        pointerEvents: 'auto',
      }}
    >
      <SectorTimeline
        sector={sector}
        dandelionSize={timelineProps.dandelionSize}
        decadeRange={decadeRange}
        initialDecade={initialDecade}
        onDecadeChange={onDecadeChange}
      />
    </div>
  );
}
