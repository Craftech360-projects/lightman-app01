import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import { adminWs } from '../lib/ws';
import { Spinner } from '../components/ui/Spinner';
import { Button } from '../components/ui/Button';
import { AgentTab } from '../components/agent/AgentTab';
import { AgentCommandDialog } from '../components/agent/AgentCommandDialog';
import type { Device, Alert, App } from '../lib/types';
import {
  AppWindow,
  Calendar,
  ChevronRight,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Monitor,
  Power,
  PowerOff,
  Radio,
  RotateCcw,
  Save,
  Wifi,
  WifiOff,
  AlertTriangle,
  Clock,
  Cpu,
  ScrollText,
} from 'lucide-react';

interface ScheduleBasic {
  id: string;
  name: string;
  schedule_type: string;
  is_enabled: boolean;
  cron_expression: string;
}

// Status configuration
const STATUS_CONFIG: Record<Device['status'], { dot: string; bg: string; text: string; label: string }> = {
  online: { dot: 'bg-emerald-400', bg: 'bg-emerald-50', text: 'text-emerald-700', label: 'Online' },
  error: { dot: 'bg-red-400', bg: 'bg-red-50', text: 'text-red-700', label: 'Error' },
  offline: { dot: 'bg-surface-300', bg: 'bg-surface-100', text: 'text-surface-500', label: 'Offline' },
};

// Log entry type
interface DeviceLog {
  id: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  message: string;
  created_at: string;
}

function StatusBadge({ status }: { status: Device['status'] }) {
  const cfg = STATUS_CONFIG[status];
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium ${cfg.bg} ${cfg.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

function formatTimestamp(ts: string | null): string {
  if (!ts) return 'Never';
  const d = new Date(ts);
  return d.toLocaleString();
}

function SeverityBadge({ severity }: { severity: Alert['severity'] }) {
  const styles: Record<Alert['severity'], string> = {
    critical: 'bg-red-50 text-red-700',
    high: 'bg-red-50 text-red-600',
    medium: 'bg-amber-50 text-amber-700',
    low: 'bg-sky-50 text-sky-700',
  };
  return (
    <span className={`inline-flex px-1.5 py-0.5 rounded text-[11px] font-medium ${styles[severity]}`}>
      {severity}
    </span>
  );
}

function LogLevelBadge({ level }: { level: DeviceLog['level'] }) {
  const styles: Record<DeviceLog['level'], string> = {
    error: 'bg-red-50 text-red-700',
    warn: 'bg-amber-50 text-amber-700',
    info: 'bg-sky-50 text-sky-700',
    debug: 'bg-surface-100 text-surface-500',
  };
  return (
    <span className={`inline-flex px-1.5 py-0.5 rounded text-[11px] font-medium ${styles[level]}`}>
      {level}
    </span>
  );
}

export function DeviceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  // Tab + form state
  const [activeTab, setActiveTab] = useState<'overview' | 'agent'>('overview');
  const [editName, setEditName] = useState('');
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [commandDialogOpen, setCommandDialogOpen] = useState(false);

  // Logs state
  const [logPage, setLogPage] = useState(1);
  const [logLevel, setLogLevel] = useState<string>('');
  const [logAutoRefresh, setLogAutoRefresh] = useState(false);
  const LOG_PER_PAGE = 25;

  // Fetch device from list query
  const { data: devices = [], isLoading: devicesLoading } = useQuery({
    queryKey: ['devices', activeSiteId],
    queryFn: () => api.get<Device[]>(`/devices?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const device = devices.find((d) => d.id === id) || null;

  // Fetch apps for the site (for the picker)
  const { data: apps = [] } = useQuery({
    queryKey: ['apps', activeSiteId],
    queryFn: () => api.get<App[]>(`/apps?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  const activeApps = apps.filter((a) => a.is_active);

  // Seed form state when device loads or updates
  useEffect(() => {
    if (device) {
      setEditName(device.display_name);
      setSelectedAppId(device.app_id);
    }
  }, [device?.id, device?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real-time status updates
  useEffect(() => {
    const unsub = adminWs.on('device:status', (_event, data) => {
      const update = data as { device_id: string; status: Device['status']; last_seen?: string };
      queryClient.setQueryData<Device[]>(['devices', activeSiteId], (old) => {
        if (!old) return old;
        return old.map((d) =>
          d.id === update.device_id
            ? { ...d, status: update.status, last_seen: update.last_seen || d.last_seen }
            : d
        );
      });
    });
    return unsub;
  }, [activeSiteId, queryClient]);

  // Fetch device logs
  const { data: logsData, isLoading: logsLoading } = useQuery({
    queryKey: ['device-logs', id, logPage, logLevel],
    queryFn: () => {
      const params = new URLSearchParams();
      params.set('page', String(logPage));
      params.set('per_page', String(LOG_PER_PAGE));
      if (logLevel) params.set('level', logLevel);
      return api.get<{ logs: DeviceLog[]; total: number }>(`/devices/${id}/logs?${params.toString()}`);
    },
    enabled: !!id,
    retry: false,
    refetchInterval: logAutoRefresh ? 5000 : false,
  });

  const logs = logsData?.logs ?? [];
  const logsTotal = logsData?.total ?? 0;
  const logTotalPages = Math.max(1, Math.ceil(logsTotal / LOG_PER_PAGE));

  // Fetch device alerts
  const { data: alerts = [], isLoading: alertsLoading } = useQuery({
    queryKey: ['device-alerts', activeSiteId, id],
    queryFn: async () => {
      const res = await api.get<{ alerts: Alert[]; total: number }>(
        `/alerts?site_id=${activeSiteId}&device_id=${id}`
      );
      return res.alerts;
    },
    enabled: !!activeSiteId && !!id,
  });

  // Fetch schedules affecting this device
  const { data: deviceSchedules = [] } = useQuery({
    queryKey: ['device-schedules', activeSiteId, id],
    queryFn: async () => {
      const res = await api.get<ScheduleBasic[]>(
        `/schedules?site_id=${activeSiteId}&device_id=${id}`
      );
      return res;
    },
    enabled: !!activeSiteId && !!id,
    retry: false,
  });

  // Save device name mutation
  const saveMutation = useMutation({
    mutationFn: () =>
      api.put(`/devices/${id}`, { display_name: editName }),
    onSuccess: () => {
      addToast('success', 'Device name saved');
      queryClient.invalidateQueries({ queryKey: ['devices', activeSiteId] });
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Failed to save');
    },
  });

  // Power action mutation
  const powerMutation = useMutation({
    mutationFn: (action: 'power_on' | 'power_off' | 'restart') =>
      api.post(`/devices/${id}/power`, { action }),
    onSuccess: (_data, action) => {
      const label = action === 'power_on' ? 'Power On' : action === 'power_off' ? 'Power Off' : 'Restart';
      addToast('success', `${label} command sent`);
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Power action failed');
    },
  });

  // Assign/unassign app mutation
  const appAssignMutation = useMutation({
    mutationFn: (appId: string | null) =>
      api.put(`/devices/${id}`, { app_id: appId }),
    onSuccess: () => {
      addToast('success', selectedAppId ? 'App assigned to device' : 'App unassigned from device');
      queryClient.invalidateQueries({ queryKey: ['devices', activeSiteId] });
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Failed to update assignment');
    },
  });

  // Wake-on-LAN mutation
  const wakeMutation = useMutation({
    mutationFn: () =>
      api.post(`/devices/${id}/power`, { action: 'wake' }),
    onSuccess: () => {
      addToast('success', 'Wake-on-LAN packet sent');
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Wake failed');
    },
  });

  // Copy feedback states
  const [urlCopied, setUrlCopied] = useState(false);
  const [slugCopied, setSlugCopied] = useState(false);

  const copySlug = () => {
    if (!device?.slug) return;
    navigator.clipboard.writeText(device.slug).then(() => {
      setSlugCopied(true);
      setTimeout(() => setSlugCopied(false), 2000);
    }).catch(() => {
      addToast('error', 'Failed to copy slug');
    });
  };

  const copyDisplayUrl = () => {
    if (!device || !device.slug) return;
    const url = `${window.location.origin}/display/${device.slug}`;
    navigator.clipboard.writeText(url).then(() => {
      setUrlCopied(true);
      setTimeout(() => setUrlCopied(false), 2000);
    }).catch(() => {
      addToast('error', 'Failed to copy URL');
    });
  };

  const appChanged = device && selectedAppId !== device.app_id;

  // Loading state
  if (devicesLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner size="lg" className="text-surface-400" />
      </div>
    );
  }

  // Device not found
  if (!device) {
    return (
      <div className="space-y-4">
        <nav className="flex items-center gap-1.5 text-[13px]">
          <button onClick={() => navigate('/devices')} className="text-surface-500 hover:text-surface-700">
            Devices
          </button>
          <ChevronRight className="h-3.5 w-3.5 text-surface-400" />
          <span className="text-surface-900">Not Found</span>
        </nav>
        <div className="border border-surface-200 rounded-lg bg-white p-8 text-center">
          <Monitor className="h-8 w-8 text-surface-300 mx-auto mb-2" />
          <p className="text-[13px] text-surface-500">Device not found or no longer available.</p>
          <button
            onClick={() => navigate('/devices')}
            className="mt-3 text-[13px] text-primary-600 hover:text-primary-700"
          >
            Back to Devices
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 text-[13px]">
        <button onClick={() => navigate('/devices')} className="text-surface-500 hover:text-surface-700">
          Devices
        </button>
        <ChevronRight className="h-3.5 w-3.5 text-surface-400" />
        <span className="text-surface-900">{device.display_name}</span>
      </nav>

      {/* Display URL banner */}
      {device.slug && (
        <div className="border border-primary-200 rounded-lg bg-primary-50 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="h-4 w-4 text-primary-500 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-primary-700 mb-0.5">Display URL</div>
              <div className="text-[13px] text-primary-900 font-mono truncate">
                {window.location.origin}/display/{device.slug}
              </div>
            </div>
          </div>
          <button
            onClick={copyDisplayUrl}
            className="shrink-0 h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-primary-300 bg-white text-[13px] font-medium text-primary-700 hover:bg-primary-100 transition-colors"
          >
            {urlCopied ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Copied!
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy URL
              </>
            )}
          </button>
        </div>
      )}

      {/* Pairing code banner */}
      {device.pairing_code && device.status !== 'online' && (
        <div className="border border-amber-200 rounded-lg bg-amber-50 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-amber-500 shrink-0" />
            <div>
              <div className="text-xs font-medium text-amber-700 mb-0.5">Pairing Code</div>
              <div className="text-xl font-bold text-amber-900 font-mono tracking-widest">
                {device.pairing_code}
              </div>
            </div>
          </div>
          <Button
            size="sm"
            onClick={() => {
              api.post(`/devices/provision/${device.slug}/pair`, {
                code: device.pairing_code,
              }).then(() => {
                addToast('success', 'Device paired successfully');
                queryClient.invalidateQueries({ queryKey: ['device', id] });
              }).catch(() => {
                addToast('error', 'Failed to pair device');
              });
            }}
          >
            <Check className="h-4 w-4" />
            Confirm Pairing
          </Button>
        </div>
      )}

      {/* Tab navigation */}
      <div className="flex gap-0 border-b border-surface-200">
        <button
          onClick={() => setActiveTab('overview')}
          className={`px-4 py-2 text-[13px] font-medium border-b-2 transition-colors ${
            activeTab === 'overview'
              ? 'border-primary-600 text-primary-700'
              : 'border-transparent text-surface-500 hover:text-surface-700'
          }`}
        >
          Overview
        </button>
        <button
          onClick={() => setActiveTab('agent')}
          className={`px-4 py-2 text-[13px] font-medium border-b-2 transition-colors inline-flex items-center gap-1.5 ${
            activeTab === 'agent'
              ? 'border-primary-600 text-primary-700'
              : 'border-transparent text-surface-500 hover:text-surface-700'
          }`}
        >
          <Cpu className="h-3.5 w-3.5" />
          Agent
          {device.agent_connected && (
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          )}
        </button>
      </div>

      {/* Agent tab content */}
      {activeTab === 'agent' && (
        <AgentTab
          deviceId={device.id}
          onOpenCommandDialog={() => setCommandDialogOpen(true)}
        />
      )}

      {/* Agent command dialog */}
      <AgentCommandDialog
        open={commandDialogOpen}
        deviceId={device.id}
        onClose={() => setCommandDialogOpen(false)}
      />

      {/* Overview tab content */}
      {activeTab === 'overview' && (
      <div className="grid grid-cols-1 lg:grid-cols-[1fr,320px] gap-4">
        {/* Main content (left) */}
        <div className="space-y-4">
          {/* Info section */}
          <div className="border border-surface-200 rounded-lg bg-white">
            <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between">
              <h2 className="text-sm font-medium text-surface-900">Device Info</h2>
              <div className="flex items-center gap-2">
                <StatusBadge status={device.status} />
                {editName !== device.display_name && (
                  <Button
                    size="sm"
                    onClick={() => saveMutation.mutate()}
                    loading={saveMutation.isPending}
                    className="h-7 px-2.5 text-[13px]"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save
                  </Button>
                )}
              </div>
            </div>
            <div className="p-4">
              {/* Editable name */}
              <div className="mb-3">
                <label className="block text-xs font-medium text-surface-500 mb-1">Name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="h-8 w-full max-w-sm px-2.5 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 focus:outline-none focus:ring-1 focus:ring-primary-500"
                />
              </div>

              {/* Read-only fields in a horizontal grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <div className="text-xs text-surface-500">Type</div>
                  <div className="text-[13px] text-surface-700">{device.type}</div>
                </div>
                <div>
                  <div className="text-xs text-surface-500">Slug</div>
                  <div className="text-[13px] text-surface-700 font-mono flex items-center gap-1">
                    {device.slug || '--'}
                    {device.slug && (
                      <button
                        onClick={copySlug}
                        className="h-5 w-5 inline-flex items-center justify-center rounded text-surface-400 hover:text-surface-600 hover:bg-surface-100"
                        title="Copy slug"
                      >
                        {slugCopied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-surface-500">MAC Address</div>
                  <div className="text-[13px] text-surface-700 font-mono">{device.mac_address}</div>
                </div>
                <div>
                  <div className="text-xs text-surface-500">IP Address</div>
                  <div className="text-[13px] text-surface-700 font-mono">{device.ip_address || '--'}</div>
                </div>
                <div>
                  <div className="text-xs text-surface-500">Hostname</div>
                  <div className="text-[13px] text-surface-700">{device.hostname || '--'}</div>
                </div>
              </div>
            </div>
          </div>

          {/* App Assignment section — simplified to app picker */}
          <div className="border border-surface-200 rounded-lg bg-white">
            <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between">
              <h2 className="text-sm font-medium text-surface-900 flex items-center gap-1.5">
                <AppWindow className="h-3.5 w-3.5 text-surface-400" />
                App Assignment
              </h2>
              {appChanged && (
                <Button
                  size="sm"
                  onClick={() => appAssignMutation.mutate(selectedAppId)}
                  loading={appAssignMutation.isPending}
                  className="h-7 px-2.5 text-[13px]"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Assignment
                </Button>
              )}
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-surface-500 mb-1">Assigned App</label>
                <select
                  value={selectedAppId || ''}
                  onChange={(e) => setSelectedAppId(e.target.value || null)}
                  className="h-8 w-full max-w-sm px-2.5 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 focus:outline-none focus:ring-1 focus:ring-primary-500"
                >
                  <option value="">No app assigned</option>
                  {activeApps.map((app) => (
                    <option key={app.id} value={app.id}>
                      {app.name} ({app.template_type})
                    </option>
                  ))}
                </select>
              </div>
              {selectedAppId && (
                <button
                  onClick={() => navigate(`/apps/${selectedAppId}`)}
                  className="inline-flex items-center gap-1 text-[13px] text-primary-600 hover:text-primary-700"
                >
                  <ExternalLink className="h-3 w-3" />
                  Edit app configuration
                </button>
              )}
              {activeApps.length === 0 && (
                <p className="text-[11px] text-surface-400">
                  No apps created yet.{' '}
                  <button
                    onClick={() => navigate('/apps/new')}
                    className="text-primary-600 hover:text-primary-700"
                  >
                    Create one
                  </button>
                </p>
              )}
            </div>
          </div>

          {/* Schedules affecting this device */}
          {deviceSchedules.length > 0 && (
            <div className="border border-surface-200 rounded-lg bg-white">
              <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between">
                <h2 className="text-sm font-medium text-surface-900 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-surface-400" />
                  Schedules
                  <span className="text-xs text-surface-400 font-normal ml-1">({deviceSchedules.length})</span>
                </h2>
                <button
                  onClick={() => navigate('/schedules')}
                  className="text-[13px] text-primary-600 hover:text-primary-700"
                >
                  View all
                </button>
              </div>
              <div className="divide-y divide-surface-100">
                {deviceSchedules.map((sched) => (
                  <button
                    key={sched.id}
                    onClick={() => navigate(`/schedules/${sched.id}`)}
                    className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-surface-50 transition-colors text-left"
                  >
                    <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${sched.is_enabled ? 'bg-emerald-400' : 'bg-surface-300'}`} />
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium text-surface-800 truncate">{sched.name}</div>
                      <div className="text-xs text-surface-400">{sched.schedule_type} &middot; {sched.cron_expression}</div>
                    </div>
                    <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${sched.is_enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-surface-100 text-surface-500'}`}>
                      {sched.is_enabled ? 'Active' : 'Disabled'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Device logs section */}
          <div className="border border-surface-200 rounded-lg bg-white">
            <div className="px-4 py-3 border-b border-surface-200 flex items-center justify-between gap-3">
              <h2 className="text-sm font-medium text-surface-900 flex items-center gap-1.5">
                <ScrollText className="h-3.5 w-3.5 text-surface-400" />
                Device Logs
                {logsTotal > 0 && (
                  <span className="text-xs text-surface-400 font-normal ml-1">({logsTotal})</span>
                )}
              </h2>
              <div className="flex items-center gap-2">
                {/* Level filter */}
                <select
                  value={logLevel}
                  onChange={(e) => { setLogLevel(e.target.value); setLogPage(1); }}
                  className="h-7 px-2 rounded-md border border-surface-300 bg-white text-[13px] text-surface-700 focus:outline-none focus:ring-1 focus:ring-primary-500"
                >
                  <option value="">All Levels</option>
                  <option value="error">Error</option>
                  <option value="warn">Warning</option>
                  <option value="info">Info</option>
                  <option value="debug">Debug</option>
                </select>
                {/* Auto-refresh toggle */}
                <button
                  onClick={() => setLogAutoRefresh((prev) => !prev)}
                  className={`h-7 px-2.5 rounded-md border text-[13px] font-medium transition-colors ${
                    logAutoRefresh
                      ? 'border-primary-300 bg-primary-50 text-primary-700'
                      : 'border-surface-300 bg-white text-surface-500 hover:text-surface-700'
                  }`}
                  title={logAutoRefresh ? 'Auto-refresh ON (5s)' : 'Auto-refresh OFF'}
                >
                  {logAutoRefresh ? 'Live' : 'Auto'}
                </button>
              </div>
            </div>
            <div>
              {logsLoading && (
                <div className="flex items-center justify-center py-8">
                  <Spinner size="sm" className="text-surface-400" />
                </div>
              )}
              {!logsLoading && logs.length === 0 && (
                <div className="py-8 text-center text-[13px] text-surface-400">
                  No logs available for this device.
                </div>
              )}
              {!logsLoading && logs.length > 0 && (
                <table className="w-full">
                  <thead className="bg-surface-50 border-b border-surface-200">
                    <tr>
                      <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider w-[70px]">
                        Level
                      </th>
                      <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                        Message
                      </th>
                      <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider w-[160px]">
                        Timestamp
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-100">
                    {logs.map((log) => (
                      <tr key={log.id} className="hover:bg-surface-50 transition-colors">
                        <td className="px-3 py-2">
                          <LogLevelBadge level={log.level} />
                        </td>
                        <td className="px-3 py-2 text-[13px] text-surface-700 truncate max-w-0">
                          {log.message}
                        </td>
                        <td className="px-3 py-2 text-[13px] text-surface-400">
                          {formatTimestamp(log.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {!logsLoading && logsTotal > LOG_PER_PAGE && (
                <div className="px-4 py-2.5 border-t border-surface-200 flex items-center justify-between">
                  <span className="text-xs text-surface-500">
                    Page {logPage} of {logTotalPages}
                  </span>
                  <div className="flex gap-1">
                    <button
                      onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                      disabled={logPage <= 1}
                      className="h-7 px-2.5 rounded-md border border-surface-300 text-[13px] text-surface-600 hover:bg-surface-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Prev
                    </button>
                    <button
                      onClick={() => setLogPage((p) => Math.min(logTotalPages, p + 1))}
                      disabled={logPage >= logTotalPages}
                      className="h-7 px-2.5 rounded-md border border-surface-300 text-[13px] text-surface-600 hover:bg-surface-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Alerts section */}
          <div className="border border-surface-200 rounded-lg bg-white">
            <div className="px-4 py-3 border-b border-surface-200">
              <h2 className="text-sm font-medium text-surface-900 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-surface-400" />
                Alerts
                {alerts.length > 0 && (
                  <span className="ml-1.5 bg-red-50 text-red-700 text-[11px] font-medium px-1.5 py-0.5 rounded-full">
                    {alerts.length}
                  </span>
                )}
              </h2>
            </div>
            <div>
              {alertsLoading && (
                <div className="flex items-center justify-center py-8">
                  <Spinner size="sm" className="text-surface-400" />
                </div>
              )}
              {!alertsLoading && alerts.length === 0 && (
                <div className="py-8 text-center text-[13px] text-surface-400">
                  No alerts for this device.
                </div>
              )}
              {!alertsLoading && alerts.length > 0 && (
                <div className="divide-y divide-surface-100">
                  {alerts.map((alert) => (
                    <div key={alert.id} className="px-4 py-2.5 flex items-start gap-3 hover:bg-surface-50 transition-colors">
                      <SeverityBadge severity={alert.severity} />
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] text-surface-700">{alert.message}</p>
                        <p className="text-xs text-surface-400 mt-0.5">{formatTimestamp(alert.created_at)}</p>
                      </div>
                      {alert.is_acknowledged && (
                        <span className="text-[11px] text-emerald-600 font-medium">ACK</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sidebar (right) */}
        <div className="space-y-4">
          {/* Status card */}
          <div className="border border-surface-200 rounded-lg bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-surface-500 uppercase">Status</span>
              <StatusBadge status={device.status} />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-surface-500 uppercase">Last Seen</span>
              <span className="text-[13px] text-surface-600 flex items-center gap-1">
                <Clock className="h-3 w-3 text-surface-400" />
                {formatTimestamp(device.last_seen)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-surface-500 uppercase">Connection</span>
              <span className="text-[13px] text-surface-600 flex items-center gap-1">
                {device.status === 'online' ? (
                  <Wifi className="h-3 w-3 text-emerald-500" />
                ) : (
                  <WifiOff className="h-3 w-3 text-surface-400" />
                )}
                {device.status === 'online' ? 'Connected' : 'Disconnected'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-surface-500 uppercase">Created</span>
              <span className="text-[13px] text-surface-600">{new Date(device.created_at).toLocaleDateString()}</span>
            </div>
          </div>

          {/* Actions card */}
          <div className="border border-surface-200 rounded-lg bg-white p-4">
            <h3 className="text-xs font-medium text-surface-500 uppercase mb-3">Actions</h3>
            <div className="space-y-1.5">
              <button
                onClick={() => powerMutation.mutate('power_on')}
                disabled={powerMutation.isPending}
                className="w-full h-8 px-2.5 inline-flex items-center gap-2 rounded-md text-[13px] text-surface-700 hover:bg-surface-50 border border-surface-200 transition-colors disabled:opacity-50"
              >
                <Power className="h-3.5 w-3.5 text-emerald-500" />
                Power On
              </button>
              <button
                onClick={() => powerMutation.mutate('power_off')}
                disabled={powerMutation.isPending}
                className="w-full h-8 px-2.5 inline-flex items-center gap-2 rounded-md text-[13px] text-surface-700 hover:bg-surface-50 border border-surface-200 transition-colors disabled:opacity-50"
              >
                <PowerOff className="h-3.5 w-3.5 text-red-500" />
                Power Off
              </button>
              <button
                onClick={() => powerMutation.mutate('restart')}
                disabled={powerMutation.isPending}
                className="w-full h-8 px-2.5 inline-flex items-center gap-2 rounded-md text-[13px] text-surface-700 hover:bg-surface-50 border border-surface-200 transition-colors disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
                Restart App
              </button>
              {device.mac_address && (
                <button
                  onClick={() => wakeMutation.mutate()}
                  disabled={wakeMutation.isPending}
                  className="w-full h-8 px-2.5 inline-flex items-center gap-2 rounded-md text-[13px] text-surface-700 hover:bg-surface-50 border border-surface-200 transition-colors disabled:opacity-50"
                >
                  <Radio className="h-3.5 w-3.5 text-sky-500" />
                  {wakeMutation.isPending ? 'Sending...' : 'Wake Device'}
                </button>
              )}
            </div>
          </div>

          {/* Agent status card */}
          <div className="border border-surface-200 rounded-lg bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-surface-500 uppercase">Agent</span>
              {device.agent_connected ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Connected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-surface-500 bg-surface-100 px-1.5 py-0.5 rounded font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-surface-300" />
                  Offline
                </span>
              )}
            </div>
            {device.agent_version && (
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-surface-500 uppercase">Version</span>
                <span className="text-[13px] text-surface-600">v{device.agent_version}</span>
              </div>
            )}
            <button
              onClick={() => setActiveTab('agent')}
              className="w-full text-center text-[12px] text-primary-600 hover:text-primary-700 font-medium"
            >
              View Agent Details
            </button>
          </div>

          {/* Metadata card */}
          <div className="border border-surface-200 rounded-lg bg-white p-4">
            <h3 className="text-xs font-medium text-surface-500 uppercase mb-3">Metadata</h3>
            <div className="space-y-2">
              <div>
                <div className="text-xs text-surface-400">Device ID</div>
                <div className="text-[13px] text-surface-600 font-mono break-all">{device.id}</div>
              </div>
              <div>
                <div className="text-xs text-surface-400">Site ID</div>
                <div className="text-[13px] text-surface-600 font-mono break-all">{device.site_id}</div>
              </div>
              {device.floor_id && (
                <div>
                  <div className="text-xs text-surface-400">Floor / Zone</div>
                  <div className="text-[13px] text-surface-600">{device.floor_id}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
