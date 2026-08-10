import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AppWindow,
  Bell,
  CheckCircle2,
  Clock,
  FileImage,
  Link2,
  Link2Off,
  LogIn,
  Monitor,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../lib/api';
import { adminWs } from '../lib/ws';
import { useSiteStore } from '../stores/site';
import { useAuthStore } from '../stores/auth';
import { Card, KPI } from '../components/ui/Card';
import { Chip } from '../components/ui/Controls';
import { StatusDot } from '../components/ui/Status';
import { Spinner } from '../components/ui/Spinner';
import { formatDwell, formatRelativeTime } from '../lib/utils';
import { statusLabel } from '../lib/status';
import type { AnalyticsOverview, Alert, AuditLog, Device, Grain } from '../lib/types';

/**
 * Blocks, top to bottom: grain chips -> 4 KPIs -> Systems health / Usage trends /
 * Latest alerts -> Needs attention / Recent activity -> Jump to.
 *
 * The visitor figures come from real presence sensors and real touches, so they
 * read zero on a site whose sensors are not installed yet or whose devices are
 * not grouped into zones. That is the honest answer, not a bug.
 */

interface Schedule {
  id: string;
  is_enabled: boolean;
}

const GRAINS: Grain[] = ['day', 'week', 'month'];

const JUMP = [
  { to: '/devices', label: 'Devices', icon: Monitor },
  { to: '/apps', label: 'Apps', icon: AppWindow },
  { to: '/content', label: 'Media', icon: FileImage },
  { to: '/schedules', label: 'Schedules', icon: Clock },
  { to: '/alerts', label: 'Alerts', icon: Bell },
];

/** Same roles the sidebar gates /analytics on — keep the two in step. */
const ANALYTICS_ROLES = ['super_admin', 'site_admin', 'content_manager'];

/**
 * An audit action maps to an icon, never to a colour. The action succeeded —
 * a deletion is not an error — so hue would be lying; the glyph carries the
 * distinction instead, the same way status is shape-coded rather than hue-coded.
 */
function actionIcon(action: string): typeof Activity {
  const a = action.toLowerCase();
  if (a.includes('delet') || a.includes('remov')) return Trash2;
  if (a.includes('upload')) return Upload;
  if (a.includes('unassign')) return Link2Off;
  if (a.includes('assign')) return Link2;
  if (a.includes('ack')) return CheckCircle2;
  if (a.includes('login') || a.includes('log in')) return LogIn;
  if (a.includes('updat') || a.includes('edit') || a.includes('modif') || a.includes('sav') || a.includes('chang'))
    return Pencil;
  if (a.includes('creat') || a.includes('add')) return Plus;
  return Activity;
}

export function DashboardPage() {
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const sites = useSiteStore((s) => s.sites);
  const role = useAuthStore((s) => s.user?.role);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [grain, setGrain] = useState<Grain>('week');

  // -- Queries ---

  const overviewQuery = useQuery({
    queryKey: ['analytics-overview', activeSiteId, grain],
    queryFn: () =>
      api.get<AnalyticsOverview>(`/analytics/overview?site_id=${activeSiteId}&grain=${grain}`),
    enabled: !!activeSiteId,
    refetchInterval: 60_000,
  });

  const devicesQuery = useQuery({
    queryKey: ['devices', activeSiteId],
    queryFn: () => api.get<Device[]>(`/devices?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const schedulesQuery = useQuery({
    queryKey: ['schedules', activeSiteId],
    queryFn: () => api.get<Schedule[]>(`/schedules?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const appsQuery = useQuery({
    queryKey: ['apps', activeSiteId],
    queryFn: () => api.get<{ id: string; name: string }[]>(`/apps?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const alertsQuery = useQuery({
    queryKey: ['alerts', activeSiteId, 'unack'],
    queryFn: async () => {
      const res = await api.get<{ alerts: Alert[]; total: number }>(
        `/alerts?site_id=${activeSiteId}&acknowledged=false`
      );
      return res.alerts;
    },
    enabled: !!activeSiteId,
  });

  const auditQuery = useQuery({
    queryKey: ['auditLogs', activeSiteId],
    queryFn: async () => {
      const res = await api.get<{ logs: AuditLog[]; total: number }>(
        `/audit-logs?site_id=${activeSiteId}&limit=6`
      );
      return res.logs;
    },
    enabled: !!activeSiteId,
    refetchInterval: 60_000,
  });

  // -- Real-time updates ---

  useEffect(() => {
    const unsubStatus = adminWs.on('device:status', (_event, data) => {
      const payload = data as { device_id: string; status: Device['status'] };
      queryClient.setQueryData<Device[]>(['devices', activeSiteId], (prev) =>
        prev?.map((d) => (d.id === payload.device_id ? { ...d, status: payload.status } : d))
      );
    });

    const unsubAlert = adminWs.on('alert:created', () => {
      queryClient.invalidateQueries({ queryKey: ['alerts', activeSiteId] });
      queryClient.invalidateQueries({ queryKey: ['analytics-overview', activeSiteId] });
    });

    return () => {
      unsubStatus();
      unsubAlert();
    };
  }, [activeSiteId, queryClient]);

  // -- Derived data ---

  const ov = overviewQuery.data;
  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const apps = appsQuery.data ?? [];
  const schedules = schedulesQuery.data ?? [];
  const alerts = alertsQuery.data ?? [];
  const auditLogs = useMemo(() => auditQuery.data ?? [], [auditQuery.data]);

  const onlineCount = devices.filter((d) => d.status === 'online').length;
  const offlineCount = devices.filter((d) => d.status === 'offline').length;
  const errorCount = devices.filter((d) => d.status === 'error').length;
  const enabledSchedules = schedules.filter((s) => s.is_enabled).length;
  const unassignedDevices = devices.filter((d) => !d.app_id).length;

  const openAlertCount = ov?.alerts.total ?? 0;

  const attentionDevices = useMemo(() => {
    const errors = devices.filter((d) => d.status === 'error');
    const offline = devices.filter((d) => d.status === 'offline');
    return [...errors, ...offline].slice(0, 8);
  }, [devices]);

  const recentLogs = useMemo(() => {
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(0, 0, 0, 0);
    return auditLogs.filter((log) => new Date(log.created_at) >= yesterday);
  }, [auditLogs]);

  const visitorDelta = ov ? ov.kpis.visitors - ov.kpis.visitorsPrev : 0;
  const maxZone = ov ? Math.max(...ov.heatmap.map((z) => z.visitors), 1) : 1;
  /* The server returns the five highest-ranked devices whether or not any of
     them saw a visitor. A leaderboard of zeroes is noise, so drop them and let
     the empty state say what is actually true. */
  const topDevices = (ov?.top ?? []).filter((t) => t.visitors > 0);
  const attentionCount = attentionDevices.length + (unassignedDevices > 0 ? 1 : 0);
  const site = sites.find((s) => s.id === activeSiteId);
  const canSeeAnalytics = !!role && ANALYTICS_ROLES.includes(role);

  // -- Loading / no site ---

  if (!activeSiteId) return <div className="sm t2">Select a site to view the dashboard.</div>;

  if (devicesQuery.isLoading || appsQuery.isLoading || schedulesQuery.isLoading) {
    return <Spinner label="Loading dashboard" />;
  }

  // -- Render ---

  return (
    <div className="grid" style={{ gap: 20 }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1>{site?.name ?? 'Dashboard'}</h1>
          <div className="sm t2" style={{ marginTop: 2 }}>
            {devices.length} devices &middot; {apps.length} apps &middot; {enabledSchedules} of{' '}
            {schedules.length} schedules active
          </div>
        </div>
        <div className="row" style={{ gap: 4 }}>
          {GRAINS.map((g) => (
            <Chip key={g} on={grain === g} onClick={() => setGrain(g)}>
              {g[0].toUpperCase() + g.slice(1)}
            </Chip>
          ))}
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <KPI
          label={`Visitors (${grain})`}
          value={ov ? ov.kpis.visitors.toLocaleString() : '—'}
          sub={ov ? `${visitorDelta >= 0 ? '+' : ''}${visitorDelta.toLocaleString()} vs prev` : ''}
        />
        <KPI
          label="Devices online"
          value={onlineCount}
          sub={`of ${devices.length || '—'}`}
          color={offlineCount > 0 || errorCount > 0 ? 'warn' : 'ok'}
        />
        <KPI
          label="Avg dwell"
          value={ov ? formatDwell(ov.kpis.avgDwellS) : '—'}
          sub={ov ? `${ov.kpis.sessions.toLocaleString()} sessions` : ''}
        />
        <KPI
          label="Open alerts"
          value={openAlertCount}
          sub={openAlertCount > 0 ? `${ov?.alerts.critical ?? 0} critical` : 'all clear'}
          color={openAlertCount ? 'warn' : 'ok'}
        />
      </div>

      <div
        className="grid"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', alignItems: 'start' }}
      >
        <Card title="Systems health" action={<Link to="/devices" className="sm t2">Devices →</Link>}>
          <HealthBar online={onlineCount} error={errorCount} offline={offlineCount} />
          <div
            className="grid sm"
            style={{ gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px 18px', marginTop: 12 }}
          >
            <span className="row" style={{ gap: 6 }}>
              <StatusDot status="online" /> Online <b style={{ marginLeft: 'auto' }}>{onlineCount}</b>
            </span>
            <span className="row" style={{ gap: 6 }}>
              <StatusDot status="error" /> Error <b style={{ marginLeft: 'auto' }}>{errorCount}</b>
            </span>
            <span className="row" style={{ gap: 6 }}>
              <StatusDot status="offline" /> Offline <b style={{ marginLeft: 'auto' }}>{offlineCount}</b>
            </span>
          </div>

          <div className="lbl" style={{ margin: '14px 0 6px' }}>
            Fleet averages
          </div>
          {ov && (ov.avg_cpu !== null || ov.avg_mem !== null || ov.avg_temp !== null) ? (
            <div className="grid sm" style={{ gap: 6 }}>
              <Meter label="CPU" value={ov.avg_cpu} pct={ov.avg_cpu} unit="%" warnAt={70} badAt={90} />
              <Meter label="Memory" value={ov.avg_mem} pct={ov.avg_mem} unit="%" warnAt={80} badAt={92} />
              {/* Temperature is not a percentage. The bar is scaled against an 80 °C
                  ceiling so it stays readable, while the printed figure stays in °C.
                  50 °C is the same "running hot" line the server's analytics use. */}
              <Meter
                label="Temperature"
                value={ov.avg_temp}
                pct={ov.avg_temp === null ? null : (ov.avg_temp / 80) * 100}
                unit="°C"
                warnAt={62.5}
                badAt={87.5}
              />
            </div>
          ) : (
            <div className="sm t2">No health data reported yet.</div>
          )}
        </Card>

        <Card
          title="Usage trends"
          action={canSeeAnalytics ? <Link to="/analytics" className="sm t2">Analytics →</Link> : undefined}
        >
          <div className="lbl" style={{ marginBottom: 6 }}>
            Visitors by hour
          </div>
          {/* An all-zero series would draw a bare axis with nothing above it,
              which reads as a broken chart rather than an empty one. */}
          {ov && ov.hourly.some((v) => v > 0) ? (
            <HourlyBars values={ov.hourly} />
          ) : (
            <div className="sm t2">No visitors recorded in this window.</div>
          )}

          <div className="lbl" style={{ margin: '14px 0 6px' }}>
            Top devices this {grain}
          </div>
          {topDevices.length > 0 ? (
            topDevices.map((t, i) => (
              <div
                key={t.code}
                className="row sm"
                style={{ justifyContent: 'space-between', padding: '2px 0' }}
              >
                <span>
                  {i + 1}. {t.name}
                </span>
                <b>{t.visitors.toLocaleString()}</b>
              </div>
            ))
          ) : (
            <div className="sm t2">No interactions recorded in this window.</div>
          )}
        </Card>

        <Card title="Latest alerts" action={<Link to="/alerts" className="sm t2">All →</Link>}>
          {alerts.length === 0 ? (
            <div className="sm t2" style={{ padding: '6px 0' }}>
              No open alerts. The exhibition is quiet.
            </div>
          ) : (
            alerts.slice(0, 4).map((a) => (
              <button
                key={a.id}
                type="button"
                className="list-row"
                onClick={() => navigate('/alerts')}
              >
                <span
                  className={`badge ${a.severity === 'critical' || a.severity === 'high' ? 'bad' : 'warn'}`}
                >
                  {a.severity}
                </span>
                <span className="ell" title={a.message}>
                  {a.message}
                </span>
              </button>
            ))
          )}

          <div className="lbl" style={{ margin: '14px 0 6px' }}>
            Busiest zones
          </div>
          {ov && ov.heatmap.length > 0 ? (
            [...ov.heatmap]
              .sort((a, b) => b.visitors - a.visitors)
              .slice(0, 5)
              .map((z) => (
                <div key={z.zone} style={{ marginBottom: 4 }}>
                  <div className="row xs" style={{ justifyContent: 'space-between' }}>
                    <span>{z.zone}</span>
                    <b>{z.visitors.toLocaleString()}</b>
                  </div>
                  <div className="bar">
                    <i style={{ width: `${(z.visitors / maxZone) * 100}%`, background: 'var(--info)' }} />
                  </div>
                </div>
              ))
          ) : (
            <div className="sm t2">No zones defined.</div>
          )}
        </Card>
      </div>

      <div
        className="grid"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', alignItems: 'start' }}
      >
        <Card
          title={
            <div className="row" style={{ gap: 8 }}>
              <h2>Needs attention</h2>
              {attentionCount > 0 && <span className="badge warn">{attentionCount}</span>}
            </div>
          }
          action={<Link to="/devices" className="sm t2">Devices →</Link>}
        >
          {attentionCount === 0 ? (
            <div className="row sm t2" style={{ gap: 8, padding: '6px 0' }}>
              <StatusDot status="online" /> Every device is online and assigned.
            </div>
          ) : (
            <div className="grid" style={{ gap: 0 }}>
              {attentionDevices.map((device) => (
                <button
                  key={device.id}
                  type="button"
                  className="list-row"
                  onClick={() => navigate(`/devices/${device.id}`)}
                >
                  <StatusDot status={device.status} />
                  <span className="ell">{device.display_name}</span>
                  <span className={`badge ${device.status === 'error' ? 'warn' : 'bad'}`}>
                    {statusLabel(device.status)}
                  </span>
                </button>
              ))}

              {unassignedDevices > 0 && (
                <button type="button" className="list-row" onClick={() => navigate('/devices')}>
                  <StatusDot status="unavailable" />
                  <span className="ell">
                    {unassignedDevices} device{unassignedDevices > 1 ? 's' : ''} with no app assigned
                  </span>
                  <span className="badge muted">Assign</span>
                </button>
              )}
            </div>
          )}
        </Card>

        <Card title="Recent activity" action={<Link to="/logs" className="sm t2">Logs →</Link>}>
          {recentLogs.length === 0 ? (
            <div className="sm t2" style={{ padding: '6px 0' }}>
              Nothing has changed since yesterday.
            </div>
          ) : (
            recentLogs.slice(0, 6).map((entry) => {
              const Icon = actionIcon(entry.action);
              return (
                <div key={entry.id} className="list-row">
                  <Icon className="h-4 w-4 t2" style={{ flexShrink: 0 }} />
                  <span className="ell">
                    <b>{entry.user_name ?? 'System'}</b> {entry.action}
                    {entry.entity_type && <span className="t3"> {entry.entity_type}</span>}
                  </span>
                  <span className="xs t3 mono" style={{ flexShrink: 0 }}>
                    {formatRelativeTime(entry.created_at)}
                  </span>
                </div>
              );
            })
          )}
        </Card>
      </div>

      <div>
        <div className="lbl" style={{ marginBottom: 10 }}>
          Jump to
        </div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
          {JUMP.map((j) => {
            const Icon = j.icon;
            return (
              <Link key={j.to} to={j.to} className="card row jump-tile" style={{ gap: 12 }}>
                <Icon className="h-5 w-5" />
                <b>{j.label}</b>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Stacked proportion bar over the three connectivity states this system has.
 * Offline is red and error amber, per the shape-and-hue scheme in Status.tsx:
 * a dark screen in front of a visitor outranks an agent that is up and complaining.
 */
function HealthBar({ online, error, offline }: { online: number; error: number; offline: number }) {
  const total = Math.max(1, online + error + offline);
  const seg = (n: number, c: string) => (
    <i style={{ height: '100%', width: `${(n / total) * 100}%`, background: c, float: 'left' }} />
  );
  return (
    <div className="bar" style={{ height: 12 }}>
      {seg(online, 'var(--ok)')}
      {seg(error, 'var(--warn)')}
      {seg(offline, 'var(--bad)')}
    </div>
  );
}

/** Labelled proportion bar that colours itself once it crosses a threshold. */
function Meter({
  label,
  value,
  pct,
  unit,
  warnAt,
  badAt,
}: {
  label: string;
  value: number | null;
  /** 0-100. Separate from `value` so a °C reading can be plotted against a ceiling. */
  pct: number | null;
  unit: string;
  warnAt: number;
  badAt: number;
}) {
  if (value === null || pct === null) return null;
  const w = Math.max(0, Math.min(100, pct));
  const color = w >= badAt ? 'var(--bad)' : w >= warnAt ? 'var(--warn)' : 'var(--ok)';
  return (
    <div>
      <div className="row sm" style={{ justifyContent: 'space-between' }}>
        <span>{label}</span>
        <b>
          {value}
          {unit}
        </b>
      </div>
      <div className="bar" style={{ marginTop: 3 }}>
        <i style={{ width: `${w}%`, background: color }} />
      </div>
    </div>
  );
}

/** Visitors per hour of the site's local day. */
function HourlyBars({ values }: { values: number[] }) {
  const max = Math.max(...values, 1);
  return (
    <svg viewBox={`0 0 ${Math.max(values.length, 1) * 10} 56`} style={{ width: '100%' }} role="img" aria-label="Visitors by hour of day">
      {values.map((v, i) => (
        <rect
          key={i}
          x={i * 10 + 1.5}
          y={46 - (v / max) * 42}
          width={7}
          height={(v / max) * 42}
          rx={1}
          fill="var(--info)"
        >
          <title>{`${String(i).padStart(2, '0')}:00 — ${v}`}</title>
        </rect>
      ))}
      {values.map(
        (_, i) =>
          i % 3 === 0 && (
            <text key={i} x={i * 10 + 5} y={54} fontSize={5} textAnchor="middle" fill="var(--text-2)">
              {i}
            </text>
          )
      )}
    </svg>
  );
}
