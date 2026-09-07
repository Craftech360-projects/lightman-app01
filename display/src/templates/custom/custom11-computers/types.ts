// ==========================================
// custom11-computers — config
//
// Computer names, categories and material-type sections are HARDCODED in
// data/computers.ts. The admin config below only carries per-computer uploaded
// media (keyed by computer id, then by section label) and per-category bubble
// colours.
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

/** A resolved tab/pill in the info bubble, e.g. "Brochure". Built at runtime
 *  by merging a hardcoded section label with admin-uploaded items. */
export interface ComputerHotspotSection {
  id: string;
  label: string;
  items: ComputerHotspotItem[];
}

/** Resolved content for one "+" marker (built at runtime, passed to InfoBubble). */
export interface ComputerHotspot {
  /** which plus icon this belongs to — index into data/hotspots.ts (0..37) */
  index: number;
  /** computer name shown in the bubble, e.g. "WIPRO SERIES 86" */
  title: string;
  /** category label (drives the bubble colour) */
  category?: string;
  sections: ComputerHotspotSection[];
  /** Lutron BACnet object instance for this artifact's light. Carried through
   *  from ComputerContent so the open/close handlers can drive the fixture —
   *  undefined means this computer has no light and nothing is sent. */
  signal?: number;
}

/** Admin-supplied content for one hardcoded computer, keyed by computer id. */
export interface ComputerContent {
  /** override the hardcoded default marker (index into data/hotspots.ts); an
   *  array places the same computer on several markers; omit to use the default */
  marker?: number | number[];
  /** uploaded media keyed by section label (matches data/computers.ts) */
  images?: Record<string, ComputerHotspotItem[]>;
  /** Lutron signal number — used directly as the BACnet object instance for
   *  this artifact's light. Taken from the Lutron points list. Omit if the
   *  computer has no dedicated fixture. */
  signal?: number;
}

export interface ComputersConfig {
  templateType?: 'custom11-computers';
  /** horizontal scroll speed in px/sec (default 60) */
  speed?: number;
  /** scroll direction (default 'left') */
  direction?: 'left' | 'right';
  /** fill color behind/around the banner (default '#606AA5', the SVG's own bg) */
  backgroundColor?: string;
  /** per-computer uploaded media, keyed by hardcoded computer id */
  content?: Record<string, ComputerContent>;
  /** bubble colour per category label (overrides DEFAULT_CATEGORY_COLORS) */
  categoryColors?: Record<string, string>;
  /** seconds of inactivity before an open bubble closes and scrolling resumes (default 30) */
  bubbleTimeoutSec?: number;
  /** open a computer's info bubble by itself when nobody has touched the banner
   *  for a while, so a passer-by sees what a tap would do (default true).
   *  While two people have the screen split each half does this on its own
   *  clock, from the computers visible in that half. */
  autoBubble?: boolean;
  /** shortest / longest wait between self-opening bubbles on an untouched
   *  banner, in seconds (both default 5). Set them apart to draw the wait at
   *  random from the range instead of running to a fixed beat. This gap applies
   *  only while nobody is using the banner — see autoBubbleQuietSec. */
  autoBubbleMinSec?: number;
  autoBubbleMaxSec?: number;
  /** how long after a visitor's last touch attract mode stays out of the way,
   *  in seconds (default 60). Deliberately much longer than the idle gap: a
   *  card opening on its own soon after someone has been tapping reads as the
   *  wall interrupting them. Counted per half while the screen is split, so
   *  one person's touches only hold cards off their own side.
   *
   *  Worth knowing against idleMergeSec: with the defaults (60s quiet vs a 30s
   *  rejoin) two idle halves have normally merged back into one banner before
   *  a card could open in either of them, and the merged banner's own attract
   *  timer takes over. Raise idleMergeSec (or lower this) to see cards open in
   *  a split. */
  autoBubbleQuietSec?: number;
  /** how long a self-opened bubble stays up if nobody touches it, in seconds
   *  (default 12). Touching it hands over to bubbleTimeoutSec. */
  autoBubbleDwellSec?: number;
  /** whether a self-opened bubble also lights its computer's fixture, exactly
   *  as a tapped one does (default true). Set false to keep the lights
   *  answering only to people — an unattended banner otherwise switches a
   *  fixture on and off every half-minute, all day. */
  autoBubbleLight?: boolean;
  /** allow two people to use the banner at once: a second touch far from the
   *  first splits the screen into two independently scrolling zones, which
   *  rejoin once both go idle (default false) */
  multiUser?: boolean;
  /** seconds both zones must be idle before they start converging back into
   *  one banner (default 30). Only used when multiUser is on. */
  idleMergeSec?: number;
  // Configs are stored as free-form JSON — allow unknown keys.
  [key: string]: unknown;
}
