# custom07-osc — COM/Serial Trigger Support

**Date:** 2026-08-03
**Status:** Design approved, pending implementation

## Problem

The `custom07-osc` template declares `inputSource: 'com' | 'osc'` in its config
type but only implements the OSC path. A device configured for COM never
enables a listener and is silently dead.

`OscTriggerTemplate.tsx:46-49`:

```tsx
useOscTrigger({
  enabled: cfg.inputSource === 'osc',   // COM devices never enable the listener
  onTrigger: triggerVideo,
});
```

`useOscTrigger` compounds this — it reacts only to `osc:trigger` payloads and
ignores `button:press`, which is what the serial bridge emits for COM.

The agent side is already complete. `agent/src/services/serialBridge.ts:234-238`
maps serial characters to hardware events and broadcasts them on the same local
WebSocket (`ws://127.0.0.1:3402`) the OSC path already uses:

| Character | Event |
|-----------|-------|
| `*` | `monophone:pickup` |
| `#` | `monophone:hangup` |
| `1`–`9` | `button:press` with `buttonId` |

No agent changes are required. The gap is entirely in the display template.

`custom09-multi-trigger` already solved the equivalent problem with
`display/src/hooks/useSignalTrigger.ts`, which handles both payload families and
tags each with its source. That hook is the basis for this work.

## Design

### 1. `useSignalTrigger` — forward handset events

Extend the callback signature to include an event kind:

```ts
export type SignalSource = 'osc' | 'com';
export type SignalKind = 'value' | 'pickup' | 'hangup';

onSignal: (signal: string, source: SignalSource, kind: SignalKind) => void;
```

Mapping from the local WS payloads:

| Payload | signal | source | kind |
|---------|--------|--------|------|
| `osc:message` | `String(value)` | `osc` | `value` |
| `button:press` | `String(buttonId)` | `com` | `value` |
| `monophone:pickup` | `"*"` | `com` | `pickup` |
| `monophone:hangup` | `"#"` | `com` | `hangup` |

The explicit `kind` keeps handset events structurally distinct from signal
values rather than relying on the literal characters `*` and `#` never
colliding with a configured signal value. This is the only change to a file
shared with another template.

### 2. `custom09-multi-trigger` — one-line guard

`handleSignal` gains an early return for any `kind !== 'value'`, so handset
events cannot reach its `signalMap` or its master start/stop matching. All
other behavior is untouched.

Without this guard the collision risk is small but real: a `startSignal`
configured as `"*"` would begin firing on handset pickup.

### 3. `OscTriggerTemplate` — swap the hook

Replace `useOscTrigger` with `useSignalTrigger`, enabled when `inputSource` is
either `'osc'` or `'com'`. Handler logic:

- `kind === 'hangup'` → stop playback, return to idle, clear the `blockedRef`
  latch. No-op when nothing is playing.
- `kind === 'pickup'` → play.
- `kind === 'value'` → play when the source matches the configured
  `inputSource`, and for COM when the signal matches `comSignal` if set, or is
  any digit when unset.

The existing `blockedRef` re-entrancy latch and the `ended` handler are
retained as-is.

### 4. `types.ts` — one optional field

Add to `OscTriggerConfig`:

```ts
comSignal?: string;  // COM digit that triggers; unset = any digit
```

`useOscTrigger.ts` remains in the tree. Nothing else imports it, but removing
it is out of scope for this change.

## Decisions and rationale

Every open question was resolved toward failing softly, because the target
hardware is unverified.

**Any digit when `comSignal` is unset, specific digit when set.** A strict
configured-digit-only rule means a button box wired to send a digit nobody
configured looks dead on site. The permissive default works out of the box; the
config narrows it when the controller is shared.

**`#` stops playback but does not disarm.** The alternative — hangup disarms,
pickup re-arms, mirroring custom09's master gate — models a physical interlock
where buttons are dead while the handset is down. It was rejected because a
missed or out-of-order `#` would leave the kiosk unresponsive until someone
sent a `*`, with no on-site diagnosis available. Stop-only costs at most one
spurious play in the same failure case.

On genuinely handset-gated hardware, stop-only still behaves correctly for all
in-order signal sequences; the two designs diverge only on a button press
arriving while the handset is down, which such hardware would not produce.

## Assumption on record

**b-av02's COM hardware is unverified** — button box versus handset is unknown.
This design does not depend on the answer, but the answer would change one
thing: if wiring inspection shows the buttons are physically gated behind the
handset, adding the disarming gate (hangup disarms, pickup re-arms) is a
contained change to the template's handler and the `armedRef`/`isArmed` pattern
in `MultiTriggerTemplate.tsx:38-65` is the reference implementation.

Revisit when someone can inspect the b-av02 wiring.

## Testing

`display/` has no test framework — no test runner in `package.json`, no test
script, and no test files. Standing one up is not in scope for this change and
would be a significant side effect of a small fix.

The signal-routing logic is the part that warrants testing: the combinations of
`kind`, `source`, and `comSignal` set versus unset, plus hangup-while-idle.
Verification will therefore be manual against a device, and the routing logic
will be kept as a small pure function so it is testable without a DOM once a
harness exists.

Introducing a test framework for `display/` is worth raising separately.

## Files touched

| File | Change |
|------|--------|
| `display/src/hooks/useSignalTrigger.ts` | Add `SignalKind`, forward pickup/hangup |
| `display/src/templates/custom/custom09-multi-trigger/MultiTriggerTemplate.tsx` | Guard `kind !== 'value'` |
| `display/src/templates/custom/custom07-osc/OscTriggerTemplate.tsx` | Swap hook, handle three kinds |
| `display/src/templates/custom/custom07-osc/types.ts` | Add `comSignal?: string` |
