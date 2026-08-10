import { useId } from 'react';
import { crossfadeOpacity } from './animation';
import { TEAL_SCALE } from './theme';
import type { LabelCount, YearCount } from './types';

// Font handling: the display app applies a global `* { font-family: … !important }`,
// so fonts here are controlled by CSS classes injected by the template
// (`.ipp-head` → Cabinet Grotesk for headings/numbers; everything else inherits
// General Sans for body). We only set weight/size/fill inline.

// --- Donut with radial callout labels ---------------------------------------
// Each slice is annotated in place: a leader line runs from the slice out to a
// label showing its share (%) and category name, mirroring the reference design
// (no side legend). Labels are de-cluttered vertically per side so clustered
// small slices don't overlap.

interface DonutProps {
  data: LabelCount[];
  size?: number; // outer diameter of the ring
  thickness?: number;
  textColor: string;
  mutedColor: string;
  maxSlices?: number;
  /** Ring entrance 0→1. Defaults to 1 (fully drawn) when not animated. */
  ringProgress?: number;
  /** Callout leaders + labels entrance 0→1. */
  labelProgress?: number;
  /**
   * Raw ms into the current draw pass (0 right after a reset). Combined with
   * `settled`, lets the ring/callouts crossfade out of the PREVIOUS pass's
   * finished state instead of snapping to blank the instant a new pass begins.
   */
  cycleElapsed?: number;
  /** True once at least one full pass has completed — see useHasCompletedPass. */
  settled?: boolean;
}

// Greedy word-wrap into lines of at most `maxChars`, capped at 4 lines.
function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= maxChars) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > 4) {
    lines.length = 4;
    lines[3] = lines[3].slice(0, Math.max(1, maxChars - 1)).trimEnd() + '…';
  }
  return lines;
}

export function DonutChart({
  data,
  size = 230,
  thickness = 60,
  textColor,
  mutedColor,
  maxSlices = 8,
  ringProgress = 1,
  labelProgress = 1,
  cycleElapsed = Infinity,
  settled = false,
}: DonutProps) {
  const uid = useId().replace(/:/g, '');
  const trimmed = [...data].sort((a, b) => b.count - a.count);
  const head = trimmed.slice(0, maxSlices);
  const rest = trimmed.slice(maxSlices);
  const slices =
    rest.length > 0
      ? [...head, { label: 'Other', count: rest.reduce((s, d) => s + d.count, 0) }]
      : head;

  const total = slices.reduce((s, d) => s + d.count, 0) || 1;

  // Geometry: a wide artboard with room for label columns on each side.
  const gutter = 185;
  const svgW = size + gutter * 2;
  const svgH = 360;
  const cx = svgW / 2;
  const cy = svgH / 2;
  const rStroke = (size - thickness) / 2; // radius the ring is stroked at
  const rOuter = size / 2; // outer edge of the ring
  const C = 2 * Math.PI * rStroke;

  const PCT_H = 16;
  const CAT_H = 13;
  const PAD = 7;
  const catMaxChars = Math.max(8, Math.floor((gutter - 55) / 6.4));

  // Distribute the ring's shade by value, not by ordinal rank: the biggest slice
  // takes the darkest teal, the smallest the lightest, scaled to the actual counts.
  const counts = slices.map((s) => s.count);
  const minCount = Math.min(...counts);
  const maxCount = Math.max(...counts);
  const shadeForValue = (v: number) => {
    const t = maxCount === minCount ? 0 : (maxCount - v) / (maxCount - minCount);
    return TEAL_SCALE[Math.round(t * (TEAL_SCALE.length - 1))];
  };

  // Per-slice geometry + label metrics (mid-angle measured from top, clockwise).
  let acc = 0;
  const items = slices.map((d, i) => {
    const frac = d.count / total;
    const startFrac = acc;
    acc += frac;
    const midFrac = startFrac + frac / 2;
    const angle = midFrac * 2 * Math.PI;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const catLines = wrapText(d.label, catMaxChars);
    return {
      label: d.label,
      rank: i, // slices are pre-sorted desc by count, so i is the size rank
      color: shadeForValue(d.count),
      len: frac * C,
      offset: startFrac * C,
      pct: (frac * 100).toFixed(1),
      side: sin >= 0 ? 1 : -1, // +1 right, -1 left
      sin,
      cos,
      idealY: cy - rOuter * cos,
      catLines,
      aboveH: PCT_H, // space the % occupies above the shelf line
      belowH: catLines.length * CAT_H, // space the description occupies below it
      y: 0,
    };
  });

  const INSET = 9; // start the leader a little INSIDE the ring band, not on its edge
  const RAIL = 42; // how far out the label column sits from the ring edge
  const TOP = 12; // top margin for the label column
  const BOT = svgH - 12; // bottom margin for the label column

  // De-clutter each side's labels with a two-pass sweep keyed off each slice's
  // ideal height (its radial line). Pass 1 stacks the column downward so no two
  // %/description blocks overlap; if the column overruns the bottom, pass 2 pulls
  // it back up. A label may sit a little above OR below its slice — the leader
  // bends to meet it — which is exactly what lets a crowded run of small slices
  // fan out vertically instead of piling on top of each other.
  const layoutSide = (side: number) => {
    const grp = items.filter((l) => l.side === side).sort((a, b) => a.idealY - b.idealY);
    if (!grp.length) return;
    let prevBottom = TOP;
    for (const l of grp) {
      l.y = Math.max(l.idealY, prevBottom + l.aboveH);
      prevBottom = l.y + l.belowH + PAD;
    }
    const last = grp[grp.length - 1];
    if (last.y + last.belowH > BOT) {
      let nextTop = BOT;
      for (let i = grp.length - 1; i >= 0; i--) {
        const l = grp[i];
        l.y = Math.min(l.y, nextTop - l.belowH);
        nextTop = l.y - l.aboveH - PAD;
      }
    }
  };
  layoutSide(1);
  layoutSide(-1);

  // Top-to-bottom order of the callouts, computed AFTER the de-clutter pass so
  // it reflects where each label actually lands on screen. Drives the arrival
  // stagger: highest label first, both columns interleaved.
  const labelOrder = [...items].sort((a, b) => a.y - b.y).map((l) => l.label);

  // Two independent running offsets: the base ring and the coloured pass each
  // walk the circumference once, in separate <g> elements.
  let offset = 0;
  let fillOffset = 0;

  return (
    <svg
      width="100%"
      viewBox={`0 0 ${svgW} ${svgH}`}
      preserveAspectRatio="xMidYMid meet"
      style={{ display: 'block', width: '100%', height: 'auto' }}
    >
      <defs>
        {/* each slice is shaded top→bottom (lit from above) instead of a flat fill */}
        {items.map((it) => (
          <linearGradient key={it.label} id={`${uid}-slice-${it.rank}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={lighten(it.color, 0.3)} />
            <stop offset="1" stopColor={darken(it.color, 0.06)} />
          </linearGradient>
        ))}
        {/* soft lift under the whole ring */}
        <filter id={`${uid}-ringShadow`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#0d5c50" floodOpacity="0.22" />
        </filter>
      </defs>

      {/* ring — every slice holds its FULL arc from the start; what animates is
          the COLOUR filling in. Each slice sits on a pale base and its real
          gradient washes over it in turn, so the ring reads as being coloured
          category by category rather than drawn stroke by stroke.
          Only per-slice `opacity` changes, so the geometry under `feDropShadow`
          is stable and the filter is not re-rasterized by the fill itself. */}
      <g filter={`url(#${uid}-ringShadow)`}>
        <g transform={`rotate(-90 ${cx} ${cy})`}>
          {/* pale base ring: the un-filled state each slice colours in over */}
          {items.map((it) => {
            const el = (
              <circle
                key={`base-${it.label}`}
                cx={cx}
                cy={cy}
                r={rStroke}
                fill="none"
                stroke={lighten(it.color, 0.82)}
                strokeWidth={thickness}
                strokeDasharray={`${it.len} ${C - it.len}`}
                strokeDashoffset={-offset}
              />
            );
            offset += it.len;
            return el;
          })}
        </g>
      </g>
      {/* the coloured pass, unfiltered: it fades in on top of the base ring.
          Kept OUT of the filtered group above so the per-slice opacity changes
          never re-run the ring's drop shadow. */}
      <g transform={`rotate(-90 ${cx} ${cy})`}>
        {items.map((it, i) => {
          // Each slice fills in turn, anchored on where it sits around the ring
          // so the colour travels clockwise rather than by list order.
          const at = items.length <= 1 ? 0 : i / items.length;
          const fp = windowed(ringProgress, at, 0.42);
          // Every slice was fully coloured in by the end of the previous pass
          // once the board has settled once, so crossfade its exit rather than
          // letting it snap to blank the instant this pass resets.
          const op = crossfadeOpacity(cycleElapsed, fp, settled ? 1 : 0);
          const el =
            op <= 0 ? null : (
              <circle
                key={`fill-${it.label}`}
                cx={cx}
                cy={cy}
                r={rStroke}
                fill="none"
                stroke={`url(#${uid}-slice-${it.rank})`}
                strokeWidth={thickness}
                strokeDasharray={`${it.len} ${C - it.len}`}
                strokeDashoffset={-fillOffset}
                opacity={op}
              />
            );
          fillOffset += it.len;
          return el;
        })}
      </g>

      {/* callouts: a clean L. The leader rises straight up out of the ring, turns
          exactly once, then runs dead-level to the label — no angled stub, no
          second bend. The % value always lands on the horizontal stretch.
          They arrive from the TOP DOWN, one after another — ordered by each
          label's settled y, so the sequence follows what the eye sees on screen
          (both columns interleaved top to bottom) rather than the data order. */}
      {items.map((l) => {
        const topRank = labelOrder.indexOf(l.label);
        const p0x = cx + (rOuter - INSET) * l.sin; // start a little inside the ring band
        const p0y = cy - (rOuter - INSET) * l.cos;
        const railX = cx + l.side * (rOuter + RAIL); // where the label sits
        const textX = railX + l.side * 8;
        const anchor = l.side === 1 ? 'start' : 'end';
        // Staggered strictly by vertical rank, so the callouts come in from the
        // top of the board downward regardless of which side they sit on. A
        // wide overlap gives each indicator a generous window of its own, so
        // there is a clear, unhurried beat between one landing and the next
        // starting rather than a fast cascade.
        const lp = staggered(labelProgress, topRank, items.length, 0.45);
        // The leader line draws itself in over the first half of the item's
        // window (riser then run), and the label text only fades up once the
        // line has actually reached it — a subtle, sequential reveal rather
        // than the whole indicator popping in fully-formed.
        const linep = Math.min(1, lp / 0.6);
        const textp = Math.max(0, (lp - 0.55) / 0.45);
        const riserLen = Math.abs(l.y - p0y);
        const runLen = Math.abs(railX - p0x);
        const totalLen = riserLen + runLen || 1;
        const drawn = linep * totalLen;
        const onRun = drawn >= riserLen; // riser fully drawn, now extending the run
        const midX = p0x;
        const midY = onRun ? l.y : p0y + (l.y - p0y) * (drawn / (riserLen || 1));
        const endX = onRun ? p0x + (railX - p0x) * ((drawn - riserLen) / (runLen || 1)) : p0x;
        // Every callout was fully drawn by the end of the previous pass once
        // the board has settled once. Crossfade the group's opacity so it eases
        // out instead of vanishing on reset — and while doing so, hold the
        // GEOMETRY at its fully-drawn state (not the just-reset draw-in state)
        // so the fading-out copy still reads as the finished line, not a
        // half-drawn one snapping backwards.
        const groupOp = crossfadeOpacity(cycleElapsed, Math.max(linep, textp), settled ? 1 : 0);
        const leaving = groupOp > Math.max(linep, textp);
        const gMidY = leaving ? l.y : midY;
        const gEndX = leaving ? railX : endX;
        const gTextp = leaving ? 1 : textp;
        const gLp = leaving ? 1 : lp;
        return (
          <g
            key={l.label}
            opacity={groupOp}
            transform={gLp >= 1 ? undefined : `translate(${l.side * 4 * (1 - gLp)} 0)`}
          >
            {/* straight riser to the label's level, one turn, straight run out —
                drawn progressively rather than appearing at full length */}
            <polyline
              points={`${p0x},${p0y} ${midX},${gMidY} ${gEndX},${l.y}`}
              fill="none"
              stroke={mutedColor}
              strokeOpacity={0.6}
              strokeWidth={1.3}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <text
              className="ipp-head"
              x={textX}
              y={l.y - 6}
              textAnchor={anchor}
              opacity={gTextp}
              style={{ fontWeight: 800, fontSize: 16, fill: textColor }}
            >
              {l.pct}%
            </text>
            {l.catLines.map((line, k) => (
              <text
                key={k}
                x={textX}
                y={l.y + 13 + k * CAT_H}
                textAnchor={anchor}
                opacity={gTextp}
                style={{ fontSize: 11, fill: mutedColor }}
              >
                {line}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

// --- Horizontal bar chart (technology areas) --------------------------------

interface BarsProps {
  data: LabelCount[];
  textColor: string;
  mutedColor: string;
  barColor: string;
  rowHeight?: number;
  /** Axis + ticks entrance 0→1. */
  axisProgress?: number;
  /** Bars + inline labels entrance 0→1. */
  barProgress?: number;
  /**
   * Raw ms into the current draw pass (0 right after a reset). Combined with
   * `settled`, lets the bars/axis crossfade out of the PREVIOUS pass's
   * finished state instead of snapping to blank the instant a new pass begins.
   */
  cycleElapsed?: number;
  /** True once at least one full pass has completed — see useHasCompletedPass. */
  settled?: boolean;
}

export function HorizontalBars({
  data,
  textColor,
  barColor,
  rowHeight = 28,
  axisProgress = 1,
  barProgress = 1,
  cycleElapsed = Infinity,
  settled = false,
}: BarsProps) {
  const uid = useId().replace(/:/g, '');
  if (data.length === 0) return null;
  const max = Math.max(...data.map((d) => d.count));
  const width = 760; // viewBox units — smaller box than before so the whole chart renders larger
  const padL = 2; // bars start hard-left
  const barH = 16; // bar thickness
  const gap = 13; // horizontal gap between a bar's end and its label
  const fontSize = 15;

  // Reserve a right gutter wide enough for the longest label so the inline
  // description (placed after each bar's end, on the same row) never clips.
  const charW = fontSize * 0.55; // rough px-per-char for General Sans
  const maxLabelChars = Math.max(...data.map((d) => d.label.length));
  const gutter = Math.min(width * 0.5, maxLabelChars * charW + gap + 8);
  const barArea = width - padL - gutter;
  const height = data.length * rowHeight;

  const ticks = niceTicks(max, 6);

  return (
    <svg
      width="100%"
      viewBox={`0 0 ${width} ${height + 26}`}
      preserveAspectRatio="xMinYMin meet"
      style={{ display: 'block' }}
    >
      <defs>
        {/* per-bar shade (relative to each bar's own box) so EVERY bar fades
            from deep teal at its start to a light tint at its own end */}
        <linearGradient id={`${uid}-bar`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={lighten(barColor, 0.28)} />
          <stop offset="1" stopColor={lighten(barColor, 0.5)} />
        </linearGradient>
        {/* subtle drop shadow so each bar reads as a lifted pill */}
        <filter id={`${uid}-barShadow`} x="-5%" y="-60%" width="115%" height="220%">
          <feDropShadow dx="0" dy="1.4" stdDeviation="1.4" floodColor={darken(barColor, 0.25)} floodOpacity="0.35" />
        </filter>
      </defs>

      {/* horizontal axis line at the bottom, just above the value labels —
          draws out from the left as the bars arrive. Its own length crossfades
          on reset (frozen at full length while the previous pass's line eases
          out) rather than snapping straight back to zero width. */}
      <line
        x1={padL}
        y1={height}
        x2={
          padL +
          barArea *
            (crossfadeOpacity(cycleElapsed, axisProgress, settled ? 1 : 0) > axisProgress ? 1 : axisProgress)
        }
        y2={height}
        stroke={textColor}
        strokeOpacity={0.95}
        strokeWidth={2.2}
      />

      {data.map((d, i) => {
        const rowY = i * rowHeight;
        const barY = rowY + (rowHeight - barH) / 2; // bar centered in the row
        const w = Math.max((d.count / max) * barArea, 2);
        // Rows arrive from the BOTTOM UP, one after another: the last row starts
        // first, so the chart builds upward. `staggered` is fed a reversed index
        // for that, with a wide overlap so each bar gets a slow, unhurried
        // growth and there is a clear pause before the next one starts, rather
        // than the rows cascading closely together.
        const bp = staggered(barProgress, data.length - 1 - i, data.length, 0.55);
        // Every bar was fully grown by the end of the previous pass once the
        // board has settled once. Crossfade its opacity so it eases out instead
        // of vanishing on reset, and while doing so hold its WIDTH at full
        // value (not the just-reset zero width) so the fading-out copy still
        // reads as the finished bar, not one snapping back to nothing.
        const op = crossfadeOpacity(cycleElapsed, bp, settled ? 1 : 0);
        const leaving = op > bp;
        // The bar's REAL width animates from 0 to its value — the value itself
        // growing, not a scaled-up picture of it. This does re-rasterize the
        // bar's `feDropShadow` each frame, which is why the whole loop idles
        // between cycles (see animation.tsx).
        const wNow = leaving ? w : Math.max(w * bp, 0.001);
        // The label rides the bar's growing end, so it is carried out to its
        // place by the value rather than appearing at a fixed spot.
        const lp = leaving ? 1 : Math.max(0, (bp - 0.55) / 0.45);
        return (
          <g key={d.label} opacity={op}>
            <rect
              x={padL}
              y={barY}
              width={wNow}
              height={barH}
              fill={`url(#${uid}-bar)`}
              filter={`url(#${uid}-barShadow)`}
            />
            {/* description sits on the same row, just to the right of the bar's
                end — it tracks `wNow`, so it travels with the bar as it grows */}
            <text
              x={padL + wNow + gap}
              y={barY + barH / 2 + fontSize * 0.35}
              textAnchor="start"
              opacity={lp}
              style={{ fontSize, fontWeight: 400, fill: textColor }}
            >
              {d.label}
            </text>
          </g>
        );
      })}

      {ticks.map((t, i) => {
        const x = padL + (t / max) * barArea;
        // Each tick fades up as the axis line sweeps past it. Driven straight
        // off `axisProgress` rather than a CSS `transition` on a boolean: on a
        // repeating cycle a transition would still be easing the previous
        // cycle's fade when the next one resets, leaving the ticks flickering
        // out of step with the axis.
        const tp = windowed(axisProgress, max === 0 ? 0 : t / max, 0.18);
        const tickOp = crossfadeOpacity(cycleElapsed, tp, settled ? 1 : 0);
        return (
          <g key={`t${t}`} opacity={tickOp} data-tick={i}>
            {/* short tick mark dropping from the axis toward its value */}
            <line x1={x} y1={height} x2={x} y2={height + 5} stroke={textColor} strokeOpacity={0.95} strokeWidth={1.6} />
            <text x={x} y={height + 20} textAnchor="middle" style={{ fontSize: 13, fill: textColor }}>
              {t}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// --- Cumulative growth line -------------------------------------------------

interface GrowthLineProps {
  points: YearCount[];
  lineColor: string;
  areaColor: string;
  textColor: string;
  mutedColor: string;
  /** Left-to-right reveal 0→1. */
  progress?: number;
  /**
   * Position 0→1 of the accent dot travelling the line. -1 hides it. This is
   * the only element that keeps moving once the board has settled.
   */
  dotAt?: number;
  /**
   * Raw ms into the current draw pass (0 right after a reset). Combined with
   * `settled`, lets the line crossfade out of the PREVIOUS pass's finished
   * state instead of snapping its wipe back to zero width on reset.
   */
  cycleElapsed?: number;
  /** True once at least one full pass has completed — see useHasCompletedPass. */
  settled?: boolean;
}

export function GrowthLine({
  points,
  lineColor,
  textColor,
  mutedColor,
  progress = 1,
  dotAt = -1,
  cycleElapsed = Infinity,
  settled = false,
}: GrowthLineProps) {
  const uid = useId().replace(/:/g, '');
  if (points.length < 2) return null;
  // Crossfade the wipe itself: hold it at fully-drawn width while the previous
  // pass's line eases out, rather than snapping the clip back to zero on reset.
  const drawProgress = crossfadeOpacity(cycleElapsed, progress, settled ? 1 : 0) > progress ? 1 : progress;
  const width = 520;
  const height = 210;
  const padL = 44;
  const padR = 16;
  // Headroom for the end-of-line value, which is drawn ABOVE the peak point.
  // The peak sits at y = padT, so this must clear the label's own height or the
  // figure collides with its endpoint dot and clips the top of the viewBox.
  const padT = 42;
  const padB = 28;

  const years = points.map((p) => p.year);
  const minYear = Math.min(...years);
  const maxYear = Math.max(...years);
  const maxVal = Math.max(...points.map((p) => p.count));

  const x = (yr: number) => padL + ((yr - minYear) / (maxYear - minYear || 1)) * (width - padL - padR);
  const y = (v: number) => height - padB - (v / (maxVal || 1)) * (height - padT - padB);

  const coords = points.map((p) => ({ x: x(p.year), y: y(p.count) }));
  const line = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const area = `${padL},${height - padB} ${line} ${x(maxYear)},${height - padB}`;

  const first = points[0];
  const last = points[points.length - 1];

  // Accent dot position, walked by arc length so it travels at a constant speed
  // across segments of differing steepness rather than jumping year to year.
  const dot = dotAt >= 0 ? pointAlong(coords, dotAt) : null;

  return (
    <svg width="100%" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" style={{ display: 'block' }}>
      <defs>
        {/* fill fades from a soft tint at the top to near-transparent at the axis */}
        <linearGradient id={`${uid}-area`} x1="0" y1={padT} x2="0" y2={height - padB} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={lineColor} stopOpacity="0.3" />
          <stop offset="1" stopColor={lineColor} stopOpacity="0.02" />
        </linearGradient>
        {/* the line itself carries a light→dark shade across the years */}
        <linearGradient id={`${uid}-line`} x1={padL} y1="0" x2={width - padR} y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={lighten(lineColor, 0.28)} />
          <stop offset="1" stopColor={lighten(lineColor, 0.5)} />
        </linearGradient>
        <filter id={`${uid}-lineShadow`} x="-5%" y="-25%" width="110%" height="160%">
          <feDropShadow dx="0" dy="2" stdDeviation="2.2" floodColor={lineColor} floodOpacity="0.35" />
        </filter>
        {/* Reveal wipe. Clipping the finished line is what lets us avoid the
            usual strokeDashoffset draw-on, which would re-run `feDropShadow`
            on every frame. The path is rasterized once; only the clip moves. */}
        <clipPath id={`${uid}-wipe`}>
          <rect x="0" y="0" width={Math.max(width * drawProgress, 0.001)} height={height} />
        </clipPath>
      </defs>

      <line x1={padL} y1={height - padB} x2={width - padR} y2={height - padB} stroke={mutedColor} strokeOpacity={0.3} />

      <g clipPath={drawProgress >= 1 ? undefined : `url(#${uid}-wipe)`}>
        <polygon points={area} fill={`url(#${uid}-area)`} />
        <polyline
          points={line}
          fill="none"
          stroke={`url(#${uid}-line)`}
          strokeWidth={3}
          strokeLinejoin="round"
          strokeLinecap="round"
          filter={`url(#${uid}-lineShadow)`}
        />
      </g>

      {/* Accent dot riding the line. Deliberately OUTSIDE the filtered <g>
          above: it moves every frame, and inside that group it would re-run the
          line's `feDropShadow` on each one. Out here it is its own tiny layer
          composited over an already-rasterized line. It carries a soft halo so
          it stays legible where it crosses the darker end of the stroke. */}
      {dot ? (
        <g style={{ pointerEvents: 'none' }}>
          <circle cx={dot.x} cy={dot.y} r={7} fill={lineColor} opacity={0.18} />
          <circle cx={dot.x} cy={dot.y} r={3.6} fill={darken(lineColor, 0.05)} />
          <circle cx={dot.x} cy={dot.y} r={1.5} fill="#ffffff" opacity={0.9} />
        </g>
      ) : null}

      {/* endpoint dots + value labels land as the wipe passes them. Opacity is
          derived from `drawProgress` (the crossfaded wipe), so the previous
          pass's endpoints ease out on reset instead of snapping to blank. */}
      {[first, last].map((p, i) => (
        <circle
          key={p.year}
          cx={x(p.year)}
          cy={y(p.count)}
          r={4.5}
          fill={darken(lineColor, 0.05)}
          opacity={windowed(drawProgress, i === 0 ? 0.04 : 0.9, 0.12)}
        />
      ))}

      <text
        className="ipp-head"
        x={x(first.year)}
        y={y(first.count) - 12}
        textAnchor="start"
        opacity={windowed(drawProgress, 0.08, 0.14)}
        style={{ fontWeight: 700, fontSize: 13, fill: textColor }}
      >
        {first.count}
      </text>
      {/* The end-of-line total counts up as the wipe crosses the chart, so the
          figure climbs with the curve instead of popping in at the end. It is
          pinned to the true value once the wipe completes, so the settled board
          never shows a rounded-down figure. */}
      <text
        className="ipp-head"
        x={x(last.year)}
        // Sits clear ABOVE the endpoint dot (r=4.5) rather than on top of it.
        y={y(last.count) - 18}
        textAnchor="end"
        opacity={windowed(drawProgress, 0.3, 0.2)}
        style={{
          fontWeight: 800,
          fontSize: 15,
          fill: textColor,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {drawProgress >= 1 ? last.count : Math.round(last.count * drawProgress)}
      </text>

      <text x={padL} y={height - 8} textAnchor="start" style={{ fontSize: 11, fill: mutedColor }}>
        {minYear}
      </text>
      <text x={width - padR} y={height - 8} textAnchor="end" style={{ fontSize: 11, fill: mutedColor }}>
        {maxYear}
      </text>
    </svg>
  );
}

// --- helpers ----------------------------------------------------------------

// Point at fraction `t` (0→1) of a polyline's total arc length. Used to move the
// growth-line accent dot at a constant speed regardless of how steep each
// segment is — stepping per-vertex instead would make the dot lurch through the
// steep late years and crawl through the flat early ones.
function pointAlong(pts: Array<{ x: number; y: number }>, t: number): { x: number; y: number } {
  if (pts.length === 1) return pts[0];
  const segs: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    segs.push(d);
    total += d;
  }
  // Degenerate line (every point identical): no length to walk along.
  if (total === 0) return pts[0];

  let target = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < segs.length; i++) {
    if (target <= segs[i] || i === segs.length - 1) {
      const f = segs[i] === 0 ? 0 : Math.min(1, target / segs[i]);
      return {
        x: pts[i].x + (pts[i + 1].x - pts[i].x) * f,
        y: pts[i].y + (pts[i + 1].y - pts[i].y) * f,
      };
    }
    target -= segs[i];
  }
  return pts[pts.length - 1];
}

// Per-item 0→1 progress for an item anchored at `at` (0–1) on the group's
// timeline, ramping over `span`. Unlike `staggered`, the anchor is the item's
// real position in the data (e.g. where its slice sits around the ring), so the
// item animates when its own geometry arrives rather than by list order.
function windowed(p: number, at: number, span: number): number {
  if (p >= 1) return 1;
  const s = Math.max(span, 0.05);
  // Anchors are squeezed into [0, 1-s] so the last item still completes at p=1.
  const start = Math.max(0, Math.min(1, at)) * (1 - s);
  return Math.max(0, Math.min(1, (p - start) / s));
}

// Slice a group-wide 0→1 progress into a per-item staggered progress.
// `overlap` (0–1) is how much of the window each item occupies: 1 means all
// items move together, small values make a tight cascade.
function staggered(p: number, i: number, n: number, overlap: number): number {
  if (p >= 1) return 1;
  if (n <= 1) return p;
  const span = Math.max(overlap, 0.05);
  const start = (i / (n - 1)) * (1 - span);
  const t = (p - start) / span;
  return Math.max(0, Math.min(1, t));
}

// Mix a #rrggbb color toward white (lighten) or black (darken) by `amt` (0–1);
// used to build the soft gradient stops for the bars, donut slices and line.
function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}
function mixHex(hex: string, target: number, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const f = (c: number) => clampByte(c + (target - c) * amt);
  return `#${((1 << 24) + (f(r) << 16) + (f(g) << 8) + f(b)).toString(16).slice(1)}`;
}
function lighten(hex: string, amt: number): string {
  return mixHex(hex, 255, amt);
}
function darken(hex: string, amt: number): string {
  return mixHex(hex, 0, amt);
}

function niceTicks(max: number, count: number): number[] {
  if (max <= 0) return [0];
  const rawStep = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * mag;
  const ticks: number[] = [];
  for (let t = 0; t <= max; t += step) ticks.push(Math.round(t));
  return ticks;
}
