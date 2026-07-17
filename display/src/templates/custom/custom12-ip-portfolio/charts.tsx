import { useId } from 'react';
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

  let offset = 0;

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

      {/* ring */}
      <g filter={`url(#${uid}-ringShadow)`}>
        <g transform={`rotate(-90 ${cx} ${cy})`}>
          {items.map((it) => {
            const el = (
              <circle
                key={it.label}
                cx={cx}
                cy={cy}
                r={rStroke}
                fill="none"
                stroke={`url(#${uid}-slice-${it.rank})`}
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

      {/* callouts: a clean L. The leader rises straight up out of the ring, turns
          exactly once, then runs dead-level to the label — no angled stub, no
          second bend. The % value always lands on the horizontal stretch. */}
      {items.map((l) => {
        const p0x = cx + (rOuter - INSET) * l.sin; // start a little inside the ring band
        const p0y = cy - (rOuter - INSET) * l.cos;
        const railX = cx + l.side * (rOuter + RAIL); // where the label sits
        const textX = railX + l.side * 8;
        const anchor = l.side === 1 ? 'start' : 'end';
        return (
          <g key={l.label}>
            {/* straight riser to the label's level, one turn, straight run out */}
            <polyline
              points={`${p0x},${p0y} ${p0x},${l.y} ${railX},${l.y}`}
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
}

export function HorizontalBars({ data, textColor, barColor, rowHeight = 28 }: BarsProps) {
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

      {/* horizontal axis line at the bottom, just above the value labels */}
      <line x1={padL} y1={height} x2={padL + barArea} y2={height} stroke={textColor} strokeOpacity={0.95} strokeWidth={2.2} />

      {data.map((d, i) => {
        const rowY = i * rowHeight;
        const barY = rowY + (rowHeight - barH) / 2; // bar centered in the row
        const w = Math.max((d.count / max) * barArea, 2);
        return (
          <g key={d.label}>
            <rect
              x={padL}
              y={barY}
              width={w}
              height={barH}
              fill={`url(#${uid}-bar)`}
              filter={`url(#${uid}-barShadow)`}
            />
            {/* description sits on the same row, just to the right of the bar's end */}
            <text
              x={padL + w + gap}
              y={barY + barH / 2 + fontSize * 0.35}
              textAnchor="start"
              style={{ fontSize, fontWeight: 400, fill: textColor }}
            >
              {d.label}
            </text>
          </g>
        );
      })}

      {ticks.map((t) => {
        const x = padL + (t / max) * barArea;
        return (
          <g key={`t${t}`}>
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
}

export function GrowthLine({ points, lineColor, textColor, mutedColor }: GrowthLineProps) {
  const uid = useId().replace(/:/g, '');
  if (points.length < 2) return null;
  const width = 520;
  const height = 210;
  const padL = 44;
  const padR = 16;
  const padT = 20;
  const padB = 28;

  const years = points.map((p) => p.year);
  const minYear = Math.min(...years);
  const maxYear = Math.max(...years);
  const maxVal = Math.max(...points.map((p) => p.count));

  const x = (yr: number) => padL + ((yr - minYear) / (maxYear - minYear || 1)) * (width - padL - padR);
  const y = (v: number) => height - padB - (v / (maxVal || 1)) * (height - padT - padB);

  const line = points.map((p) => `${x(p.year)},${y(p.count)}`).join(' ');
  const area = `${padL},${height - padB} ${line} ${x(maxYear)},${height - padB}`;

  const first = points[0];
  const last = points[points.length - 1];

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
      </defs>

      <line x1={padL} y1={height - padB} x2={width - padR} y2={height - padB} stroke={mutedColor} strokeOpacity={0.3} />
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

      {[first, last].map((p) => (
        <circle key={p.year} cx={x(p.year)} cy={y(p.count)} r={4.5} fill={darken(lineColor, 0.05)} />
      ))}

      <text className="ipp-head" x={x(first.year)} y={y(first.count) - 12} textAnchor="start" style={{ fontWeight: 700, fontSize: 13, fill: textColor }}>
        {first.count}
      </text>
      <text className="ipp-head" x={x(last.year)} y={y(last.count) - 12} textAnchor="end" style={{ fontWeight: 800, fontSize: 15, fill: textColor }}>
        {last.count}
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
