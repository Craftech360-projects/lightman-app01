import { useRef, useMemo, useEffect, useLayoutEffect } from 'react';
import gsap from 'gsap';
import TimelineEntry from './TimelineEntry';
import { useTimelineData } from '../../context/TimelineDataContext';
import { ANIMATION } from '../../constants/animation';
import { Sector } from '../../types';
import type { SectorConfig } from '../../types';
import { SECTOR_CONFIGS } from '../../data/sectors';

const SCROLL_PADDING = 60;

export interface StemConfig {
  xCenter: number;
  color: string;
  sectorId?: string;
  topY?: number;
}

interface SectorTimelineProps {
  sector: SectorConfig;
  dandelionSize: number;
  decadeRange?: { startYear: number; endYear: number } | null;
  stems?: StemConfig[];
  visibleSectorIds?: string[];
  overrideCenterY?: number;
  initialDecade?: string | null;
  onDecadeChange?: (decade: string) => void;
}

export default function SectorTimeline({
  sector,
  dandelionSize,
  decadeRange = null,
  stems,
  visibleSectorIds,
  overrideCenterY,
  initialDecade = null,
  onDecadeChange,
}: SectorTimelineProps) {
  const { data } = useTimelineData();
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const contentRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const isViewAll = sector.id === Sector.ViewAll;

  const sectorColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const d of data.dandelions) map[d.sector.id] = d.sector.color;
    for (const s of SECTOR_CONFIGS) { if (!map[s.id]) map[s.id] = s.color; }
    return map;
  }, [data.dandelions]);

  const filteredMilestones = useMemo(
    () =>
      data.milestones
        .filter((m) => {
          const sectorMatch = visibleSectorIds
            ? visibleSectorIds.includes(m.sectorId)
            : (isViewAll || m.sectorId === sector.id);
          const decadeMatch = !decadeRange || (m.year >= decadeRange.startYear && m.year < decadeRange.endYear);
          return sectorMatch && decadeMatch;
        })
        .sort((a, b) => a.year - b.year),
    [data.milestones, sector.id, isViewAll, decadeRange, visibleSectorIds],
  );

  const dandelionCenterY = overrideCenterY ??
    (ANIMATION.sectorTransition.dandelionMove.targetY + dandelionSize / 2);

  const effectiveStems: StemConfig[] = useMemo(
    () => stems ?? [{ xCenter: 540, color: sector.color }],
    [stems, sector.color],
  );

  const stemBySector = useMemo(() => {
    const map: Record<string, StemConfig> = {};
    for (const stem of effectiveStems) {
      if (stem.sectorId) map[stem.sectorId] = stem;
    }
    return map;
  }, [effectiveStems]);

  const entryRefs = useRef<(HTMLDivElement | null)[]>([]);
  const animTlRef = useRef<gsap.core.Timeline | null>(null);
  const fadeTop = dandelionSize / 2;
  const maskGradient = `linear-gradient(to bottom, transparent 0%, black ${fadeTop}px, black 100%)`;

  // Before paint: kill old animation, reset scroll, hide stems + entries
  useLayoutEffect(() => {
    animTlRef.current?.kill();
    animTlRef.current = null;

    // Reset scroll to top
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }

    // Hide stems
    const validLines = lineRefs.current.filter(Boolean);
    if (validLines.length > 0) {
      gsap.set(validLines, { scaleY: 0, transformOrigin: 'top center' });
    }

    // Hide entries below the screen
    const validEntries = entryRefs.current.filter(Boolean);
    if (validEntries.length > 0) {
      gsap.set(validEntries, { opacity: 0, y: 1200 });
    }
  }, [sector.id]);

  // After paint: animate stem grows → entries ride up
  useEffect(() => {
    const startDelay = ANIMATION.sectorTransition.dandelionMove.duration;
    const validLines = lineRefs.current.filter(Boolean);
    const validEntries = entryRefs.current.filter(Boolean);

    const tl = gsap.timeline({ delay: startDelay });
    animTlRef.current = tl;

    // 1. Stem grows from dandelion center to bottom
    if (validLines.length > 0) {
      tl.to(validLines, {
        scaleY: 1,
        duration: 0.6,
        ease: 'power1.out',
      });
    }

    // 2. After stem reaches bottom, entries slide up along the stem
    if (validEntries.length > 0) {
      tl.to(validEntries, {
        opacity: 1,
        y: 0,
        duration: 0.8,
        stagger: 0.12,
        ease: 'power2.out',
      }, '>');
    }

    return () => {
      tl.kill();
    };
  }, [sector.id]);

  // Scroll to initialDecade milestone on sector change
  useEffect(() => {
    if (!initialDecade || !contentRef.current) return;

    requestAnimationFrame(() => {
      if (!contentRef.current) return;
      const idx = filteredMilestones.findIndex(m => m.decade === initialDecade);
      if (idx <= 0) return;
      const entryEls = contentRef.current.querySelectorAll('[data-milestone]');
      const target = entryEls[idx] as HTMLElement | undefined;
      if (target) {
        target.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    });
  }, [sector.id, filteredMilestones]);

  // Report current decade based on scroll position
  useEffect(() => {
    const el = contentRef.current;
    if (!el || !onDecadeChange) return;

    const handleScroll = () => {
      const viewportCenter = el.scrollTop + el.clientHeight / 3;
      const entries = el.querySelectorAll('[data-milestone]');
      let closestDecade = '';
      let closestDist = Infinity;
      entries.forEach((entry) => {
        const htmlEntry = entry as HTMLElement;
        const dist = Math.abs(htmlEntry.offsetTop - viewportCenter);
        if (dist < closestDist) {
          closestDist = dist;
          closestDecade = htmlEntry.dataset.decade ?? '';
        }
      });
      if (closestDecade) onDecadeChange(closestDecade);
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => el.removeEventListener('scroll', handleScroll);
  }, [onDecadeChange, sector.id]);

  return (
    <div ref={wrapperRef} style={{ position: 'absolute', inset: 0 }}>
      {/* Vertical stem */}
      {effectiveStems.map((stem, si) => (
        <div
          key={si}
          ref={(el) => { lineRefs.current[si] = el; }}
          style={{
            position: 'absolute',
            left: stem.xCenter,
            top: stem.topY ?? dandelionCenterY,
            bottom: 0,
            width: 3,
            marginLeft: -1.5,
            background: `linear-gradient(180deg, ${stem.color} 0%, ${stem.color}66 80%, transparent 100%)`,
            zIndex: 2,
            transform: 'scaleY(0)',
            transformOrigin: 'top center',
          }}
        />
      ))}

      {/* All milestones — scrollable */}
      <div
        ref={contentRef}
        style={{
          position: 'absolute',
          top: dandelionCenterY,
          left: 0,
          right: 0,
          bottom: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
          padding: `${dandelionSize / 2 + 30}px ${SCROLL_PADDING}px 0`,
          zIndex: 20,
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
          WebkitOverflowScrolling: 'touch',
          touchAction: 'pan-y',
          maskImage: maskGradient,
          WebkitMaskImage: maskGradient,
        }}
      >
        {filteredMilestones.map((milestone, i) => {
          const stem = stemBySector[milestone.sectorId];
          return (
            <div
              key={milestone.id}
              ref={(el) => { entryRefs.current[i] = el; }}
              data-milestone
              data-decade={milestone.decade}
            >
              <TimelineEntry
                milestone={milestone}
                color={sectorColorMap[milestone.sectorId] ?? sector.color}
                isFocused={true}
                stemXCenter={stem?.xCenter}
              />
            </div>
          );
        })}

        <div style={{ height: 200, flexShrink: 0 }} />
      </div>
    </div>
  );
}
