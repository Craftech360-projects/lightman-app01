import { useEffect, useMemo, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Monitor,
  FileImage,
  Clock,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  AppWindow,
  Zap,
  TrendingUp,
  Activity,
  ChevronDown,
  Eye,
} from 'lucide-react';
import clsx from 'clsx';
import { api } from '../lib/api';
import { adminWs } from '../lib/ws';
import { useSiteStore } from '../stores/site';
import { useAuthStore } from '../stores/auth';
import { useToastStore } from '../stores/toast';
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
// Animation variants
// ---------------------------------------------------------------------------

const staggerContainer = {
  initial: {},
  animate: {
    transition: { staggerChildren: 0.08 },
  },
};

const fadeInUp = {
  initial: { opacity: 0, y: 20 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] as const },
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

  const [timePeriod, setTimePeriod] = useState('This Month');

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

  const attentionDevices = useMemo(() => {
    const errors = devices.filter((d) => d.status === 'error');
    const offline = devices.filter((d) => d.status === 'offline');
    return [...errors, ...offline].slice(0, 8);
  }, [devices]);

  const deviceNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of devices) map.set(d.id, d.display_name);
    return map;
  }, [devices]);

  const recentLogs = useMemo(() => {
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(0, 0, 0, 0);
    return auditLogs.filter((log) => new Date(log.created_at) >= yesterday);
  }, [auditLogs]);

  const topAlerts = useMemo(() => {
    const sorted = [...alerts].sort((a, b) => {
      const order: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
      return (order[a.severity] ?? 4) - (order[b.severity] ?? 4);
    });
    return sorted.slice(0, 5);
  }, [alerts]);

  // -- Onboarding ---

  const onboardingSteps = [
    { label: 'Site created', done: !!activeSiteId, href: '/settings' },
    { label: 'Content uploaded', done: contentItems.length > 0, href: '/content' },
    { label: 'Apps configured', done: apps.length > 0, href: '/apps' },
    { label: 'Devices registered', done: devices.length > 0, href: '/devices' },
    { label: 'Apps assigned', done: devices.some((d) => d.app_id), href: '/devices' },
    { label: 'Schedules created', done: schedules.length > 0, href: '/schedules' },
  ];
  const completedSteps = onboardingSteps.filter((s) => s.done).length;
  const allComplete = completedSteps === onboardingSteps.length;
  const showOnboarding = !onboardingDismissed && !allComplete;

  const onlinePct = devices.length > 0 ? Math.round((onlineCount / devices.length) * 100) : 0;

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
    <motion.div
      className="space-y-6 max-w-[1400px] mx-auto"
      initial="initial"
      animate="animate"
      variants={staggerContainer}
    >
      {/* ============================================================= */}
      {/* Hero Section — user profile + big stat + rank circle           */}
      {/* ============================================================= */}
      <motion.div variants={fadeInUp} className="bryzos-card rounded-3xl p-6 lg:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center gap-6">
          {/* Left: Avatar + Stats */}
          <div className="flex items-center gap-5 flex-1">
            {/* Avatar */}
            <div className="h-16 w-16 lg:h-20 lg:w-20 rounded-full bg-gradient-to-br from-primary-400 to-primary-600 flex items-center justify-center text-2xl lg:text-3xl font-bold text-white shadow-xl shadow-primary-500/20 shrink-0">
              {userName?.charAt(0)?.toUpperCase() || '?'}
            </div>

            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs text-surface-400 font-medium">{timePeriod}</span>
                <button
                  onClick={() => setTimePeriod(timePeriod === 'This Month' ? 'This Week' : 'This Month')}
                  className="text-surface-400 hover:text-surface-600 transition-colors"
                >
                  <ChevronDown className="h-3 w-3" />
                </button>
              </div>
              <div className="text-3xl lg:text-4xl font-bold text-surface-900 tracking-tight">
                {devices.length}
                <span className="text-lg text-surface-400 font-normal ml-2">devices</span>
              </div>
              <div className="flex items-center gap-3 mt-1 text-sm text-surface-500">
                <span>{onlineCount} Online</span>
                <span className="text-surface-300">·</span>
                <span>Averaging {onlinePct}% uptime</span>
              </div>
            </div>
          </div>

          {/* Right: Health ring */}
          <div className="flex items-center gap-6">
            {/* Quick actions */}
            <div className="hidden lg:flex flex-col gap-2">
              <button
                onClick={() => navigate('/devices')}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-surface-900 text-white text-xs font-semibold hover:bg-surface-800 transition-colors shadow-lg"
              >
                <Monitor className="h-3.5 w-3.5" />
                MANAGE DEVICES
              </button>
            </div>

            {/* Health ring — Bryzos rank circle style */}
            <div className="relative h-24 w-24 lg:h-28 lg:w-28 shrink-0">
              {/* Outer glow */}
              <div className="absolute inset-0 rounded-full bg-gradient-to-br from-primary-200/40 to-primary-400/20 blur-md" />
              {/* Ring background */}
              <svg viewBox="0 0 100 100" className="h-full w-full relative -rotate-90">
                <circle
                  cx="50" cy="50" r="40"
                  fill="none"
                  stroke="currentColor"
                  className="text-surface-200"
                  strokeWidth="6"
                />
                <circle
                  cx="50" cy="50" r="40"
                  fill="none"
                  stroke="url(#healthGradient)"
                  strokeWidth="6"
                  strokeDasharray={`${onlinePct * 2.513} ${251.3 - onlinePct * 2.513}`}
                  strokeLinecap="round"
                />
                <defs>
                  <linearGradient id="healthGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#8b5cf6" />
                    <stop offset="100%" stopColor="#22c55e" />
                  </linearGradient>
                </defs>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[10px] text-surface-400 font-medium uppercase tracking-wide">Health</span>
                <span className="text-2xl lg:text-3xl font-bold text-surface-900">{onlinePct}</span>
              </div>
            </div>
          </div>
        </div>
      </motion.div>

      {/* ============================================================= */}
      {/* Onboarding — Getting Started                                   */}
      {/* ============================================================= */}
      {showOnboarding && (
        <motion.div variants={fadeInUp} className="bryzos-card rounded-3xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-surface-900 uppercase tracking-wider">Getting Started</h2>
            <button
              onClick={() => {
                try { localStorage.setItem('lightman_onboarding_dismissed', 'true'); } catch {}
                setOnboardingDismissed(true);
              }}
              className="text-xs text-surface-400 hover:text-surface-600 transition-colors"
            >
              Dismiss
            </button>
          </div>
          <div className="h-1.5 bg-surface-200 rounded-full overflow-hidden mb-3">
            <motion.div
              className="h-full bg-gradient-to-r from-primary-500 to-emerald-400 rounded-full"
              initial={{ width: 0 }}
              animate={{ width: `${(completedSteps / onboardingSteps.length) * 100}%` }}
              transition={{ duration: 0.8, ease: 'easeOut' }}
            />
          </div>
          <p className="text-xs text-surface-500 mb-4">{completedSteps} of {onboardingSteps.length} complete</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {onboardingSteps.map((step) => (
              <Link
                key={step.label}
                to={step.href}
                className="flex items-center gap-2.5 text-sm group"
              >
                {step.done ? (
                  <span className="h-5 w-5 rounded-full bg-emerald-500 flex items-center justify-center shrink-0">
                    <svg className="h-3 w-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  </span>
                ) : (
                  <span className="h-5 w-5 rounded-full border-2 border-surface-300 shrink-0" />
                )}
                <span className={step.done ? 'text-surface-400 line-through' : 'text-surface-700 group-hover:text-primary-500 transition-colors'}>
                  {step.label}
                </span>
              </Link>
            ))}
          </div>
        </motion.div>
      )}

      {/* ============================================================= */}
      {/* Row 1: Stat cards — Bryzos order row style                     */}
      {/* ============================================================= */}
      <motion.div variants={fadeInUp} className="bryzos-card rounded-3xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--glass-border)]">
          <div>
            <h2 className="text-sm font-bold text-surface-900 uppercase tracking-wider">
              System Overview
            </h2>
            <p className="text-xs text-surface-400 mt-0.5">Real-time status of your infrastructure</p>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-surface-400">
            <Activity className="h-3.5 w-3.5" />
            <span>Live</span>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse-dot" />
          </div>
        </div>

        {/* Stats grid */}
        <div className="grid grid-cols-2 lg:grid-cols-5 divide-x divide-[var(--glass-border)]">
          <StatCell
            label="Total Devices"
            value={devices.length}
            detail={`${onlineCount} online`}
            detailColor="text-emerald-500"
            onClick={() => navigate('/devices')}
          />
          <StatCell
            label="Apps"
            value={apps.length}
            detail="configured"
            onClick={() => navigate('/apps')}
          />
          <StatCell
            label="Content"
            value={contentItems.length}
            detail="media items"
            onClick={() => navigate('/content')}
          />
          <StatCell
            label="Schedules"
            value={enabledSchedules}
            detail={`${schedules.length} total`}
            onClick={() => navigate('/schedules')}
          />
          <StatCell
            label="Open Alerts"
            value={openAlertCount}
            detail={highSeverityCount > 0 ? `${highSeverityCount} critical` : 'all clear'}
            detailColor={highSeverityCount > 0 ? 'text-red-400' : 'text-emerald-500'}
            onClick={() => navigate('/alerts')}
          />
        </div>
      </motion.div>

      {/* ============================================================= */}
      {/* Row 2: Devices needing attention — table row style             */}
      {/* ============================================================= */}
      {(attentionDevices.length > 0 || unassignedDevices > 0) && (
        <motion.div variants={fadeInUp} className="bryzos-card rounded-3xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--glass-border)]">
            <div className="flex items-center gap-3">
              <h2 className="text-sm font-bold text-surface-900 uppercase tracking-wider">
                Needs Attention
              </h2>
              {(attentionDevices.length + unassignedDevices) > 0 && (
                <span className="bg-amber-100 text-amber-700 text-[10px] font-bold px-2.5 py-0.5 rounded-full">
                  {attentionDevices.length + (unassignedDevices > 0 ? 1 : 0)}
                </span>
              )}
            </div>
            <Link to="/devices" className="text-xs font-semibold text-surface-500 hover:text-surface-700 uppercase tracking-wider flex items-center gap-1 transition-colors">
              View all devices
            </Link>
          </div>

          <div className="divide-y divide-[var(--glass-border)]">
            {attentionDevices.map((device) => (
              <button
                key={device.id}
                onClick={() => navigate(`/devices/${device.id}`)}
                className="flex items-center gap-4 px-6 py-4 w-full text-left hover:bg-[var(--glass-bg-hover)] transition-colors"
              >
                <div className={clsx(
                  'h-10 w-10 rounded-xl flex items-center justify-center shrink-0',
                  device.status === 'error' ? 'bg-red-100' : 'bg-surface-100'
                )}>
                  <Monitor className={clsx(
                    'h-5 w-5',
                    device.status === 'error' ? 'text-red-500' : 'text-surface-400'
                  )} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-surface-900 truncate">{device.display_name}</div>
                  <div className="text-xs text-surface-400">
                    {device.status === 'error' ? 'Error state' : 'Offline'}
                  </div>
                </div>
                <span className={clsx(
                  'text-xs font-semibold px-3 py-1 rounded-full',
                  device.status === 'error'
                    ? 'bg-red-100 text-red-600'
                    : 'bg-surface-100 text-surface-500'
                )}>
                  {device.status.toUpperCase()}
                </span>
                <ArrowRight className="h-4 w-4 text-surface-300 shrink-0" />
              </button>
            ))}

            {unassignedDevices > 0 && (
              <button
                onClick={() => navigate('/devices')}
                className="flex items-center gap-4 px-6 py-4 w-full text-left hover:bg-[var(--glass-bg-hover)] transition-colors"
              >
                <div className="h-10 w-10 rounded-xl bg-amber-100 flex items-center justify-center shrink-0">
                  <Monitor className="h-5 w-5 text-amber-500" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-semibold text-surface-900">{unassignedDevices} unassigned device{unassignedDevices > 1 ? 's' : ''}</div>
                  <div className="text-xs text-surface-400">No app assigned yet</div>
                </div>
                <span className="text-xs font-semibold px-3 py-1 rounded-full bg-amber-100 text-amber-600">
                  ASSIGN
                </span>
                <ArrowRight className="h-4 w-4 text-surface-300 shrink-0" />
              </button>
            )}
          </div>
        </motion.div>
      )}

      {/* ============================================================= */}
      {/* Row 3: Two columns — Active Alerts + Recent Activity           */}
      {/* ============================================================= */}
      <motion.div variants={fadeInUp} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Active Alerts card */}
        <div className="bryzos-card rounded-3xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--glass-border)]">
            <div className="flex items-center gap-3">
              <h2 className="text-sm font-bold text-surface-900 uppercase tracking-wider">
                Active Alerts
              </h2>
              {openAlertCount > 0 && (
                <span className="bg-red-100 text-red-600 text-[10px] font-bold px-2.5 py-0.5 rounded-full">
                  {openAlertCount}
                </span>
              )}
            </div>
            <Link to="/alerts" className="text-xs font-semibold text-surface-500 hover:text-surface-700 uppercase tracking-wider transition-colors">
              See all alerts
            </Link>
          </div>

          {topAlerts.length === 0 ? (
            <div className="flex items-center gap-3 px-6 py-8">
              <CheckCircle2 className="h-5 w-5 text-emerald-400" />
              <span className="text-sm text-surface-500">No open alerts — all clear</span>
            </div>
          ) : (
            <div className="divide-y divide-[var(--glass-border)]">
              {topAlerts.slice(0, 4).map((alert) => {
                const dName = alert.device_id ? deviceNameMap.get(alert.device_id) : null;
                const isCritical = alert.severity === 'critical' || alert.severity === 'high';
                return (
                  <div
                    key={alert.id}
                    className="flex items-center gap-4 px-6 py-3.5 hover:bg-[var(--glass-bg-hover)] transition-colors"
                  >
                    <span className={clsx(
                      'h-2 w-2 rounded-full shrink-0',
                      isCritical ? 'bg-red-400 animate-pulse-dot' : 'bg-amber-400'
                    )} />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-surface-700 truncate">{alert.message}</div>
                      {dName && <div className="text-xs text-surface-400">{dName}</div>}
                    </div>
                    <button
                      onClick={() => ackMutation.mutate(alert.id)}
                      disabled={ackMutation.isPending}
                      className="text-xs font-semibold text-primary-500 hover:text-primary-600 px-3 py-1 rounded-lg hover:bg-primary-50 transition-colors shrink-0"
                    >
                      ACK
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Activity card */}
        <div className="bryzos-card rounded-3xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--glass-border)]">
            <h2 className="text-sm font-bold text-surface-900 uppercase tracking-wider">
              Recent Activity
            </h2>
            <Link to="/logs" className="text-xs font-semibold text-surface-500 hover:text-surface-700 uppercase tracking-wider transition-colors">
              See all logs
            </Link>
          </div>

          {recentLogs.length === 0 ? (
            <div className="flex items-center gap-3 px-6 py-8">
              <Zap className="h-5 w-5 text-surface-300" />
              <span className="text-sm text-surface-500">No recent activity</span>
            </div>
          ) : (
            <div className="divide-y divide-[var(--glass-border)]">
              {recentLogs.slice(0, 5).map((entry, idx) => (
                <motion.div
                  key={entry.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.04, duration: 0.3, ease: 'easeOut' }}
                  className="flex items-center gap-4 px-6 py-3.5 hover:bg-[var(--glass-bg-hover)] transition-colors"
                >
                  <div className="h-8 w-8 rounded-lg bg-primary-100 flex items-center justify-center shrink-0">
                    <Zap className="h-3.5 w-3.5 text-primary-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-surface-700 truncate">
                      <span className="font-semibold text-surface-900">
                        {entry.user_name ?? 'System'}
                      </span>{' '}
                      {entry.action}
                      {entry.entity_type && (
                        <span className="text-surface-400 ml-1">{entry.entity_type}</span>
                      )}
                    </div>
                  </div>
                  <span className="text-xs text-surface-400 shrink-0">
                    {formatRelativeTime(entry.created_at)}
                  </span>
                </motion.div>
              ))}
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

function StatCell({
  label,
  value,
  detail,
  detailColor,
  onClick,
}: {
  label: string;
  value: number;
  detail: string;
  detailColor?: string;
  onClick?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex flex-col items-center justify-center py-6 px-4 hover:bg-[var(--glass-bg-hover)] transition-all group"
    >
      <div className="text-3xl lg:text-4xl font-bold text-surface-900 tracking-tight group-hover:scale-105 transition-transform">
        {value}
      </div>
      <div className="text-xs text-surface-400 font-medium uppercase tracking-wider mt-1">{label}</div>
      <div className={clsx('text-[11px] mt-0.5', detailColor || 'text-surface-400')}>
        {detail}
      </div>
    </button>
  );
}
