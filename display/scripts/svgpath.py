"""Shared SVG path-geometry helpers.

Used by `partition-portrait-svg.py` (which tags each path with the location it
belongs to) and `annotate-callout-cards.py` (which then splits each location's
tagged paths into its individual cards). Both need exactly the same notion of
"where is this path" and they must agree, so the code lives in one place.
"""
import re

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

