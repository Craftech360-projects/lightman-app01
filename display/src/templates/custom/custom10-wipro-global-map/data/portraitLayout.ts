// ==========================================
// Portrait (1080 x 1920) layout constants
// ==========================================
// `portrait.svg` is authored on a 387 x 689 canvas — the same space the Figma
// values are given in. The shell renders that box at its native size and scales
// it with a transform, so design coordinates can be used verbatim.
//
// Scale factor to the kiosk screen: 1080 / 387 = 2.7907.

/** The design canvas dimensions (matches portrait.svg's viewBox). */
export const DESIGN_W = 387;
export const DESIGN_H = 689;

/**
 * Photo frame, supplied from Figma. `map_photo.svg` is authored at exactly
 * 194 x 128, so it maps 1:1 onto this box.
 */
export const PHOTO = { x: 155, y: 58, w: 194, h: 128 };

/**
 * Page background — the pale ocean blue the artwork sits on. Also fills the
 * sub-pixel slivers the design file leaves uncovered at its right and bottom
 * edges, which would otherwise read as black hairlines.
 */
export const BG_COLOR = '#c1d3ed';
