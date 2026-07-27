import type { PlaylistItem } from '@/lib/types';
import { MediaStage } from '@/components/interactive/MediaStage';
import { T } from './tokens';

// ==========================================
// AttractLoop — idle auto-play surface.
//   Reuses MediaStage in 'attract' mode, which already solves the hard parts:
//   tall-image auto-scroll, the four-way robust video auto-advance, and PDF/TIFF
//   auto-scroll. No overlay chrome — the media plays clean, edge to edge.
//   Advancing the visible set is owned by the parent via onComplete.
// ==========================================

export interface AttractLoopProps {
  item: PlaylistItem | null;
  cycle: number;                 // bump to restart the same/looping media
  backgroundColor: string;
  imageDurationSec: number;
  documentScrollSpeed?: number;
  videoLoop: boolean;
  reducedMotion: boolean;
  onComplete: () => void;
}

export function AttractLoop(props: AttractLoopProps) {
  const { item, cycle, backgroundColor, imageDurationSec, documentScrollSpeed, videoLoop, reducedMotion, onComplete } = props;

  // The attract screen is the museum's idle wall: edge-to-edge with no inset and
  // no caption chrome, so a still reads the same way a video does.
  //
  // Stills are deliberately NOT filled (no `fillImages`): objectFit:'cover'
  // crops whatever doesn't match the screen's aspect ratio, which on a 16:9
  // wall silently cut 19–23% off the height of ordinary photographs. Artwork
  // must be shown whole, so images fit ('contain') exactly as the PhotoViewer
  // shows them — the theme ground fills the remainder. Tall document scans are
  // unaffected: MediaStage routes those to its full-width auto-pan instead.
  return (
    <div style={{ position: 'absolute', inset: 0, backgroundColor }}>
      <MediaStage
        key={(item ? item.id : 'none') + ':' + cycle}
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
    </div>
  );
}
