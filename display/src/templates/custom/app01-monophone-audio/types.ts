/**
 * APP 01 — Monophone Audio
 *
 * The audio-only sibling of custom09-multi-trigger. Identical signal handling,
 * no picture: the screen stays black for the whole life of the app and the only
 * thing a trigger changes is what is coming out of the speaker (or handset).
 *
 * Signal mapping is unchanged from custom09:
 *   - OSC: a single address (e.g. "/play") whose integer argument selects the
 *     clip — value 1 plays the audio mapped to signal "1", value 2 → "2", etc.
 *   - COM (serial): a digit 0–9 from the controller selects the matching clip.
 *
 * A new signal interrupts the current clip and switches immediately. When a clip
 * ends, the line goes silent.
 *
 * Signal 0 — unless a clip is explicitly mapped to it — always stops playback
 * and returns to silence, gated or not. Sensors and relay controllers drop to 0
 * on release, and that means "nothing selected".
 *
 * A held input (a sensor re-sending its value while a visitor stands there)
 * plays its clip once per activation: repeats neither restart the running clip
 * nor replay it after it ends. The same signal after a quiet gap is a fresh
 * trigger and restarts its clip from the beginning — including the clip already
 * sounding, so pressing a button again replays it from the top.
 * `repeatWindowMs` is what separates the two cases.
 *
 * Optional master gate: a "start" (pickup) signal arms the per-clip triggers and
 * starts the looping default audio; a "hang" (stop) signal cuts playback and
 * disarms again.
 *
 * There is no idle image, no ready image and no fit setting — the three visual
 * knobs custom09 carries have nothing to act on here.
 */

export interface MonophoneAudioClip {
  id: string;
  signal: string;     // OSC integer value or serial digit, as a string ("1", "2", …).
                      // "0" is reserved for stop unless a clip claims it here.
  label?: string;     // optional human-readable label
  audioUrl: string;
}

export interface MonophoneAudioMaster {
  enabled: boolean;       // when true, clips only play after a start signal
  startSignal: string;    // signal value that arms the per-clip triggers
  stopSignal: string;     // "hang" signal value that stops playback & disarms

  // Optional independent input source for start/stop, so the master gate can
  // use a different medium than the clip triggers (e.g. OSC start/stop with
  // COM clip selection). Defaults to the app's inputSource when unset.
  inputSource?: 'com' | 'osc';
  oscAddress?: string;    // master OSC address (when master uses OSC + clips use COM)
  oscPort?: number;       // master OSC UDP port
  oscHost?: string;       // master OSC bind host (default "0.0.0.0")
}

export interface MonophoneAudioConfig {
  instanceId: string;
  templateType: 'app01-monophone-audio';
  deviceId: string;
  name?: string;

  // Input source
  inputSource: 'com' | 'osc';

  // OSC settings (single address + integer value selects the clip)
  oscAddress?: string;           // e.g. "/play"
  oscPort?: number;              // UDP port the agent OSC bridge binds
  oscHost?: string;              // bind host, default "0.0.0.0"

  // Master start/hang gate — a "main trigger" arms the per-clip triggers;
  // a "hang" signal stops playback and disarms until the next start signal.
  // When disabled (or no start signal set), the app is always armed.
  masterTrigger?: MonophoneAudioMaster;

  // Audio clips — each mapped to a signal
  audios?: MonophoneAudioClip[];

  // Default audio — loops after a start signal, until a clip triggers (gated mode)
  defaultAudioUrl?: string;

  // Seconds to wait after the start (pickup) signal before the default audio
  // begins — the time a visitor needs to raise the handset to their ear.
  // 0 / unset starts it immediately. Per pickup: once the wait has elapsed it
  // stays elapsed until the next hang, so a clip ending mid-call does not
  // re-impose it. Only the default audio waits; triggered clips still play at once.
  defaultAudioDelaySec?: number;

  // How long (ms) an identical signal on the same channel is treated as the
  // same activation still being held, rather than a new press. Inside the
  // window the repeat is ignored; after it, the signal restarts its clip from
  // the beginning even if that clip is still playing.
  //
  // Default 400 — short enough that a deliberate second press always gets
  // through, long enough to swallow the character burst some serial
  // controllers emit for one press. Raise it for a sensor or latching relay
  // that streams its value continuously (the symptom is a clip that keeps
  // restarting while the visitor is present); 3000 restores the old
  // behaviour. Capped at 10000.
  repeatWindowMs?: number;

  // Playback volume, 0–100 (default 100)
  volume?: number;
}
