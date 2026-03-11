# APP 01 — Monophone Audio Player

~26 installations across 12 museum zones.

## What it does
No screen, or screen shows static artwork. User picks up a physical handset, 1-second delay, audio story plays. Put handset down, audio stops, resets. Supports single-story (one monophone = one story) or multi-story (physical buttons to select between stories on the same handset).

## Files
- `MonophoneAudioTemplate.tsx` — Single-story monophone template
- `ButtonAudioTemplate.tsx` — Multi-button story selection template
- `installations.ts` — Registry of all AV installations using this template
- `types.ts` — Re-exported config types
- `index.ts` — Barrel exports

## Config options
- `mode`: `single` or `multi`
- `delay`: startup delay in seconds (default 1s)
- `loop`: whether story auto-replays or waits for re-pickup
- `welcomeMessage`: optional intro audio before button selection (multi mode)
