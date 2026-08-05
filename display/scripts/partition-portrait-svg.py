"""Annotate portrait.svg so each callout's parts can be shown/hidden.

Adds `data-callout="<id>"` to every path that belongs to a location's callout
card (badge, company text, leader line). Map geometry, pin markers and the
legend are left untouched so nothing can ever be erased from the artwork.
"""
import re
import sys
from collections import defaultdict

SRC = sys.argv[1]
DST = sys.argv[2]

MAP_FILLS = {'#EAEAEA', '#C1D3ED', '#F2F1F0'}

# Text/ink colours. Paths in these colours are always callout content, however
# large their bounding box — Figma merges whole paragraphs into single paths.
INK_FILLS = {'#231F20', '#3E424E', 'black'}
BAND_TOP = 352.0

# Legend card region (always visible).
LEG = (330.0, 394.0, 382.0, 452.0)

PINS = {
    'sweden': (222.96, 413.26), 'finland': (235.85, 424.61),
    'romania': (236.64, 451.06), 'canada': (10.51, 454.44),
    'germany': (202.76, 456.63), 'italy': (206.98, 472.28),
    'usa': (34.81, 476.40), 'israel': (252.30, 503.47),
    'jaipur': (325.92, 513.94), 'mexico': (17.70, 525.62),
    'maharashtra': (327.91, 531.00), 'hindupur': (336.01, 538.53),
    'bengaluru': (332.25, 542.82), 'chennai': (336.53, 547.12),
    'brazil': (102.95, 579.31),
}


TOKEN = re.compile(r'([MmLlHhVvCcSsQqTtAaZz])|(-?\d*\.?\d+(?:[eE][-+]?\d+)?)')


def bbox(d):
    """Bounding box of a path, honouring the SVG command grammar.

    A naive "every other number is an x" split is wrong: H/V take a single
    coordinate and A takes radii/flags that are not points at all, so such a
    split silently produces garbage boxes for any path using them — which is
    most text glyphs in this file.
    """
    xs, ys = [], []
    cmd = None
    args = []
    cx = cy = 0.0
    start = (0.0, 0.0)

    def flush():
        nonlocal cx, cy, start, args
        if cmd is None:
            args = []
            return
        c = cmd.upper()
        rel = cmd.islower()
        # (arity, indices within each group that are (x, y) point pairs)
        spec = {
            'M': (2, [(0, 1)]), 'L': (2, [(0, 1)]),
            'T': (2, [(0, 1)]), 'H': (1, []), 'V': (1, []),
            'C': (6, [(0, 1), (2, 3), (4, 5)]),
            'S': (4, [(0, 1), (2, 3)]), 'Q': (4, [(0, 1), (2, 3)]),
            'A': (7, [(5, 6)]), 'Z': (0, []),
        }.get(c)
        if spec is None:
            args = []
            return
        n, pts = spec
        if c == 'Z':
            cx, cy = start
            args = []
            return
        for i in range(0, len(args) - n + 1, n):
            g = args[i:i + n]
            if c == 'H':
                cx = cx + g[0] if rel else g[0]
            elif c == 'V':
                cy = cy + g[0] if rel else g[0]
            else:
                for gx, gy in pts:
                    px = cx + g[gx] if rel else g[gx]
                    py = cy + g[gy] if rel else g[gy]
                    xs.append(px)
                    ys.append(py)
                cx = cx + g[n - 2] if rel else g[n - 2]
                cy = cy + g[n - 1] if rel else g[n - 1]
            xs.append(cx)
            ys.append(cy)
            if c == 'M' and i == 0:
                start = (cx, cy)
        args = []

    for m in TOKEN.finditer(d):
        if m.group(1):
            flush()
            cmd = m.group(1)
        else:
            args.append(float(m.group(2)))
    flush()
    return (min(xs), min(ys), max(xs), max(ys)) if xs else None


def endpoints(d):
    """First and last point actually traced by a path.

    A leader line's last point sits on its pin, which is the only reliable way
    to tell which location it serves. Bounding-box corners are not good enough:
    a line ending in a vertical `V` drop has an endpoint in the middle of a box
    edge, not at a corner, and gets attributed to the wrong pin.
    """
    pts = []
    cmd = None
    args = []
    cx = cy = 0.0
    start = (0.0, 0.0)

    def flush():
        nonlocal cx, cy, start, args
        if cmd is None:
            args = []
            return
        c = cmd.upper()
        rel = cmd.islower()
        n = {'M': 2, 'L': 2, 'T': 2, 'H': 1, 'V': 1,
             'C': 6, 'S': 4, 'Q': 4, 'A': 7, 'Z': 0}.get(c)
        if n is None:
            args = []
            return
        if c == 'Z':
            cx, cy = start
            pts.append((cx, cy))
            args = []
            return
        for i in range(0, len(args) - n + 1, n):
            g = args[i:i + n]
            if c == 'H':
                cx = cx + g[0] if rel else g[0]
            elif c == 'V':
                cy = cy + g[0] if rel else g[0]
            else:
                cx = cx + g[n - 2] if rel else g[n - 2]
                cy = cy + g[n - 1] if rel else g[n - 1]
            pts.append((cx, cy))
            if c == 'M' and i == 0:
                start = (cx, cy)
        args = []

    for m in TOKEN.finditer(d):
        if m.group(1):
            flush()
            cmd = m.group(1)
        else:
            args.append(float(m.group(2)))
    flush()
    return (pts[0], pts[-1]) if pts else None


def attr(a, name):
    m = re.search(r'\b%s="([^"]*)"' % name, a)
    return m.group(1) if m else None


src = open(SRC, encoding='utf-8').read()
counts = defaultdict(int)
kept = {'map': 0, 'pin': 0, 'legend': 0, 'guide': 0}

# Character ranges covered by <mask>...</mask> and <defs>...</defs>.
DEF_SPANS = [
    (m.start(), m.end())
    for m in re.finditer(r'<(mask|defs|clipPath|pattern)\b.*?</\1>', src, re.S)
]


def in_defs(pos):
    return any(a <= pos < b for a, b in DEF_SPANS)


# Leader-line ownership, keyed by bounding box. Filled by collect_card_boxes()
# so classify() reuses the same trunk-following result rather than recomputing
# it (and getting a different answer for lines that never reach a pin).
LINE_OWNER_BY_BOX = {}


def _unfilled_strokes():
    """Every unfilled stroke path in the map band: cards and leader lines."""
    out = []
    for m in re.finditer(r'<path\b([^>]*?)/?>', src):
        if in_defs(m.start()):
            continue
        a = m.group(1)
        d = attr(a, 'd')
        stroke = attr(a, 'stroke')
        if not d or attr(a, 'fill') is not None:
            continue
        if stroke not in ('white', '#231F20', 'black'):
            continue
        bb = bbox(d)
        if not bb:
            continue
        cx, cy = (bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2
        if cy <= BAND_TOP:
            continue
        if LEG[0] <= cx <= LEG[2] and LEG[1] <= cy <= LEG[3]:
            continue
        out.append((bb, stroke, endpoints(d)))
    return out


def _corner_dist(bb, pt):
    corners = [(bb[0], bb[1]), (bb[2], bb[1]), (bb[0], bb[3]), (bb[2], bb[3])]
    return min((pt[0] - qx) ** 2 + (pt[1] - qy) ** 2 for qx, qy in corners)


def collect_card_boxes():
    """Card outlines, each routed to a pin *via its leader line*.

    A card can sit far from its own pin (Canada's card sits over the USA), so
    routing a card by pin proximity is unreliable. The leader line is the real
    link: one end touches the pin, the other touches the card. So each line is
    matched to its nearest pin, then each card to the nearest line endpoint.
    """
    strokes = _unfilled_strokes()
    lines = [(bb, ep) for bb, s, ep in strokes if s != 'white']
    cards = [bb for bb, s, _ in strokes if s == 'white']

    # A leader line is traced from its card to its pin, so match on its actual
    # traced points — whichever end lands nearest a pin identifies the owner.
    #
    # Some cards share a trunk: their line stops on top of a neighbour's line
    # instead of running all the way to the pin (the two southern India cards
    # both feed the Bengaluru stem). Such a line has no pin within reach, so it
    # is resolved in a second pass by following the line it joins.
    ANCHORED = 4.0
    direct, orphans = [], []
    for bb, ep in lines:
        cand = list(ep) if ep else [(bb[0], bb[1]), (bb[2], bb[3])]
        owner = min(
            PINS,
            key=lambda p: min(
                (PINS[p][0] - qx) ** 2 + (PINS[p][1] - qy) ** 2 for qx, qy in cand
            ),
        )
        reach = min(
            ((PINS[owner][0] - qx) ** 2 + (PINS[owner][1] - qy) ** 2) ** 0.5
            for qx, qy in cand
        )
        (direct if reach <= ANCHORED else orphans).append((bb, cand, owner, reach))

    # Follow each orphan to the anchored line it terminates on.
    resolved = []
    for bb, cand, owner, _ in orphans:
        best, bestd = owner, float('inf')
        for obb, ocand, oowner, _ in direct:
            for qx, qy in cand:
                for rx, ry in ocand:
                    dd = ((qx - rx) ** 2 + (qy - ry) ** 2) ** 0.5
                    if dd < bestd:
                        bestd, best = dd, oowner
        resolved.append((bb, cand, best))

    line_owner = []
    for bb, ep in lines:
        cand = list(ep) if ep else [(bb[0], bb[1]), (bb[2], bb[3])]
        owner = None
        for obb, ocand, oowner, _ in direct:
            if obb == bb:
                owner = oowner
                break
        if owner is None:
            for obb, ocand, oowner in resolved:
                if obb == bb:
                    owner = oowner
                    break
        if owner is None:
            owner = min(
                PINS,
                key=lambda p: min(
                    (PINS[p][0] - qx) ** 2 + (PINS[p][1] - qy) ** 2 for qx, qy in cand
                ),
            )
        # The card end of the line is the end *further* from the chosen pin.
        far = max(cand, key=lambda q: (PINS[owner][0] - q[0]) ** 2
                  + (PINS[owner][1] - q[1]) ** 2)
        line_owner.append((far, owner))
        LINE_OWNER_BY_BOX[bb] = owner

    boxes = []
    for bb in cards:
        if line_owner:
            # Attach each card to the line whose card-end touches it.
            owner = min(
                line_owner,
                key=lambda t: (
                    max(bb[0] - t[0][0], 0, t[0][0] - bb[2]) ** 2
                    + max(bb[1] - t[0][1], 0, t[0][1] - bb[3]) ** 2
                ),
            )[1]
        else:
            owner = min(PINS, key=lambda p: _corner_dist(bb, PINS[p]))
        boxes.append((bb, owner))
    return boxes


CARD_BOXES = collect_card_boxes()


def classify(a):
    """Return ('callout', id) | ('keep', reason) | ('drop', reason)."""
    d = attr(a, 'd')
    if not d:
        return ('keep', 'map')
    bb = bbox(d)
    if not bb:
        return ('keep', 'map')

    fill, stroke = attr(a, 'fill'), attr(a, 'stroke')

    # Figma artboard guides — the black quadrant cross. Remove.
    if stroke == '#3E424E' and fill is None:
        return ('drop', 'guide')

    cx, cy = (bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2
    w, h = bb[2] - bb[0], bb[3] - bb[1]

    # Upper band (photo/copy area) and all map geometry stay as-is.
    if cy <= BAND_TOP:
        return ('keep', 'map')
    if fill in MAP_FILLS and stroke in (None, '#969696'):
        return ('keep', 'map')

    # Callout chrome: the card outline (white stroke, no fill) and the leader
    # line from card to pin (dark stroke, no fill). Both are unfilled strokes,
    # which no map feature is — land is always filled. Checked before the size
    # rule below, since a leader line can easily span more than 16 units.
    #
    # A leader line runs from its card to its pin, so its midpoint can fall
    # closer to a neighbouring pin than to its own. Match on the nearest
    # corner of its bounding box instead, which is anchored at the pin end.
    if fill is None and stroke in ('white', '#231F20', 'black'):
        if stroke == 'white':
            # Card outline — already routed via its leader line in the pre-pass.
            for cbb, owner in CARD_BOXES:
                if cbb == bb:
                    return ('callout', owner)
        else:
            # Leader line — resolved in the pre-pass, which also follows lines
            # that stop on a shared trunk instead of reaching a pin directly.
            if bb in LINE_OWNER_BY_BOX:
                return ('callout', LINE_OWNER_BY_BOX[bb])
            ep = endpoints(d)
            if ep:
                return ('callout', min(
                    PINS,
                    key=lambda p: min(
                        (PINS[p][0] - qx) ** 2 + (PINS[p][1] - qy) ** 2 for qx, qy in ep
                    ),
                ))
        return ('callout', min(PINS, key=lambda p: _corner_dist(bb, PINS[p])))

    # Country highlight fills reuse the badge palette (a green country and a
    # green badge icon both use #39B54A), so colour alone cannot separate them.
    # Size does: a highlighted country spans tens of units, a badge is ~8 across.
    # Ink colours are excluded here — a big #231F20 path is a merged block of
    # callout text, not a landmass.
    if fill not in INK_FILLS and max(w, h) > 16.0:
        return ('keep', 'map')

    # Legend card — dropped here and re-drawn from `svg/legend.svg`, a
    # standalone export of the same card. Its glyphs are authored at the card's
    # own scale rather than being a 40x55 detail inside a 387x689 artboard, so
    # the category labels stay legible on the panel.
    if LEG[0] <= cx <= LEG[2] and LEG[1] <= cy <= LEG[3]:
        return ('drop', 'legend')

    # Pin teardrop markers (1.6 x 2.2) are always visible.
    w, h = bb[2] - bb[0], bb[3] - bb[1]
    if abs(w - 1.6) < 0.3 and abs(h - 2.2) < 0.3:
        return ('keep', 'pin')

    # Place-name labels (USA, CANADA, BENGALURU, …) belong to the map, not to
    # the callout, so they stay visible while idle. They are set noticeably
    # smaller than card copy (cap height ~1.5) and sit right beside their pin,
    # while the nearest card text is 12.9 units away — a clean, non-overlapping
    # split verified across all 15 locations.
    if fill == '#231F20' and h < 2.0:
        near = min(
            ((PINS[p][0] - cx) ** 2 + (PINS[p][1] - cy) ** 2) ** 0.5 for p in PINS
        )
        if near < 12.0:
            return ('keep', 'label')

    # Everything else in the band is callout furniture (glyphs, badges).
    #
    # Nearest-pin alone misroutes text: Canada's pin sits at x=10 but its card
    # sits at x=61, so its glyphs fall closer to the USA pin. Prefer the card
    # box that encloses the element — that box was itself routed by its leader
    # line, which is anchored at the correct pin — and fall back to nearest pin
    # for anything outside every box.
    for (bx0, by0, bx1, by1), owner in CARD_BOXES:
        if bx0 - 1.0 <= cx <= bx1 + 1.0 and by0 - 1.0 <= cy <= by1 + 1.0:
            return ('callout', owner)

    # Badge icons sit just outside their card, not inside it, and the India pins
    # are closer to each other than to their own cards — so nearest-pin puts a
    # badge on the wrong location. Attach to the nearest card instead; the gap
    # to the right card (~5 units) is far smaller than to any other (~28).
    if CARD_BOXES:
        near_card = min(
            CARD_BOXES,
            key=lambda t: (
                max(t[0][0] - cx, 0, cx - t[0][2]) ** 2
                + max(t[0][1] - cy, 0, cy - t[0][3]) ** 2
            ),
        )
        gap = (
            max(near_card[0][0] - cx, 0, cx - near_card[0][2]) ** 2
            + max(near_card[0][1] - cy, 0, cy - near_card[0][3]) ** 2
        ) ** 0.5
        if gap < 12.0:
            return ('callout', near_card[1])

    best = min(PINS, key=lambda p: (PINS[p][0] - cx) ** 2 + (PINS[p][1] - cy) ** 2)
    return ('callout', best)


def repl(m):
    a = m.group(1)

    # Paths inside <mask>/<defs> are structural: they define what the artwork is
    # clipped to, not artwork themselves. Tagging (and later hiding) one would
    # collapse the mask and take the whole map with it.
    if in_defs(m.start()):
        kept['structural'] = kept.get('structural', 0) + 1
        return m.group(0)

    kind, val = classify(a)
    if kind == 'drop':
        kept[val] = kept.get(val, 0) + 1
        return ''
    if kind == 'keep':
        kept[val] = kept.get(val, 0) + 1
        return m.group(0)
    counts[val] += 1
    return '<path data-callout="%s"%s/>' % (val, a.rstrip('/'))


out = re.sub(r'<path\b([^>]*?)/?>', repl, src)
open(DST, 'w', encoding='utf-8').write(out)

print('kept:', dict(kept))
print('callout parts tagged:', sum(counts.values()))
for k in PINS:
    print('  %-12s %d' % (k, counts[k]))
