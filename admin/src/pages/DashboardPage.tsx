import { useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Monitor,
  ArrowRight,
  AlertTriangle,
  AppWindow,
  CalendarClock,
  Plus,
  Pencil,
  Trash2,
  Upload,
  Link2,
  Link2Off,
  CheckCircle2,
  LogIn,
  Activity,
  Zap,
} from 'lucide-react';
import clsx from 'clsx';
import { api } from '../lib/api';
import { adminWs } from '../lib/ws';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { Spinner } from '../components/ui/Spinner';
import type { Device, Alert, AuditLog } from '../lib/types';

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
// Animation variants
// ---------------------------------------------------------------------------

const staggerContainer = {
  initial: {},
  animate: {
    transition: { staggerChildren: 0.07 },
  },
};

const fadeInUp = {
  initial: { opacity: 0, y: 16 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const },
  },
};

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

type ActionMeta = { icon: React.ElementType; bg: string; iconColor: string };

function getActionMeta(action: string): ActionMeta {
  const a = action.toLowerCase();
  if (a.includes('delet') || a.includes('remov'))
    return { icon: Trash2, bg: 'bg-red-100', iconColor: 'text-red-500' };
  if (a.includes('upload'))
    return { icon: Upload, bg: 'bg-violet-100', iconColor: 'text-violet-600' };
  if (a.includes('unassign'))
    return { icon: Link2Off, bg: 'bg-orange-100', iconColor: 'text-orange-500' };
  if (a.includes('assign'))
    return { icon: Link2, bg: 'bg-cyan-100', iconColor: 'text-cyan-600' };
  if (a.includes('ack'))
    return { icon: CheckCircle2, bg: 'bg-emerald-100', iconColor: 'text-emerald-600' };
  if (a.includes('login') || a.includes('log in'))
    return { icon: LogIn, bg: 'bg-blue-100', iconColor: 'text-blue-600' };
  if (a.includes('updat') || a.includes('edit') || a.includes('modif') || a.includes('sav') || a.includes('chang'))
    return { icon: Pencil, bg: 'bg-blue-100', iconColor: 'text-blue-600' };
  if (a.includes('creat') || a.includes('add'))
    return { icon: Plus, bg: 'bg-emerald-100', iconColor: 'text-emerald-600' };
  return { icon: Activity, bg: 'bg-surface-100', iconColor: 'text-surface-500' };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function DashboardPage() {
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // -- Queries ---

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
  void ackMutation; // suppress unused warning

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

  const onlinePct = devices.length > 0 ? Math.round((onlineCount / devices.length) * 100) : 0;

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

  const topAlert = useMemo(() => {
    const sorted = [...alerts].sort((a, b) => {
      const order: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
      return (order[a.severity] ?? 4) - (order[b.severity] ?? 4);
    });
    return sorted[0] ?? null;
  }, [alerts]);

  // -- Loading / No site ---

  if (!activeSiteId) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-sm text-surface-500">Select a site to view the dashboard.</p>
      </div>
    );
  }

  const isLoading =
    devicesQuery.isLoading ||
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

  // -- Donut chart math ---
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const onlineArc = devices.length > 0 ? (onlineCount / devices.length) * circumference : 0;
  const offlineArc = devices.length > 0 ? (offlineCount / devices.length) * circumference : 0;
  const errorArc = devices.length > 0 ? (errorCount / devices.length) * circumference : 0;
  const gap = devices.length > 0 ? 4 : 0;

  // -- Render ---

  return (
    <motion.div
      className="space-y-5 max-w-[1400px] mx-auto"
      initial="initial"
      animate="animate"
      variants={staggerContainer}
    >
      {/* ============================================================= */}
      {/* Active Alerts — compact banner with left accent border         */}
      {/* ============================================================= */}
      {openAlertCount > 0 && topAlert && (
        <motion.div variants={fadeInUp}>
          <Link
            to="/alerts"
            className={clsx(
              'flex items-center gap-3 px-5 py-3.5 rounded-2xl transition-all',
              highSeverityCount > 0
                ? 'bg-red-50 border border-red-200/80 hover:bg-red-100/80'
                : 'bg-amber-50 border border-amber-200/80 hover:bg-amber-100/80'
            )}
            style={{
              borderLeft: `3px solid ${highSeverityCount > 0 ? '#ef4444' : '#f59e0b'}`,
            }}
          >
            <div className="relative shrink-0">
              <AlertTriangle className={clsx(
                'h-4 w-4',
                highSeverityCount > 0 ? 'text-red-500' : 'text-amber-500'
              )} />
              {highSeverityCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-red-500 animate-pulse" />
              )}
            </div>
            <span className="text-sm text-surface-700 truncate flex-1">
              <span className="font-semibold">
                {openAlertCount} active alert{openAlertCount > 1 ? 's' : ''}
              </span>
              <span className="text-surface-400 mx-2">—</span>
              <span className="text-surface-600">{topAlert.message}</span>
            </span>
            <span className={clsx(
              'text-[10px] font-bold uppercase px-2.5 py-1 rounded-full shrink-0 flex items-center gap-1',
              highSeverityCount > 0 ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'
            )}>
              View all
              <ArrowRight className="h-3 w-3" />
            </span>
          </Link>
        </motion.div>
      )}

      {/* ============================================================= */}
      {/* KPI row — 4 stat cards                                         */}
      {/* ============================================================= */}
      <motion.div variants={fadeInUp} className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Devices */}
        <OverviewCard
          icon={<Monitor className="h-5 w-5" style={{ color: '#c2185b' }} />}
          label="Total Devices"
          value={devices.length}
          accentColor="#c2185b"
          onClick={() => navigate('/devices')}
          extra={
            devices.length > 0 ? (
              <div className="mt-2.5 space-y-1.5">
                <div className="flex h-[5px] rounded-full overflow-hidden gap-[2px]">
                  <div
                    className="bg-emerald-500 transition-all duration-700 rounded-l-full"
                    style={{ width: `${onlineCount / devices.length * 100}%` }}
                  />
                  <div
                    className="bg-surface-300 transition-all duration-700"
                    style={{ width: `${offlineCount / devices.length * 100}%` }}
                  />
                  {errorCount > 0 && (
                    <div
                      className="bg-red-400 transition-all duration-700 rounded-r-full"
                      style={{ width: `${errorCount / devices.length * 100}%` }}
                    />
                  )}
                </div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="flex items-center gap-1 text-[11px] text-surface-500">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                    {onlineCount} on
                  </span>
                  <span className="flex items-center gap-1 text-[11px] text-surface-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-surface-300 shrink-0" />
                    {offlineCount} off
                  </span>
                  {errorCount > 0 && (
                    <span className="flex items-center gap-1 text-[11px] text-red-500 font-medium">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-500 shrink-0" />
                      {errorCount} err
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-surface-400 mt-2">No devices yet</p>
            )
          }
        />

        {/* Apps */}
        <OverviewCard
          icon={<AppWindow className="h-5 w-5" style={{ color: '#7c3aed' }} />}
          label="Applications"
          value={apps.length}
          accentColor="#7c3aed"
          detail="configured"
          onClick={() => navigate('/apps')}
        />

        {/* Schedules */}
        <OverviewCard
          icon={<CalendarClock className="h-5 w-5" style={{ color: '#2563eb' }} />}
          label="Active Schedules"
          value={enabledSchedules}
          accentColor="#2563eb"
          detail={`of ${schedules.length} total`}
          onClick={() => navigate('/schedules')}
        />

        {/* Device Health — donut card */}
        <button
          onClick={() => navigate('/devices')}
          className="bryzos-card rounded-2xl overflow-hidden flex flex-col hover:shadow-md transition-all duration-200 group text-left"
        >
          <div
            className="h-[3px] w-full shrink-0"
            style={{ background: 'linear-gradient(90deg, #22c55e 0%, #06b6d4 100%)' }}
          />
          <div className="flex flex-col items-center justify-center p-5 flex-1">
            <div className="relative h-[72px] w-[72px] mb-2">
              <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                <circle
                  cx="50" cy="50" r={radius}
                  fill="none" stroke="currentColor"
                  className="text-surface-100"
                  strokeWidth="12"
                />
                <circle
                  cx="50" cy="50" r={radius}
                  fill="none" stroke="#22c55e"
                  strokeWidth="12"
                  strokeDasharray={`${Math.max(0, onlineArc - gap)} ${circumference - Math.max(0, onlineArc - gap)}`}
                  strokeDashoffset="0"
                  strokeLinecap="round"
                />
                {offlineCount > 0 && (
                  <circle
                    cx="50" cy="50" r={radius}
                    fill="none" stroke="#94a3b8"
                    strokeWidth="12"
                    strokeDasharray={`${Math.max(0, offlineArc - gap)} ${circumference - Math.max(0, offlineArc - gap)}`}
                    strokeDashoffset={`${-(onlineArc)}`}
                    strokeLinecap="round"
                  />
                )}
                {errorCount > 0 && (
                  <circle
                    cx="50" cy="50" r={radius}
                    fill="none" stroke="#ef4444"
                    strokeWidth="12"
                    strokeDasharray={`${Math.max(0, errorArc - gap)} ${circumference - Math.max(0, errorArc - gap)}`}
                    strokeDashoffset={`${-(onlineArc + offlineArc)}`}
                    strokeLinecap="round"
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xl font-bold text-surface-900 leading-none tabular-nums">
                  {onlinePct}%
                </span>
              </div>
            </div>
            <div className="text-[11px] font-semibold text-surface-400 uppercase tracking-widest">
              Device Health
            </div>
            <div className="flex items-center gap-3 mt-1.5">
              <span className="flex items-center gap-1 text-[11px] text-surface-500">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{onlineCount}
              </span>
              <span className="flex items-center gap-1 text-[11px] text-surface-400">
                <span className="h-1.5 w-1.5 rounded-full bg-surface-300" />{offlineCount}
              </span>
              {errorCount > 0 && (
                <span className="flex items-center gap-1 text-[11px] text-red-500 font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-red-500" />{errorCount}
                </span>
              )}
            </div>
          </div>
        </button>
      </motion.div>

      {/* ============================================================= */}
      {/* Two panels — Needs Attention + Recent Activity                 */}
      {/* ============================================================= */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-2 gap-5">

        {/* ── Needs Attention ── */}
        <div className="bryzos-card rounded-3xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--glass-border)]">
            <div className="flex items-center gap-2.5">
              <h2 className="font-bold text-surface-900 text-lg leading-tight">
                Needs Attention
              </h2>
              {(attentionDevices.length + (unassignedDevices > 0 ? 1 : 0)) > 0 && (
                <span className="inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 bg-amber-100 text-amber-700 text-[10px] font-bold rounded-full">
                  {attentionDevices.length + (unassignedDevices > 0 ? 1 : 0)}
                </span>
              )}
            </div>
            <Link
              to="/devices"
              className="text-[11px] font-semibold text-surface-400 hover:text-surface-700 uppercase tracking-widest transition-colors"
            >
              View all
            </Link>
          </div>

          {attentionDevices.length === 0 && unassignedDevices === 0 ? (
            <div className="flex items-center gap-3 px-6 py-8">
              <div className="h-8 w-8 rounded-full bg-emerald-100 flex items-center justify-center shrink-0">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </div>
              <span className="text-sm text-surface-500">All devices healthy</span>
            </div>
          ) : (
            <div className="divide-y divide-[var(--glass-border)]">
              {attentionDevices.map((device) => (
                <button
                  key={device.id}
                  onClick={() => navigate(`/devices/${device.id}`)}
                  className="flex items-center gap-3.5 px-6 py-3.5 w-full text-left hover:bg-[var(--glass-bg-hover)] transition-colors group"
                >
                  <div className={clsx(
                    'relative h-9 w-9 rounded-xl flex items-center justify-center shrink-0',
                    device.status === 'error' ? 'bg-red-100' : 'bg-surface-100'
                  )}>
                    <Monitor className={clsx(
                      'h-4 w-4',
                      device.status === 'error' ? 'text-red-500' : 'text-surface-400'
                    )} />
                    {device.status === 'error' && (
                      <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-red-500 border-2 border-white dark:border-surface-200" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-surface-900 truncate">
                      {device.display_name}
                    </div>
                    <div className="text-[11px] text-surface-400 mt-0.5">
                      {device.status === 'error' ? 'Error state' : 'Offline'}
                    </div>
                  </div>
                  <span className={clsx(
                    'text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0',
                    device.status === 'error'
                      ? 'bg-red-100 text-red-600'
                      : 'bg-surface-100 text-surface-500'
                  )}>
                    {device.status.toUpperCase()}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-surface-300 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                </button>
              ))}

              {unassignedDevices > 0 && (
                <button
                  onClick={() => navigate('/devices')}
                  className="flex items-center gap-3.5 px-6 py-3.5 w-full text-left hover:bg-[var(--glass-bg-hover)] transition-colors group"
                >
                  <div className="h-9 w-9 rounded-xl bg-amber-100 flex items-center justify-center shrink-0">
                    <Monitor className="h-4 w-4 text-amber-500" />
                  </div>
                  <div className="flex-1">
                    <div className="text-sm font-semibold text-surface-900">
                      {unassignedDevices} unassigned
                    </div>
                    <div className="text-[11px] text-surface-400 mt-0.5">No app assigned</div>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-600 shrink-0">
                    ASSIGN
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-surface-300 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* ── Recent Activity ── */}
        <div className="bryzos-card rounded-3xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--glass-border)]">
            <h2 className="font-bold text-surface-900 text-lg leading-tight">
              Recent Activity
            </h2>
            <Link
              to="/logs"
              className="text-[11px] font-semibold text-surface-400 hover:text-surface-700 uppercase tracking-widest transition-colors"
            >
              See all
            </Link>
          </div>

          {recentLogs.length === 0 ? (
            <div className="flex items-center gap-3 px-6 py-8">
              <div className="h-8 w-8 rounded-full bg-surface-100 flex items-center justify-center shrink-0">
                <Zap className="h-4 w-4 text-surface-300" />
              </div>
              <span className="text-sm text-surface-400">No recent activity</span>
            </div>
          ) : (
            <div className="divide-y divide-[var(--glass-border)]">
              {recentLogs.slice(0, 6).map((entry, idx) => {
                const meta = getActionMeta(entry.action);
                const ActionIcon = meta.icon;
                return (
                  <motion.div
                    key={entry.id}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: idx * 0.04, duration: 0.3, ease: 'easeOut' }}
                    className="flex items-center gap-3.5 px-6 py-3.5 hover:bg-[var(--glass-bg-hover)] transition-colors"
                  >
                    <div className={clsx(
                      'h-8 w-8 rounded-lg flex items-center justify-center shrink-0',
                      meta.bg
                    )}>
                      <ActionIcon className={clsx('h-3.5 w-3.5', meta.iconColor)} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-surface-700 truncate">
                        <span className="font-semibold text-surface-900">
                          {entry.user_name ?? 'System'}
                        </span>{' '}
                        <span className="text-surface-600">{entry.action}</span>
                        {entry.entity_type && (
                          <span className="text-surface-400 ml-1 text-xs">{entry.entity_type}</span>
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] text-surface-400 shrink-0 font-mono tabular-nums">
                      {formatRelativeTime(entry.created_at)}
                    </span>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function OverviewCard({
  icon,
  label,
  value,
  detail,
  detailColor,
  accentColor,
  onClick,
  extra,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  detail?: string;
  detailColor?: string;
  accentColor: string;
  onClick?: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="bryzos-card rounded-2xl overflow-hidden flex flex-col text-left w-full hover:shadow-md transition-all duration-200 group"
    >
      {/* Colored top accent bar */}
      <div className="h-[3px] w-full shrink-0" style={{ background: accentColor }} />
      <div className="p-5 flex items-start gap-4 flex-1">
        <div
          className="h-11 w-11 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105"
          style={{ background: `${accentColor}16` }}
        >
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-3xl font-bold text-surface-900 tracking-tight leading-none tabular-nums">
            {value}
          </div>
          <div className="text-[11px] text-surface-400 font-semibold uppercase tracking-widest mt-1 leading-none">
            {label}
          </div>
          {extra ?? (
            detail ? (
              <div className={clsx('text-xs mt-2', detailColor || 'text-surface-400')}>
                {detail}
              </div>
            ) : null
          )}
        </div>
      </div>
    </button>
  );
}
