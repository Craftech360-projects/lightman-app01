// ==========================================
// custom11-computers — config
// ==========================================

/** One image (or media page) inside a hotspot section. */
export interface ComputerHotspotItem {
  /** media URL (e.g. /storage/...) */
  url: string;
  /** caption shown under the image, e.g. "Wipro series 86 Brochure" */
  caption?: string;
  /** content library id (admin bookkeeping) */
  contentId?: string;
}

/** A tab/pill in the info bubble, e.g. "Brochure", "Advertisements". */
export interface ComputerHotspotSection {
  id: string;
  label: string;
  items: ComputerHotspotItem[];
}

/** Content for one "+" marker on the banner. */
export interface ComputerHotspot {
  /** which plus icon this belongs to — index into data/hotspots.ts (0..37, left-to-right) */
  index: number;
  /** computer name shown bottom-right of the bubble, e.g. "WIPRO SERIES 86" */
  title: string;
  sections: ComputerHotspotSection[];
}

export interface ComputersConfig {
  templateType?: 'custom11-computers';
  /** horizontal scroll speed in px/sec (default 60) */
  speed?: number;
  /** scroll direction (default 'left') */
  direction?: 'left' | 'right';
  /** fill color behind/around the banner (default '#606AA5', the SVG's own bg) */
  backgroundColor?: string;
  /** per-computer info bubble content, keyed by plus-icon index */
  hotspots?: ComputerHotspot[];
  /** seconds of inactivity before an open bubble closes and scrolling resumes (default 30) */
  bubbleTimeoutSec?: number;
  // Configs are stored as free-form JSON — allow unknown keys.
  [key: string]: unknown;
}
