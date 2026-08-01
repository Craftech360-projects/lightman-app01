import type { IdleConfig, PlaylistItem, TransitionType } from '@/lib/types';

// ==========================================
// custom13-art-explorer — config
// ==========================================
// A richer, editorial revamp of app06-media-browser. Config is a superset of
// MediaExplorerConfig so the same admin fields keep working when an app is
// repointed from app06 to this template. Defined locally (like the other
// custom templates) rather than joining the global AnyAppConfig union.
export interface ArtExplorerConfig {
  templateType?: 'custom13-art-explorer';
  instanceId?: string;
  deviceId?: string;
  name?: string;

  playlistId: string;
  categories?: string[];             // optional category filter chips
  /** @deprecated Ignored — the ground comes from the theme in tokens.ts. */
  backgroundColor?: string;
  audioEnabled?: boolean;            // allow un-muted video audio in the viewer
  transition?: TransitionType;       // how the attract loop swaps items (default 'fade')
  transitionDuration?: number;       // ms for that swap (default 600)
  documentScrollSpeed?: number;      // px/sec auto-scroll for docs in attract; 0 disables
  documentHomeTimeoutSec?: number;   // idle secs before the doc reader returns
  gridColumns?: number;              // fixed grid column count; 0/undefined = auto
  idle?: IdleConfig;                 // off-hours / attract overlay config
  inactivityTimeout?: number;        // ms of no touch before returning to attract

  [key: string]: unknown;
}

// The three immersive detail surfaces the grid can open into.
export type ViewerKind = 'photo' | 'video' | 'reading';

// Re-exported for convenience so sub-components import from one place.
export type { PlaylistItem };
