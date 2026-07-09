import { scaleColor } from './theme';
import type { LabelCount, YearCount } from './types';

// Font handling: the display app applies a global `* { font-family: … !important }`,
// so fonts here are controlled by CSS classes injected by the template
// (`.ipp-head` → Cabinet Grotesk for headings/numbers; everything else inherits
// General Sans for body). We only set weight/size/fill inline.

// --- Donut with side legend -------------------------------------------------

interface DonutProps {
  data: LabelCount[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
  textColor: string;
  mutedColor: string;
  maxSlices?: number;
}

export function DonutChart({
  data,
  size = 260,
  thickness = 34,
  centerLabel,
  centerValue,
  textColor,
  mutedColor,
  maxSlices = 8,
}: DonutProps) {
  const trimmed = [...data].sort((a, b) => b.count - a.count);
  const head = trimmed.slice(0, maxSlices);
  const rest = trimmed.slice(maxSlices);
  const slices =
    rest.length > 0
      ? [...head, { label: 'Other', count: rest.reduce((s, d) => s + d.count, 0) }]
      : head;

  const total = slices.reduce((s, d) => s + d.count, 0) || 1;
  const r = (size - thickness) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const C = 2 * Math.PI * r;

  let offset = 0;

  return (
    <div style={{ display: 'flex', gap: 22, alignItems: 'center', flexWrap: 'wrap' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }}>
        <g transform={`rotate(-90 ${cx} ${cy})`}>
          {slices.map((d, i) => {
            const len = (d.count / total) * C;
            const el = (
              <circle
                key={d.label}
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke={scaleColor(i, slices.length)}
                strokeWidth={thickness}
                strokeDasharray={`${len} ${C - len}`}
                strokeDashoffset={-offset}
              />
            );
            offset += len;
            return el;
          })}
        </g>
        {centerValue && (
          <text
            className="ipp-head"
            x={cx}
            y={cy - 2}
            textAnchor="middle"
            style={{ fontWeight: 800, fontSize: size * 0.16, fill: textColor }}
          >
            {centerValue}
          </text>
        )}
        {centerLabel && (
          <text x={cx} y={cy + size * 0.11} textAnchor="middle" style={{ fontSize: size * 0.055, fill: mutedColor }}>
            {centerLabel}
          </text>
        )}
      </svg>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 170, flex: 1 }}>
        {slices.map((d, i) => {
          const pct = ((d.count / total) * 100).toFixed(1);
          return (
            <div key={d.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: 3,
                  background: scaleColor(i, slices.length),
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: 14,
                  color: textColor,
                  flex: 1,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {d.label}
              </span>
              <span className="ipp-head" style={{ fontWeight: 700, fontSize: 14, color: textColor }}>
                {pct}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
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

export function HorizontalBars({ data, textColor, mutedColor, barColor, rowHeight = 22 }: BarsProps) {
  if (data.length === 0) return null;
  const max = Math.max(...data.map((d) => d.count));
  const width = 1000; // viewBox units
  const labelW = 320;
  const valueW = 46;
  const barArea = width - labelW - valueW;
  const height = data.length * rowHeight;

  const ticks = niceTicks(max, 6);

  return (
    <svg
      width="100%"
      viewBox={`0 0 ${width} ${height + 26}`}
      preserveAspectRatio="xMinYMin meet"
      style={{ display: 'block' }}
    >
      {ticks.map((t) => {
        const x = labelW + (t / max) * barArea;
        return (
          <line key={`g${t}`} x1={x} y1={0} x2={x} y2={height} stroke={mutedColor} strokeOpacity={0.18} strokeWidth={1} />
        );
      })}

      {data.map((d, i) => {
        const y = i * rowHeight;
        const w = Math.max((d.count / max) * barArea, 2);
        return (
          <g key={d.label}>
            <text x={labelW - 10} y={y + rowHeight / 2 + 4} textAnchor="end" style={{ fontSize: 13, fill: textColor }}>
              {d.label}
            </text>
            <rect x={labelW} y={y + 3} width={w} height={rowHeight - 8} rx={3} fill={barColor} />
            <text
              className="ipp-head"
              x={labelW + w + 8}
              y={y + rowHeight / 2 + 4}
              style={{ fontWeight: 700, fontSize: 12, fill: textColor }}
            >
              {d.count}
            </text>
          </g>
        );
      })}

      {ticks.map((t) => {
        const x = labelW + (t / max) * barArea;
        return (
          <text key={`t${t}`} x={x} y={height + 18} textAnchor="middle" style={{ fontSize: 11, fill: mutedColor }}>
            {t}
          </text>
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

export function GrowthLine({ points, lineColor, areaColor, textColor, mutedColor }: GrowthLineProps) {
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
      <line x1={padL} y1={height - padB} x2={width - padR} y2={height - padB} stroke={mutedColor} strokeOpacity={0.3} />
      <polygon points={area} fill={areaColor} />
      <polyline points={line} fill="none" stroke={lineColor} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />

      {[first, last].map((p) => (
        <circle key={p.year} cx={x(p.year)} cy={y(p.count)} r={4.5} fill={lineColor} />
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
