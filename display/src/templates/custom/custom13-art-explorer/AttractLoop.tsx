import type { PlaylistItem, TransitionType } from '@/lib/types';
import { MediaStage } from '@/components/interactive/MediaStage';
import { StageTransition } from '@/components/interactive/StageTransition';
import { T, FONT_HEADING, FONT_BODY } from './tokens';

// ==========================================
// AttractLoop — idle auto-play surface.
//   Reuses MediaStage in 'attract' mode, which already solves the hard parts:
//   tall-image auto-scroll, the four-way robust video auto-advance, and PDF/TIFF
//   auto-scroll. Advancing the visible set is owned by the parent via onComplete.
//
//   The item's title (and category eyebrow) overlays the bottom on a scrim, in
//   the same treatment the PhotoViewer and VideoViewer use — so a photo, a video
//   and a document all name themselves here exactly as they do once opened.
//   MediaStage keeps `hideCaption`: its own caption block sits BELOW the media
//   and would shrink the edge-to-edge frame, and it only draws for stills, not
//   video. Drawing it here instead makes every media type behave the same.
// ==========================================

export interface AttractLoopProps {
  item: PlaylistItem | null;
  cycle: number;                 // bump to restart the same/looping media
  backgroundColor: string;
  imageDurationSec: number;
  documentScrollSpeed?: number;
  videoLoop: boolean;
  reducedMotion: boolean;
  scale: number;
  transition: TransitionType;
  transitionMs: number;
  onComplete: () => void;
}

function titleFromItem(item: PlaylistItem): string {
  const m = (item.metadata || {}) as Record<string, unknown>;
  for (const key of ['caption', 'title', 'name', 'contentName', 'documentCaption']) {
    const v = m[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function eyebrowFromItem(item: PlaylistItem): string {
  const c = ((item.metadata || {}) as Record<string, unknown>).category;
  return typeof c === 'string' && c.trim() ? c.trim() : '';
}

export function AttractLoop(props: AttractLoopProps) {
  const {
    item, cycle, backgroundColor, imageDurationSec, documentScrollSpeed,
    videoLoop, reducedMotion, scale, transition, transitionMs, onComplete,
  } = props;

  const S = (n: number) => Math.round(n * scale);
  const key = (item ? item.id : 'none') + ':' + cycle;
  const title = item ? titleFromItem(item) : '';
  const eyebrow = item ? eyebrowFromItem(item) : '';

  // Stills are deliberately NOT filled (no `fillImages`): objectFit:'cover'
  // crops whatever doesn't match the screen's aspect ratio, which on a 16:9
  // wall silently cut 19–23% off the height of ordinary photographs. Artwork
  // must be shown whole, so images fit ('contain') exactly as the PhotoViewer
  // shows them — the theme ground fills the remainder. Tall document scans are
  // unaffected: MediaStage routes those to its full-width auto-pan instead.
  return (
    <div style={{ position: 'absolute', inset: 0, backgroundColor }}>
      <StageTransition
        contentKey={key}
        transition={reducedMotion ? 'none' : transition}
        durationMs={transitionMs}
      >
        {/* Media and title cross-fade together, so the name never lands on the
            outgoing artwork mid-transition. */}
        <div style={{ position: 'absolute', inset: 0 }}>
          <MediaStage
            key={key}
            item={item}
            mode="attract"
            backgroundColor={backgroundColor}
            imageDurationSec={imageDurationSec}
            documentScrollSpeed={documentScrollSpeed}
            audioEnabled={false}
            videoLoop={videoLoop}
            reducedMotion={reducedMotion}
            onComplete={onComplete}
            fullBleed
            hideCaption
            documentBackgroundColor={T.surface}
          />

          {(eyebrow || title) && (
            <div style={{
              position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 4,
              // Bottom padding sets how far the title sits above the screen edge;
              // trimmed from 40 so the caption rides lower in the frame.
              padding: `${S(72)}px ${S(48)}px ${S(20)}px ${S(48)}px`,
              background: T.captionScrim,
              display: 'flex', flexDirection: 'column', gap: S(6),
              pointerEvents: 'none',
            }}>
              {eyebrow && (
                <div style={{
                  ['--app-font-family' as string]: FONT_BODY,
                  color: 'rgba(255,255,255,0.82)', fontSize: S(13), fontWeight: 600,
                  letterSpacing: '0.16em', textTransform: 'uppercase',
                }}>{eyebrow}</div>
              )}
              {title && (
                <div style={{
                  ['--app-font-family' as string]: FONT_HEADING,
                  color: '#fff', fontSize: S(34), fontWeight: 600,
                  letterSpacing: '-0.01em', lineHeight: 1.15,
                }}>{title}</div>
              )}
            </div>
          )}
        </div>
      </StageTransition>
    </div>
  );
}
