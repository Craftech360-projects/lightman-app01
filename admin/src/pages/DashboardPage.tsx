import { useEffect, useMemo, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import {
  Monitor,
  FileImage,
  Clock,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import clsx from 'clsx';
import { api } from '../lib/api';
import { adminWs } from '../lib/ws';
import { useSiteStore } from '../stores/site';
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

const statusDotColor: Record<string, string> = {
  online: 'bg-emerald-400',
  error: 'bg-red-400',
  offline: 'bg-surface-400',
};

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
  const addToast = useToastStore((s) => s.addToast);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // -- Filters for device grid ---
  const [zoneFilter, setZoneFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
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
        `/audit-logs?site_id=${activeSiteId}&limit=20`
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
  const enabledSchedules = schedules.filter((s) => s.is_enabled).length;
  const openAlertCount = alertSummary
    ? alertSummary.critical + alertSummary.high + alertSummary.medium + alertSummary.low
    : 0;
  const highSeverityCount = alertSummary
    ? alertSummary.critical + alertSummary.high
    : 0;
  const mediumSeverityCount = alertSummary ? alertSummary.medium : 0;

  // Unique values for filter dropdowns
  const deviceTypes = useMemo(
    () => [...new Set(devices.map((d) => d.type))].sort(),
    [devices]
  );
  const deviceZones = useMemo(
    () => [...new Set(devices.map((d) => d.floor_id).filter(Boolean) as string[])].sort(),
    [devices]
  );

  const filteredDevices = useMemo(() => {
    let result = devices;
    if (zoneFilter) result = result.filter((d) => d.floor_id === zoneFilter);
    if (typeFilter) result = result.filter((d) => d.type === typeFilter);
    if (statusFilter) result = result.filter((d) => d.status === statusFilter);
    return result;
  }, [devices, zoneFilter, typeFilter, statusFilter]);

  const latestAlerts = alerts.slice(0, 10);

  // -- Onboarding checklist ---

  const onboardingSteps = [
    { label: 'Site created', done: !!activeSiteId, href: '/settings' },
    { label: 'Content uploaded', done: contentItems.length > 0, href: '/content' },
    { label: 'Apps configured', done: apps.length > 0, href: '/apps' },
    { label: 'Devices registered', done: devices.length > 0, href: '/devices' },
    { label: 'Apps assigned to devices', done: devices.some((d) => d.app_id), href: '/devices' },
  ];
  const completedSteps = onboardingSteps.filter((s) => s.done).length;
  const allComplete = completedSteps === onboardingSteps.length;
  const showOnboarding = !onboardingDismissed && !allComplete;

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
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-surface-900">Dashboard</h1>

      {/* --------------------------------------------------------- */}
      {/* 0. Getting Started Onboarding Checklist                    */}
      {/* --------------------------------------------------------- */}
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
          {/* Progress bar */}
          <div className="h-1.5 bg-surface-200 rounded-full overflow-hidden mb-3">
            <div
              className="h-full bg-primary-600 rounded-full transition-all duration-500"
              style={{ width: `${(completedSteps / onboardingSteps.length) * 100}%` }}
            />
          </div>
          <p className="text-xs text-surface-500 mb-3">{completedSteps} of {onboardingSteps.length} complete</p>
          <div className="space-y-2">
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
      {/* 1. Status Overview Cards                                   */}
      {/* --------------------------------------------------------- */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          icon={<Monitor className="h-4 w-4" />}
          title="Total Devices"
          value={devices.length}
          subtitle={`${onlineCount} online / ${offlineCount} offline`}
        />
        <StatCard
          icon={<FileImage className="h-4 w-4" />}
          title="Active Content"
          value={contentItems.length}
          subtitle="content items"
        />
        <StatCard
          icon={<Clock className="h-4 w-4" />}
          title="Running Schedules"
          value={enabledSchedules}
          subtitle={`of ${schedules.length} total`}
        />
        <StatCard
          icon={<AlertTriangle className="h-4 w-4" />}
          title="Open Alerts"
          value={openAlertCount}
          subtitle={
            highSeverityCount > 0 || mediumSeverityCount > 0
              ? `${highSeverityCount} high, ${mediumSeverityCount} medium`
              : 'all clear'
          }
          subtitleClassName={
            highSeverityCount > 0
              ? 'text-red-500'
              : mediumSeverityCount > 0
                ? 'text-amber-500'
                : undefined
          }
        />
      </div>

      {/* --------------------------------------------------------- */}
      {/* 2. Device Health Grid + 5. Quick Actions (side panel)      */}
      {/* --------------------------------------------------------- */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr,260px] gap-4">
        {/* Device Health Grid */}
        <div className="border border-surface-200 rounded-lg bg-white">
          <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between">
            <h2 className="text-sm font-medium text-surface-900">Device Health</h2>
            <Link
              to="/devices"
              className="text-[13px] text-surface-400 hover:text-surface-700 inline-flex items-center gap-1"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {/* Filter bar */}
          <div className="px-4 py-2 border-b border-surface-100 flex flex-wrap items-center gap-2">
            <select
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
              className="h-7 px-2 rounded border border-surface-200 bg-white text-[13px] text-surface-600"
            >
              <option value="">All zones</option>
              {deviceZones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="h-7 px-2 rounded border border-surface-200 bg-white text-[13px] text-surface-600"
            >
              <option value="">All types</option>
              {deviceTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-7 px-2 rounded border border-surface-200 bg-white text-[13px] text-surface-600"
            >
              <option value="">All statuses</option>
              <option value="online">Online</option>
              <option value="offline">Offline</option>
              <option value="error">Error</option>
            </select>
          </div>

          {/* Device cards grid */}
          <div className="p-3">
            {filteredDevices.length === 0 ? (
              <p className="text-[13px] text-surface-400 text-center py-6">
                No devices match the current filters.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2">
                {filteredDevices.map((device) => (
                  <button
                    key={device.id}
                    onClick={() => navigate(`/devices/${device.id}`)}
                    className="border border-surface-200 rounded-lg p-2.5 text-left hover:bg-surface-50 transition-colors"
                  >
                    <div className="flex items-center gap-1.5 mb-1">
                      <span
                        className={clsx(
                          'h-2 w-2 rounded-full shrink-0',
                          statusDotColor[device.status] ?? 'bg-surface-300'
                        )}
                      />
                      <span className="text-[13px] font-medium text-surface-800 truncate">
                        {device.display_name}
                      </span>
                    </div>
                    <span className="text-xs text-surface-400">{device.type}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Device summary panel */}
        <div className="space-y-4">
          <div className="border border-surface-200 rounded-lg bg-white p-4">
            <h3 className="text-xs font-medium text-surface-400 uppercase mb-3">
              Device Status
            </h3>
            <div className="space-y-2">
              <DeviceStatusRow label="Online" count={onlineCount} color="bg-emerald-400" />
              <DeviceStatusRow
                label="Error"
                count={devices.filter((d) => d.status === 'error').length}
                color="bg-red-400"
              />
              <DeviceStatusRow label="Offline" count={offlineCount} color="bg-surface-400" />
            </div>
          </div>
        </div>
      </div>

      {/* --------------------------------------------------------- */}
      {/* 3. Active Alerts + 4. Recent Activity (bottom row)         */}
      {/* --------------------------------------------------------- */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Active Alerts Panel */}
        <div className="border border-surface-200 rounded-lg bg-white">
          <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between">
            <h2 className="text-sm font-medium text-surface-900">Active Alerts</h2>
            <Link
              to="/alerts"
              className="text-[13px] text-surface-400 hover:text-surface-700 inline-flex items-center gap-1"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {latestAlerts.length === 0 ? (
            <div className="p-4 text-center">
              <p className="text-[13px] text-surface-400">No open alerts</p>
            </div>
          ) : (
            <div className="divide-y divide-surface-100">
              {latestAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="px-4 py-2.5 flex items-start gap-3 hover:bg-surface-50 transition-colors"
                >
                  <Badge variant={severityToBadge[alert.severity] ?? 'neutral'} className="mt-0.5 shrink-0">
                    {alert.severity}
                  </Badge>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] text-surface-700 truncate">{alert.message}</p>
                    <p className="text-xs text-surface-400">
                      {formatRelativeTime(alert.created_at)}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0 text-xs"
                    onClick={() => ackMutation.mutate(alert.id)}
                    disabled={ackMutation.isPending}
                  >
                    Ack
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Activity Feed */}
        <div className="border border-surface-200 rounded-lg bg-white">
          <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between">
            <h2 className="text-sm font-medium text-surface-900">Recent Activity</h2>
            <button
              onClick={() => auditQuery.refetch()}
              className="text-surface-400 hover:text-surface-600 transition-colors"
              title="Refresh"
            >
              <RefreshCw
                className={clsx('h-3.5 w-3.5', auditQuery.isFetching && 'animate-spin')}
              />
            </button>
          </div>
          {auditLogs.length === 0 ? (
            <div className="p-4 text-center">
              <p className="text-[13px] text-surface-400">No recent activity</p>
            </div>
          ) : (
            <div className="divide-y divide-surface-100">
              {auditLogs.map((entry) => (
                <div key={entry.id} className="px-4 py-2.5 flex items-center gap-3">
                  <div className="h-6 w-6 rounded-full bg-surface-200 flex items-center justify-center text-[10px] font-medium text-surface-600 shrink-0">
                    {entry.user_name
                      ? entry.user_name
                          .split(' ')
                          .map((n) => n[0])
                          .join('')
                          .slice(0, 2)
                      : '?'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] text-surface-700 truncate">
                      <span className="font-medium text-surface-800">
                        {entry.user_name ?? 'System'}
                      </span>{' '}
                      {entry.action}{' '}
                      {entry.entity_type && (
                        <span className="text-surface-500">{entry.entity_type}</span>
                      )}
                    </p>
                  </div>
                  <span className="text-xs text-surface-400 shrink-0 whitespace-nowrap">
                    {formatRelativeTime(entry.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function StatCard({
  icon,
  title,
  value,
  subtitle,
  subtitleClassName,
}: {
  icon: React.ReactNode;
  title: string;
  value: number;
  subtitle: string;
  subtitleClassName?: string;
}) {
  return (
    <div className="border border-surface-200 rounded-lg bg-white p-3">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-medium text-surface-400">{title}</span>
        <span className="text-surface-400">{icon}</span>
      </div>
      <div className="text-2xl font-semibold text-surface-900">{value}</div>
      <p className={clsx('text-xs text-surface-400 mt-0.5', subtitleClassName)}>
        {subtitle}
      </p>
    </div>
  );
}

function DeviceStatusRow({
  label,
  count,
  color,
}: {
  label: string;
  count: number;
  color: string;
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="inline-flex items-center gap-1.5 text-[13px] text-surface-600">
        <span className={clsx('h-1.5 w-1.5 rounded-full', color)} />
        {label}
      </span>
      <span className="text-[13px] font-medium text-surface-800">{count}</span>
    </div>
  );
}
