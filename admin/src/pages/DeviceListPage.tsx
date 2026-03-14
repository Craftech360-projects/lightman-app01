import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSiteStore } from '../stores/site';
import { useToastStore } from '../stores/toast';
import { api } from '../lib/api';
import { sendAgentCommand } from '../lib/agentApi';
import { adminWs } from '../lib/ws';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import type { Device } from '../lib/types';
import {
  Search,
  Monitor,
  Plus,
  X,
  Power,
  PowerOff,
  RotateCcw,
  Camera,
  Cpu,
  Terminal,
  Trash2,
  Pencil,
} from 'lucide-react';

// Status configuration
const STATUS_CONFIG: Record<Device['status'], { dot: string; bg: string; text: string; label: string }> = {
  online: { dot: 'bg-emerald-400', bg: 'bg-emerald-500/5', text: 'text-emerald-500', label: 'Online' },
  error: { dot: 'bg-red-400', bg: 'bg-red-500/5', text: 'text-red-500', label: 'Error' },
  offline: { dot: 'bg-surface-300', bg: 'bg-surface-100', text: 'text-surface-500', label: 'Offline' },
};

function StatusDot({ status }: { status: Device['status'] }) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.offline;
  return (
    <span className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded text-[11px] font-medium ${cfg.bg} ${cfg.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

function formatHeartbeat(ts: string | null): string {
  if (!ts) return 'Never';
  const d = new Date(ts);
  const now = Date.now();
  const diffMs = now - d.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return d.toLocaleDateString();
}

export function DeviceListPage() {
  const navigate = useNavigate();
  const activeSiteId = useSiteStore((s) => s.activeSiteId);
  const addToast = useToastStore((s) => s.addToast);
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkAgentConfirm, setBulkAgentConfirm] = useState<{
    command: string;
    label: string;
  } | null>(null);
  const [bulkPowerConfirm, setBulkPowerConfirm] = useState<{
    action: 'power_on' | 'power_off' | 'restart';
    label: string;
  } | null>(null);

  // Fetch devices
  const { data: devices = [], isLoading } = useQuery({
    queryKey: ['devices', activeSiteId],
    queryFn: () => api.get<Device[]>(`/devices?site_id=${activeSiteId}`),
    enabled: !!activeSiteId,
  });

  // Real-time status updates via WebSocket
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

  // Derive unique device types for filter dropdown
  const deviceTypes = useMemo(() => {
    const types = new Set(devices.map((d) => d.type));
    return Array.from(types).sort();
  }, [devices]);

  // Filter devices
  const filtered = useMemo(() => {
    return devices.filter((d) => {
      if (search && !d.display_name.toLowerCase().includes(search.toLowerCase())) return false;
      if (statusFilter && d.status !== statusFilter) return false;
      if (typeFilter && d.type !== typeFilter) return false;
      return true;
    });
  }, [devices, search, statusFilter, typeFilter]);

  const hasActiveFilters = search || statusFilter || typeFilter;

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('');
    setTypeFilter('');
  };

  // Selection logic
  const allSelected = filtered.length > 0 && selected.size === filtered.length;
  const someSelected = selected.size > 0 && selected.size < filtered.length;

  const toggleAll = () => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filtered.map((d) => d.id)));
    }
  };

  const toggleOne = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  // Bulk actions
  const bulkAction = async (action: 'power_on' | 'power_off' | 'restart') => {
    if (selected.size === 0) return;
    setBulkLoading(true);
    const ids = Array.from(selected);
    const label = action === 'power_on' ? 'Power On' : action === 'power_off' ? 'Power Off' : 'Restart';

    try {
      await Promise.all(
        ids.map((id) =>
          api.post(`/devices/${id}/power`, { action })
        )
      );
      addToast('success', `${label} sent to ${ids.length} device(s)`);
      setSelected(new Set());
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : `${label} failed`);
    } finally {
      setBulkLoading(false);
    }
  };

  // Bulk agent command
  const bulkAgentAction = async (command: string, label: string) => {
    setBulkLoading(true);
    const ids = Array.from(selected).filter((id) => {
      const d = devices.find((dev) => dev.id === id);
      return d?.agent_connected;
    });
    if (ids.length === 0) {
      addToast('warning', 'No selected devices have agents connected');
      setBulkLoading(false);
      return;
    }
    try {
      await Promise.all(ids.map((id) => sendAgentCommand(id, command)));
      addToast('success', `${label} sent to ${ids.length} agent(s)`);
      setSelected(new Set());
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : `${label} failed`);
    } finally {
      setBulkLoading(false);
      setBulkAgentConfirm(null);
    }
  };

  // Single device delete
  const [deleteTarget, setDeleteTarget] = useState<Device | null>(null);
  const deleteDeviceMutation = useMutation({
    mutationFn: (deviceId: string) => api.delete(`/devices/${deviceId}`),
    onSuccess: () => {
      addToast('success', 'Device deleted');
      queryClient.invalidateQueries({ queryKey: ['devices', activeSiteId] });
      setDeleteTarget(null);
    },
    onError: (err) => {
      addToast('error', err instanceof Error ? err.message : 'Failed to delete');
    },
  });

  // Bulk delete
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const bulkDelete = async () => {
    if (selected.size === 0) return;
    setBulkLoading(true);
    const ids = Array.from(selected);
    try {
      await Promise.all(ids.map((id) => api.delete(`/devices/${id}`)));
      addToast('success', `${ids.length} device(s) deleted`);
      setSelected(new Set());
      queryClient.invalidateQueries({ queryKey: ['devices', activeSiteId] });
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBulkLoading(false);
      setBulkDeleteConfirm(false);
    }
  };

  // No site selected
  if (!activeSiteId) {
    return (
      <div>
        <h1 className="text-sm font-bold text-surface-900 uppercase tracking-wider mb-4">Devices</h1>
        <EmptyState
          icon={Monitor}
          title="No Site Selected"
          description="Please select a site from the header to view devices."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header row */}
      <div className="flex items-center justify-between">
        <h1 className="text-sm font-bold text-surface-900 uppercase tracking-wider">Devices</h1>
        <div className="flex items-center gap-2">
          {selected.size > 0 && (
            <span className="text-[13px] text-surface-500">
              {selected.size} selected
            </span>
          )}
          <button
            onClick={() => navigate('/devices/new')}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-xl bg-primary-600 text-white text-[13px] font-medium hover:bg-primary-700 shadow-sm transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Device
          </button>
        </div>
      </div>

      {/* Filter bar + bulk actions */}
      <div className="bryzos-card rounded-3xl p-4">
      <div className="flex flex-wrap items-center gap-2">
        {/* Search */}
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-surface-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-full pl-8 pr-3 rounded-xl border border-surface-300 bg-surface-50 text-[13px] text-surface-700 placeholder:text-surface-400 focus:outline-none focus:ring-1 focus:ring-primary-500"
            placeholder="Search devices..."
          />
        </div>

        {/* Status filter */}
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-8 w-[120px] px-2 rounded-xl border border-surface-300 bg-surface-50 text-[13px] text-surface-600 focus:outline-none focus:ring-1 focus:ring-primary-500"
        >
          <option value="">Status</option>
          <option value="online">Online</option>
          <option value="offline">Offline</option>
          <option value="error">Error</option>
        </select>

        {/* Type filter */}
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="h-8 w-[130px] px-2 rounded-xl border border-surface-300 bg-surface-50 text-[13px] text-surface-600 focus:outline-none focus:ring-1 focus:ring-primary-500"
        >
          <option value="">Type</option>
          {deviceTypes.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>

        {/* Clear filters */}
        {hasActiveFilters && (
          <button
            onClick={clearFilters}
            className="h-8 px-2 inline-flex items-center gap-1 rounded-xl text-[13px] text-surface-500 hover:text-surface-700 hover:bg-surface-100"
          >
            <X className="h-3.5 w-3.5" />
            Clear
          </button>
        )}

        {/* Spacer */}
        <div className="flex-1" />

        {/* Bulk actions */}
        {selected.size > 0 && (
          <div className="flex items-center gap-1">
            <button
              onClick={() => setBulkPowerConfirm({ action: 'power_on', label: 'Power On' })}
              disabled={bulkLoading}
              className="h-8 px-3 inline-flex items-center gap-1.5 rounded-xl border border-surface-300 bg-surface-50 text-[13px] font-medium text-surface-700 hover:bg-surface-100 disabled:opacity-50"
            >
              <Power className="h-3.5 w-3.5 text-emerald-500" />
              Power On
            </button>
            <button
              onClick={() => setBulkPowerConfirm({ action: 'power_off', label: 'Power Off' })}
              disabled={bulkLoading}
              className="h-8 px-3 inline-flex items-center gap-1.5 rounded-xl border border-surface-300 bg-surface-50 text-[13px] font-medium text-surface-700 hover:bg-surface-100 disabled:opacity-50"
            >
              <PowerOff className="h-3.5 w-3.5 text-red-500" />
              Power Off
            </button>
            <button
              onClick={() => setBulkPowerConfirm({ action: 'restart', label: 'Restart' })}
              disabled={bulkLoading}
              className="h-8 px-3 inline-flex items-center gap-1.5 rounded-xl border border-surface-300 bg-surface-50 text-[13px] font-medium text-surface-700 hover:bg-surface-100 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
              Restart
            </button>

            {/* Agent bulk actions separator */}
            <div className="w-px h-5 bg-surface-200 mx-1" />

            <button
              onClick={() => setBulkAgentConfirm({ command: 'system:reboot', label: 'Reboot' })}
              disabled={bulkLoading}
              className="h-8 px-3 inline-flex items-center gap-1.5 rounded-xl border border-surface-300 bg-surface-50 text-[13px] font-medium text-surface-700 hover:bg-surface-100 disabled:opacity-50"
              title="Send reboot command to selected agents"
            >
              <Cpu className="h-3.5 w-3.5 text-sky-500" />
              Reboot
            </button>
            <button
              onClick={() => bulkAgentAction('kiosk:restart', 'Restart Browser')}
              disabled={bulkLoading}
              className="h-8 px-3 inline-flex items-center gap-1.5 rounded-xl border border-surface-300 bg-surface-50 text-[13px] font-medium text-surface-700 hover:bg-surface-100 disabled:opacity-50"
              title="Restart browser on selected agents"
            >
              <Terminal className="h-3.5 w-3.5 text-violet-500" />
              Browser
            </button>
            <button
              onClick={() => bulkAgentAction('kiosk:screenshot', 'Screenshot')}
              disabled={bulkLoading}
              className="h-8 px-3 inline-flex items-center gap-1.5 rounded-xl border border-surface-300 bg-surface-50 text-[13px] font-medium text-surface-700 hover:bg-surface-100 disabled:opacity-50"
              title="Capture screenshots from selected agents"
            >
              <Camera className="h-3.5 w-3.5 text-teal-500" />
              Screenshot
            </button>

            {/* Delete separator */}
            <div className="w-px h-5 bg-surface-200 mx-1" />

            <button
              onClick={() => setBulkDeleteConfirm(true)}
              disabled={bulkLoading}
              className="h-8 px-3 inline-flex items-center gap-1.5 rounded-xl border border-red-500/20 bg-surface-50 text-[13px] font-medium text-red-500 hover:bg-red-500/5 hover:border-red-500/30 disabled:opacity-50"
              title="Delete selected devices"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        )}
      </div>
      </div>

      {/* Loading */}
      {isLoading && (
        <div className="flex items-center justify-center py-16">
          <Spinner size="lg" className="text-surface-400" />
        </div>
      )}

      {/* Empty state */}
      {!isLoading && filtered.length === 0 && (
        <EmptyState
          icon={Monitor}
          title={hasActiveFilters ? 'No Matching Devices' : 'No Devices'}
          description={
            hasActiveFilters
              ? 'Try adjusting your search or filters.'
              : 'Devices are physical screens, kiosks, and projectors. Register one to start displaying content.'
          }
          action={
            hasActiveFilters ? (
              <button
                onClick={clearFilters}
                className="h-8 px-3 rounded-xl border border-surface-300 text-[13px] text-surface-600 hover:bg-surface-50"
              >
                Clear filters
              </button>
            ) : undefined
          }
        />
      )}

      {/* Data table */}
      {!isLoading && filtered.length > 0 && (
        <div className="bryzos-card rounded-3xl overflow-hidden">
          <table className="w-full">
            <thead className="bg-surface-50 border-b border-surface-200">
              <tr>
                <th className="w-10 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someSelected;
                    }}
                    onChange={toggleAll}
                    className="h-3.5 w-3.5 rounded border-surface-300 cursor-pointer"
                  />
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider w-[80px]">
                  Status
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                  Name
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider hidden md:table-cell">
                  App
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider">
                  Type
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider hidden md:table-cell w-[90px]">
                  Agent
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider hidden lg:table-cell">
                  Zone
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-surface-500 uppercase tracking-wider hidden sm:table-cell">
                  Last Seen
                </th>
                <th className="w-10 px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100">
              {filtered.map((device) => (
                <tr
                  key={device.id}
                  onClick={() => navigate(`/devices/${device.id}`)}
                  className="hover:bg-surface-50 transition-colors cursor-pointer"
                >
                  <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selected.has(device.id)}
                      onChange={() => toggleOne(device.id)}
                      className="h-3.5 w-3.5 rounded border-surface-300 cursor-pointer"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <StatusDot status={device.status} />
                  </td>
                  <td className="px-3 py-2">
                    <div className="text-[13px] font-medium text-surface-900">{device.display_name}</div>
                  </td>
                  <td className="px-3 py-2 text-[13px] hidden md:table-cell" onClick={(e) => e.stopPropagation()}>
                    {device.app_id ? (
                      <button
                        onClick={() => navigate(`/apps/${device.app_id}`)}
                        className="text-primary-600 hover:text-primary-700 hover:underline"
                      >
                        {device.app_name || 'View app'}
                      </button>
                    ) : (
                      <span className="text-surface-400">--</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-[13px] text-surface-600">
                    {device.type}
                  </td>
                  <td className="px-3 py-2 hidden md:table-cell">
                    {device.agent_connected ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-500">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        {device.agent_version ? `v${device.agent_version}` : 'Yes'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-surface-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-surface-300" />
                        --
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-[13px] text-surface-500 hidden lg:table-cell">
                    {device.floor_id || '--'}
                  </td>
                  <td className="px-3 py-2 text-[13px] text-surface-400 hidden sm:table-cell">
                    {formatHeartbeat(device.last_seen)}
                  </td>
                  <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => navigate(`/devices/${device.id}`)}
                        className="p-1 text-surface-300 hover:text-primary-600 transition-colors"
                        title="Edit device"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => setDeleteTarget(device)}
                        className="p-1 text-surface-300 hover:text-red-500 transition-colors"
                        title="Delete device"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer count */}
      {!isLoading && filtered.length > 0 && (
        <div className="text-[13px] text-surface-400">
          Showing {filtered.length} of {devices.length} device(s)
        </div>
      )}

      {/* Bulk power confirm dialog */}
      <ConfirmDialog
        open={!!bulkPowerConfirm}
        title={`${bulkPowerConfirm?.label || ''} Selected Devices?`}
        message={`This will send ${bulkPowerConfirm?.label || ''} to ${selected.size} selected device(s).`}
        confirmLabel={bulkPowerConfirm?.label || 'Confirm'}
        variant={bulkPowerConfirm?.action === 'power_off' ? 'danger' : 'primary'}
        loading={bulkLoading}
        onConfirm={() => {
          if (bulkPowerConfirm) {
            bulkAction(bulkPowerConfirm.action);
            setBulkPowerConfirm(null);
          }
        }}
        onCancel={() => setBulkPowerConfirm(null)}
      />

      {/* Bulk agent confirm dialog */}
      <ConfirmDialog
        open={!!bulkAgentConfirm}
        title={`${bulkAgentConfirm?.label || ''} Selected Devices?`}
        message={`This will send the ${bulkAgentConfirm?.label || ''} command to ${selected.size} selected device(s) with connected agents.`}
        confirmLabel={bulkAgentConfirm?.label || 'Confirm'}
        variant="danger"
        loading={bulkLoading}
        onConfirm={() => {
          if (bulkAgentConfirm) {
            bulkAgentAction(bulkAgentConfirm.command, bulkAgentConfirm.label);
          }
        }}
        onCancel={() => setBulkAgentConfirm(null)}
      />

      {/* Single device delete confirm */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Device?"
        message={`This will permanently delete "${deleteTarget?.display_name || ''}". This action cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        loading={deleteDeviceMutation.isPending}
        onConfirm={() => { if (deleteTarget) deleteDeviceMutation.mutate(deleteTarget.id); }}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Bulk delete confirm */}
      <ConfirmDialog
        open={bulkDeleteConfirm}
        title="Delete Selected Devices?"
        message={`This will permanently delete ${selected.size} selected device(s). This action cannot be undone.`}
        confirmLabel="Delete All"
        variant="danger"
        loading={bulkLoading}
        onConfirm={bulkDelete}
        onCancel={() => setBulkDeleteConfirm(false)}
      />
    </div>
  );
}
