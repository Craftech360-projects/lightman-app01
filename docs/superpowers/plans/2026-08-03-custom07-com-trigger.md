# custom07-osc COM/Serial Trigger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make COM/serial input actually work in the `custom07-osc` single-video trigger template, which currently advertises `inputSource: 'com'` but only listens for OSC.

**Architecture:** Extend the shared `useSignalTrigger` hook to forward monophone handset events (`*`/`#`) alongside the signal values it already handles, tagging each with an explicit `kind`. Guard the existing `custom09-multi-trigger` consumer against the new event kinds. Swap `custom07-osc` from `useOscTrigger` to `useSignalTrigger` and route the three kinds to play/stop. Agent side needs no changes — it already emits these events.

**Tech Stack:** React 19, TypeScript 5, Vite 7. No test framework in `display/`.

**Spec:** `docs/superpowers/specs/2026-08-03-custom07-com-trigger-design.md`

## Global Constraints

- **No test framework exists in `display/`.** `package.json` has no test runner, no test script, no test files. Do not add one — it is explicitly out of scope per the spec. Verification is `npm run build` (which runs `tsc -b`) plus the manual checks each task specifies.
- **Do not modify anything under `agent/`.** The serial bridge already emits every event this work consumes.
- **Keep `display/src/hooks/useOscTrigger.ts` in the tree.** After Task 3 nothing imports it. Removing it is out of scope.
- **Typography rule (CLAUDE.md):** headings use Cabinet Grotesk, body copy uses General Sans. No task here adds visible text, so no task should introduce a font declaration.
- **Branch:** `testing`. Commit per task.

## File Structure

| File | Responsibility | Task |
|------|----------------|------|
| `display/src/hooks/useSignalTrigger.ts` | Local-WS listener; normalizes hardware payloads to `(signal, source, kind)` | 1 |
| `display/src/templates/custom/custom09-multi-trigger/MultiTriggerTemplate.tsx` | Existing consumer; must ignore non-`value` kinds | 2 |
| `display/src/templates/custom/custom07-osc/types.ts` | Config type; gains `comSignal` | 3 |
| `display/src/templates/custom/custom07-osc/comRouting.ts` | **New.** Pure signal→action routing, isolated so it is testable without a DOM | 3 |
| `display/src/templates/custom/custom07-osc/OscTriggerTemplate.tsx` | Swaps hook, applies routing decision to the video element | 3 |

Routing logic is split into its own file rather than inlined in the template
because it is the part of this change worth testing, and the spec commits to
keeping it testable once a harness exists. It is a pure function with no React
or DOM dependency.

---

### Task 1: Forward handset events from `useSignalTrigger`

**Files:**
- Modify: `display/src/hooks/useSignalTrigger.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `SignalKind = 'value' | 'pickup' | 'hangup'` (exported type) and a
  changed callback signature
  `onSignal: (signal: string, source: SignalSource, kind: SignalKind) => void`.
  Tasks 2 and 3 both depend on these exact names.

- [ ] **Step 1: Add the `SignalKind` type and extend the callback signature**

Replace the type exports and the `opts` signature. The existing
`SignalSource` export stays as-is.

```ts
export type SignalSource = 'osc' | 'com';
export type SignalKind = 'value' | 'pickup' | 'hangup';

export function useSignalTrigger(opts: {
  enabled: boolean;
  onSignal: (signal: string, source: SignalSource, kind: SignalKind) => void;
}) {
```

- [ ] **Step 2: Widen the payload type and forward the two handset events**

In the `ws.onmessage` handler, the parsed `payload` type must allow the
monophone event types. Replace the message-handling block with:

```ts
const msg = JSON.parse(e.data) as {
  type?: string;
  payload?: { type?: string; value?: unknown; buttonId?: number };
};
if (msg.type !== 'hardware:event' || !msg.payload) return;
const p = msg.payload;
if (p.type === 'osc:message' && p.value !== undefined && p.value !== null) {
  onSignalRef.current(String(p.value), 'osc', 'value');
} else if (p.type === 'button:press' && p.buttonId !== undefined && p.buttonId !== null) {
  onSignalRef.current(String(p.buttonId), 'com', 'value');
} else if (p.type === 'monophone:pickup') {
  onSignalRef.current('*', 'com', 'pickup');
} else if (p.type === 'monophone:hangup') {
  onSignalRef.current('#', 'com', 'hangup');
}
```

- [ ] **Step 3: Update the hook's doc comment**

The existing comment documents only two payload types. Replace the mapping
list so it covers all four:

```
 *   OSC  → { type: 'osc:message', value }      → (String(value),    'osc', 'value')
 *   COM  → { type: 'button:press', buttonId }  → (String(buttonId), 'com', 'value')
 *   COM  → { type: 'monophone:pickup' }        → ('*',              'com', 'pickup')
 *   COM  → { type: 'monophone:hangup' }        → ('#',              'com', 'hangup')
 *
 * `kind` separates handset events from signal values so consumers can't
 * confuse a literal '*' or '#' with a configured signal value.
```

- [ ] **Step 4: Verify the build still passes**

Run: `cd display && npm run build`
Expected: PASS.

**The compiler does not catch the stale consumer.** In TypeScript a callback
taking fewer parameters is assignable to one taking more, so custom09's
two-arg `handleSignal` remains a valid three-arg callback — `kind` is silently
dropped. Verified: `npx tsc -b --force` exits 0 with Task 1 applied and Task 2
not yet written.

This makes Task 2 **more** important, not less: until the guard is added,
custom09 receives `'*'` and `'#'` as ordinary signal values and will match them
against `signalMap` and `startSignal`/`stopSignal`. There is no build error to
remind anyone. Do not skip Task 2 on the grounds that the build is green.

- [ ] **Step 5: Commit**

```bash
git add display/src/hooks/useSignalTrigger.ts
git commit -m "feat(display): forward monophone handset events from useSignalTrigger

Adds an explicit SignalKind ('value' | 'pickup' | 'hangup') so consumers can
distinguish handset pickup/hangup from signal values, rather than relying on
the literal characters * and # never colliding with a configured value.

Breaks the custom09 consumer's callback arity; fixed in the next commit."
```

---

### Task 2: Guard `custom09-multi-trigger` against non-value kinds

**Files:**
- Modify: `display/src/templates/custom/custom09-multi-trigger/MultiTriggerTemplate.tsx:104-134`

**Interfaces:**
- Consumes: `SignalKind` from Task 1.
- Produces: nothing new. This task restores the build to green.

- [ ] **Step 1: Import the type**

The file already imports `useSignalTrigger` on line 4. Extend it:

```tsx
import { useSignalTrigger, type SignalKind } from '@/hooks/useSignalTrigger';
```

- [ ] **Step 2: Add the guard as the first statement in `handleSignal`**

`handleSignal` currently begins at line 104 with
`const signal = String(raw).trim();`. Change the signature and add the guard
before it:

```tsx
const handleSignal = useCallback((raw: string, source: 'osc' | 'com', kind: SignalKind) => {
    // Handset pickup/hangup are not signal values — this template maps values
    // to videos and would otherwise match '*' or '#' against a configured
    // startSignal or signalMap entry.
    if (kind !== 'value') return;

    const signal = String(raw).trim();
```

Leave the rest of the function body unchanged, including its dependency
array — `kind` is a parameter, not a captured value, so the array does not
change.

- [ ] **Step 3: Verify the build passes**

Run: `cd display && npm run build`
Expected: PASS. The arity mismatch from Task 1 Step 4 is resolved and no new
type errors appear.

- [ ] **Step 4: Manual regression check on custom09**

This task touches a working template, so confirm it still works before moving on.

Run the dev server: `cd display && npm run dev`

Open a `custom09-multi-trigger` device URL (see CLAUDE.md "Display Dev Server"
for the URL form). With no hardware attached, the local WS at
`ws://127.0.0.1:3402` will not connect — that is expected and the hook retries
every 2s without throwing. What you are checking: the page renders its idle
image and the browser console shows no React or TypeScript errors. Signal
routing itself cannot be exercised without hardware or the agent running.

- [ ] **Step 5: Commit**

```bash
git add display/src/templates/custom/custom09-multi-trigger/MultiTriggerTemplate.tsx
git commit -m "fix(display): ignore handset event kinds in custom09-multi-trigger

Restores the build after the useSignalTrigger signature change. Without this
guard a startSignal configured as '*' would begin firing on handset pickup."
```

---

### Task 3: Wire COM input into `custom07-osc`

**Files:**
- Create: `display/src/templates/custom/custom07-osc/comRouting.ts`
- Modify: `display/src/templates/custom/custom07-osc/types.ts`
- Modify: `display/src/templates/custom/custom07-osc/OscTriggerTemplate.tsx`

**Interfaces:**
- Consumes: `SignalKind`, `SignalSource`, and the three-arg callback from Task 1.
- Produces: `decideAction(...)` returning `'play' | 'stop' | 'ignore'` — the
  routing decision, exported for future testing.

- [ ] **Step 1: Add `comSignal` to the config type**

In `types.ts`, add the field to `OscTriggerConfig` directly below the
`inputSource` line, with its semantics documented:

```ts
  // COM settings (when inputSource === 'com')
  // Which serial digit triggers the video. Unset means any digit 1-9 triggers.
  // Set it to pin the trigger to one button on a shared controller.
  comSignal?: string;
```

- [ ] **Step 2: Create the pure routing function**

Create `display/src/templates/custom/custom07-osc/comRouting.ts`:

```ts
import type { SignalKind, SignalSource } from '@/hooks/useSignalTrigger';

export type TriggerAction = 'play' | 'stop' | 'ignore';

/**
 * Decides what an incoming hardware signal should do in the single-video
 * trigger app. Pure — no React, no DOM — so it can be tested directly.
 *
 *   hangup ('#')  → stop  (the caller no-ops this when nothing is playing)
 *   pickup ('*')  → play
 *   value         → play when the source matches the configured input and,
 *                   for COM, the digit matches comSignal (any digit if unset)
 */
export function decideAction(opts: {
  signal: string;
  source: SignalSource;
  kind: SignalKind;
  inputSource: 'com' | 'osc';
  comSignal?: string;
}): TriggerAction {
  const { signal, source, kind, inputSource, comSignal } = opts;

  if (kind === 'hangup') return 'stop';
  if (kind === 'pickup') return 'play';

  // kind === 'value' — only accept from the configured medium.
  if (source !== inputSource) return 'ignore';

  if (source === 'osc') return 'play';

  // COM: match the configured digit, or any digit 1-9 when unconfigured.
  const want = String(comSignal ?? '').trim();
  const got = signal.trim();
  if (want !== '') return got === want ? 'play' : 'ignore';
  return /^[1-9]$/.test(got) ? 'play' : 'ignore';
}
```

- [ ] **Step 3: Swap the hook in the template**

In `OscTriggerTemplate.tsx`, replace the `useOscTrigger` import on line 4:

```tsx
import { useSignalTrigger, type SignalKind, type SignalSource } from '@/hooks/useSignalTrigger';
import { decideAction } from './comRouting';
```

- [ ] **Step 4: Add a stop handler beside the existing trigger handler**

`triggerVideo` (lines 30-43) stays exactly as it is. Add below it:

```tsx
  // ---- Stop handler (handset hangup) ----
  // No-op when nothing is playing: a stray or out-of-order '#' must not leave
  // the app in a state that needs another signal to recover.
  const stopVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video || !blockedRef.current) return;

    video.pause();
    video.currentTime = 0;
    blockedRef.current = false;
    setIsPlaying(false);
    setStatus('idle');
  }, [setStatus]);
```

- [ ] **Step 5: Replace the `useOscTrigger` call with routed signal handling**

Replace the whole `useOscTrigger({...})` block (lines 45-49) with:

```tsx
  // ---- Listen for OSC or COM triggers from agent (via local WS on port 3402) ----
  const handleSignal = useCallback((signal: string, source: SignalSource, kind: SignalKind) => {
    const action = decideAction({
      signal,
      source,
      kind,
      inputSource: cfg.inputSource,
      comSignal: cfg.comSignal,
    });
    if (action === 'play') triggerVideo();
    else if (action === 'stop') stopVideo();
  }, [cfg.inputSource, cfg.comSignal, triggerVideo, stopVideo]);

  useSignalTrigger({
    enabled: cfg.inputSource === 'osc' || cfg.inputSource === 'com',
    onSignal: handleSignal,
  });
```

- [ ] **Step 6: Verify the build passes**

Run: `cd display && npm run build`
Expected: PASS with no type errors.

Note: `useOscTrigger.ts` now has zero importers. It stays in the tree per the
Global Constraints — do not delete it, and do not expect a build error from
its being unused.

- [ ] **Step 7: Manual check against a device**

The routing logic cannot be exercised without the agent running, so this is
the real verification step.

On the b-av02 kiosk (`192.168.10.104`, template `custom07-osc` — see the
Device Inventory in CLAUDE.md; SSH access is documented there under Access):

1. Set the device's app config `inputSource` to `com`, leaving `comSignal`
   unset.
2. Trigger the hardware. Confirm a button press (any digit 1-9) starts the
   video, and that the video returns to the idle image when it ends on its own.
3. If the hardware has a handset: confirm `*` starts the video and `#` stops it
   mid-playback and returns to the idle image.
4. Press `#` while already idle. Confirm nothing happens and the app still
   responds to the next trigger — this is the failure mode the stop-only design
   was chosen to avoid.
5. Set `comSignal` to one digit and confirm only that digit triggers.

Record what the hardware turned out to be — button box or handset. The spec
carries this as an open assumption and it should be resolved here.

- [ ] **Step 8: Commit**

```bash
git add display/src/templates/custom/custom07-osc/
git commit -m "feat(display): support COM/serial input in custom07-osc

The template declared inputSource: 'com' | 'osc' but only ever enabled an OSC
listener, so COM-configured devices were silently dead. Swaps useOscTrigger for
useSignalTrigger and routes value/pickup/hangup to play/stop.

Routing is a pure function in comRouting.ts so it stays testable once display/
has a test harness.

Hangup stops playback but does not disarm: a dropped '#' costs one spurious
play rather than an unresponsive kiosk."
```

---

### Task 4: Update the spec's open assumption

**Files:**
- Modify: `docs/superpowers/specs/2026-08-03-custom07-com-trigger-design.md`

**Interfaces:**
- Consumes: the hardware finding from Task 3 Step 7.
- Produces: nothing. Documentation only.

Do this task only after Task 3 Step 7 has actually been run against hardware.
If the device was unreachable, skip this task and say so explicitly rather
than marking it done.

- [ ] **Step 1: Replace the "Assumption on record" section with the finding**

Rewrite the section to state what b-av02 actually is. If it is a button box,
note that the handset path is untested in production and that pickup/hangup
handling is dormant. If it is a handset, note that the stop-only decision is
now validated against real hardware, and whether the buttons proved to be
gated behind the handset — because if they are, the disarming-gate upgrade
described in the spec becomes worth reconsidering.

- [ ] **Step 2: Commit**

```bash
git add docs/superpowers/specs/2026-08-03-custom07-com-trigger-design.md
git commit -m "docs: record b-av02 COM hardware finding in custom07 spec"
```

---

## Deferred

- **No test framework in `display/`.** `comRouting.ts` is written as a pure
  function specifically so `decideAction` can be covered the day a harness
  exists. The cases worth writing: each `kind`; source mismatch; `comSignal`
  set versus unset; a non-digit COM value; hangup-while-idle handled by the
  caller. Worth raising separately — it affects every template, not just this one.
- **`useOscTrigger.ts` is now dead code.** Zero importers after Task 3.
  Deleting it is a trivial follow-up, deliberately excluded here to keep this
  change reviewable.
