# custom11-computers: make two-person mode the only mode

## Background

The "Chronicle of Innovation" scrolling banner template (`custom11-computers`)
already has a fully-built two-person interaction mode: a second visitor
touching the banner far from the first splits it into two independently
scrolling halves, each with its own info bubble, which silently re-merge once
both go idle for `idleMergeSec`. The engine lives in `useZones.ts` and is
wired into `ComputersTemplate.tsx`.

It currently ships **off by default**, gated by a `multiUser` config boolean
(admin checkbox "Enable two-person mode", default `false`). This is the
"single-user" banner: one shared scrolling track, CSS-animated, no splitting.

The ask: fold the two-person behavior into the standard banner — there should
no longer be a single-user variant to opt out of. The banner always supports
two simultaneous visitors.

## Scope confirmation

Investigated whether "multi-user" referred to anything in `agent/` (the
kiosk daemon) or the admin/server auth layer — it does not. The only
multi-user feature in this codebase is this display-template interaction
mode. `agent/` and `server/` are untouched by this change.

## Change

Remove the `multiUser` flag entirely. The zone-split engine (`useZones`)
already treats `disabled` as its only gate and is otherwise agnostic to how
that gate is computed — no split-engine logic changes, only its enablement
condition.

### Files

1. **`display/src/templates/custom/custom11-computers/types.ts`**
   Remove `multiUser?: boolean` from `ComputersConfig`. Keep `idleMergeSec?:
   number` — still meaningful, now always in effect (update its doc comment
   to drop the "only used when multiUser is on" qualifier).

2. **`display/src/templates/custom/custom11-computers/ComputersTemplate.tsx`**
   Remove the `multiUser` derivation (currently reads `cfg.multiUser === true`
   or `?multiUser=1` in the URL) and every conditional gated on it:
   - `useZones({ disabled: !multiUser || !shouldScroll, ... })` → `disabled: !shouldScroll`
   - `splitActive = multiUser && shouldScroll && ...` → drop `multiUser &&`
   - `onPointerDown`: `if (!multiUser || !shouldScroll) return;` → `if (!shouldScroll) return;`
   - `renderBanner('solo', multiUser && shouldScroll ? zoneEngine.mergedOffset : null)` → drop `multiUser &&`
   - Update the two comments referencing `multiUser` (near `useZones` call,
     near the merged-banner render) to stop describing it as conditional.

3. **`useZones.ts`** — no change.

4. **`admin/src/components/template-configs/Custom11ComputersConfig.tsx`**
   Remove the `checkboxField('multiUser', 'Enable two-person mode')` control
   and the `{multiUser && (...)}` wrapper around the `idleMergeSec` field —
   make `idleMergeSec` unconditionally rendered.

5. **`admin/src/pages/AppEditorPage.tsx`**
   Drop `multiUser: false` from the `custom11-computers` default config
   object (line ~337).

6. **`display/src/preview/ComputersPreview.tsx`**
   Drop the `if (q.get('multiUser') === '1') cfg.multiUser = true;` override.

### Not touched

- `agent/`, `server/` — confirmed no multi-user concept exists there.
- `REVERT-multiuser.md` and the `PRE-MULTIUSER-SNAPSHOT` git stash — left in
  place per explicit instruction, even though they describe reverting to a
  state this change moves further away from.
- No regression test file for this feature exists in the repo (searched for
  `multiUser` across `*.test.ts`/`*.test.tsx` — no hits), so there is nothing
  to invert or delete on the test side.

### Data compatibility

Existing saved app configs with `multiUser: false` (or `true`) in the
database become inert — `ComputersConfig` allows unknown keys
(`[key: string]: unknown`), so no migration is needed. The key is simply no
longer read.

## Testing

- Manual: load `custom11-computers` locally via
  `http://localhost:3403/display/preview?preview=computers`, verify the
  banner splits on two simultaneous distant touches/clicks without any query
  param, and re-merges after `idleMergeSec`.
- Confirm the admin config editor for this template no longer shows a
  two-person-mode checkbox, and that `idleMergeSec` is always visible.
- Confirm `npm run build` / typecheck passes in both `display/` and `admin/`
  after the `multiUser` field removal (no other file should reference it).
