import { useEffect, useMemo, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import {
  Monitor,
  FileImage,
  Clock,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  XCircle,
  WifiOff,
  AppWindow,
  Zap,
} from 'lucide-react';
import clsx from 'clsx';
import { api } from '../lib/api';
import { adminWs } from '../lib/ws';
import { useSiteStore } from '../stores/site';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Spinner } from '../components/ui/Spinner';
import type { Device, Content, Alert, AuditLog } from '../lib/types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Schedule {
  id: string;
  is_enabled: boolean;
}

interface AlertSummary {
  high: number;
  medium: number;
  low: number;
  critical: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatRelativeTime(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diffMs = now - then;

  if (diffMs < 0) return 'just now';

  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 60) return `${seconds}s ago`;

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;

  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

const severityToBadge: Record<string, 'danger' | 'warning' | 'info' | 'neutral'> = {
  critical: 'danger',
  high: 'danger',
  medium: 'warning',
  low: 'info',
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function DashboardPage() {
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const userName = useAuthStore((s) => s.user?.name);
  const addToast = useToastStore((s) => s.addToast);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [onboardingDismissed, setOnboardingDismissed] = useState(() => {
    try {
      return localStorage.getItem('lightman_onboarding_dismissed') === 'true';
    } catch {
      return false;
    }
  });

  // -- Queries ---

  const devicesQuery = useQuery({
    queryKey: ['devices', activeSiteId],
    queryFn: () => api.get<Device[]>(`/devices?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const contentQuery = useQuery({
    queryKey: ['content', activeSiteId],
    queryFn: () => api.get<Content[]>(`/content?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const schedulesQuery = useQuery({
    queryKey: ['schedules', activeSiteId],
    queryFn: () => api.get<Schedule[]>(`/schedules?site_id=${activeSiteId}`),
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

  const alertSummaryQuery = useQuery({
    queryKey: ['alertSummary', activeSiteId],
    queryFn: () =>
      api.get<AlertSummary>(`/alerts/summary?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const appsQuery = useQuery({
    queryKey: ['apps', activeSiteId],
    queryFn: () => api.get<{ id: string; name: string }[]>(`/apps?site_id=${activeSiteId}`),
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

  // -- Mutations ---

  const ackMutation = useMutation({
    mutationFn: (alertId: string) =>
      api.post(`/alerts/${alertId}/ack`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['alerts', activeSiteId] });
      queryClient.invalidateQueries({ queryKey: ['alertSummary', activeSiteId] });
    },
    onError: () => addToast('error', 'Failed to acknowledge alert'),
  });

  // -- Real-time updates ---

  useEffect(() => {
    const unsubStatus = adminWs.on('device:status', (_event, data) => {
      const payload = data as { device_id: string; status: Device['status'] };
      queryClient.setQueryData<Device[]>(
        ['devices', activeSiteId],
        (prev) => {
          if (!prev) return prev;
          return prev.map((d) =>
            d.id === payload.device_id ? { ...d, status: payload.status } : d
          );
        }
      );
    });

    const unsubAlert = adminWs.on('alert:created', () => {
      queryClient.invalidateQueries({ queryKey: ['alerts', activeSiteId] });
      queryClient.invalidateQueries({ queryKey: ['alertSummary', activeSiteId] });
    });

    return () => {
      unsubStatus();
      unsubAlert();
    };
  }, [activeSiteId, queryClient]);

  // -- Derived data ---

  const devices = devicesQuery.data ?? [];
  const contentItems = contentQuery.data ?? [];
  const apps = appsQuery.data ?? [];
  const schedules = schedulesQuery.data ?? [];
  const alerts = alertsQuery.data ?? [];
  const alertSummary = alertSummaryQuery.data;
  const auditLogs = auditQuery.data ?? [];

  const onlineCount = devices.filter((d) => d.status === 'online').length;
  const offlineCount = devices.filter((d) => d.status === 'offline').length;
  const errorCount = devices.filter((d) => d.status === 'error').length;
  const enabledSchedules = schedules.filter((s) => s.is_enabled).length;
  const unassignedDevices = devices.filter((d) => !d.app_id).length;
  const openAlertCount = alertSummary
    ? alertSummary.critical + alertSummary.high + alertSummary.medium + alertSummary.low
    : 0;
  const highSeverityCount = alertSummary
    ? alertSummary.critical + alertSummary.high
    : 0;

  // Devices that need attention: errors first, then recently offline
  const attentionDevices = useMemo(() => {
    const errors = devices.filter((d) => d.status === 'error');
    const offline = devices.filter((d) => d.status === 'offline');
    return [...errors, ...offline].slice(0, 8);
  }, [devices]);

  // Device name map for alerts
  const deviceNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of devices) map.set(d.id, d.display_name);
    return map;
  }, [devices]);

  // Filter audit logs to today + yesterday only
  const recentLogs = useMemo(() => {
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(0, 0, 0, 0);
    return auditLogs.filter((log) => new Date(log.created_at) >= yesterday);
  }, [auditLogs]);

  // Only show top 5 critical/high alerts on dashboard
  const topAlerts = useMemo(() => {
    const sorted = [...alerts].sort((a, b) => {
      const order: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
      return (order[a.severity] ?? 4) - (order[b.severity] ?? 4);
    });
    return sorted.slice(0, 5);
  }, [alerts]);

  // -- Onboarding checklist ---

  const onboardingSteps = [
    { label: 'Site created', done: !!activeSiteId, href: '/settings' },
    { label: 'Content uploaded', done: contentItems.length > 0, href: '/content' },
    { label: 'Apps configured', done: apps.length > 0, href: '/apps' },
    { label: 'Devices registered', done: devices.length > 0, href: '/devices' },
    { label: 'Apps assigned to devices', done: devices.some((d) => d.app_id), href: '/devices' },
    { label: 'Schedules created', done: schedules.length > 0, href: '/schedules' },
  ];
  const completedSteps = onboardingSteps.filter((s) => s.done).length;
  const allComplete = completedSteps === onboardingSteps.length;
  const showOnboarding = !onboardingDismissed && !allComplete;

  // Device status percentage for ring visual
  const onlinePct = devices.length > 0 ? Math.round((onlineCount / devices.length) * 100) : 0;

  // -- Loading / No site ---

  if (!activeSiteId) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-[13px] text-surface-500">Select a site to view the dashboard.</p>
      </div>
    );
  }

  const isLoading =
    devicesQuery.isLoading ||
    contentQuery.isLoading ||
    appsQuery.isLoading ||
    schedulesQuery.isLoading ||
    alertSummaryQuery.isLoading;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Spinner />
      </div>
    );
  }

  // -- Render ---

  return (
    <div className="space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-xl font-semibold text-surface-900">
          {userName ? `Welcome back, ${userName.split(' ')[0]}` : 'Dashboard'}
        </h1>
        <p className="text-[13px] text-surface-400 mt-0.5">Here&apos;s what&apos;s happening across your site.</p>
      </div>

      {/* Onboarding */}
      {showOnboarding && (
        <div className="border border-primary-200 rounded-lg bg-primary-50/50 p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-medium text-surface-900">Getting Started</h2>
            <button
              onClick={() => {
                try { localStorage.setItem('lightman_onboarding_dismissed', 'true'); } catch {}
                setOnboardingDismissed(true);
              }}
              className="text-xs text-surface-400 hover:text-surface-600"
            >
              Dismiss
            </button>
          </div>
          <div className="h-1.5 bg-surface-200 rounded-full overflow-hidden mb-3">
            <div
              className="h-full bg-primary-600 rounded-full transition-all duration-500"
              style={{ width: `${(completedSteps / onboardingSteps.length) * 100}%` }}
            />
          </div>
          <p className="text-xs text-surface-500 mb-3">{completedSteps} of {onboardingSteps.length} complete</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {onboardingSteps.map((step) => (
              <Link
                key={step.label}
                to={step.href}
                className="flex items-center gap-2 text-[13px] group"
              >
                {step.done ? (
                  <span className="h-4 w-4 rounded-full bg-emerald-500 flex items-center justify-center shrink-0">
                    <svg className="h-2.5 w-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  </span>
                ) : (
                  <span className="h-4 w-4 rounded-full border-2 border-surface-300 shrink-0" />
                )}
                <span className={step.done ? 'text-surface-400 line-through' : 'text-surface-700 group-hover:text-primary-600'}>
                  {step.label}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* --------------------------------------------------------- */}
      {/* Row 1: Device ring + Stat tiles                            */}
      {/* --------------------------------------------------------- */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px,1fr] gap-4">
        {/* Device health ring */}
        <button
          onClick={() => navigate('/devices')}
          className="border border-surface-200 rounded-lg bg-white p-5 flex flex-col items-center justify-center hover:bg-surface-50 transition-colors"
        >
          {/* SVG ring */}
          <div className="relative h-28 w-28 mb-3">
            <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
              <circle cx="18" cy="18" r="15.5" fill="none" stroke="#f1f5f9" strokeWidth="3" />
              {/* Online arc (green) */}
              <circle
                cx="18" cy="18" r="15.5" fill="none"
                stroke="#34d399" strokeWidth="3"
                strokeDasharray={`${onlinePct * 0.974} ${97.4 - onlinePct * 0.974}`}
                strokeLinecap="round"
              />
              {/* Error arc (red) — stacked after online */}
              {errorCount > 0 && (
                <circle
                  cx="18" cy="18" r="15.5" fill="none"
                  stroke="#f87171" strokeWidth="3"
                  strokeDasharray={`${(errorCount / devices.length) * 97.4} ${97.4 - (errorCount / devices.length) * 97.4}`}
                  strokeDashoffset={`${-(onlinePct * 0.974)}`}
                  strokeLinecap="round"
                />
              )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold text-surface-900">{onlineCount}</span>
              <span className="text-[10px] text-surface-400 uppercase tracking-wider">online</span>
            </div>
          </div>
          {/* Legend */}
          <div className="flex items-center gap-4 text-xs text-surface-500">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              {onlineCount} online
            </span>
            {errorCount > 0 && (
              <span className="flex items-center gap-1 text-red-500">
                <span className="h-2 w-2 rounded-full bg-red-400" />
                {errorCount} error
              </span>
            )}
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-surface-300" />
              {offlineCount} off
            </span>
          </div>
          <span className="text-xs text-surface-400 mt-2">{devices.length} total devices</span>
        </button>

        {/* Stat tiles grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile
            label="Apps"
            value={apps.length}
            icon={<AppWindow className="h-4 w-4" />}
            accent="text-primary-600 bg-primary-50"
            onClick={() => navigate('/apps')}
          />
          <StatTile
            label="Content"
            value={contentItems.length}
            icon={<FileImage className="h-4 w-4" />}
            accent="text-violet-600 bg-violet-50"
            onClick={() => navigate('/content')}
          />
          <StatTile
            label="Schedules"
            value={enabledSchedules}
            sub={schedules.length > enabledSchedules ? `${schedules.length} total` : undefined}
            icon={<Clock className="h-4 w-4" />}
            accent="text-sky-600 bg-sky-50"
            onClick={() => navigate('/schedules')}
          />
          <StatTile
            label="Alerts"
            value={openAlertCount}
            sub={highSeverityCount > 0 ? `${highSeverityCount} critical/high` : 'all clear'}
            icon={<AlertTriangle className="h-4 w-4" />}
            accent={openAlertCount > 0 ? 'text-red-600 bg-red-50' : 'text-emerald-600 bg-emerald-50'}
            onClick={() => navigate('/alerts')}
          />

          {/* Second row in the tile grid */}
          {unassignedDevices > 0 && (
            <div
              onClick={() => navigate('/devices')}
              className="col-span-2 border border-amber-200 rounded-lg bg-amber-50/60 p-3 flex items-center gap-3 cursor-pointer hover:bg-amber-50 transition-colors"
            >
              <Monitor className="h-4 w-4 text-amber-600 shrink-0" />
              <div>
                <span className="text-sm font-semibold text-amber-700">{unassignedDevices}</span>
                <span className="text-[13px] text-amber-600 ml-1.5">device{unassignedDevices > 1 ? 's' : ''} without app</span>
              </div>
              <ArrowRight className="h-3.5 w-3.5 text-amber-400 ml-auto" />
            </div>
          )}
        </div>
      </div>

      {/* --------------------------------------------------------- */}
      {/* Row 2: Needs attention + Active Alerts (compact inline)    */}
      {/* --------------------------------------------------------- */}
      <style>{`
        @keyframes pulse-dot { 0%,100% { opacity: 1; } 50% { opacity: 0.3; } }
        .animate-pulse-dot { animation: pulse-dot 1.5s ease-in-out infinite; }
      `}</style>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Needs Attention — compact chip list */}
        <div className="border border-surface-200 rounded-lg bg-white px-3 py-2.5">
          <div className="flex items-center justify-between mb-1.5">
            <h2 className="text-xs font-semibold text-surface-500 uppercase tracking-wider">Needs Attention</h2>
            {attentionDevices.length > 0 && (
              <Link to="/devices" className="text-[11px] text-surface-400 hover:text-surface-600">
                View all
              </Link>
            )}
          </div>
          {attentionDevices.length === 0 ? (
            <div className="flex items-center gap-1.5 py-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-[13px] text-surface-500">All devices healthy</span>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {attentionDevices.slice(0, 6).map((device) => (
                <button
                  key={device.id}
                  onClick={() => navigate(`/devices/${device.id}`)}
                  className={clsx(
                    'inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[12px] font-medium transition-colors',
                    device.status === 'error'
                      ? 'bg-red-50 text-red-700 hover:bg-red-100'
                      : 'bg-surface-100 text-surface-600 hover:bg-surface-200'
                  )}
                >
                  <span className={clsx(
                    'h-1.5 w-1.5 rounded-full animate-pulse-dot',
                    device.status === 'error' ? 'bg-red-500' : 'bg-surface-400'
                  )} />
                  {device.display_name}
                </button>
              ))}
              {attentionDevices.length > 6 && (
                <Link
                  to="/devices"
                  className="inline-flex items-center px-2 py-1 rounded-md text-[12px] font-medium bg-surface-100 text-surface-500 hover:bg-surface-200"
                >
                  +{attentionDevices.length - 6} more
                </Link>
              )}
            </div>
          )}
        </div>

        {/* Active Alerts — compact chip list */}
        <div className="border border-surface-200 rounded-lg bg-white px-3 py-2.5">
          <div className="flex items-center justify-between mb-1.5">
            <h2 className="text-xs font-semibold text-surface-500 uppercase tracking-wider flex items-center gap-1.5">
              Active Alerts
              {openAlertCount > 0 && (
                <span className="bg-red-100 text-red-700 text-[10px] font-bold px-1.5 py-0.5 rounded-full animate-pulse-dot">
                  {openAlertCount}
                </span>
              )}
            </h2>
            {topAlerts.length > 0 && (
              <Link to="/alerts" className="text-[11px] text-surface-400 hover:text-surface-600">
                View all
              </Link>
            )}
          </div>
          {topAlerts.length === 0 ? (
            <div className="flex items-center gap-1.5 py-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-[13px] text-surface-500">No open alerts</span>
            </div>
          ) : (
            <div className="space-y-1">
              {topAlerts.slice(0, 3).map((alert) => {
                const dName = alert.device_id ? deviceNameMap.get(alert.device_id) : null;
                const isCritical = alert.severity === 'critical' || alert.severity === 'high';
                return (
                  <div
                    key={alert.id}
                    className="flex items-center gap-2 py-0.5"
                  >
                    <span className={clsx(
                      'h-1.5 w-1.5 rounded-full shrink-0',
                      isCritical ? 'bg-red-500 animate-pulse-dot' : 'bg-amber-400'
                    )} />
                    <span className="text-[12px] text-surface-700 truncate flex-1">
                      {alert.message}
                    </span>
                    {dName && (
                      <span className="text-[11px] text-surface-400 shrink-0 hidden sm:inline">{dName}</span>
                    )}
                    <button
                      onClick={() => ackMutation.mutate(alert.id)}
                      disabled={ackMutation.isPending}
                      className="text-[11px] text-surface-400 hover:text-primary-600 shrink-0"
                    >
                      Ack
                    </button>
                  </div>
                );
              })}
              {topAlerts.length > 3 && (
                <Link to="/alerts" className="text-[11px] text-primary-600 hover:text-primary-700">
                  +{topAlerts.length - 3} more alerts
                </Link>
              )}
            </div>
          )}
        </div>
      </div>

      {/* --------------------------------------------------------- */}
      {/* Row 3: Recent Activity (compact single-line feed)          */}
      {/* --------------------------------------------------------- */}
      {recentLogs.length > 0 && (
        <div className="border border-surface-200 rounded-lg bg-white">
          <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between">
            <h2 className="text-sm font-medium text-surface-900">Recent Activity</h2>
            <span className="text-[11px] text-surface-400">Last 24 hours</span>
          </div>
          <div className="px-4 py-2">
            <div className="space-y-1">
              {recentLogs.map((entry) => (
                <div key={entry.id} className="flex items-center gap-2 py-1">
                  <Zap className="h-3 w-3 text-surface-300 shrink-0" />
                  <span className="text-[13px] text-surface-600 truncate flex-1">
                    <span className="font-medium text-surface-800">
                      {entry.user_name ?? 'System'}
                    </span>{' '}
                    {entry.action}
                    {entry.entity_type && (
                      <> <span className="text-surface-400">{entry.entity_type}</span></>
                    )}
                  </span>
                  <span className="text-xs text-surface-400 shrink-0">
                    {formatRelativeTime(entry.created_at)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function StatTile({
  label,
  value,
  sub,
  icon,
  accent,
  onClick,
}: {
  label: string;
  value: number;
  sub?: string;
  icon: React.ReactNode;
  accent: string;
  onClick?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="border border-surface-200 rounded-lg bg-white p-3 text-left hover:bg-surface-50 hover:border-surface-300 transition-colors"
    >
      <div className={clsx('h-8 w-8 rounded-lg flex items-center justify-center mb-2', accent)}>
        {icon}
      </div>
      <div className="text-xl font-bold text-surface-900">{value}</div>
      <div className="text-xs text-surface-500 mt-0.5">{label}</div>
      {sub && <div className="text-[11px] text-surface-400 mt-0.5">{sub}</div>}
    </button>
  );
}
