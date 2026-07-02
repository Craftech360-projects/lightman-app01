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

/** Runtime config passed from the admin editor (all optional). */
export interface GlobalMapConfig {
  readonly idleTimeoutMs?: number;
  readonly [key: string]: unknown;
}
