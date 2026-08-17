import { useEffect, useMemo, useState } from 'react';
import { useHeartbeat } from '@/hooks/useHeartbeat';
import { config } from '@/lib/config';
import { DonutChart, GrowthLine, HorizontalBars } from './charts';
import {
  DRAW_MS,
  Reveal,
  countDurationFor,
  progressAt,
  useArrowLoop,
  useCountUp,
  useDataLoop,
  useEntrance,
  useHasCompletedPass,
  useTravellingDot,
} from './animation';
import { COLORS } from './theme';
import type { IpPortfolioConfig, PortfolioSnapshot } from './types';

interface Props {
  config: IpPortfolioConfig;
  instanceId: string;
}

const REFRESH_MS = 10 * 60 * 1000; // pick up re-imports without a reload

// Fixed artboard size; the whole composition is scaled to fit any screen so the
// full Page-2 layout is always visible without scrolling.
const DESIGN_W = 1600;
const DESIGN_H = 900;

// Chrome choreography (ms from the first snapshot painting). ONE SHOT — the
// panels, cards and titles draw in once and then hold still forever, so nothing
// structural blinks on the wall. Transform/opacity only.
const T = {
  panel: 0,
  panelDur: 420,
  card: 150,        // first card; each subsequent card offset by cardStagger
  cardDur: 480,
  cardStagger: 70,
} as const;

// Data-mark choreography (ms from the start of each DRAW_MS phase). REPEATS
// on a loop of DRAW_MS + the admin-configured gap: the marks always draw over
// DRAW_MS, then the finished board holds for the gap (0 by default, i.e. the
// next pass starts on the same tick). Every window below must finish within
// DRAW_MS or that mark would be cut off when the next pass begins.
//
// Every mark now starts at the SAME instant (0) and settles by the SAME
// common end (BOARD_SETTLE_MS), so the whole board reads as one animation
// rather than several independently-timed pieces. The donut's own pace
// (ring, then labels arriving one by one) sets that shared end: it was
// already the slowest element on the board, so everything else was stretched
// to match it rather than the donut being rushed to catch up to them.
const BOARD_SETTLE_MS = 4400;
const D = {
  donutRing: 0,
  donutRingDur: 1000,    // each slice fills in with its own gradient, in turn
  // The callout indicators start only AFTER the ring has finished colouring in
  // (donutRing + donutRingDur = 1000), then arrive one by one down the board,
  // slowly and with a clear beat between each, finishing at BOARD_SETTLE_MS —
  // this pace is the reference every other mark below now matches.
  donutLabels: 1000,
  donutLabelsDur: BOARD_SETTLE_MS - 1000,
  // The growth line used to be the FASTEST mark on the board (done by
  // 1400ms) while everything else kept animating around it; it now draws
  // across the full shared window so it settles in step with the rest.
  growth: 0,
  growthDur: BOARD_SETTLE_MS,
  barsAxis: 0,
  barsAxisDur: 500,       // the axis/ticks are a quick prerequisite, not a hero mark
  bars: 0,
  // Bars used to finish well before the donut labels; stretched to the same
  // shared end so the whole board settles on one beat.
  barsDur: BOARD_SETTLE_MS,
  // Hero counts all START together at 0. Each one's OWN duration is scaled to
  // its digit count (see countDurationFor) so a number in the thousands still
  // reads as counting up, not snapping in, while a number like "12" doesn't
  // crawl for 4+ seconds — but every count is clustered near the shared end
  // rather than spread across the whole timeline.
  countMinDur: 3200,
  countMaxDur: BOARD_SETTLE_MS,
} as const;

// Longest gap an admin can dial in between animation passes.
const MAX_GAP_SEC = 60;

// The config field is admin-entered and may arrive as '' (cleared input), a
// string, or absent entirely — anything that isn't a usable number falls back
// to 0, i.e. the original no-hold behaviour.
function clampGapSeconds(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, MAX_GAP_SEC);
}

function useScaleToFit(): number {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const compute = () => {
      const s = Math.min(window.innerWidth / DESIGN_W, window.innerHeight / DESIGN_H);
      setScale(s > 0 ? s : 1);
    };
    compute();
    window.addEventListener('resize', compute);
    return () => window.removeEventListener('resize', compute);
  }, []);
  return scale;
}

export function Custom12IpPortfolioTemplate({ config: cfg, instanceId }: Props) {
  const deviceId = config().deviceId || cfg.deviceId || '';
  const { setStatus } = useHeartbeat({
    deviceId,
    templateType: 'custom12-ip-portfolio',
    instanceId,
    enabled: Boolean(deviceId),
  });

  const [snapshot, setSnapshot] = useState<PortfolioSnapshot | null>(cfg.snapshot ?? null);
  const [error, setError] = useState<string | null>(null);
  const scale = useScaleToFit();

  useEffect(() => {
    if (cfg.snapshot) {
      setSnapshot(cfg.snapshot);
      setStatus('playing');
      return;
    }
    let cancelled = false;
    const url = `${config().apiUrl}/ip-portfolio/snapshot${
      cfg.siteId ? `?site_id=${encodeURIComponent(cfg.siteId)}` : ''
    }`;

    const load = async () => {
      try {
        const res = await fetch(url);
        const json = await res.json();
        if (cancelled) return;
        if (json?.success) {
          setSnapshot(json.data as PortfolioSnapshot);
          setError(null);
          setStatus('playing');
        } else {
          setError(json?.error || 'Failed to load portfolio data');
          setStatus('error');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Network error');
          setStatus('error');
        }
      }
    };

    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [cfg.snapshot, cfg.siteId, setStatus]);

  const techBars = useMemo(() => {
    if (!snapshot) return [];
    const n = cfg.maxTechnologyBars ?? 12;
    return snapshot.patents.byTechnologyArea.slice(0, n);
  }, [snapshot, cfg.maxTechnologyBars]);

  // Start both clocks as soon as there's data to draw. `hasData` is derived
  // straight from state (not a ref mutated during render, which would not
  // re-render and could strand the ticker), so the effects start on the same
  // commit that first paints the data.
  const hasData = Boolean(snapshot?.meta.hasData);
  // Chrome: one shot, then frozen forever.
  const elapsed = useEntrance(hasData);
  // Chart marks: each pass draws for DRAW_MS, then the finished board HOLDS for
  // the admin-configured gap before redrawing. A gap of 0 (the default) keeps
  // the original continuous cycle, one pass straight into the next. During a
  // hold useDataLoop stops requesting frames entirely and wakes on a single
  // timer, so the gap also gives the kiosk GPU a rest from re-rasterizing the
  // bar/donut drop-shadow filters.
  const gapMs = clampGapSeconds(cfg.animationGapSeconds) * 1000;
  const cycle = useDataLoop(hasData, DRAW_MS + gapMs, DRAW_MS);
  // Once true, every pass after the first crossfades its finished visuals into
  // the next draw instead of snapping to blank on reset — see crossfadeOpacity.
  const settled = useHasCompletedPass(cycle);
  // The dot only rides once the growth line has finished drawing for this
  // pass — not a global "cycle is idle" state, since the loop never idles.
  const lineDrawn = progressAt(cycle, D.growth, D.growthDur) >= 1;

  // Every hero count starts at the SAME instant (0, same as the rest of the
  // board) but its OWN duration scales with its digit count — a number in
  // the thousands (IP Assets, Patent Families) gets more time to visibly
  // count than a number like Growth Multiple (~12), while all of them stay
  // clustered near the shared board-wide settle point rather than one
  // finishing ages before another.
  const ipAssetsValue = snapshot?.ipAssets.total ?? 0;
  const ipAssetsCount = useCountUp(ipAssetsValue, cycle, 0, countDurationFor(ipAssetsValue, D.countMinDur, D.countMaxDur));
  const latestYearValue = snapshot?.patents.latestYearCount ?? 0;
  const latestYearCount = useCountUp(latestYearValue, cycle, 0, countDurationFor(latestYearValue, D.countMinDur, D.countMaxDur));
  const businessLinesValue = snapshot?.ipAssets.byGbl.length ?? 0;
  const businessLinesCount = useCountUp(businessLinesValue, cycle, 0, countDurationFor(businessLinesValue, D.countMinDur, D.countMaxDur));
  const patentFamiliesValue = snapshot?.patents.families ?? 0;
  const patentFamiliesCount = useCountUp(patentFamiliesValue, cycle, 0, countDurationFor(patentFamiliesValue, D.countMinDur, D.countMaxDur));
  const growthMultipleValue = snapshot?.patents.growthMultiple ?? 0;
  const growthMultipleCount = useCountUp(growthMultipleValue, cycle, 0, countDurationFor(growthMultipleValue, D.countMinDur, D.countMaxDur));
  // The Business Lines arrow draws itself on its OWN continuous loop, not tied
  // to the chart pass at all — it keeps cycling independently on its own beat.
  const trendProgress = useArrowLoop(hasData);

  // The dot rides the growth line only once it has finished drawing for this
  // pass, so it never animates on top of the line drawing itself.
  const dotAt = useTravellingDot(lineDrawn);

  return (
    <div className="ipp-root" style={ROOT_STYLE}>
      <style>{FONT_CSS}</style>

      {!snapshot ? (
        <CenterMessage
          title={error ? 'Unable to load data' : 'Loading portfolio…'}
          subtitle={error ?? undefined}
        />
      ) : !snapshot.meta.hasData ? (
        <CenterMessage
          title="No portfolio data yet"
          subtitle="Import the Patents and IP Assets CSVs from the admin panel to populate this dashboard."
        />
      ) : (
        <div
          style={{
            width: DESIGN_W,
            height: DESIGN_H,
            transform: `scale(${scale})`,
            transformOrigin: 'center center',
            display: 'flex',
            flexShrink: 0,
          }}
        >
          {/* ---------- Left: IP Portfolio ---------- */}
          <Reveal
            elapsed={elapsed}
            delay={T.panel}
            duration={T.panelDur}
            y={0}
            x={-16}
            style={{ ...PANEL_STYLE, background: COLORS.ipBg }}
          >
            <PanelTitle color={COLORS.ipHeading}>WIPRO IP PORTFOLIO SNAPSHOT</PanelTitle>

            <div style={{ display: 'flex', gap: 16 }}>
              <Reveal
                elapsed={elapsed}
                delay={T.card}
                duration={T.cardDur}
                style={{ flex: 1, display: 'flex' }}
              >
                <StatCard
                  value={fmt(ipAssetsCount)}
                  label="Products / Platforms"
                  caption="IP Assets"
                  bg={COLORS.ipCard}
                  valueColor={COLORS.ipHeading}
                  labelColor={COLORS.ipText}
                  captionColor={COLORS.ipMuted}
                  style={{ flex: 1 }}
                />
              </Reveal>
              <Reveal
                elapsed={elapsed}
                delay={T.card + T.cardStagger}
                duration={T.cardDur}
                style={{ flex: 1.25, display: 'flex' }}
              >
                <IpHighlightCard
                  value={fmt(businessLinesCount)}
                  label="Business Lines"
                  caption="Contributing to the IP portfolio"
                  trendProgress={trendProgress}
                />
              </Reveal>
            </div>

            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <DonutChart
                data={snapshot.ipAssets.byGbl}
                size={290}
                thickness={68}
                textColor={COLORS.ipText}
                mutedColor={COLORS.ipMuted}
                ringProgress={progressAt(cycle, D.donutRing, D.donutRingDur)}
                labelProgress={progressAt(cycle, D.donutLabels, D.donutLabelsDur)}
                cycleElapsed={cycle}
                settled={settled}
              />
            </div>

            <Reveal elapsed={elapsed} delay={T.card + T.cardStagger * 2} duration={T.cardDur} style={{ marginTop: 'auto' }}>
              <FootLabel color={COLORS.ipHeading}>IP Assets / Platforms Overview</FootLabel>
            </Reveal>
          </Reveal>

          {/* ---------- Right: Patent Portfolio ---------- */}
          <Reveal
            elapsed={elapsed}
            delay={T.panel}
            duration={T.panelDur}
            y={0}
            x={16}
            style={{
              ...PANEL_STYLE,
              flex: 1.05,
              background: `linear-gradient(160deg, ${COLORS.patentBgTop}, ${COLORS.patentBgBottom})`,
            }}
          >
            <PanelTitle color={COLORS.patentHeading}>WIPRO PATENT PORTFOLIO SNAPSHOT</PanelTitle>

            <div style={{ display: 'flex', gap: 16 }}>
              <Reveal
                elapsed={elapsed}
                delay={T.card + T.cardStagger}
                duration={T.cardDur}
                style={{ display: 'flex' }}
              >
                <PatentSizeTable snapshot={snapshot} />
              </Reveal>
              <Reveal
                elapsed={elapsed}
                delay={T.card + T.cardStagger * 2}
                duration={T.cardDur}
                style={{ flex: 1, display: 'flex' }}
              >
              <Card bg={COLORS.patentCard} grow>
                <SectionLabel color={COLORS.patentHeading}>Portfolio Growth</SectionLabel>
                {snapshot.patents.growthMultiple ? (
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                    <span className="ipp-head" style={{ fontSize: 52, fontWeight: 800, color: COLORS.patentHeading, fontVariantNumeric: 'tabular-nums' }}>
                      {growthMultipleCount}×
                    </span>
                    <span style={{ fontSize: 14, color: COLORS.patentText }}>
                      {snapshot.patents.growthFrom?.value} in {snapshot.patents.growthFrom?.year} →{' '}
                      {snapshot.patents.growthTo?.value} in {snapshot.patents.growthTo?.year}
                    </span>
                  </div>
                ) : null}
                <GrowthLine
                  points={snapshot.patents.cumulativeByGrantYear}
                  lineColor={COLORS.patentHeading}
                  areaColor="rgba(14,111,96,0.15)"
                  textColor={COLORS.patentText}
                  mutedColor={COLORS.patentMuted}
                  progress={progressAt(cycle, D.growth, D.growthDur)}
                  dotAt={dotAt}
                  cycleElapsed={cycle}
                  settled={settled}
                />
              </Card>
              </Reveal>
            </div>

            <Reveal
              elapsed={elapsed}
              delay={T.card + T.cardStagger * 3}
              duration={T.cardDur}
              style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}
            >
              <span className="ipp-head" style={{ fontSize: 20, fontWeight: 800, color: COLORS.patentHeading }}>
                Number of Patent Families:
              </span>
              <span className="ipp-head" style={{ fontSize: 20, fontWeight: 800, color: COLORS.patentText, fontVariantNumeric: 'tabular-nums' }}>
                {fmt(patentFamiliesCount)}
              </span>
            </Reveal>

            {/* One block: tech-area bars on the left, the latest-year stat as an
                inset teal card on the right — same card, with a gap so the two
                never touch or overlap. */}
            <Reveal
              elapsed={elapsed}
              delay={T.card + T.cardStagger * 4}
              duration={T.cardDur}
            >
            <Card bg={COLORS.patentCard}>
              <SectionLabel color={COLORS.patentHeading}>Patents by Emerging Technology Area</SectionLabel>
              <div style={{ display: 'flex', gap: 24, alignItems: 'flex-end' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <HorizontalBars
                    data={techBars}
                    textColor={COLORS.patentText}
                    mutedColor={COLORS.patentMuted}
                    barColor={COLORS.patentHeading}
                    axisProgress={progressAt(cycle, D.barsAxis, D.barsAxisDur)}
                    barProgress={progressAt(cycle, D.bars, D.barsDur)}
                    cycleElapsed={cycle}
                    settled={settled}
                  />
                </div>

                {snapshot.patents.latestYear ? (
                  <div
                    style={{
                      background: COLORS.patentHeading,
                      borderRadius: 18,
                      padding: 22,
                      width: 210,
                      flexShrink: 0,
                      // sit at the chart's x-axis level, not vertically centred
                      marginBottom: 26,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      gap: 8,
                    }}
                  >
                    <span
                      className="ipp-head"
                      style={{ fontSize: 54, fontWeight: 800, lineHeight: 1, color: COLORS.white, fontVariantNumeric: 'tabular-nums' }}
                    >
                      {latestYearCount}
                    </span>
                    <span style={{ fontSize: 15, lineHeight: 1.45, color: 'rgba(255,255,255,0.92)' }}>
                      new patents filed in {snapshot.patents.latestYear}
                      {snapshot.patents.prevYear
                        ? `, up from ${snapshot.patents.prevYearCount} in ${snapshot.patents.prevYear}`
                        : ''}
                    </span>
                  </div>
                ) : null}
              </div>
            </Card>
            </Reveal>
          </Reveal>
        </div>
      )}
    </div>
  );
}

// --- small presentational pieces -------------------------------------------

function PanelTitle({ children, color }: { children: React.ReactNode; color: string }) {
  return (
    <h1 className="ipp-head" style={{ fontSize: 26, fontWeight: 800, letterSpacing: 0.5, color, margin: 0 }}>
      {children}
    </h1>
  );
}

function SectionLabel({ children, color }: { children: React.ReactNode; color: string }) {
  return (
    <div className="ipp-head" style={{ fontSize: 16, fontWeight: 700, color }}>
      {children}
    </div>
  );
}

function FootLabel({ children, color }: { children: React.ReactNode; color: string }) {
  return (
    <div className="ipp-head" style={{ fontSize: 22, fontWeight: 800, color }}>
      {children}
    </div>
  );
}

function Card({
  children,
  bg,
  grow,
  marginTopAuto,
}: {
  children: React.ReactNode;
  bg: string;
  grow?: boolean;
  marginTopAuto?: boolean;
}) {
  return (
    <div
      style={{
        background: bg,
        borderRadius: 20,
        padding: 20,
        boxShadow: '0 6px 20px rgba(13,74,66,0.08)',
        ...(grow ? { flex: 1 } : {}),
        ...(marginTopAuto ? { marginTop: 'auto' } : {}),
      }}
    >
      {children}
    </div>
  );
}

function StatCard({
  value,
  valueOpacity = 1,
  label,
  caption,
  bg,
  valueColor,
  labelColor,
  captionColor,
  style,
}: {
  value: string;
  /** Fades the figure up as it rolls; the card itself never fades. */
  valueOpacity?: number;
  label: string;
  caption: string;
  bg: string;
  valueColor: string;
  labelColor: string;
  captionColor: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={{
        background: bg,
        borderRadius: 20,
        padding: '18px 22px',
        boxShadow: '0 6px 20px rgba(13,74,66,0.08)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        ...style,
      }}
    >
      <div style={{ fontSize: 13, color: captionColor, marginBottom: 2 }}>{caption}</div>
      <div
        className="ipp-head"
        style={{
          fontSize: 46,
          fontWeight: 800,
          lineHeight: 1,
          color: valueColor,
          fontVariantNumeric: 'tabular-nums',
          opacity: valueOpacity,
        }}
      >
        {value}
      </div>
      <div style={{ fontSize: 14, color: labelColor, marginTop: 4 }}>{label}</div>
    </div>
  );
}

// Second header card on the IP panel: a teal highlight tile (mirrors the two-up
// header in the reference design). Shows a real derived metric — the number of
// business lines feeding the donut below — not a hard-coded figure.
function IpHighlightCard({
  value,
  label,
  caption,
  trendProgress = 1,
}: {
  value: string;
  label: string;
  caption: string;
  /** 0→1 draw of the trend arrow. */
  trendProgress?: number;
}) {
  return (
    <div
      style={{
        flex: 1,
        background: `linear-gradient(145deg, ${COLORS.patentBgTop}, ${COLORS.patentBgBottom})`,
        borderRadius: 20,
        padding: '18px 22px',
        boxShadow: '0 6px 20px rgba(13,74,66,0.10)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 2,
      }}
    >
      <TrendBadge progress={trendProgress} />
      <div className="ipp-head" style={{ fontSize: 46, fontWeight: 800, lineHeight: 1, color: COLORS.patentHeading }}>
        {value}
      </div>
      <div style={{ fontSize: 14, fontWeight: 600, color: COLORS.patentText, marginTop: 4 }}>{label}</div>
      <div style={{ fontSize: 12, color: COLORS.patentMuted }}>{caption}</div>
    </div>
  );
}

// The rising-trend arrow. Its zigzag DRAWS ITSELF left to right each cycle,
// then the arrowhead snaps in and the whole badge gives a small lift, alongside
// the Business Lines count rolling up on the same chart cycle.
//
// `strokeDasharray`/`strokeDashoffset` are safe to animate here: unlike the
// charts, this badge carries no SVG filter, so there is nothing to re-rasterize.
const TREND_LEN = 26; // ≈ path length of the zigzag in viewBox units

function TrendBadge({ progress = 1 }: { progress?: number }) {
  // The line draws over the first 65% of the window, the head follows, and the
  // badge's lift settles last.
  const draw = Math.min(1, progress / 0.65);
  const head = Math.max(0, Math.min(1, (progress - 0.6) / 0.4));
  const lift = Math.max(0, Math.min(1, (progress - 0.5) / 0.5));

  return (
    <div
      style={{
        width: 30,
        height: 30,
        borderRadius: 9,
        background: 'rgba(255,255,255,0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 6,
        // a subtle rise as the arrow completes, echoing the upward trend
        transform: lift >= 1 ? undefined : `translate3d(0, ${2.5 * (1 - lift)}px, 0)`,
      }}
    >
      <svg
        width={18}
        height={18}
        viewBox="0 0 24 24"
        fill="none"
        stroke={COLORS.patentHeading}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline
          points="3 17 9 11 13 15 21 7"
          strokeDasharray={TREND_LEN}
          strokeDashoffset={TREND_LEN * (1 - draw)}
        />
        {/* the corner arrowhead fades + scales in once the line reaches it */}
        <polyline
          points="15 7 21 7 21 13"
          opacity={head}
          style={{
            transform: head >= 1 ? undefined : `scale(${0.7 + 0.3 * head})`,
            transformOrigin: '21px 7px',
          }}
        />
      </svg>
    </div>
  );
}

function PatentSizeTable({ snapshot }: { snapshot: PortfolioSnapshot }) {
  const rows: Array<[string, number]> = [
    ['Granted', snapshot.patents.granted],
    ['Pending', snapshot.patents.pending],
    ['Total', snapshot.patents.total],
  ];
  return (
    <Card bg={COLORS.patentCardSolid}>
      <SectionLabel color={COLORS.patentHeading}>Patent Portfolio Size</SectionLabel>
      <table style={{ borderCollapse: 'collapse', minWidth: 220 }}>
        <thead>
          <tr>
            <th className="ipp-head" style={thStyle}>STATUS</th>
            <th className="ipp-head" style={{ ...thStyle, textAlign: 'right' }}>PATENT COUNT</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, val], i) => (
            <tr key={label} style={{ background: i === rows.length - 1 ? COLORS.ipCardTint : 'transparent' }}>
              <td style={tdStyle}>{label}</td>
              <td className="ipp-head" style={{ ...tdStyle, textAlign: 'right', fontWeight: 800 }}>
                {fmt(val)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function CenterMessage({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: COLORS.ipBg,
        gap: 10,
        padding: 40,
        textAlign: 'center',
      }}
    >
      <div className="ipp-head" style={{ fontSize: 30, fontWeight: 800, color: COLORS.ipHeading }}>
        {title}
      </div>
      {subtitle ? <div style={{ fontSize: 16, color: COLORS.ipMuted, maxWidth: 560 }}>{subtitle}</div> : null}
    </div>
  );
}

// --- helpers ----------------------------------------------------------------

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

// --- styles -----------------------------------------------------------------

const thStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: 0.4,
  color: COLORS.patentMuted,
  textAlign: 'left',
  padding: '6px 14px',
  borderBottom: `1px solid ${COLORS.patentBgTop}`,
};

const tdStyle: React.CSSProperties = {
  fontSize: 16,
  color: COLORS.patentText,
  padding: '10px 14px',
};

const ROOT_STYLE: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  overflow: 'hidden',
  background: COLORS.ipBg,
  color: COLORS.ink,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const PANEL_STYLE: React.CSSProperties = {
  flex: 1,
  height: '100%',
  padding: '32px 34px',
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  overflow: 'hidden',
};

const FONT_CSS = `
.ipp-root, .ipp-root * { font-family: 'General Sans', system-ui, -apple-system, sans-serif !important; }
.ipp-root .ipp-head { font-family: 'Cabinet Grotesk', system-ui, -apple-system, sans-serif !important; }
`;
