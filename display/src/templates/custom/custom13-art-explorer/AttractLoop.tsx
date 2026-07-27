import type { PlaylistItem } from '@/lib/types';
import { MediaStage } from '@/components/interactive/MediaStage';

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
      />
    </div>
  );
}
