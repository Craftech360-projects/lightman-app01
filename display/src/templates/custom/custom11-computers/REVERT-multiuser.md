# Reverting the two-person (multiUser) feature

Added on branch `testing`, on top of commit `912dce9`.

## What it does

Two fingers down on opposite halves **at the same moment** splits the screen
into two fixed halves. Each half scrolls independently, has its own info
bubble, and neither person can block the other. When both go idle, one half
runs 3% faster until the gap closes and they merge back into one banner —
no jump, no cut, no zoom.

The divider is a fixed 50/50 and never moves while the split lasts.

## Fastest revert: just turn it off

The feature is **off by default**. `cfg.multiUser` must be `true` (or
`?multiUser=1` in the URL) for anything to change. With it off the banner
renders exactly as before — one CSS-animated track, verified by a regression
test that checks the track count, the animation name, and that two distant
touches do *not* split the screen.

So if it misbehaves on the kiosk, **do nothing to the code** — just make sure
the app's config does not set `multiUser`.

## Full code revert

Everything from this feature lives in these files:

| File | Change |
|---|---|
| `useZones.ts` | **new** — delete it |
| `ComputersTemplate.tsx` | modified |
| `types.ts` | added `multiUser`, `idleMergeSec` |
| `../../preview/ComputersPreview.tsx` | reads config overrides from the URL |

A snapshot of the tree from immediately before this work is in the git stash:

```
stash@{0}   PRE-MULTIUSER-SNAPSHOT
```

To restore that exact state:

```bash
git checkout -- display/src/templates/custom/custom11-computers/ComputersTemplate.tsx \
                display/src/templates/custom/custom11-computers/types.ts \
                display/src/preview/ComputersPreview.tsx
rm display/src/templates/custom/custom11-computers/useZones.ts
git stash apply 'stash@{0}'    # note the quotes — PowerShell eats {0}
```

`git stash apply` (not `pop`) leaves the snapshot in place, so it can be
applied more than once.

**Do not** `git checkout .` or `git stash pop` blindly — the same working tree
also carries unrelated in-progress work on `custom10-wipro-global-map`, and the
snapshot deliberately includes it.

## What must still work after a revert

The previous session's work on this template is *not* part of this feature and
must survive any revert:

- the pinned "Chronicle of Innovation" title panel with the transparent PNG
- the pinned legend row
- moving dots in both pinned overlays
- year labels not clipped by the title panel
- `svg/computers-nodots.svg` (untracked, 5.7 MB, generated) — **keep it**
