"""Pin coordinates, read from the TypeScript file the app itself uses.

`data/portraitPins.ts` is the single source of truth for where the 15 markers
sit. The build scripts route callout parts by distance from those pins, so a
second hand-copied table here would be a silent way for the tagging to drift
away from what the app draws.
"""
import os
import re

PINS_TS = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    '..', 'src', 'templates', 'custom', 'custom10-wipro-global-map',
    'data', 'portraitPins.ts',
)

_ENTRY = re.compile(
    r"\{\s*id:\s*'([^']+)',\s*x:\s*(-?[\d.]+),\s*y:\s*(-?[\d.]+)\s*\}"
)


def load_pins(path=PINS_TS):
    src = open(path, encoding='utf-8').read()
    # Only the portraitPins array — the file also carries scalar constants.
    body = src[src.index('portraitPins'):]
    pins = {m.group(1): (float(m.group(2)), float(m.group(3)))
            for m in _ENTRY.finditer(body)}
    if len(pins) != 15:
        raise SystemExit('expected 15 pins in %s, found %d' % (path, len(pins)))
    return pins
