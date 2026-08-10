/**
 * CUSTOM 07 — OSC Trigger App
 *
 * Listens for OSC signals via WebSocket bridge.
 * On trigger: plays a video. When video ends, returns to idle image.
 * Similar to monophone audio but triggered by OSC instead of COM/hardware.
 */

export type IdleSlideshowTransition =
  | 'fade'          // outgoing and incoming cross-fade, overlapping
  | 'dissolve'      // outgoing fades out to black, then incoming fades in
  | 'cut'           // instant swap
  | 'slide-left'
  | 'slide-right';

export interface IdleSlideshowImage {
  id: string;
  url: string;
}

export const IDLE_SLIDESHOW_DEFAULTS = {
  durationSec: 8,
  transition: 'fade' as IdleSlideshowTransition,
  transitionMs: 800,
};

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
  idleGifUrl?: string;           // GIF/MP4 shown when idle (idleMode === 'gif')

  // Which idle content to render. Absent/'image' = legacy single-image behaviour.
  idleMode?: 'image' | 'slideshow' | 'gif';

  // Idle slideshow (idleMode === 'slideshow') — images cycle while idle,
  // stop on trigger, and restart from the first image when the video ends.
  idleSlideshow?: {
    images: IdleSlideshowImage[];        // ordered
    durationSec?: number;                // seconds per image, shared by all (default 8)
    transition?: IdleSlideshowTransition; // default 'fade'
    transitionMs?: number;               // default 800
  };

  // Idle screen
  idle?: {
    enabled: boolean;
    imageUrl?: string;
    videoUrl?: string;
    timeout?: number;
  };
}
