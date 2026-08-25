"""Split each location's callout into its individual cards.

`partition-portrait-svg.py` answers "which location does this path belong to"
and writes `data-callout="<id>"`. This script answers the next question — "which
*card* of that location, and what role does it play" — and writes:

    data-card="<id>-<n>"   card index within the location, nearest pin first
    data-part="line"       leader line running from the pin to the card
    data-part="frame"      the card's white outline
    data-part="ink"        badge, company text, country highlight

That is everything the reveal animation needs: `data-card` drives the stagger
(one card after another rather than all at once) and `data-part` drives the
three stages within a card (line draws, frame arrives, ink fades up).

Cards are ordered nearest-pin-first so the stagger reads as information flowing
outward from the point the visitor is holding.

Run in place:

    python scripts/annotate-callout-cards.py \
        src/templates/custom/custom10-wipro-global-map/svg/portrait.svg

Idempotent: any existing data-card / data-part is stripped before retagging, so
re-running after a change to the artwork is safe.
"""
import re
import sys
from collections import defaultdict

from portraitpins import load_pins
from svgpath import attr, bbox, endpoints

PINS = load_pins()

PATH = sys.argv[1]
DRY_RUN = '--dry-run' in sys.argv[2:]

# Stroke colours used by callout chrome. A card outline is the white one; the
# leader line is the dark one. Both are unfilled — no map feature ever is.
FRAME_STROKE = 'white'
LINE_STROKES = ('#231F20', 'black')

src = open(PATH, encoding='utf-8').read()

# Strip a previous run's tags so this script can be re-run over its own output.
src = re.sub(r'\sdata-(?:card|part)="[^"]*"', '', src)

CALLOUT_PATH = re.compile(r'<path\b([^>]*?)/?>')


def gap(box, pt):
    """Distance from a point to a bounding box (0 if the point is inside)."""
    dx = max(box[0] - pt[0], 0.0, pt[0] - box[2])
    dy = max(box[1] - pt[1], 0.0, pt[1] - box[3])
    return (dx * dx + dy * dy) ** 0.5


def box_gap(a, b):
    """Distance between two bounding boxes (0 if they overlap)."""
    dx = max(a[0] - b[2], 0.0, b[0] - a[2])
    dy = max(a[1] - b[3], 0.0, b[1] - a[3])
    return (dx * dx + dy * dy) ** 0.5


# ---- Pass 1: collect every tagged path, with its geometry and its role ----
parts = []          # index in match order -> dict
frames_by_id = defaultdict(list)

for i, m in enumerate(CALLOUT_PATH.finditer(src)):
    a = m.group(1)
    owner = attr(a, 'data-callout')
    if not owner:
        continue
    d = attr(a, 'd')
    bb = bbox(d) if d else None
    if bb is None:
        continue
    fill, stroke = attr(a, 'fill'), attr(a, 'stroke')

    if fill is None and stroke == FRAME_STROKE:
        role = 'frame'
    elif fill is None and stroke in LINE_STROKES:
        role = 'line'
    else:
        role = 'ink'

    rec = {'span': m.span(), 'attrs': a, 'owner': owner, 'bbox': bb, 'role': role}
    parts.append(rec)
    if role == 'frame':
        frames_by_id[owner].append(rec)

missing = [k for k in PINS if k not in frames_by_id]
if missing:
    raise SystemExit('no card outline found for: %s' % ', '.join(missing))

# ---- Pass 2: index each location's cards, nearest pin first ----
for owner, frames in frames_by_id.items():
    frames.sort(key=lambda r: gap(r['bbox'], PINS[owner]))
    for n, rec in enumerate(frames):
        rec['card'] = n

# ---- Pass 3: attach every line and ink path to its nearest card ----
# A card can sit a long way from its own pin, and two cards of the same location
# can sit side by side, so proximity to the *card outline* is what decides —
# never proximity to the pin, which would split a card's own text across cards.
#
# Lines get their own rule. Where a location has several cards the leader lines
# form a tree: a trunk out to the pin and an L-shaped branch per card. A branch
# is drawn as one elbow, so its bounding box spans every card it passes — USA's
# three boxes overlap each other almost exactly, and box proximity hands two
# lines to one card and none to another. What actually identifies a branch is
# the single endpoint that lands on a card edge; the other end dies on the
# shared spine. So pick the (endpoint, card) pair that are nearest each other.
for rec in parts:
    if rec['role'] == 'frame':
        continue
    frames = frames_by_id[rec['owner']]

    if rec['role'] == 'line':
        ep = endpoints(attr(rec['attrs'], 'd'))
        if ep:
            nearest = min(
                ((f, gap(f['bbox'], pt)) for f in frames for pt in ep),
                key=lambda t: t[1],
            )[0]
            rec['card'] = nearest['card']
            continue

    nearest = min(frames, key=lambda f: box_gap(f['bbox'], rec['bbox']))
    rec['card'] = nearest['card']

# ---- Pass 4: rewrite ----
out = []
cursor = 0
for rec in parts:
    s, e = rec['span']
    out.append(src[cursor:s])
    out.append('<path data-card="%s-%d" data-part="%s"%s/>' % (
        rec['owner'], rec['card'], rec['role'], rec['attrs'].rstrip('/')))
    cursor = e
out.append(src[cursor:])
result = ''.join(out)

per_id = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
for rec in parts:
    per_id[rec['owner']][rec['card']][rec['role']] += 1

print('tagged %d callout paths across %d locations' % (len(parts), len(per_id)))
for k in sorted(per_id, key=lambda k: -len(per_id[k])):
    cards = per_id[k]
    detail = '  '.join(
        '#%d(%s)' % (n, '/'.join('%s:%d' % (r, cards[n][r])
                                 for r in ('line', 'frame', 'ink') if cards[n][r]))
        for n in sorted(cards))
    print('  %-12s %d card(s)   %s' % (k, len(cards), detail))

if DRY_RUN:
    print('\n(dry run — nothing written)')
else:
    open(PATH, 'w', encoding='utf-8').write(result)
    print('\nwrote', PATH)
