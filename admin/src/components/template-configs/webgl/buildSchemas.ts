// ==========================================
// Per-build content schemas for WebGL (unity-webgl) apps
// ==========================================
//
// Each hosted WebGL build declares the exact set of content it exposes for
// editing in the admin panel. The WebglConfig editor reads the schema for the
// selected build and renders a tailored form (media pickers + text/number/etc.).
// Saved values live in the app config under `content: { <key>: <value> }` and
// are served to the running build by GET /api/apps/:id/webgl-content.
//
// TO ADD A REAL BUILD:
//   1. Drop the build under builds/<buildId>/ on the server (see builds/README.md).
//   2. Add an entry here keyed by that same <buildId>, listing its fields.
//   3. Agree the field `key` names with the Unity dev — the build fetches content
//      by those keys (e.g. content["background"], content["title"]).
// No other admin code changes are needed — the editor is fully schema-driven.

export type WebglFieldType =
  | 'image'
  | 'video'
  | 'audio'
  | 'file'
  | 'text'
  | 'textarea'
  | 'number'
  | 'color'
  | 'boolean';

export interface WebglField {
  /** Stable key the Unity build reads from the content JSON. */
  key: string;
  /** Human label shown in the admin editor. */
  label: string;
  type: WebglFieldType;
  /** Optional helper text under the field. */
  help?: string;
}

export interface WebglFieldGroup {
  title: string;
  fields: WebglField[];
}

export interface WebglBuildSchema {
  buildId: string;
  /** Friendly name shown in the build selector. */
  title: string;
  description?: string;
  /** Content fields, optionally organised into labelled groups. */
  groups: WebglFieldGroup[];
}

// ------------------------------------------------------------------
// Registry — keyed by buildId (folder name under builds/)
// ------------------------------------------------------------------
export const WEBGL_BUILD_SCHEMAS: Record<string, WebglBuildSchema> = {
  // No builds registered yet. Add one entry per hosted build, keyed by buildId.

  // ---- EXAMPLE of a real, content-driven build (commented out) ----
  // 'cat-garden': {
  //   buildId: 'cat-garden',
  //   title: 'Cat Garden',
  //   description: 'Interactive garden scene with editable backdrop and copy.',
  //   groups: [
  //     {
  //       title: 'Visuals',
  //       fields: [
  //         { key: 'background', label: 'Background Image', type: 'image', help: '1920×1080 recommended' },
  //         { key: 'introVideo', label: 'Intro Video', type: 'video' },
  //         { key: 'accentColor', label: 'Accent Colour', type: 'color' },
  //       ],
  //     },
  //     {
  //       title: 'Copy',
  //       fields: [
  //         { key: 'title', label: 'Title', type: 'text' },
  //         { key: 'subtitle', label: 'Subtitle', type: 'textarea' },
  //         { key: 'idleSeconds', label: 'Idle Reset (seconds)', type: 'number' },
  //         { key: 'soundEnabled', label: 'Sound Enabled', type: 'boolean' },
  //       ],
  //     },
  //   ],
  // },
};

export function getWebglBuildSchema(buildId: string | undefined | null): WebglBuildSchema | null {
  if (!buildId) return null;
  return WEBGL_BUILD_SCHEMAS[buildId] ?? null;
}

/** Build ids that have a registered schema — used to populate the selector. */
export function knownBuildIds(): string[] {
  return Object.keys(WEBGL_BUILD_SCHEMAS);
}
