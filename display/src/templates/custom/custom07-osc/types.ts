/**
 * CUSTOM 07 — OSC Trigger App
 *
 * Listens for OSC signals via WebSocket bridge.
 * On trigger: plays a video. When video ends, returns to idle image.
 * Similar to monophone audio but triggered by OSC instead of COM/hardware.
 */

// The slideshow itself lives in components/core so custom09-multi-trigger can
// render the same idle content. Re-exported here because this app's config
// shape is written in terms of it.
export { IDLE_SLIDESHOW_DEFAULTS } from '@/components/core/IdleSlideshow';
export type { IdleSlideshowImage, IdleSlideshowTransition } from '@/components/core/IdleSlideshow';

import type { IdleSlideshowImage, IdleSlideshowTransition } from '@/components/core/IdleSlideshow';

export interface OscTriggerConfig {
  instanceId: string;
  templateType: 'custom07-osc';
  deviceId: string;
  name?: string;

  // Input source
  inputSource: 'com' | 'osc';

  // COM settings (when inputSource === 'com')
  // Which serial digit triggers the video. Unset means any digit 1-9 triggers.
  // Set it to pin the trigger to one button on a shared controller.
  comSignal?: string;

  // OSC settings (when inputSource === 'osc')
  oscAddress?: string;           // OSC address pattern, e.g. "/b-av02"
  oscPort?: number;              // WebSocket port for OSC bridge, e.g. 8080
  oscHost?: string;              // OSC bridge host, default "127.0.0.1"

  // Content
  videoUrl?: string;             // video to play on trigger
  idleImageUrl?: string;         // image shown when idle (idleMode === 'image')
  idleVideoLoopUrl?: string;     // looping muted video shown when idle (idleMode === 'video-loop')
  idleGifUrl?: string;           // final rendered GIF shown when idle (idleMode === 'gif')

  // Which idle content to render. Absent/'image' = legacy single-image behaviour.
  // 'gif' pre-dates the video-loop/gif split and may still point at an MP4 on
  // existing configs — the display keeps rendering it as a <video> in that case
  // (see idleGifIsVideo in OscTriggerTemplate.tsx).
  idleMode?: 'image' | 'slideshow' | 'video-loop' | 'gif';

  // Idle slideshow (idleMode === 'slideshow') — images cycle while idle,
  // stop on trigger, and restart from the first image when the video ends.
  idleSlideshow?: {
    images: IdleSlideshowImage[];        // ordered
    durationSec?: number;                // seconds per image, shared by all (default 8)
    transition?: IdleSlideshowTransition; // default 'fade'
    transitionMs?: number;               // default 800
  };

  // GIF builder state (idleMode === 'gif', admin-only; not read by this
  // template — the admin panel copies the result into idleGifUrl on generate).
  idleGif?: {
    sourceImages: IdleSlideshowImage[];
    delayMs?: number;
    generatedUrl?: string;
    generatedAt?: string;
    generatedFromUrls?: string[];  // admin-only; not read by this template — snapshot of source image URLs the last generation was produced from
    generatedFromDelayMs?: number; // admin-only; not read by this template — snapshot of delayMs the last generation was produced from
  };

  // Idle screen
  idle?: {
    enabled: boolean;
    imageUrl?: string;
    videoUrl?: string;
    timeout?: number;
  };
}
