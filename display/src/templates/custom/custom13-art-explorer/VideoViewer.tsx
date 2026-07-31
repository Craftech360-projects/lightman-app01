import type { PlaylistItem } from '@/lib/types';
import { VideoPlayer } from '@/components/core/VideoPlayer';
import { EASE, FONT_HEADING } from './tokens';
import { BackButton } from './ViewerChrome';

// ==========================================
// VideoViewer — clean immersive video playback.
//   No transport bar: the clip autoplays fullscreen and the only affordance is
//   Back. Shown 'contain' so nothing is cropped (unlike the attract loop's
//   edge-to-edge cover). When the clip ends we hand the visitor back to the
//   grid rather than leaving a frozen last frame on screen.
//   Playback robustness (autoplay-policy fallback, freeze/stall recovery) comes
//   from the shared kiosk VideoPlayer.
// ==========================================

export interface VideoViewerProps {
  item: PlaylistItem;
  scale: number;
  audioEnabled?: boolean;
  onBack: () => void;
  onActivity: () => void;
}

function titleFromItem(item: PlaylistItem): string {
  const m = (item.metadata || {}) as Record<string, unknown>;
  for (const key of ['caption', 'title', 'name', 'contentName']) {
    const v = m[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

export function VideoViewer(props: VideoViewerProps) {
  const { item, scale, audioEnabled, onBack, onActivity } = props;
  const title = titleFromItem(item);
  const S = (n: number) => Math.round(n * scale);

  return (
    <div
      style={{ position: 'absolute', inset: 0, backgroundColor: '#0B0B0D', overflow: 'hidden' }}
      onPointerDown={onActivity}
    >
      <VideoPlayer
        src={item.url}
        fit="contain"
        backgroundColor="#0B0B0D"
        muted={!audioEnabled}
        volume={100}
        loop={false}
        autoPlay
        onEnded={onBack}
      />

      <BackButton scale={scale} onBack={onBack} />

      {/* Caption sits bottom-left over a soft scrim — matches the PhotoViewer. */}
      {title && (
        <div style={{
          position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 4,
          // Left padding clears the bottom-left Back arrow.
          padding: `${S(56)}px ${S(40)}px ${S(34)}px ${S(108)}px`,
          background: 'linear-gradient(to top, rgba(11,11,13,0.72), rgba(11,11,13,0))',
          textAlign: 'left', pointerEvents: 'none',
          transition: `opacity 240ms ${EASE}`,
        }}>
          <span style={{
            ['--app-font-family' as string]: FONT_HEADING,
            color: '#fff', fontSize: S(30), fontWeight: 600,
            letterSpacing: '-0.01em', lineHeight: 1.15,
          }}>{title}</span>
        </div>
      )}
    </div>
  );
}
