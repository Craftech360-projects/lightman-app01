/**
 * CUSTOM 09 — Multi-Video Trigger App
 *
 * Plays one of N videos based on an incoming hardware signal. Each video is
 * mapped to a signal value:
 *   - OSC: a single address (e.g. "/play") whose integer argument selects the
 *     video — value 1 plays the video mapped to signal "1", value 2 → "2", etc.
 *   - COM (serial): a digit 0–9 from the controller selects the matching video.
 *
 * A new signal interrupts the current video and switches immediately.
 * When a video ends, it returns to the idle image.
 *
 * Signal 0 — unless a video is explicitly mapped to it — always stops playback
 * and returns to idle, gated or not. Sensors and relay controllers drop to 0
 * on release, and that means "nothing selected".
 *
 * A held input (a sensor re-sending its value while a visitor stands there)
 * plays its video once per activation: repeats neither restart the running
 * video nor replay it after it ends. The same signal after a quiet gap is a
 * fresh trigger and restarts its video from the beginning — including the
 * video already on screen, so pressing a button again replays it from the top.
 * `repeatWindowMs` is what separates the two cases.
 *
 * Optional master gate: a "start" signal arms the per-video triggers and a
 * "hang" (stop) signal interrupts playback and disarms again — letting an
 * external controller switch the whole app on/off via the same input source.
 *
 * Sibling of custom07-osc (single-video trigger), and shares its idle content
 * options — single image, slideshow, looping video, or generated GIF.
 */

import type { IdleSlideshowImage, IdleSlideshowTransition } from '@/components/core/IdleSlideshow';

export type { IdleSlideshowImage, IdleSlideshowTransition };

export interface MultiTriggerVideo {
  id: string;
  signal: string;     // OSC integer value or serial digit, as a string ("1", "2", …).
                      // "0" is reserved for stop unless a video claims it here.
  label?: string;     // optional human-readable label
  videoUrl: string;
}

export interface MultiTriggerMaster {
  enabled: boolean;       // when true, videos only play after a start signal
  startSignal: string;    // signal value that arms the per-video triggers
  stopSignal: string;     // "hang" signal value that stops playback & disarms

  // Optional independent input source for start/stop, so the master gate can
  // use a different medium than the video triggers (e.g. OSC start/stop with
  // COM video selection). Defaults to the app's inputSource when unset.
  inputSource?: 'com' | 'osc';
  oscAddress?: string;    // master OSC address (when master uses OSC + videos use COM)
  oscPort?: number;       // master OSC UDP port
  oscHost?: string;       // master OSC bind host (default "0.0.0.0")
}

export interface MultiTriggerConfig {
  instanceId: string;
  templateType: 'custom09-multi-trigger';
  deviceId: string;
  name?: string;

  // Input source
  inputSource: 'com' | 'osc';

  // OSC settings (single address + integer value selects the video)
  oscAddress?: string;           // e.g. "/play"
  oscPort?: number;              // UDP port the agent OSC bridge binds
  oscHost?: string;              // bind host, default "0.0.0.0"

  // Master start/hang gate — a "main trigger" arms the per-video triggers;
  // a "hang" signal stops playback and disarms until the next start signal.
  // When disabled (or no start signal set), the app is always armed.
  masterTrigger?: MultiTriggerMaster;

  // Videos — each mapped to a signal
  videos?: MultiTriggerVideo[];

  // Seconds to wait after the start (pickup) signal before the default ("ready")
  // media begins — the time a visitor needs to raise the handset to their ear.
  // 0 / unset starts it immediately, and the idle content holds the screen for
  // the gap. Per pickup: once elapsed it stays elapsed until the next hang, so a
  // trigger video ending mid-call does not re-impose it. Only the default media
  // waits; triggered videos still play at once.
  readyMediaDelaySec?: number;

  // How long (ms) an identical signal on the same channel is treated as the
  // same activation still being held, rather than a new press. Inside the
  // window the repeat is ignored; after it, the signal restarts its video from
  // the beginning even if that video is still playing.
  //
  // Default 400 — short enough that a deliberate second press always gets
  // through, long enough to swallow the character burst some serial
  // controllers emit for one press. Raise it for a sensor or latching relay
  // that streams its value continuously (the symptom is a video stuck at
  // 0:00 while the visitor is present); 3000 restores the old behaviour.
  // Capped at 10000.
  repeatWindowMs?: number;

  // Display
  idleImageUrl?: string;         // image shown when idle (idleMode absent/'image')
  idleVideoLoopUrl?: string;     // looping muted video shown when idle (idleMode === 'video-loop')
  idleGifUrl?: string;           // final rendered GIF shown when idle (idleMode === 'gif')
  readyMediaUrl?: string;        // image or video shown after a start signal, until a video triggers (gated mode)
  fit?: 'cover' | 'contain';     // video fit (default 'cover')

  // Which idle content to render. Absent/'image' = the legacy single-image
  // behaviour, so existing devices are unaffected. Same shape and semantics as
  // custom07-osc — 'gif' may point at an MP4 on configs written before the
  // video-loop/gif split, and is rendered as a <video> in that case.
  idleMode?: 'image' | 'slideshow' | 'video-loop' | 'gif';

  // Idle slideshow (idleMode === 'slideshow') — images cycle while idle, stop
  // when a video plays, and restart from the first image on return to idle.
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
    generatedFromUrls?: string[];  // admin-only; snapshot of the source URLs the last generation used
    generatedFromDelayMs?: number; // admin-only; snapshot of delayMs the last generation used
  };

  // Idle screen fallback (when no idle image is set)
  idle?: {
    enabled: boolean;
    imageUrl?: string;
    videoUrl?: string;
    timeout?: number;
  };
}
