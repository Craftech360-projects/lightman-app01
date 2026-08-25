import type { OscTriggerConfig } from '../../custom07-osc/types';

// ==========================================
// custom10-wipro-global-map — types
// ==========================================

/** Business category ids (map to the badge icons + legend). */
export type CategoryId =
  | 'aerospace'
  | 'hydraulic-cylinder'
  | 'wipro-water'
  | 'industrial-automation'
  | 'additive-manufacturing';

export interface Category {
  readonly id: CategoryId;
  readonly label: string;
  /** Icon URL (imported svg) — null when the asset is not yet provided. */
  readonly icon: string | null;
}

/** Side the callout sits relative to its marker. */
export type CalloutAnchor = 'left' | 'right' | 'top' | 'bottom';

export interface GlobalLocation {
  readonly id: string;
  /** Country / city label, e.g. "USA". */
  readonly label: string;
  /** Marker centre in Map.svg viewBox coordinates (0 0 702.24 362.77). */
  readonly marker: { readonly x: number; readonly y: number };
  /** Categories operating at this site (drives the callout icons). */
  readonly categories: readonly CategoryId[];
  /** Company / entity names shown in the callout. */
  readonly companies: readonly string[];
  /** Top-left of the callout card in the same viewBox coordinates. */
  readonly callout: {
    readonly x: number;
    readonly y: number;
    readonly anchor: CalloutAnchor;
  };
}

/**
 * Runtime config passed from the admin editor (all optional).
 *
 * The trigger fields are inherited wholesale from custom07-osc rather than
 * re-declared, so the photo slot's config shape stays identical to the
 * single-video trigger app it copies. Everything they mean there they mean
 * here — the only difference is that the media lands in the photo frame instead
 * of filling the screen. `custom07-osc`'s own `instanceId` / `templateType` /
 * `deviceId` / `inputSource` are dropped, since those either belong to that
 * template or, in `inputSource`'s case, are optional here (absent means COM).
 */
export interface GlobalMapConfig
  extends Partial<Omit<OscTriggerConfig, 'instanceId' | 'templateType' | 'deviceId'>> {
  readonly idleTimeoutMs?: number;

  /**
   * How long the same trigger keeps counting as one activation still being held.
   * Needed here and not in custom07 because a signal arriving mid-playback
   * toggles back to idle: without the window, one bouncing press would start the
   * video and immediately stop it. Defaults to 400ms.
   */
  readonly repeatWindowMs?: number;

  readonly [key: string]: unknown;
}
