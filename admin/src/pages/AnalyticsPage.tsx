import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Clock,
  Download,
  Flame,
  Lightbulb,
  Minus,
  MousePointerClick,
  Timer,
  TrendingUp,
  Users,
} from 'lucide-react';
import clsx from 'clsx';
import { api } from '../lib/api';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import type { Device } from '../lib/types';

// ---------------------------------------------------------------------------
// Types — mirror the server payloads in routes/analytics.ts + routes/engagement.ts
// ---------------------------------------------------------------------------

type Grain = 'day' | 'week' | 'month';
type Level = 'site' | 'zone' | 'device';

interface OverviewResponse {
  total: number;
  status: Record<string, number>;
  online_pct: number;
  avg_cpu: number | null;
  avg_mem: number | null;
  avg_temp: number | null;
  alerts: { low: number; medium: number; high: number; critical: number; total: number };
  grain: Grain;
  simulated: boolean;
  kpis: {
    visitors: number;
    visitorsPrev: number;
    sessions: number;
    avgDwellS: number;
    interactions: number;
    devicesOnline: number;
    devicesTotal: number;
    powerKwh: number;
  };
  hourly: number[];
  heatmap: Array<{ zone: string; visitors: number }>;
  top: Array<{ code: string; name: string; visitors: number }>;
}

interface DrillMetrics {
  visitors: number;
  sessions: number;
  avgDwellS: number;
  interactions: { touches: number; gestures: number; presence: number };
  interactionsTotal: number;
  hourly: number[];
}

interface DrillResponse {
  level: Level;
  name: string;
  metrics: DrillMetrics;
  children: Array<{ id: string; name: string; level: Level; visitors: number }>;
  trend: number[];
}

interface OperationalResponse {
  uptimePct: number;
  byStatus: Record<string, number>;
  lamps: Array<{ id: string; lampHours: number; remaining: number }>;
  hotDevices: Array<{ id: string; tempC: number }>;
}

interface Crumb {
  level: Level;
  id: string | null;
  name: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const GRAINS: Array<{ value: Grain; label: string }> = [
  { value: 'day', label: 'Today' },
  { value: 'week', label: '7 days' },
  { value: 'month', label: '30 days' },
];

/** Seconds → the shortest reading that keeps a minute visible (e.g. "2m 05s"). */
function formatDwell(seconds: number): string {
  if (seconds <= 0) return '—';
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function formatCount(n: number): string {
  return n.toLocaleString();
}

/** Hour index → a 12-hour clock label, matching how staff talk about opening times. */
function hourLabel(hour: number): string {
  const period = hour >= 12 ? 'pm' : 'am';
  const h = hour % 12 || 12;
  return `${h}${period}`;
}

// ---------------------------------------------------------------------------
// Small presentational pieces
// ---------------------------------------------------------------------------

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  delta,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  sub?: string;
  /** Percent change vs the previous window. Undefined hides the chip entirely. */
  delta?: number;
}) {
  const showDelta = delta !== undefined && Number.isFinite(delta);
  const DeltaIcon = !showDelta || delta === 0 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;

  return (
    <div className="bryzos-card rounded-2xl p-4 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-surface-400">
          {label}
        </span>
        <Icon className="h-4 w-4 text-surface-400" />
      </div>
      <div className="text-3xl font-bold text-surface-900 tracking-tight leading-none tabular-nums">
        {value}
      </div>
      <div className="flex items-center gap-2 min-h-[20px]">
        {showDelta && (
          <span
            className={clsx(
              'inline-flex items-center gap-0.5 text-xs font-semibold rounded-full px-1.5 py-0.5',
              delta === 0 && 'bg-surface-100 text-surface-500',
              delta > 0 && 'bg-emerald-50 text-emerald-600',
              delta < 0 && 'bg-red-50 text-red-500'
            )}
          >
            <DeltaIcon className="h-3 w-3" />
            {delta === 0 ? 'flat' : `${Math.abs(Math.round(delta))}%`}
          </span>
        )}
        {sub && <span className="text-xs text-surface-400 truncate">{sub}</span>}
      </div>
    </div>
  );
}

/**
 * Hour-of-day bars. Deliberately unlabelled per bar — 24 labels don't fit, and
 * the shape (when the building is busy) is the whole point. The busiest hour is
 * called out in words underneath instead.
 */
function HourlyBars({ hourly }: { hourly: number[] }) {
  const max = Math.max(...hourly, 1);
  const busiest = hourly.indexOf(Math.max(...hourly));
  const hasData = hourly.some((h) => h > 0);

  return (
    <div>
      <div className="flex items-end gap-[3px] h-32">
        {hourly.map((count, hour) => (
          <div key={hour} className="flex-1 flex flex-col justify-end h-full group relative">
            <div
              className={clsx(
                'rounded-t transition-colors',
                hasData && hour === busiest ? 'bg-primary-500' : 'bg-primary-500/25'
              )}
              style={{ height: `${Math.max((count / max) * 100, count > 0 ? 4 : 1)}%` }}
            />
            <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 hidden group-hover:block whitespace-nowrap rounded-lg bg-surface-900 px-2 py-1 text-[11px] text-white z-10">
              {hourLabel(hour)} · {formatCount(count)}
            </div>
          </div>
        ))}
      </div>
      <div className="flex justify-between mt-1.5 text-[11px] text-surface-400">
        <span>12am</span>
        <span>6am</span>
        <span>12pm</span>
        <span>6pm</span>
        <span>11pm</span>
      </div>
      <p className="text-xs text-surface-500 mt-2">
        {hasData
          ? `Busiest around ${hourLabel(busiest)}.`
          : 'No visitors recorded in this window yet.'}
      </p>
    </div>
  );
}

/** Horizontal ranked bars — used for both zones and top devices. */
function RankedBars({
  rows,
  emptyText,
  onSelect,
}: {
  rows: Array<{ key: string; label: string; value: number }>;
  emptyText: string;
  onSelect?: (key: string) => void;
}) {
  const max = Math.max(...rows.map((r) => r.value), 1);

  if (rows.length === 0 || rows.every((r) => r.value === 0)) {
    return <p className="text-sm text-surface-400 py-6 text-center">{emptyText}</p>;
  }

  return (
    <div className="space-y-2.5">
      {rows.map((row) => {
        const Row = (
          <>
            <div className="flex items-baseline justify-between gap-3 mb-1">
              <span className="text-sm text-surface-700 truncate">{row.label}</span>
              <span className="text-sm font-semibold text-surface-900 tabular-nums shrink-0">
                {formatCount(row.value)}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-surface-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-primary-500"
                style={{ width: `${(row.value / max) * 100}%` }}
              />
            </div>
          </>
        );

        return onSelect ? (
          <button
            key={row.key}
            onClick={() => onSelect(row.key)}
            className="w-full text-left rounded-lg -mx-1 px-1 py-1 hover:bg-surface-50 transition-colors"
          >
            {Row}
          </button>
        ) : (
          <div key={row.key}>{Row}</div>
        );
      })}
    </div>
  );
}

function Card({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="bryzos-card rounded-3xl overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--glass-border)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-bold text-surface-900 text-lg leading-tight">{title}</h2>
          {subtitle && <p className="text-xs text-surface-400 mt-0.5">{subtitle}</p>}
        </div>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// AnalyticsPage
// ---------------------------------------------------------------------------

export function AnalyticsPage() {
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);

  const [grain, setGrain] = useState<Grain>('week');
  const [deviceFilter, setDeviceFilter] = useState<string>('');
  // Breadcrumb trail for the drill-down. The first entry is always the site.
  const [trail, setTrail] = useState<Crumb[]>([{ level: 'site', id: null, name: 'Whole site' }]);
  const current = trail[trail.length - 1];

  const deviceQuery = deviceFilter ? `&device_id=${deviceFilter}` : '';

  const { data: overview, isLoading } = useQuery({
    queryKey: ['analytics-overview', activeSiteId, grain, deviceFilter],
    queryFn: () =>
      api.get<OverviewResponse>(
        `/analytics/overview?site_id=${activeSiteId}&grain=${grain}${deviceQuery}`
      ),
    enabled: !!activeSiteId,
    refetchInterval: 60_000,
  });

  const { data: drill } = useQuery({
    queryKey: ['analytics-drill', activeSiteId, grain, current.level, current.id],
    queryFn: () =>
      api.get<DrillResponse>(
        `/analytics/drill?site_id=${activeSiteId}&grain=${grain}&level=${current.level}` +
          (current.id ? `&id=${current.id}` : '')
      ),
    enabled: !!activeSiteId,
  });

  const { data: operational } = useQuery({
    queryKey: ['analytics-operational', activeSiteId, deviceFilter],
    queryFn: () =>
      api.get<OperationalResponse>(
        `/analytics/operational?site_id=${activeSiteId}&hours=24${deviceQuery}`
      ),
    enabled: !!activeSiteId,
    refetchInterval: 60_000,
  });

  const { data: devices = [] } = useQuery({
    queryKey: ['devices', activeSiteId],
    queryFn: () => api.get<Device[]>(`/devices?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const visitorDelta = useMemo(() => {
    if (!overview) return undefined;
    const { visitors, visitorsPrev } = overview.kpis;
    // With no previous window there is no honest percentage to show.
    if (visitorsPrev === 0) return undefined;
    return ((visitors - visitorsPrev) / visitorsPrev) * 100;
  }, [overview]);

  const handleExport = async () => {
    if (!activeSiteId) return;
    const hours = grain === 'day' ? 24 : grain === 'week' ? 24 * 7 : 24 * 30;
    try {
      const blob = await api.getBlob(
        `/engagement/export.csv?site_id=${activeSiteId}&hours=${hours}${deviceQuery}`
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `engagement-${grain}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      addToast('error', 'Export failed');
    }
  };

  const drillInto = (child: { id: string; name: string; level: Level }) => {
    setTrail((t) => [...t, { level: child.level, id: child.id, name: child.name }]);
  };

  if (!activeSiteId) {
    return (
      <EmptyState
        icon={TrendingUp}
        title="No site selected"
        description="Pick a site from the header to see its visitor engagement."
      />
    );
  }

  if (isLoading || !overview) {
    return (
      <div className="flex items-center justify-center py-24 text-surface-400">
        <Spinner size="lg" />
      </div>
    );
  }

  const { kpis } = overview;

  return (
    <div className="space-y-4">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-surface-900">Analytics</h1>
          <p className="text-sm text-surface-500 mt-0.5">
            Visitor engagement measured from presence sensors and screen touches.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={deviceFilter}
            onChange={(e) => setDeviceFilter(e.target.value)}
            className="h-9 px-2 rounded-xl border border-surface-300 card-bg text-sm text-surface-700 focus:outline-none focus:ring-1 focus:ring-primary-500"
          >
            <option value="">All devices</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.display_name || d.slug || d.id}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-xl border border-surface-300 overflow-hidden">
            {GRAINS.map((g) => (
              <button
                key={g.value}
                onClick={() => setGrain(g.value)}
                className={clsx(
                  'h-9 px-3 text-sm font-medium transition-colors',
                  grain === g.value
                    ? 'bg-primary-500 text-white'
                    : 'card-bg text-surface-600 hover:bg-surface-100'
                )}
              >
                {g.label}
              </button>
            ))}
          </div>

          <button
            onClick={handleExport}
            className="h-9 px-3 inline-flex items-center gap-1.5 rounded-xl border border-surface-300 card-bg text-sm font-medium text-surface-600 hover:bg-surface-100 transition-colors"
            title="Download raw interaction events as CSV"
          >
            <Download className="h-4 w-4" />
            Export
          </button>
        </div>
      </div>

      {/* ── KPI row ── */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        <KpiCard
          icon={Users}
          label="Visitors"
          value={formatCount(kpis.visitors)}
          delta={visitorDelta}
          sub="vs previous period"
        />
        <KpiCard
          icon={Activity}
          label="Engaged sessions"
          value={formatCount(kpis.sessions)}
          sub={
            kpis.visitors > 0
              ? `${Math.round((kpis.sessions / kpis.visitors) * 100)}% of visitors`
              : undefined
          }
        />
        <KpiCard
          icon={Timer}
          label="Avg dwell"
          value={formatDwell(kpis.avgDwellS)}
          sub="per visit"
        />
        <KpiCard
          icon={MousePointerClick}
          label="Interactions"
          value={formatCount(kpis.interactions)}
          sub="touches, gestures & approaches"
        />
      </motion.div>

      {/* ── Hourly + zones ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <Card title="When visitors come" subtitle="Visits by hour of day, in site time">
            <HourlyBars hourly={overview.hourly} />
          </Card>
        </div>

        <Card title="Busiest zones" subtitle="Visits per zone">
          <RankedBars
            rows={overview.heatmap.map((z) => ({ key: z.zone, label: z.zone, value: z.visitors }))}
            emptyText="No zones yet. Group devices into a zone to compare galleries."
          />
        </Card>
      </div>

      {/* ── Drill-down + top devices ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <Card
            title="Break it down"
            subtitle="Site → zone → device. The same numbers at every level."
          >
            {/* Breadcrumb */}
            <nav className="flex items-center flex-wrap gap-1 mb-4 text-sm">
              {trail.map((crumb, i) => (
                <span key={`${crumb.level}-${crumb.id ?? 'root'}`} className="flex items-center gap-1">
                  {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-surface-400" />}
                  {i === trail.length - 1 ? (
                    <span className="font-semibold text-surface-900">{drill?.name ?? crumb.name}</span>
                  ) : (
                    <button
                      onClick={() => setTrail((t) => t.slice(0, i + 1))}
                      className="text-surface-500 hover:text-surface-700 transition-colors"
                    >
                      {crumb.name}
                    </button>
                  )}
                </span>
              ))}
            </nav>

            {drill ? (
              <>
                <div className="grid grid-cols-3 gap-3 mb-5">
                  <div>
                    <div className="text-xs text-surface-400 uppercase tracking-wider">Visitors</div>
                    <div className="text-xl font-bold text-surface-900 tabular-nums">
                      {formatCount(drill.metrics.visitors)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-surface-400 uppercase tracking-wider">Sessions</div>
                    <div className="text-xl font-bold text-surface-900 tabular-nums">
                      {formatCount(drill.metrics.sessions)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-surface-400 uppercase tracking-wider">Avg dwell</div>
                    <div className="text-xl font-bold text-surface-900 tabular-nums">
                      {formatDwell(drill.metrics.avgDwellS)}
                    </div>
                  </div>
                </div>

                {drill.children.length > 0 ? (
                  <RankedBars
                    rows={drill.children.map((c) => ({
                      key: c.id,
                      label: c.name,
                      value: c.visitors,
                    }))}
                    emptyText="Nothing below this level."
                    onSelect={(id) => {
                      const child = drill.children.find((c) => c.id === id);
                      if (child) drillInto(child);
                    }}
                  />
                ) : (
                  <p className="text-sm text-surface-400 py-4 text-center">
                    This is a single device — nothing further to break down.
                  </p>
                )}
              </>
            ) : (
              <div className="flex justify-center py-8 text-surface-400">
                <Spinner />
              </div>
            )}
          </Card>
        </div>

        <Card title="Top devices" subtitle="By visitors in this window">
          <RankedBars
            rows={overview.top.map((t) => ({
              key: t.code,
              label: t.name,
              value: t.visitors,
            }))}
            emptyText="No visits recorded yet."
          />
        </Card>
      </div>

      {/* ── Operational ── */}
      {operational && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card title="Fleet uptime" subtitle="Share of expected health reports received, last 24h">
            <div className="text-4xl font-bold text-surface-900 tabular-nums">
              {operational.uptimePct}%
            </div>
            <div className="h-2 rounded-full bg-surface-100 overflow-hidden mt-3">
              <div
                className={clsx(
                  'h-full rounded-full',
                  operational.uptimePct >= 95
                    ? 'bg-emerald-500'
                    : operational.uptimePct >= 80
                      ? 'bg-amber-500'
                      : 'bg-red-500'
                )}
                style={{ width: `${operational.uptimePct}%` }}
              />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-surface-500">
              {Object.entries(operational.byStatus).map(([status, count]) => (
                <span key={status} className="capitalize">
                  {status}: <span className="font-semibold text-surface-700">{count}</span>
                </span>
              ))}
            </div>
          </Card>

          <Card title="Running hot" subtitle="Above 50°C in the last 15 minutes">
            {operational.hotDevices.length === 0 ? (
              <p className="text-sm text-surface-400 py-6 text-center">
                Nothing running hot. All within range.
              </p>
            ) : (
              <div className="space-y-2">
                {operational.hotDevices.map((d) => (
                  <div key={d.id} className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-sm text-surface-700">
                      <Flame className="h-4 w-4 text-red-500" />
                      {d.id}
                    </span>
                    <span className="text-sm font-semibold text-surface-900 tabular-nums">
                      {d.tempC}°C
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Hidden entirely with no projectors on site — an empty lamp card would
              imply the museum has projectors that aren't reporting. */}
          {operational.lamps.length > 0 && (
            <Card title="Projector lamps" subtitle="Hours remaining of an assumed 5000h life">
              <div className="space-y-2.5">
                {operational.lamps.map((l) => (
                  <div key={l.id}>
                    <div className="flex items-baseline justify-between gap-3 mb-1">
                      <span className="flex items-center gap-2 text-sm text-surface-700 truncate">
                        <Lightbulb className="h-4 w-4 text-amber-500 shrink-0" />
                        {l.id}
                      </span>
                      <span className="text-sm font-semibold text-surface-900 tabular-nums shrink-0">
                        {formatCount(l.remaining)}h left
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-surface-100 overflow-hidden">
                      <div
                        className={clsx(
                          'h-full rounded-full',
                          l.remaining < 2000 ? 'bg-amber-500' : 'bg-emerald-500'
                        )}
                        style={{ width: `${Math.min(100, (l.remaining / 5000) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      <p className="flex items-center gap-1.5 text-xs text-surface-400 pt-1">
        <Clock className="h-3.5 w-3.5" />
        Rolled up every 5 minutes. Raw events are kept 90 days; hourly totals 13 months.
      </p>
    </div>
  );
}
